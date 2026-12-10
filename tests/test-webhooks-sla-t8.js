// T8 Verification Suite: Workflow Webhooks on All Lifecycle Events + Positive SLA Patterns & Alerts
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t8-db-');
const GOV_STORE_PATH = path.join(ROOT_DIR, 'data', 'gov-store.json');
const ORIGINAL_GOV_STORE = fs.existsSync(GOV_STORE_PATH) ? fs.readFileSync(GOV_STORE_PATH, 'utf8') : null;

async function run() {
  console.log('🔄 Starting T8 Workflow Webhooks & Positive SLA Verification Suite (Isolated Temp DB)...\n');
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
    libCtx = compileLibToTemp('jansahayak-t8-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { SlaRiskService } = require(path.join(outDir, 'src/lib/services/sla-risk-service.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));

    // Prepare test users & departments in isolated DB
    const citEmail = 't8.citizen@jansahayak.gov.in';
    const adminEmail = 't8.admin@jansahayak.gov.in';
    const pass = 'T8Pass#2026';

    const citizen = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN' },
      create: { name: 'T8 Citizen', email: citEmail, role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    await libPrisma.user.upsert({
      where: { email: adminEmail },
      update: { password_hash: hashPassword(pass), role: 'ADMIN' },
      create: { name: 'T8 Admin', email: adminEmail, role: 'ADMIN', password_hash: hashPassword(pass) },
    });

    const swmDept = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    const wtrDept = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const officer = await libPrisma.officer.findFirst({
      where: { department_id: swmDept.id },
      include: { user: true },
    });
    assert(Boolean(swmDept && wtrDept && officer), 'Seeded departments and SWM officer available');

    // Clear existing SLA alerts in isolated temp DB so positive monitoring test starts clean
    await libPrisma.slaRiskAlert.deleteMany({});

    // Seed complaints for manual routing, assign/resolve/close, status/dispute
    const cPut = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T8-PUT',
        citizen_id: citizen.id,
        original_text: 'Roadside waste dump',
        language: 'en',
        category: 'Garbage not collected',
        description: 'Roadside waste dump needing manual routing and officer assignment',
        location: 'Ward 2 Circle',
        urgency: 'MEDIUM',
        priority: 'MEDIUM',
        status: 'REGISTERED',
        department_id: swmDept.id,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });

    const cLifecycle = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T8-LIFE',
        citizen_id: citizen.id,
        original_text: 'Drain blockage near market',
        language: 'en',
        category: 'Blocked drainage',
        description: 'Drain blockage near central market',
        location: 'Ward 3 Market',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'TRIAGED',
        department_id: swmDept.id,
        sla_deadline: new Date(Date.now() + 36 * 3600 * 1000),
      },
    });

    // Seed 3 distinct complaints in Ward 9 Junction (no shared root incident) + SLA breached timestamp for POSITIVE SLA test
    const nowMs = Date.now();
    for (let i = 1; i <= 3; i++) {
      await libPrisma.complaint.create({
        data: {
          complaint_id: `MH-MC-2026-T8-SLA-${i}`,
          citizen_id: citizen.id,
          original_text: `Repeated water pipeline burst #${i} in Ward 9 Junction`,
          language: 'en',
          category: 'Water pipeline leakage',
          description: `Pipeline burst #${i} causing street flooding`,
          location: 'Ward 9 Junction, Nashik',
          urgency: 'HIGH',
          priority: 'HIGH',
          status: 'ASSIGNED',
          department_id: wtrDept.id,
          created_at: new Date(nowMs - (i === 1 ? 72 : 12) * 3600 * 1000),
          sla_deadline: new Date(nowMs + (i === 1 ? -12 : 24) * 3600 * 1000),
        },
      });
    }

    // -------------------------------------------------------------------------
    // PART 1: Positive SLA Recurring Pattern & Escalation Webhook Tests
    // -------------------------------------------------------------------------
    console.log('\n📋 Part 1: Positive SLA Pattern Detection, Alert Creation & SLA_ESCALATION Webhook');

    const patterns = await SlaRiskService.detectRecurringPatterns();
    const t8Pattern = patterns.find(
      (p) => p.category === 'Water pipeline leakage' && p.locality.toLowerCase().includes('ward 9 junction')
    );
    assert(patterns.length >= 1, `Positive recurring patterns detected (count=${patterns.length})`);
    assert(
      Boolean(t8Pattern) && t8Pattern.distinct_incidents_count >= 3 && t8Pattern.pattern_type === 'CHRONIC_INFRASTRUCTURE_PROBLEM',
      'Seeded Ward 9 Junction cluster flagged as CHRONIC_INFRASTRUCTURE_PROBLEM (>=3 distinct incidents)'
    );

    const monitor1 = await SlaRiskService.runMonitoringCycle('MANUAL');
    assert(monitor1.alerts_created >= 1, `Positive SLA monitoring created >= 1 alert (created=${monitor1.alerts_created})`);

    const slaWhLogs = await libPrisma.agentToolExecutionLog.findMany({
      where: {
        tool_name: 'tool_dispatch_webhook',
        idempotency_key: { contains: 'SLA_ESCALATION' },
      },
    });
    assert(
      slaWhLogs.length >= 1 && slaWhLogs.every((l) => l.is_simulated === true && l.status === 'SIMULATED'),
      `SLA_ESCALATION simulated webhook logged with SLA_ESCALATION in idempotency_key (count=${slaWhLogs.length})`
    );

    const monitor2 = await SlaRiskService.runMonitoringCycle('MANUAL');
    assert(monitor2.alerts_created === 0, 'Repeat SLA monitoring run stays idempotent (0 duplicate alerts)');

    // -------------------------------------------------------------------------
    // PART 2: Auto-Resolve Webhook (AUTO_RESOLVED)
    // -------------------------------------------------------------------------
    console.log('\n📋 Part 2: Auto-Resolve AUTO_RESOLVED Webhook');

    const routineMaster = await libPrisma.grievanceCategoryMaster.findFirst({ where: { category_id: 'C013' } });
    const routineDept =
      (await libPrisma.department.findFirst({ where: { id: routineMaster.responsible_department_id } })) || wtrDept;

    const autoRes = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: routineMaster.category,
        confirmedSubcategory: routineMaster.subcategory,
        confirmedDescription: 'Delayed birth certificate download T8 webhook check',
        confirmedLocation: 'Ward 4 E-Center',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: routineDept.id,
        originalText: 'Delayed birth certificate download T8 webhook check',
        language: 'en',
        estimatedCost: 0,
        requiresFieldWork: false,
        aiExtractedJson: {
          confidence: 0.95,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: false,
          suggested_department_code: routineDept.code,
        },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );
    assert(autoRes.complaint.status === 'CITIZEN_NOTIFIED', 'Auto-resolve moved C013 case to CITIZEN_NOTIFIED');

    const autoWhLog = await libPrisma.agentToolExecutionLog.findFirst({
      where: {
        complaint_id: autoRes.complaint.id,
        tool_name: 'tool_dispatch_webhook',
        idempotency_key: { contains: 'AUTO_RESOLVED' },
      },
    });
    assert(Boolean(autoWhLog) && autoWhLog.is_simulated === true, 'AUTO_RESOLVED simulated webhook logged with event in idempotency_key');

    // -------------------------------------------------------------------------
    // PART 3: HTTP Route Workflow Webhooks (PUT grievances, assign, resolve, close, dispute reopen)
    // -------------------------------------------------------------------------
    console.log('\n📋 Part 3: Live HTTP API Lifecycle Webhooks');

    const PORT = 3093;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(process.execPath, [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        DATABASE_URL: dbCtx.dbUrl,
        USE_MOCK_AI: 'true',
        AI_PROVIDER_MODE: 'mock',
        DEMO_MODE: 'true',
        SESSION_SECRET: 't8-test-session-secret',
      },
      stdio: 'ignore',
    });

    let ready = false;
    for (let i = 0; i < 45; i++) {
      try {
        const res = await httpRequest(`${baseUrl}/api/health`).catch(() => httpRequest(`${baseUrl}/api/departments`));
        if (res && res.statusCode < 500) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert(ready, `Next.js test server ready on port ${PORT}`);

    const loginAdmin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: adminEmail, password: pass });
    const adminCookie = (loginAdmin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const loginCit = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citEmail, password: pass });
    const citCookie = (loginCit.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    assert(Boolean(adminCookie) && Boolean(citCookie), 'Admin and Citizen session cookies issued');

    // 1) PUT /api/grievances -> manual routing + manual assignment
    const putRes = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: adminCookie } },
      {
        id: cPut.id,
        department_id: wtrDept.id,
        assigned_to: officer.user.name,
        stage: 'triaged',
      }
    );
    assert(putRes.statusCode === 200, `PUT /api/grievances returned 200 (got ${putRes.statusCode})`);

    const putRoutedLog = await libPrisma.agentToolExecutionLog.findFirst({
      where: {
        complaint_id: cPut.id,
        tool_name: 'tool_dispatch_webhook',
        idempotency_key: { contains: 'MANUAL_ROUTED' },
      },
    });
    const putAssignedLog = await libPrisma.agentToolExecutionLog.findFirst({
      where: {
        complaint_id: cPut.id,
        tool_name: 'tool_dispatch_webhook',
        idempotency_key: { contains: 'MANUAL_ASSIGNED' },
      },
    });
    assert(Boolean(putRoutedLog) && putRoutedLog.is_simulated === true, 'PUT /api/grievances logged MANUAL_ROUTED webhook');
    assert(Boolean(putAssignedLog) && putAssignedLog.is_simulated === true, 'PUT /api/grievances logged MANUAL_ASSIGNED webhook');

    // 2) POST /api/complaints/[id]/assign -> MANUAL_ASSIGNED
    const assignRes = await httpRequest(
      `${baseUrl}/api/complaints/${cLifecycle.id}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: officer.id, notes: 'Assigned for T8 verification' }
    );
    assert(assignRes.statusCode === 200, `POST /assign returned 200 (got ${assignRes.statusCode})`);

    const assignLog = await libPrisma.agentToolExecutionLog.findFirst({
      where: {
        complaint_id: cLifecycle.id,
        tool_name: 'tool_dispatch_webhook',
        idempotency_key: { contains: 'MANUAL_ASSIGNED' },
      },
    });
    assert(Boolean(assignLog) && assignLog.is_simulated === true, 'POST /assign logged MANUAL_ASSIGNED simulated webhook');

    // 3) POST /api/complaints/[id]/resolve -> COMPLAINT_RESOLVED
    const resolveRes = await httpRequest(
      `${baseUrl}/api/complaints/${cLifecycle.id}/resolve`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { actions_taken: 'Cleared blocked storm drain and jet-flushed line', is_verified: true }
    );
    assert(resolveRes.statusCode === 200, `POST /resolve returned 200 (got ${resolveRes.statusCode})`);

    const resolveLog = await libPrisma.agentToolExecutionLog.findFirst({
      where: {
        complaint_id: cLifecycle.id,
        tool_name: 'tool_dispatch_webhook',
        idempotency_key: { contains: 'COMPLAINT_RESOLVED' },
      },
    });
    assert(Boolean(resolveLog) && resolveLog.is_simulated === true, 'POST /resolve logged COMPLAINT_RESOLVED simulated webhook');

    // 4) POST /api/complaints/[id]/close -> COMPLAINT_CLOSED
    const closeRes = await httpRequest(
      `${baseUrl}/api/complaints/${cLifecycle.id}/close`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { closure_remarks: 'Site verified by supervisor for T8 test' }
    );
    assert(closeRes.statusCode === 200, `POST /close returned 200 (got ${closeRes.statusCode})`);

    const closeLog = await libPrisma.agentToolExecutionLog.findFirst({
      where: {
        complaint_id: cLifecycle.id,
        tool_name: 'tool_dispatch_webhook',
        idempotency_key: { contains: 'COMPLAINT_CLOSED' },
      },
    });
    assert(Boolean(closeLog) && closeLog.is_simulated === true, 'POST /close logged COMPLAINT_CLOSED simulated webhook');

    // 5) POST /api/feedback (DISPUTE) -> COMPLAINT_REOPENED
    const reopenRes = await httpRequest(
      `${baseUrl}/api/feedback`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        grievance_id: cLifecycle.id,
        action: 'DISPUTE',
        comment: 'Drain still overflows after rain, reopening case.',
      }
    );
    assert(reopenRes.statusCode === 201, `POST /api/feedback DISPUTE returned 201 (got ${reopenRes.statusCode})`);

    const reopenLog = await libPrisma.agentToolExecutionLog.findFirst({
      where: {
        complaint_id: cLifecycle.id,
        tool_name: 'tool_dispatch_webhook',
        idempotency_key: { contains: 'COMPLAINT_REOPENED' },
      },
    });
    assert(Boolean(reopenLog) && reopenLog.is_simulated === true, 'POST /api/feedback dispute logged COMPLAINT_REOPENED simulated webhook');

    console.log(`\n📊 T8 Results: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ T8 Suite Exception:', err);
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
