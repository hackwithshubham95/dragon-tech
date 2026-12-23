// JanSahayak AI - Comprehensive Verification Suite for Agents 04, 05, 06 & Full Integration
// Tests real TypeScript backend services + SQLite Prisma DB + Next.js HTTP APIs.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');
const { execFileSync, spawn } = require('child_process');
const http = require('http');
const { createIsolatedTestDb } = require('./tests/test-db-helper');
const isolatedDb = createIsolatedTestDb('jansahayak-a0456-');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

function compileLibToTemp() {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jansahayak-test-'));
  const tsconfigPath = path.join(outDir, 'tsconfig.json');
  const rootDir = __dirname.replace(/\\/g, '/');
  const outDirPosix = outDir.replace(/\\/g, '/');
  fs.writeFileSync(
    tsconfigPath,
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'commonjs',
        moduleResolution: 'node',
        esModuleInterop: true,
        skipLibCheck: true,
        strict: false,
        rootDir: rootDir,
        outDir: outDirPosix,
        baseUrl: rootDir,
        paths: { '@/*': ['src/*'] },
      },
      include: [`${rootDir}/src/lib/**/*.ts`],
    })
  );

  execFileSync(
    process.execPath,
    [path.join(__dirname, 'node_modules/typescript/bin/tsc'), '-p', tsconfigPath],
    { stdio: 'pipe' }
  );

  // Hook Node module resolution for @/* -> <outDir>/src/* and workspace node_modules
  const origResolve = Module._resolveFilename;
  const repoNodeModules = path.join(__dirname, 'node_modules');
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request.startsWith('@/')) {
      const mapped = path.join(outDir, 'src', request.slice(2));
      return origResolve.call(this, mapped, parent, isMain, options);
    }
    try {
      return origResolve.call(this, request, parent, isMain, options);
    } catch (e) {
      return origResolve.call(this, request, parent, isMain, {
        ...(options || {}),
        paths: [repoNodeModules, ...((options && options.paths) || [])],
      });
    }
  };

  return outDir;
}

function httpRequest(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: parsed.pathname + parsed.search,
        method: options.method || 'GET',
        headers: options.headers || {},
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch {}
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: data,
            json,
          });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

