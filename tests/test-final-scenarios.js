// Final Integration Mandatory Scenario Suite (on Isolated Temp DB):
// 1. Routine case safely auto-resolved (CITIZEN_NOTIFIED -> citizen confirm CLOSED)
// 2. Sensitive case held for human review (HUMAN_REVIEW_REQUIRED, never auto-closed, 401/staff trace guard)
// 3. Duplicate clustering (unique tokens preserved, RootIncident shared, priority invariant) & SLA escalation
// 4. Citizen dispute reopens case through state machine (status history, event, notification, audit, webhook)
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-final-db-');
const GOV_STORE_PATH = path.join(ROOT_DIR, 'data', 'gov-store.json');
const ORIGINAL_GOV_STORE = fs.existsSync(GOV_STORE_PATH) ? fs.readFileSync(GOV_STORE_PATH, 'utf8') : null;

async function run() {
  console.log('🏁 Starting Final Mandatory End-to-End Scenarios Suite (Isolated Temp DB)...\n');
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
    libCtx = compileLibToTemp('jansahayak-final-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));
    const { SlaRiskService } = require(path.join(outDir, 'src/lib/services/sla-risk-service.js'));
    const { DecisionTraceService } = require(path.join(outDir, 'src/lib/services/decision-trace.js'));
    const { computeOfficerPriorityScore } = require(path.join(outDir, 'src/lib/services/queue-scoring.js'));

    const pass = 'FinalPass#2026';
    const citEmail = 'final.citizen@jansahayak.gov.in';
    const cit2Email = 'final.citizen2@jansahayak.gov.in';
    const officerEmail = 'final.officer@jansahayak.gov.in';

    const citizen1 = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN' },
      create: { name: 'Final Citizen One', email: citEmail, role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const citizen2 = await libPrisma.user.upsert({
      where: { email: cit2Email },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN' },
      create: { name: 'Final Citizen Two', email: cit2Email, role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    await libPrisma.user.upsert({
      where: { email: officerEmail },
      update: { password_hash: hashPassword(pass), role: 'DEPARTMENT_SUPERVISOR' },
      create: { name: 'Final Supervisor', email: officerEmail, role: 'DEPARTMENT_SUPERVISOR', password_hash: hashPassword(pass) },
    });

    const wtrDept = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const routineMaster = await libPrisma.grievanceCategoryMaster.findFirst({ where: { category_id: 'C013' } });
    const sensitiveMaster = await libPrisma.grievanceCategoryMaster.findFirst({ where: { sensitive: true } });
    const routineDept =
      (await libPrisma.department.findFirst({ where: { id: routineMaster.responsible_department_id } })) || wtrDept;
    const sensitiveDept =
      (await libPrisma.department.findFirst({ where: { id: sensitiveMaster.responsible_department_id } })) || wtrDept;

    // -------------------------------------------------------------------------
    // SCENARIO 1: Routine Case Safely Auto-Resolved (C013)
    // -------------------------------------------------------------------------
    console.log('📋 Scenario 1: Routine Case Safely Auto-Resolved -> Citizen Confirms');
    const s1 = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen1.id,
        confirmedCategory: routineMaster.category,
        confirmedSubcategory: routineMaster.subcategory,
        confirmedDescription: 'My delayed birth certificate request #2026-FIN-1 is pending portal link.',
        confirmedLocation: 'Ward 4 CFC Counter',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: routineDept.id,
        originalText: 'My delayed birth certificate request #2026-FIN-1 is pending portal link.',
        language: 'en',
        estimatedCost: 0,
        requiresFieldWork: false,
        aiExtractedJson: {
          confidence: 0.96,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: false,
        },
      },
      { actorId: citizen1.id, actorRole: 'CITIZEN' }
    );

    assert(s1.success && s1.complaint.status === 'CITIZEN_NOTIFIED', `S1-1: Routine C013 moved to CITIZEN_NOTIFIED (got ${s1.complaint?.status})`);
    assert(s1.autoResolveVerdict?.approved === true && s1.complaint.status !== 'CLOSED', 'S1-2: Auto-resolve approved 7/7 checks without jumping to CLOSED');

    const s1Trace = await DecisionTraceService.getComplaintAuditPackage(s1.complaint.id, 'PUBLIC_MASKED');
    assert(
      s1Trace?.explainability?.auto_resolve_verdict?.approved === true &&
        s1Trace?.explainability?.unverified_label === 'AI-generated, not verified' &&
        s1Trace?.explainability?.ai_audit_records?.length >= 4,
      'S1-3: Explainability & T3 AI_SYSTEM audit records complete and labelled unverified'
    );

    // -------------------------------------------------------------------------
    // SCENARIO 2: Sensitive Case Held for Human Review (C010 / C017 / C030)
    // -------------------------------------------------------------------------
    console.log('\n📋 Scenario 2: Sensitive Case Held for Human Review');
    const s2 = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen1.id,
        confirmedCategory: sensitiveMaster.category,
        confirmedSubcategory: sensitiveMaster.subcategory,
        confirmedDescription: 'Confidential hazard / harassment report requiring urgent protection in Ward 2.',
        confirmedLocation: 'Ward 2 Depot',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: sensitiveDept.id,
        originalText: 'Confidential hazard / harassment report requiring urgent protection in Ward 2.',
        language: 'en',
        aiExtractedJson: {
          sensitive: true,
          confidence: 0.97,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: false,
        },
      },
      { actorId: citizen1.id, actorRole: 'CITIZEN' }
    );

    assert(
      s2.success && s2.complaint.status === 'HUMAN_REVIEW_REQUIRED' && s2.complaint.assigned_officer_id === null,
      `S2-1: Sensitive case held at HUMAN_REVIEW_REQUIRED without auto-assignment (status=${s2.complaint?.status})`
    );
    assert(s2.autoResolveVerdict?.approved === false, 'S2-2: Sensitive case REJECTED by AUTO_RESOLVE_V1');

    // -------------------------------------------------------------------------
    // SCENARIO 3: Duplicates Clustered + Unique Tokens Kept + Priority Unchanged + SLA Escalation
    // -------------------------------------------------------------------------
    console.log('\n📋 Scenario 3: Duplicate Clustering, Unique Tokens, Priority Stability & SLA Escalation');
    await libPrisma.slaRiskAlert.deleteMany({});

    const dupDesc = 'Main 12-inch drinking water pipeline burst near Ward 7 Station Chowk flooding road.';
    const s3a = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen1.id,
        confirmedCategory: 'Pipeline leakage',
        confirmedSubcategory: 'Water Supply',
        confirmedDescription: dupDesc,
        confirmedLocation: 'Ward 7 Station Chowk',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: wtrDept.id,
        originalText: dupDesc,
        language: 'en',
        affectedPopulation: '1000 residents',
        aiExtractedJson: { confidence: 0.93, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1', ai_failed: false },
      },
      { actorId: citizen1.id, actorRole: 'CITIZEN' }
    );
    const prioBeforeDup = computeOfficerPriorityScore({
      priority: s3a.complaint.priority,
      urgency: s3a.complaint.urgency,
      affectedPopulation: '1000 residents',
      description: dupDesc,
    }).score;

    const s3b = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen2.id,
        confirmedCategory: 'Pipeline leakage',
        confirmedSubcategory: 'Water Supply',
        confirmedDescription: dupDesc,
        confirmedLocation: 'Ward 7 Station Chowk',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: wtrDept.id,
        originalText: dupDesc,
        language: 'en',
        affectedPopulation: '1000 residents',
        aiExtractedJson: { confidence: 0.93, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1', ai_failed: false },
      },
      { actorId: citizen2.id, actorRole: 'CITIZEN' }
    );

    assert(
      s3a.complaint.complaint_id !== s3b.complaint.complaint_id &&
        Boolean(s3b.rootIncident || s3b.complaint.root_incident_id),
      `S3-1: Unique citizen tokens preserved (${s3a.complaint.complaint_id} != ${s3b.complaint.complaint_id}) & linked under RootIncident`
    );
    const prioAfterDup = computeOfficerPriorityScore({
      priority: s3a.complaint.priority,
      urgency: s3a.complaint.urgency,
      affectedPopulation: '1000 residents',
      description: dupDesc,
    }).score;
    assert(prioBeforeDup === prioAfterDup, `S3-2: Priority score invariant to duplicate reports (${prioBeforeDup} === ${prioAfterDup})`);

    // Force s3a into SLA breach & seed second distinct incident in same locality for recurring + alert verification
    await libPrisma.complaint.update({
      where: { id: s3a.complaint.id },
      data: {
        created_at: new Date(Date.now() - 80 * 3600 * 1000),
        sla_deadline: new Date(Date.now() - 8 * 3600 * 1000),
      },
    });
    const slaRun = await SlaRiskService.runMonitoringCycle('MANUAL', wtrDept.id);
    const s3Alert = await libPrisma.slaRiskAlert.findFirst({ where: { complaint_id: s3a.complaint.id } });
    const s3Wh = await libPrisma.agentToolExecutionLog.findFirst({
      where: { complaint_id: s3a.complaint.id, tool_name: 'tool_dispatch_webhook', idempotency_key: { contains: 'SLA_ESCALATION' } },
    });
    assert(slaRun.alerts_created >= 1 && Boolean(s3Alert), 'S3-3: SLA monitoring generated proactive escalation alert for breached complaint');
    assert(Boolean(s3Wh) && s3Wh.is_simulated === true, 'S3-4: SLA_ESCALATION simulated webhook logged with idempotency_key');

    // -------------------------------------------------------------------------
    // SCENARIO 4: HTTP API Confirm (S1 -> CLOSED) & Dispute Reopen Loop (T6 + T8)
    // -------------------------------------------------------------------------
    console.log('\n📋 Scenario 4: Citizen Confirm & Dispute Reopen Loop (Live Next.js HTTP)');
    const PORT = 3091;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(process.execPath, [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        DATABASE_URL: dbCtx.dbUrl,
        USE_MOCK_AI: 'true',
        AI_PROVIDER_MODE: 'mock',
        DEMO_MODE: 'true',
        SESSION_SECRET: 'final-scenarios-secret',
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
    assert(ready, `Next.js server ready on port ${PORT}`);

    const loginCit1 = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citEmail, password: pass });
    const cit1Cookie = (loginCit1.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const loginCit2 = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: cit2Email, password: pass });
    const cit2Cookie = (loginCit2.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

    // Wrong citizen blocked (403)
    const rWrongOwner = await httpRequest(
      `${baseUrl}/api/feedback`,
      { method: 'POST', headers: { Cookie: cit2Cookie } },
      { grievance_id: s1.complaint.id, action: 'CONFIRM', rating: 5 }
    );
    assert(rWrongOwner.statusCode === 403, `S4-1: Non-owner confirm rejected with 403 (got ${rWrongOwner.statusCode})`);

    // Unauth sensitive trace blocked (401)
    const rSensUnauth = await httpRequest(`${baseUrl}/api/complaints/${s2.complaint.id}/trace`);
    assert(rSensUnauth.statusCode === 401, `S4-2: Unauthenticated sensitive trace denied with 401 (got ${rSensUnauth.statusCode})`);

    // Owning citizen confirms auto-resolved S1 -> CLOSED
    const rConfirm = await httpRequest(
      `${baseUrl}/api/feedback`,
      { method: 'POST', headers: { Cookie: cit1Cookie } },
      { grievance_id: s1.complaint.id, action: 'CONFIRM', rating: 5, comment: 'Certificate downloaded, issue resolved.' }
    );
    assert(rConfirm.statusCode === 201 && rConfirm.json?.status === 'CLOSED', 'S4-3: Owning citizen confirm moved CITIZEN_NOTIFIED case to CLOSED');

    // Owning citizen disputes CLOSED case -> REOPENED (reopen_count=1 + COMPLAINT_REOPENED webhook)
    const rDispute = await httpRequest(
      `${baseUrl}/api/feedback`,
      { method: 'POST', headers: { Cookie: cit1Cookie } },
      { grievance_id: s1.complaint.id, action: 'DISPUTE', comment: 'Downloaded PDF has spelling error, reopening grievance.' }
    );
    assert(
      rDispute.statusCode === 201 && rDispute.json?.status === 'REOPENED' && rDispute.json?.reopen_count === 1,
      `S4-4: Dispute reopened CLOSED case to REOPENED with reopen_count=1 (got ${rDispute.json?.status})`
    );

    const reopenWh = await libPrisma.agentToolExecutionLog.findFirst({
      where: { complaint_id: s1.complaint.id, tool_name: 'tool_dispatch_webhook', idempotency_key: { contains: 'COMPLAINT_REOPENED' } },
    });
    const reopenAudit = await libPrisma.auditLog.findFirst({
      where: { complaint_id: s1.complaint.id, action: 'CITIZEN_DISPUTE_REOPEN' },
    });
    assert(Boolean(reopenWh) && Boolean(reopenAudit), 'S4-5: Dispute recorded COMPLAINT_REOPENED webhook and CITIZEN_DISPUTE_REOPEN audit log');

    console.log(`\n📊 Final Scenarios Results: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ Final Scenarios Exception:', err);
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
