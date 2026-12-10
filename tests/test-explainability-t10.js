// T10 Verification Suite: Explainability Panel & Trace API (Approved, Rejected & PII Masking)
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t10-db-');

async function run() {
  console.log('🔄 Starting T10 Explainability Verification Suite (Isolated Temp DB)...\n');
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
    libCtx = compileLibToTemp('jansahayak-t10-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));
    const { DecisionTraceService } = require(path.join(outDir, 'src/lib/services/decision-trace.js'));

    const pass = 'T10Pass#2026';
    const citEmail = 't10.citizen@jansahayak.gov.in';
    const officerEmail = 't10.officer@jansahayak.gov.in';

    const citizen = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN', phone: '9822011223' },
      create: { name: 'Ramesh Deshmukh', email: citEmail, phone: '9822011223', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    await libPrisma.user.upsert({
      where: { email: officerEmail },
      update: { password_hash: hashPassword(pass), role: 'DEPARTMENT_SUPERVISOR' },
      create: { name: 'T10 Supervisor', email: officerEmail, role: 'DEPARTMENT_SUPERVISOR', password_hash: hashPassword(pass) },
    });

    const routineMaster = await libPrisma.grievanceCategoryMaster.findFirst({ where: { category_id: 'C013' } });
    const sensitiveMaster = await libPrisma.grievanceCategoryMaster.findFirst({ where: { sensitive: true } });
    const dept = await libPrisma.department.findFirst();
    const routineDept =
      (await libPrisma.department.findFirst({ where: { id: routineMaster.responsible_department_id } })) || dept;
    const sensitiveDept =
      (await libPrisma.department.findFirst({ where: { id: sensitiveMaster.responsible_department_id } })) || dept;

    // Case A: Approved Auto-Resolve case (with PII inside description to test PUBLIC_MASKED redaction)
    const approvedCase = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: routineMaster.category,
        confirmedSubcategory: routineMaster.subcategory,
        confirmedDescription: 'Birth certificate application delayed. Contact 9822011223 or t10.citizen@jansahayak.gov.in.',
        confirmedLocation: 'Ward 4 Civic E-Center',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: routineDept.id,
        originalText: 'Birth certificate delay, call 9822011223 or email t10.citizen@jansahayak.gov.in.',
        language: 'en',
        estimatedCost: 0,
        requiresFieldWork: false,
        aiExtractedJson: {
          confidence: 0.96,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: false,
          suggested_department_code: routineDept.code,
        },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );

    // Case B: Rejected Sensitive case
    const rejectedCase = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: sensitiveMaster.category,
        confirmedSubcategory: sensitiveMaster.subcategory,
        confirmedDescription: 'Sensitive safety harassment complaint at Ward 7 night depot.',
        confirmedLocation: 'Ward 7',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: sensitiveDept.id,
        originalText: 'Sensitive safety harassment complaint at Ward 7 night depot.',
        language: 'en',
        aiExtractedJson: {
          sensitive: true,
          confidence: 0.91,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: false,
          suggested_department_code: sensitiveDept.code,
        },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );

    assert(approvedCase.success && rejectedCase.success, 'Approved and rejected explainability test cases registered');

    // Service-level explainability assertions
    const approvedOfficerPkg = await DecisionTraceService.getComplaintAuditPackage(approvedCase.complaint.id, 'OFFICER');
    const approvedPublicPkg = await DecisionTraceService.getComplaintAuditPackage(approvedCase.complaint.id, 'PUBLIC_MASKED');
    const rejectedOfficerPkg = await DecisionTraceService.getComplaintAuditPackage(rejectedCase.complaint.id, 'OFFICER');

    const exApp = approvedOfficerPkg.explainability;
    assert(Boolean(exApp), 'Approved trace contains explainability block');
    assert(typeof exApp.confidence === 'number' && typeof exApp.confidence_threshold === 'number', `Confidence & threshold populated (${exApp.confidence} vs ${exApp.confidence_threshold})`);
    assert(Boolean(exApp.policy_rule_id) && exApp.policy_reasons.length >= 1, `Policy rule ID (${exApp.policy_rule_id}) & reasons populated`);
    assert(exApp.flags.auto_resolve_approved === true && exApp.flags.sensitive === false, 'Approved flags show auto_resolve_approved=true, sensitive=false');
    assert(exApp.provider_mode === 'MOCK_EXPLICIT' && exApp.model_used === 'mock-deterministic-v1', 'Provider mode & model_used preserved');
    assert(exApp.retrieved_cases.length >= 1 && typeof exApp.retrieved_cases[0].similarity_score === 'number', `Retrieved precedent cases include scores (${exApp.retrieved_cases[0] && exApp.retrieved_cases[0].case_id})`);
    assert(exApp.auto_resolve_verdict && exApp.auto_resolve_verdict.approved === true && exApp.auto_resolve_verdict.conditions.length === 7, 'Auto-resolve verdict (AUTO_RESOLVE_V1) with 7 conditions included');
    assert(exApp.ai_audit_records.length >= 3, `T3 AI_SYSTEM audit records reused (${exApp.ai_audit_records.length} records)`);
    assert(exApp.unverified_label === 'AI-generated, not verified', 'Unverified label attached on explainability');

    const exRej = rejectedOfficerPkg.explainability;
    assert(Boolean(exRej) && exRej.flags.sensitive === true && exRej.flags.auto_resolve_approved === false, 'Rejected case flags show sensitive=true, auto_resolve_approved=false');
    assert(exRej.auto_resolve_verdict && exRej.auto_resolve_verdict.approved === false && exRej.auto_resolve_verdict.conditions.some((c) => !c.passed), 'Rejected case verdict records blocked conditions');

    // Public Masking check
    assert(!approvedPublicPkg.original_complaint.includes('9822011223') && !approvedPublicPkg.original_complaint.includes('t10.citizen@jansahayak.gov.in'), 'PUBLIC_MASKED redacts phone & email from original_complaint');
    assert(approvedPublicPkg.citizen_profile.name !== 'Ramesh Deshmukh' && !approvedPublicPkg.citizen_profile.phone.includes('9822011223'), 'PUBLIC_MASKED masks citizen profile PII');

    // HTTP API Trace Verification
    const PORT = 3094;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(process.execPath, [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        DATABASE_URL: dbCtx.dbUrl,
        USE_MOCK_AI: 'true',
        AI_PROVIDER_MODE: 'mock',
        DEMO_MODE: 'true',
        SESSION_SECRET: 't10-test-secret',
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

    // Unauthenticated call to routine case attempting ?view=ADMIN must be clamped to PUBLIC_MASKED
    const unauthTrace = await httpRequest(`${baseUrl}/api/complaints/${approvedCase.complaint.id}/trace?view=ADMIN`);
    assert(unauthTrace.statusCode === 200 && unauthTrace.json?.audit?.view_mode === 'PUBLIC_MASKED', 'Unauthenticated ?view=ADMIN trace clamped to PUBLIC_MASKED');
    assert(!unauthTrace.json?.audit?.original_complaint?.includes('9822011223'), 'HTTP PUBLIC_MASKED trace hides phone PII');

    // Unauthenticated call to sensitive case must be denied (401)
    const unauthSens = await httpRequest(`${baseUrl}/api/complaints/${rejectedCase.complaint.id}/trace`);
    assert(unauthSens.statusCode === 401, `Unauthenticated sensitive trace rejected with 401 (got ${unauthSens.statusCode})`);

    // Authorized officer call returns full explainability + verdict
    const offTrace = await httpRequest(`${baseUrl}/api/complaints/${rejectedCase.complaint.id}/trace?view=OFFICER`, {
      headers: { Cookie: offCookie },
    });
    assert(
      offTrace.statusCode === 200 &&
        offTrace.json?.audit?.view_mode === 'OFFICER' &&
        offTrace.json?.audit?.explainability?.auto_resolve_verdict?.approved === false,
      'Authorized staff officer trace returns OFFICER explainability with REJECTED auto-resolve verdict'
    );

    console.log(`\n📊 T10 Results: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ T10 Suite Exception:', err);
    process.exitCode = 1;
  } finally {
    if (serverChild) {
      try {
        serverChild.kill();
      } catch {}
    }
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }
}

run();