async function run() {
  console.log('🧪 Starting JanSahayak AI Agent 04, 05, 06 & Integration Test Suite...\n');
  let passed = 0;
  let failed = 0;
  const createdComplaintIds = [];
  const createdRootIncidentIds = [];
  const createdRunIds = [];
  let tempCompileDir = null;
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
    tempCompileDir = compileLibToTemp();
    const { DuplicateService } = require(path.join(tempCompileDir, 'src/lib/services/duplicate-service.js'));
    const { SlaRiskService } = require(path.join(tempCompileDir, 'src/lib/services/sla-risk-service.js'));
    const { AgentToolExecutor } = require(path.join(tempCompileDir, 'src/lib/services/agent-tool-executor.js'));
    const { CaseOrchestrator } = require(path.join(tempCompileDir, 'src/lib/services/case-orchestrator.js'));

    const swmDept = await prisma.department.findUnique({ where: { code: 'SWM' } });
    const eleDept = await prisma.department.findUnique({ where: { code: 'ELE' } });
    const citizen1 = await prisma.user.findFirst({ where: { email: 'citizen@jansahayak.gov.in' } });
    const citizen2 = await prisma.user.findFirst({ where: { email: 'sunita.citizen@jansahayak.gov.in' } });
    const supervisor = await prisma.user.findFirst({ where: { role: 'DEPARTMENT_SUPERVISOR' } });
    const seniorOfficer = await prisma.user.findFirst({ where: { role: 'SENIOR_OFFICER' } });

    // =========================================================================
    // PART A: AGENT 04 — DUPLICATE DETECTION & GROUPING (12 TEST CASES)
    // =========================================================================
    console.log('--- PART A: AGENT 04 — DUPLICATE DETECTION & GROUPING ---');

    const baseComp = await prisma.complaint.create({
      data: {
        complaint_id: `TEST-A04-BASE-${Date.now().toString().slice(-5)}`,
        citizen_id: citizen1.id,
        original_text: 'Garbage heap overflowing near Kranti Chowk Vegetable Market Gate 2 for 3 days.',
        language: 'en',
        category: 'Overflowing garbage bin',
        description: 'Garbage heap overflowing near Kranti Chowk Vegetable Market Gate 2 for 3 days.',
        location: 'Kranti Chowk Vegetable Market Gate 2, Ward 2',
        latitude: 19.8762,
        longitude: 75.3433,
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: swmDept.id,
        sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    createdComplaintIds.push(baseComp.id);

    // 1. Detect identical complaints
    const dupIdentical = await DuplicateService.detectDuplicates({
      department_id: swmDept.id,
      category: 'Overflowing garbage bin',
      location: 'Kranti Chowk Vegetable Market Gate 2, Ward 2',
      description: 'Garbage heap overflowing near Kranti Chowk Vegetable Market Gate 2 for 3 days.',
      latitude: 19.8762,
      longitude: 75.3433,
    });
    assert(
      dupIdentical.matched_complaints.some((m) => m.id === baseComp.id && m.similarity_score >= 0.85),
      `A04-1: Identical complaint detected with very strong score (${dupIdentical.confidence})`
    );

    // 2. Detect semantically similar complaints (Marathi civic synonyms)
    const dupSemantic = await DuplicateService.detectDuplicates({
      department_id: swmDept.id,
      category: 'Overflowing garbage bin',
      location: 'Kranti Chowk Market Gate 2, Ward 2',
      description: 'क्रांती चौक मार्केट गेट २ जवळ कचराकुंडी ओसंडून वाहत आहे, कचरा साचला आहे.',
    });
    assert(
      dupSemantic.matched_complaints.some((m) => m.id === baseComp.id),
      `A04-2: Semantically similar Marathi complaint matched (${dupSemantic.confidence})`
    );

    // 3. Detect complaints in nearby locations (Haversine ~50m apart)
    const dupNearby = await DuplicateService.detectDuplicates({
      department_id: swmDept.id,
      category: 'Overflowing garbage bin',
      location: 'Near Kranti Chowk Market, Ward 2',
      description: 'Overflowing community waste bin at Kranti Chowk market entrance.',
      latitude: 19.8765,
      longitude: 75.3435,
    });
    const nearbyMatch = dupNearby.matched_complaints.find((m) => m.id === baseComp.id);
    assert(
      Boolean(nearbyMatch && nearbyMatch.factor_breakdown.distance_km !== null && nearbyMatch.factor_breakdown.distance_km < 0.2),
      `A04-3: Nearby GPS coordinates calculated (${nearbyMatch?.factor_breakdown?.distance_km} km)`
    );

    // 4. Detect within configured time window vs outside time window
    const futureDateOutsideWindow = new Date(Date.now() + 20 * 24 * 3600 * 1000);
    const dupOutsideWindow = await DuplicateService.detectDuplicates({
      department_id: swmDept.id,
      category: 'Overflowing garbage bin',
      location: 'Kranti Chowk Vegetable Market Gate 2, Ward 2',
      description: 'Garbage heap overflowing near Kranti Chowk Vegetable Market Gate 2.',
      referenceDate: futureDateOutsideWindow,
      timeWindowDays: 14,
    });
    // Base complaint is at "now", cutoff is futureDate - 14d (6 days in future), so baseComp is excluded!
    assert(
      !dupOutsideWindow.matched_complaints.some((m) => m.id === baseComp.id),
      'A04-4: Complaints outside configured 14-day temporal window are excluded'
    );

    // 5. Avoid grouping unrelated complaints (different category in same Ward 2)
    const unrelatedCheck = await DuplicateService.detectDuplicates({
      department_id: eleDept.id,
      category: 'Streetlight not working',
      location: 'Different Street, Ward 2',
      description: 'Three LED streetlamps fused near temple.',
    });
    assert(
      !unrelatedCheck.matched_complaints.some((m) => m.id === baseComp.id),
      'A04-5: Unrelated complaint in same ward is NOT grouped as duplicate'
    );

    // 6 & 7 & 8 & 9 & 10. Create RootIncident, reuse existing, preserve IDs/tokens, prevent silent drops
    const secondComp = await prisma.complaint.create({
      data: {
        complaint_id: `TEST-A04-SEC-${Date.now().toString().slice(-5)}`,
        citizen_id: citizen2.id,
        original_text: 'Market garbage bin overflowing at Kranti Chowk Gate 2.',
        language: 'en',
        category: 'Overflowing garbage bin',
        description: 'Market garbage bin overflowing at Kranti Chowk Gate 2.',
        location: 'Kranti Chowk Vegetable Market Gate 2, Ward 2',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: swmDept.id,
        sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    createdComplaintIds.push(secondComp.id);

    const inc1 = await DuplicateService.linkToRootIncident({
      complaintId: secondComp.id,
      departmentId: swmDept.id,
      category: 'Overflowing garbage bin',
      location: 'Kranti Chowk Vegetable Market Gate 2, Ward 2',
      matchedComplaintIds: [baseComp.id],
      actorId: citizen2.id,
    });
    createdRootIncidentIds.push(inc1.id);
    assert(Boolean(inc1 && inc1.incident_code.startsWith('INC-')), `A04-6: RootIncident created (${inc1.incident_code})`);

    // 7 & 11. Concurrent duplicate linking reuses the exact same RootIncident
    const thirdComp = await prisma.complaint.create({
      data: {
        complaint_id: `TEST-A04-CONC1-${Date.now().toString().slice(-5)}`,
        citizen_id: citizen1.id,
        original_text: 'Same Kranti Chowk garbage bin overflowing.',
        language: 'en',
        category: 'Overflowing garbage bin',
        description: 'Same Kranti Chowk garbage bin overflowing.',
        location: 'Kranti Chowk Vegetable Market Gate 2, Ward 2',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: swmDept.id,
        sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    const fourthComp = await prisma.complaint.create({
      data: {
        complaint_id: `TEST-A04-CONC2-${Date.now().toString().slice(-5)}`,
        citizen_id: citizen2.id,
        original_text: 'Same Kranti Chowk garbage bin overflowing again.',
        language: 'en',
        category: 'Overflowing garbage bin',
        description: 'Same Kranti Chowk garbage bin overflowing again.',
        location: 'Kranti Chowk Vegetable Market Gate 2, Ward 2',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: swmDept.id,
        sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    createdComplaintIds.push(thirdComp.id, fourthComp.id);

    const [concA, concB] = await Promise.all([
      DuplicateService.linkToRootIncident({
        complaintId: thirdComp.id,
        departmentId: swmDept.id,
        category: 'Overflowing garbage bin',
        location: 'Kranti Chowk Vegetable Market Gate 2, Ward 2',
        matchedComplaintIds: [baseComp.id],
      }),
      DuplicateService.linkToRootIncident({
        complaintId: fourthComp.id,
        departmentId: swmDept.id,
        category: 'Overflowing garbage bin',
        location: 'Kranti Chowk Vegetable Market Gate 2, Ward 2',
        matchedComplaintIds: [baseComp.id],
      }),
    ]);

    assert(concA.id === inc1.id && concB.id === inc1.id, 'A04-7 & A04-11: Concurrent linking reused existing RootIncident safely');

    const preserved = await prisma.complaint.findMany({
      where: { id: { in: [baseComp.id, secondComp.id, thirdComp.id, fourthComp.id] } },
    });
    assert(
      preserved.length === 4 && new Set(preserved.map((p) => p.complaint_id)).size === 4,
      'A04-8/9/10: All 4 individual complaint IDs and citizen tokens preserved (no silent drops)'
    );

    // 12. Missing location handled safely
    const missingLocRes = await DuplicateService.detectDuplicates({
      department_id: swmDept.id,
      category: 'Overflowing garbage bin',
      location: 'Ward Area (Exact landmark not specified)',
      description: 'Garbage bin full.',
    });
    assert(
      missingLocRes.confidence < 0.85 && Array.isArray(missingLocRes.matched_complaints),
      `A04-12: Missing location handled safely without false strong clustering (score: ${missingLocRes.confidence})`
    );

    // =========================================================================
    // PART B: AGENT 05 — PREDICTIVE INTELLIGENCE (12 TEST CASES)
    // =========================================================================
    console.log('\n--- PART B: AGENT 05 — PREDICTIVE INTELLIGENCE ---');

    const nowMs = Date.now();
    const hour = 3600 * 1000;

    // 1 & 2. LOW risk (<50%)
    const lowSla = SlaRiskService.analyzeComplaintSla(
      {
        id: 'mock-low',
        complaint_id: 'TEST-LOW',
        category: 'Garbage not collected',
        status: 'ASSIGNED',
        created_at: new Date(nowMs - 4 * hour),
        sla_deadline: new Date(nowMs + 20 * hour),
        assigned_officer_id: 'off-1',
      },
      { nowMs }
    );
    assert(lowSla.percentage_elapsed < 50 && lowSla.risk_level === 'LOW', `A05-1/2: LOW risk at ${lowSla.percentage_elapsed}%`);

    // 3. MEDIUM risk (50-74.9%)
    const medSla = SlaRiskService.analyzeComplaintSla(
      {
        id: 'mock-med',
        complaint_id: 'TEST-MED',
        category: 'Garbage not collected',
        status: 'INSPECTION_PENDING',
        created_at: new Date(nowMs - 14 * hour),
        sla_deadline: new Date(nowMs + 10 * hour),
        assigned_officer_id: 'off-1',
      },
      { nowMs }
    );
    assert(medSla.risk_level === 'MEDIUM', `A05-3: MEDIUM risk at ${medSla.percentage_elapsed}%`);

    // 4. HIGH risk (>=75%)
    const highSla = SlaRiskService.analyzeComplaintSla(
      {
        id: 'mock-high',
        complaint_id: 'TEST-HIGH',
        category: 'Garbage not collected',
        status: 'WORK_ASSIGNED',
        created_at: new Date(nowMs - 20 * hour),
        sla_deadline: new Date(nowMs + 4 * hour),
        assigned_officer_id: 'off-1',
      },
      { nowMs }
    );
    assert(highSla.risk_level === 'HIGH', `A05-4: HIGH risk at ${highSla.percentage_elapsed}%`);

    // 5. BREACHED
    const breachedSla = SlaRiskService.analyzeComplaintSla(
      {
        id: 'mock-breach',
        complaint_id: 'TEST-BREACH',
        category: 'Garbage not collected',
        status: 'ASSIGNED',
        created_at: new Date(nowMs - 30 * hour),
        sla_deadline: new Date(nowMs - 6 * hour),
        assigned_officer_id: 'off-1',
      },
      { nowMs }
    );
    assert(breachedSla.risk_level === 'BREACHED', 'A05-5: BREACHED detected past SLA deadline');

    // 6. Early predictive breach before 75% when historical evidence supports it (e.g., 35% elapsed of 24h SLA, historical avg = 26h)
    const earlyPred = SlaRiskService.analyzeComplaintSla(
      {
        id: 'mock-pred',
        complaint_id: 'TEST-PRED',
        category: 'Water pipeline leakage',
        status: 'ASSIGNED',
        created_at: new Date(nowMs - 8.4 * hour), // 35% of 24h
        sla_deadline: new Date(nowMs + 15.6 * hour),
        assigned_officer_id: 'off-1',
      },
      {
        nowMs,
        historicalStats: {
          key: 'water pipeline leakage',
          sample_count: 25,
          resolved_count: 20,
          avg_resolution_hours: 26.0,
          p75_resolution_hours: 34.0,
          compliance_rate_pct: 62.0,
        },
      }
    );
    assert(
      earlyPred.risk_level === 'LOW' && earlyPred.predicted_breach === true,
      `A05-6: Early predictive breach flagged at ${earlyPred.percentage_elapsed}% elapsed before 75% threshold`
    );

    // 7. Insufficient historical data
    const insuffSla = SlaRiskService.analyzeComplaintSla(
      {
        id: 'mock-insuff',
        complaint_id: 'TEST-INSUFF',
        category: 'Rare Issue',
        status: 'ASSIGNED',
        created_at: new Date(nowMs - 4 * hour),
        sla_deadline: new Date(nowMs + 20 * hour),
        assigned_officer_id: 'off-1',
      },
      { nowMs, historicalStats: null }
    );
    assert(
      insuffSla.historical_evidence_status === 'INSUFFICIENT_DATA' &&
        insuffSla.prediction_note.includes('Insufficient historical data'),
      'A05-7: Insufficient historical data handled honestly without inventing figures'
    );

    // 8. Recurring patterns (differentiates duplicate cluster from separate incidents)
    const patterns = await SlaRiskService.detectRecurringPatterns();
    assert(Array.isArray(patterns), `A05-8: Recurring pattern detection returned ${patterns.length} patterns`);

    // 9 & 10. Generate escalation alerts and prevent duplicate alerts
    const monitor1 = await SlaRiskService.runMonitoringCycle('MANUAL');
    createdRunIds.push(monitor1.run.id);
    const monitor2 = await SlaRiskService.runMonitoringCycle('MANUAL');
    createdRunIds.push(monitor2.run.id);
    assert(monitor1.run.status === 'COMPLETED', `A05-9: Monitoring cycle completed (alerts created: ${monitor1.alerts_created})`);
    assert(monitor2.alerts_created === 0, 'A05-10: Duplicate SLA escalation alerts prevented on repeat run');

    // 11. Department bottlenecks
    const bottlenecks = await SlaRiskService.getDepartmentBottlenecks();
    assert(
      typeof bottlenecks.pending_inspections === 'number' &&
        Array.isArray(bottlenecks.officer_workload) &&
        bottlenecks.historical_sla.total_records === 800,
      'A05-11: Department bottleneck dashboard returns real DB workload & 800-record benchmarks'
    );

    // 12. Missing/invalid SLA configuration handled safely
    const invalidSla = SlaRiskService.analyzeComplaintSla(
      {
        id: 'mock-invalid',
        complaint_id: 'TEST-INV',
        category: 'Test',
        status: 'REGISTERED',
        created_at: new Date(nowMs),
        sla_deadline: new Date('invalid-date'),
      },
      { nowMs }
    );
    assert(
      invalidSla.sla_duration_hours === 48 && invalidSla.risk_level === 'LOW',
      'A05-12: Invalid SLA deadline handled safely with 48h fallback'
    );

    // =========================================================================
    // PART C: AGENT 06 — AUTONOMOUS BACKEND EXECUTION (12 TEST CASES)
    // =========================================================================
    console.log('\n--- PART C: AGENT 06 — AUTONOMOUS BACKEND EXECUTION ---');

    const a06Comp = await prisma.complaint.create({
      data: {
        complaint_id: `TEST-A06-${Date.now().toString().slice(-5)}`,
        citizen_id: citizen1.id,
        original_text: 'Street waste bin overflowing in Ward 1.',
        language: 'en',
        category: 'Overflowing garbage bin',
        description: 'Street waste bin overflowing in Ward 1.',
        location: 'Ward 1 Main Road',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: swmDept.id,
        sla_deadline: new Date(Date.now() + 24 * hour),
      },
    });
    createdComplaintIds.push(a06Comp.id);

    // 1. Valid DB state update
    const stateOk = await AgentToolExecutor.toolUpdateDatabaseState({
      complaintId: a06Comp.id,
      toStatus: 'TRIAGED',
      remarks: 'Test triage',
      actorId: supervisor.id,
      actorRole: 'DEPARTMENT_SUPERVISOR',
    });
    assert(stateOk.success && stateOk.data.status === 'TRIAGED', 'A06-1: Valid DB state transition REGISTERED -> TRIAGED');

    // 2. Reject invalid state transition
    const stateBad = await AgentToolExecutor.toolUpdateDatabaseState({
      complaintId: a06Comp.id,
      toStatus: 'CLOSED',
      actorId: supervisor.id,
      actorRole: 'DEPARTMENT_SUPERVISOR',
    });
    assert(stateBad.success === false, 'A06-2: Invalid transition TRIAGED -> CLOSED rejected');

    // 3. Assign eligible officer
    const assignOk = await AgentToolExecutor.toolAutonomousAssignment({
      complaintId: a06Comp.id,
      actorId: supervisor.id,
      actorRole: 'DEPARTMENT_SUPERVISOR',
    });
    assert(assignOk.success && Boolean(assignOk.data.assigned_officer_id), 'A06-3: Eligible officer assigned autonomously');

    // 4. Handle unavailable officers (ELE dept has 0 seeded officers)
    const eleComp = await prisma.complaint.create({
      data: {
        complaint_id: `TEST-ELE-${Date.now().toString().slice(-5)}`,
        citizen_id: citizen1.id,
        original_text: 'Streetlight fused.',
        language: 'en',
        category: 'Streetlight not working',
        description: 'Streetlight fused.',
        location: 'Ward 6',
        urgency: 'MEDIUM',
        priority: 'MEDIUM',
        status: 'REGISTERED',
        department_id: eleDept.id,
        sla_deadline: new Date(Date.now() + 48 * hour),
      },
    });
    createdComplaintIds.push(eleComp.id);

    const assignNoOfficer = await AgentToolExecutor.toolAutonomousAssignment({
      complaintId: eleComp.id,
      actorId: supervisor.id,
      actorRole: 'DEPARTMENT_SUPERVISOR',
    });
    assert(
      assignNoOfficer.success === false && assignNoOfficer.error.includes('No available municipal officer'),
      'A06-4: Unavailable department officer handled honestly without inventing an officer'
    );

    // 5. Prevent unauthorized assignments (CITIZEN role)
    const assignUnauth = await AgentToolExecutor.toolAutonomousAssignment({
      complaintId: eleComp.id,
      actorId: citizen1.id,
      actorRole: 'CITIZEN',
    });
    assert(assignUnauth.success === false, 'A06-5: Unauthorized CITIZEN assignment blocked');

    // 6. Dispatch mock webhook
    const whKey = `TEST-WH-${Date.now()}`;
    const whOk = await AgentToolExecutor.toolDispatchWebhook({
      complaintId: a06Comp.id,
      eventType: 'TEST_EVENT',
      webhookTarget: 'mock',
      idempotencyKey: whKey,
    });
    assert(whOk.success && whOk.simulated === true, 'A06-6: Mock webhook dispatched and flagged simulated=true');

    // 7. Handle webhook failure
    const whFail = await AgentToolExecutor.toolDispatchWebhook({
      complaintId: a06Comp.id,
      eventType: 'TEST_FAIL',
      webhookTarget: 'n8n',
      simulateFailure: true,
    });
    assert(whFail.success === false, 'A06-7: Webhook failure logged cleanly');

    // 8. Prevent duplicate webhook events
    const whDup = await AgentToolExecutor.toolDispatchWebhook({
      complaintId: a06Comp.id,
      eventType: 'TEST_EVENT',
      webhookTarget: 'mock',
      idempotencyKey: whKey,
    });
    assert(whDup.success && whDup.data.deduplicated === true, 'A06-8: Duplicate webhook prevented via idempotencyKey');

    // 9. Create notification records
    const notifOk = await AgentToolExecutor.toolSendMultichannelNotification({
      complaintId: a06Comp.id,
      channels: ['WHATSAPP', 'EMAIL', 'SMS'],
      eventType: 'OFFICER_ASSIGNMENT',
      language: 'hi',
    });
    assert(notifOk.success && Object.keys(notifOk.data).length === 3, 'A06-9: Multichannel notifications persisted in DB');

    // 10. Handle notification failure
    const notifFail = await AgentToolExecutor.toolSendMultichannelNotification({
      complaintId: a06Comp.id,
      channels: ['SMS'],
      eventType: 'SLA_RISK_ALERT',
      simulateFailure: true,
    });
    assert(notifFail.success === false, 'A06-10: Notification failure handled and recorded');

    // 11 & 12. Enforce Human Review & Approval Restrictions
    const sensitiveComp = await prisma.complaint.create({
      data: {
        complaint_id: `TEST-SENS-${Date.now().toString().slice(-5)}`,
        citizen_id: citizen1.id,
        original_text: 'Officer demanded bribe for water connection.',
        language: 'en',
        category: 'Bribery / Corruption',
        description: 'Bribe complaint.',
        location: 'Ward 3',
        urgency: 'HIGH',
        priority: 'CRITICAL',
        sensitive_flag: true,
        identity_protection_flag: true,
        status: 'HUMAN_REVIEW_REQUIRED',
        department_id: swmDept.id,
        sla_deadline: new Date(Date.now() + 24 * hour),
      },
    });
    createdComplaintIds.push(sensitiveComp.id);

    const bypassHumanReview = await AgentToolExecutor.toolAutonomousAssignment({
      complaintId: sensitiveComp.id,
      actorRole: 'AGENTIC_CONTROLLER',
    });
    assert(bypassHumanReview.success === false, 'A06-11: Autonomous controller blocked from bypassing HUMAN_REVIEW_REQUIRED');

    const closeSensitiveBySupervisor = await AgentToolExecutor.toolUpdateDatabaseState({
      complaintId: sensitiveComp.id,
      toStatus: 'CLOSED',
      actorId: supervisor.id,
      actorRole: 'DEPARTMENT_SUPERVISOR',
    });
    assert(closeSensitiveBySupervisor.success === false, 'A06-12: Sensitive case cannot be closed by non-senior supervisor');

    // =========================================================================
    // PART D: END-TO-END INTEGRATION SCENARIO (3 CITIZENS, 15 STEPS)
    // =========================================================================
    console.log('\n--- PART D: FULL UNIFIED INTEGRATION SCENARIO (3 CITIZENS SAME GARBAGE ISSUE) ---');

    const locText = 'Station Road Bus Stop, Near Ganesh Mandir, Ward 4';
    const regResults = [];
    for (let i = 1; i <= 3; i++) {
      const cit = i === 2 ? citizen2 : citizen1;
      const r = await CaseOrchestrator.confirmAndRegister(
        {
          citizenId: cit.id,
          confirmedCategory: 'Overflowing garbage bin',
          confirmedSubcategory: 'Open dumping / litter',
          confirmedDescription: `Garbage accumulation overflowing near Station Road Bus Stop Ganesh Mandir (Report ${i}).`,
          confirmedLocation: locText,
          confirmedUrgency: 'HIGH',
          confirmedDepartmentId: swmDept.id,
          originalText: `Station Road Bus Stop Ganesh Mandir garbage pile report #${i}.`,
          language: i === 1 ? 'mr' : i === 2 ? 'hi' : 'en',
        },
        { actorId: cit.id, actorRole: 'CITIZEN' }
      );
      if (r.complaint?.id) createdComplaintIds.push(r.complaint.id);
      if (r.rootIncident?.id && r.rootIncident?.incident_code !== 'INC-1001') {
        createdRootIncidentIds.push(r.rootIncident.id);
      }
      regResults.push(r);
    }

    const [r1, r2, r3] = regResults;
    assert(r1.success && r2.success && r3.success, 'E2E-1: All 3 citizen complaints registered independently');
    assert(
      new Set([r1.complaint.complaint_id, r2.complaint.complaint_id, r3.complaint.complaint_id]).size === 3,
      `E2E-2/4: All 3 unique tokens preserved (${r1.complaint.complaint_id}, ${r2.complaint.complaint_id}, ${r3.complaint.complaint_id})`
    );
    assert(
      r2.duplicateAnalysis.has_duplicates && r3.duplicateAnalysis.has_duplicates,
      'E2E-3a: Duplicate detection identified relationship on 2nd and 3rd complaints'
    );
    assert(
      Boolean(
        r2.rootIncident?.incident_code &&
          r2.rootIncident.incident_code !== 'INC-1001' &&
          r3.rootIncident?.incident_code &&
          r2.rootIncident.id === r3.rootIncident.id
      ),
      `E2E-3b: New Common RootIncident created and reused (${r2.rootIncident?.incident_code})`
    );
    assert(
      r1.complaint.department_id === swmDept.id && Boolean(r1.complaint.assigned_officer_id),
      'E2E-5/6: SWM department identified and eligible officer assigned autonomously'
    );
    assert(
      r1.agent06Execution?.webhook?.success && r1.agent06Execution?.notification?.success,
      'E2E-7/8/9: DB updated, mock webhook dispatched, and citizen notifications created'
    );

    // Check notifications exist for all 3
    const notifCounts = await Promise.all(
      regResults.map((r) => prisma.notification.count({ where: { complaint_id: r.complaint.id } }))
    );
    assert(notifCounts.every((c) => c >= 2), `E2E-9b: All 3 complaints received individual notifications (${notifCounts.join(', ')})`);

    // Boot server briefly to verify HTTP APIs (Duplicate API, SLA Monitor API, Agentic Tools API, Human Approval/Resolution/Closure)
    console.log('\n--- PART E: LIVE HTTP API & WORKFLOW VERIFICATION ---');
    const seniorPass = crypto.randomBytes(16).toString('hex');
    const fieldPass = crypto.randomBytes(16).toString('hex');
    serverChild = spawn(
      process.execPath,
      [path.join(__dirname, 'node_modules/next/dist/bin/next'), 'dev', '-p', '3099'],
      {
        env: {
          ...process.env,
          DATABASE_URL: isolatedDb.dbUrl,
          PORT: '3099',
          DEMO_MODE: 'false',
          JUDGE_SENIOR_EMAIL: 'senior@jansahayak.gov.in',
          JUDGE_SENIOR_PASSWORD: seniorPass,
          JUDGE_FIELD_EMAIL: 'field.swm@jansahayak.gov.in',
          JUDGE_FIELD_PASSWORD: fieldPass,
        },
        stdio: 'pipe',
      }
    );

    let ready = false;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 1200));
      try {
        const ping = await httpRequest('http://127.0.0.1:3099/api/departments');
        if (ping.statusCode === 200) {
          ready = true;
          break;
        }
      } catch {}
    }
    assert(ready, 'HTTP-0: Next.js dev server ready on port 3099');

    if (ready) {
      // Login as Senior Officer via configured credentials to get signed session cookie
      const loginRes = await httpRequest(
        'http://127.0.0.1:3099/api/auth/login',
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { email: 'senior@jansahayak.gov.in', password: seniorPass }
      );
      const cookies = (loginRes.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
      assert(loginRes.statusCode === 200 && cookies.includes('jansahayak_session='), 'HTTP-1: Signed HttpOnly session issued for SENIOR_OFFICER');

      // Inspect, Approve/Resolve, Close one of the 3 clustered complaints via real HTTP APIs
      const cId = r1.complaint.id;
      const inspectRes = await httpRequest(
        `http://127.0.0.1:3099/api/complaints/${cId}/inspect`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookies } },
        {
          findings: 'Verified waste pile on Station Road.',
          estimated_cost: 5000,
          recommended_action: 'Clear bin with compactor crew.',
        }
      );
      // Note: SENIOR_OFFICER does not have COMPLAINT_INSPECT, so check role permission enforcement (403)!
      assert(inspectRes.statusCode === 403, 'HTTP-2: Server enforces COMPLAINT_INSPECT role boundary (SENIOR_OFFICER blocked from field inspection)');

      // Login as FIELD_OFFICER to submit inspection & resolution
      const fieldLogin = await httpRequest(
        'http://127.0.0.1:3099/api/auth/login',
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { email: 'field.swm@jansahayak.gov.in', password: fieldPass }
      );
      const fieldCookies = (fieldLogin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

      const fieldInspect = await httpRequest(
        `http://127.0.0.1:3099/api/complaints/${cId}/inspect`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: fieldCookies } },
        {
          findings: 'Verified overflowing bin at Station Road Bus Stop.',
          estimated_cost: 6500,
          recommended_action: 'Deploy compactor and clean site.',
        }
      );
      assert(fieldInspect.statusCode === 200 && fieldInspect.json?.status === 'ACTION_PLANNED', 'HTTP-3: Field officer inspection succeeded');

      const fieldResolve = await httpRequest(
        `http://127.0.0.1:3099/api/complaints/${cId}/resolve`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: fieldCookies } },
        {
          actions_taken: 'Cleared accumulated waste and sanitized area.',
          materials_used: 'Lime powder & compactor vehicle',
          is_verified: true,
        }
      );
      assert(fieldResolve.statusCode === 200 && fieldResolve.json?.status === 'CITIZEN_NOTIFIED', 'HTTP-4: Resolution report & verification succeeded');

      const seniorClose = await httpRequest(
        `http://127.0.0.1:3099/api/complaints/${cId}/close`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookies } },
        { closure_remarks: 'Verified and closed after citizen notification.' }
      );
      assert(seniorClose.statusCode === 200 && seniorClose.json?.complaint?.status === 'CLOSED', 'HTTP-5: Authorized closure reached CLOSED');

      // Check Duplicate, SLA Risks & Agentic Tools GET endpoints (unauthenticated denied 401; authenticated staff returns 200)
      const [unauthDup, dupGet, slaGet, toolsGet] = await Promise.all([
        httpRequest('http://127.0.0.1:3099/api/duplicates'),
        httpRequest('http://127.0.0.1:3099/api/duplicates', { headers: { Cookie: cookies } }),
        httpRequest('http://127.0.0.1:3099/api/sla-risks', { headers: { Cookie: cookies } }),
        httpRequest('http://127.0.0.1:3099/api/agent/tools/logs', { headers: { Cookie: cookies } }),
      ]);
      assert(unauthDup.statusCode === 401 && dupGet.statusCode === 200 && dupGet.json?.summary?.total_root_incidents >= 1, 'HTTP-6: /api/duplicates blocks unauth (401) and returns real root incidents for staff');
      assert(slaGet.statusCode === 200 && slaGet.json?.historical_sla?.total_records === 800, 'HTTP-7: /api/sla-risks returns bottlenecks & 800-record history');
      assert(toolsGet.statusCode === 200 && toolsGet.json?.logs?.length >= 1, 'HTTP-8: /api/agent/tools/logs returns persistent SQLite logs');
    }

    console.log('\n======================================================');
    console.log(`AGENT 04, 05, 06 & INTEGRATION TESTS: ${passed} Passed, ${failed} Failed`);
    console.log('======================================================\n');

    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('❌ Test suite fatal error:', err);
    process.exitCode = 1;
  } finally {
    if (serverChild) {
      serverChild.kill('SIGTERM');
    }
    // Clean up temporary test DB rows so seeded DB stays clean
    try {
      if (createdComplaintIds.length > 0) {
        await prisma.agentToolExecutionLog.deleteMany({
          where: { complaint_id: { in: createdComplaintIds } },
        });
        await prisma.notification.deleteMany({
          where: { complaint_id: { in: createdComplaintIds } },
        });
        await prisma.complaint.deleteMany({
          where: { id: { in: createdComplaintIds } },
        });
      }
      if (createdRootIncidentIds.length > 0) {
        await prisma.rootIncident.deleteMany({
          where: { id: { in: createdRootIncidentIds } },
        });
      }
      if (createdRunIds.length > 0) {
        await prisma.monitoringRun.deleteMany({
          where: { id: { in: createdRunIds } },
        });
      }
    } catch (cleanErr) {
      console.warn('Cleanup warning:', cleanErr.message);
    }
    if (tempCompileDir && fs.existsSync(tempCompileDir)) {
      fs.rmSync(tempCompileDir, { recursive: true, force: true });
    }
    await prisma.$disconnect();
    isolatedDb.cleanup();
  }
}

run();
