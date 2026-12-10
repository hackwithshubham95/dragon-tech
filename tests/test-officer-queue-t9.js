// T9 Verification Suite: Officer Queue Signals, Sentiment Source & Priority Score Formula
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t9-db-');
const GOV_STORE_PATH = path.join(ROOT_DIR, 'data', 'gov-store.json');
const ORIGINAL_GOV_STORE = fs.existsSync(GOV_STORE_PATH) ? fs.readFileSync(GOV_STORE_PATH, 'utf8') : null;

async function run() {
  console.log('🔄 Starting T9 Officer Queue & Priority Scoring Verification Suite...\n');
  let passed = 0;
  let failed = 0;
  let libCtx = null;
  let serverChild = null;

  function assert(cond, msg) {
    if (cond) {
      console.log(`  ✅ PASS: ${msg}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${msg}`);
      failed++;
    }
  }

  try {
    libCtx = compileLibToTemp('jansahayak-t9-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { computeOfficerPriorityScore, computeDeterministicSentiment } = require(path.join(
      outDir,
      'src/lib/services/queue-scoring.js'
    ));
    const { readGovStore, writeGovStore } = require(path.join(outDir, 'src/lib/gov-store.js'));

    // -------------------------------------------------------------------------
    // PART 1: Pure Priority Formula & Upvote / Duplicate Exclusion
    // -------------------------------------------------------------------------
    console.log('📋 Part 1: Priority Score Formula & Factor Independence');

    const highCase = computeOfficerPriorityScore({
      priority: 'CRITICAL',
      urgency: 'EMERGENCY',
      severity: 'CRITICAL',
      sensitiveFlag: true,
      affectedPopulation: '2000 residents across entire ward',
      description: 'Major exposed high-voltage spark near school affecting 2000 residents',
    });

    const lowCase = computeOfficerPriorityScore({
      priority: 'LOW',
      urgency: 'LOW',
      severity: 'LOW',
      sensitiveFlag: false,
      affectedPopulation: 'Single household',
      description: 'Minor footpath tile loose outside one house',
    });

    assert(highCase.score === 100, `Critical/Emergency/2000-pop case scores 100.0 (got ${highCase.score})`);
    assert(lowCase.score === 25, `Low/Low/Household case scores 25.0 (got ${lowCase.score})`);
    assert(highCase.score !== lowCase.score, 'Two cases with different severity & population score differently');
    assert(
      highCase.formula.includes('0.40') && highCase.formula.includes('0.35') && highCase.formula.includes('0.25'),
      'Formula exposes exact 0.40 / 0.35 / 0.25 weights'
    );

    const detSent = computeDeterministicSentiment('Still broken road pothole causing daily frustration!', 'HIGH', false);
    assert(
      detSent.sentiment === 'FRUSTRATED_NEGATIVE' && detSent.sentiment_source === 'DETERMINISTIC_LEXICON',
      `Deterministic sentiment labelled cleanly (${detSent.sentiment} / ${detSent.sentiment_source})`
    );

    const newGrievanceText = fs.readFileSync(path.join(ROOT_DIR, 'src/components/pages/NewGrievanceView.tsx'), 'utf8');
    assert(!newGrievanceText.includes('raises its priority'), 'Removed misleading upvote raises priority claim in NewGrievanceView.tsx');

    // -------------------------------------------------------------------------
    // PART 2: API Queue Mapping, Duplicates & SLA Alerts Stability
    // -------------------------------------------------------------------------
    console.log('\n📋 Part 2: Live API Queue Fields & Duplicate/Upvote Invariance');

    const pass = 'T9Pass#2026';
    const officerEmail = 't9.officer@jansahayak.gov.in';
    const citEmail = 't9.citizen@jansahayak.gov.in';

    const citizen = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN' },
      create: { name: 'T9 Citizen', email: citEmail, role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    await libPrisma.user.upsert({
      where: { email: officerEmail },
      update: { password_hash: hashPassword(pass), role: 'DEPARTMENT_SUPERVISOR' },
      create: { name: 'T9 Supervisor', email: officerEmail, role: 'DEPARTMENT_SUPERVISOR', password_hash: hashPassword(pass) },
    });

    const dept = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const rootInc = await libPrisma.rootIncident.create({
      data: {
        incident_code: 'INC-T9-CLUSTER',
        title: 'Ward 5 Main Water Line Issue',
        description: 'Duplicate root incident cluster for T9 test',
        department_id: dept.id,
        status: 'ACTIVE',
      },
    });

    const c1 = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T9-A',
        citizen_id: citizen.id,
        original_text: 'Major water line leak flooding entire Ward 5 market for 1200 residents.',
        language: 'en',
        category: 'Water pipeline leakage',
        description: 'Major water line leak flooding entire Ward 5 market for 1200 residents.',
        location: 'Ward 5 Market',
        urgency: 'HIGH',
        priority: 'HIGH',
        affected_population: '1200 residents',
        confidence_score: 0.93,
        sensitive_flag: false,
        status: 'REGISTERED',
        department_id: dept.id,
        root_incident_id: rootInc.id,
        sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
        ai_extracted_json: JSON.stringify({
          summary: 'Main market water pipe leak affecting 1200 residents',
          sentiment: 'FRUSTRATED_NEGATIVE',
          sentiment_source: 'LIVE_AI_MODEL',
          affected_population: '1200 residents',
        }),
      },
    });

    await libPrisma.slaRiskAlert.create({
      data: {
        complaint_id: c1.id,
        complaint_token: c1.complaint_id,
        department_id: dept.id,
        risk_level: 'HIGH',
        risk_score: 82,
        progress_pct: 79,
        predicted_breach: true,
        reason: '79% of SLA elapsed near market trunk line.',
        recommended_action: 'Dispatch WTR emergency squad',
        alert_key: `T9_ALERT_${c1.id}`,
        status: 'OPEN',
      },
    });

    const PORT = 3095;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(process.execPath, [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        DATABASE_URL: dbCtx.dbUrl,
        USE_MOCK_AI: 'true',
        AI_PROVIDER_MODE: 'mock',
        DEMO_MODE: 'true',
        SESSION_SECRET: 't9-test-secret',
      },
      stdio: 'ignore',
    });

    let ready = false;
    for (let i = 0; i < 45; i++) {
      try {
        const res = await httpRequest(`${baseUrl}/api/departments`);
        if (res && res.statusCode < 500) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert(ready, `Next.js test server ready on port ${PORT}`);

    const loginOff = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: officerEmail, password: pass });
    const offCookie = (loginOff.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

    const qBefore = await httpRequest(`${baseUrl}/api/grievances?id=${encodeURIComponent(c1.id)}`, {
      headers: { Cookie: offCookie },
    });
    const rowBefore = Array.isArray(qBefore.json) ? qBefore.json[0] : null;
    assert(Boolean(rowBefore), 'GET /api/grievances returns target complaint for supervisor');
    assert(Boolean(rowBefore.ai_summary) && rowBefore.ai_unverified_label === 'AI-generated, not verified', 'Queue item carries ai_summary + unverified label');
    assert(rowBefore.ai_sentiment === 'FRUSTRATED_NEGATIVE' && rowBefore.ai_sentiment_source === 'LIVE_AI_MODEL', 'Queue item exposes sentiment & source');
    assert(typeof rowBefore.confidence_score === 'number' && Boolean(rowBefore.policy_gate_reason), 'Queue item exposes confidence and policy_gate_reason');
    assert(rowBefore.duplicate_group && rowBefore.duplicate_group.incident_code === 'INC-T9-CLUSTER', 'Queue item exposes duplicate_group cluster');
    assert(Array.isArray(rowBefore.sla_alerts) && rowBefore.sla_alerts.length >= 1 && rowBefore.sla_alerts[0].risk_level === 'HIGH', 'Queue item exposes active SLA alert');

    const scoreBefore = rowBefore.priority_score_breakdown?.score;
    assert(typeof scoreBefore === 'number' && scoreBefore > 0, `Priority score returned before duplicates/upvotes (${scoreBefore})`);

    // Now add 5 duplicate complaints linked to the same RootIncident + 500 upvotes in gov-store
    for (let k = 1; k <= 5; k++) {
      await libPrisma.complaint.create({
        data: {
          complaint_id: `MH-MC-2026-T9-DUP-${k}`,
          citizen_id: citizen.id,
          original_text: `Duplicate report #${k} for Ward 5 water line leak`,
          language: 'en',
          category: 'Water pipeline leakage',
          description: `Duplicate report #${k} for Ward 5 water line leak`,
          location: 'Ward 5 Market',
          urgency: 'HIGH',
          priority: 'HIGH',
          status: 'DUPLICATE_RELATED',
          department_id: dept.id,
          root_incident_id: rootInc.id,
          sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
        },
      });
    }
    const store = readGovStore();
    store.upvotes[c1.id] = 500;
    writeGovStore(store);

    const qAfter = await httpRequest(`${baseUrl}/api/grievances?id=${encodeURIComponent(c1.id)}`, {
      headers: { Cookie: offCookie },
    });
    const rowAfter = Array.isArray(qAfter.json) ? qAfter.json[0] : null;
    const scoreAfter = rowAfter?.priority_score_breakdown?.score;

    assert(rowAfter?.duplicate_group?.report_count === 6, `Duplicate group report_count updated to 6 (got ${rowAfter?.duplicate_group?.report_count})`);
    assert(scoreAfter === scoreBefore, `Adding 5 duplicate complaints and 500 upvotes did NOT raise priority score (${scoreBefore} === ${scoreAfter})`);

    console.log(`\n📊 T9 Results: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ T9 Suite Exception:', err);
    process.exitCode = 1;
  } finally {
    if (serverChild) {
      try {
        serverChild.kill();
      } catch {}
    }
    if (ORIGINAL_GOV_STORE !== null) {
      fs.writeFileSync(GOV_STORE_PATH, ORIGINAL_GOV_STORE, 'utf8');
    }
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }
}

run();
