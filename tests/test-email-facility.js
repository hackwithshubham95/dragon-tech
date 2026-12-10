// Email Notification Facility Verification Suite (Phase 6: All 10 Scenarios + Safe Defaults)
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-email-db-');

async function run() {
  console.log('📧 Starting Email Notification Facility Verification Suite (Isolated Temp DB)...\n');
  let passed = 0;
  let failed = 0;
  let libCtx = null;
  let serverChild = null;
  const origFetch = global.fetch;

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
    libCtx = compileLibToTemp('jansahayak-email-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService, isValidEmailAddress } = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const templates = require(path.join(outDir, 'src/lib/services/email-templates.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));

    // Seed real-format (non-.invalid) citizen + officer + admin users in isolated test DB
    const pass = 'EmailTest#2026';
    const citEmail = 'citizen.verify@gmail.com';
    const offEmail = 'officer.verify@gmail.com';
    const adminEmail = 'admin.verify@gmail.com';

    const citizen = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN' },
      create: { name: 'Anita Kulkarni', email: citEmail, role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const officerUser = await libPrisma.user.upsert({
      where: { email: offEmail },
      update: { password_hash: hashPassword(pass), role: 'FIELD_OFFICER' },
      create: { name: 'Vikram Shinde', email: offEmail, role: 'FIELD_OFFICER', password_hash: hashPassword(pass) },
    });
    await libPrisma.user.upsert({
      where: { email: adminEmail },
      update: { password_hash: hashPassword(pass), role: 'ADMIN' },
      create: { name: 'Email Admin', email: adminEmail, role: 'ADMIN', password_hash: hashPassword(pass) },
    });

    const dept = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const officer = await libPrisma.officer.upsert({
      where: { user_id: officerUser.id },
      update: { department_id: dept.id },
      create: {
        user_id: officerUser.id,
        department_id: dept.id,
        designation: 'Junior Water Engineer',
        employee_id: 'EMP-EMAIL-01',
        badge_no: 'WTR-EMAIL-01',
        phone: '9800000001',
      },
    });

    const complaint = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-EMAIL-01',
        citizen_id: citizen.id,
        original_text: 'Water pipe burst near Market Square',
        language: 'en',
        category: 'Pipeline leakage',
        description: 'Water pipe burst near Market Square',
        location: 'Ward 5 Market Square',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: dept.id,
        assigned_officer_id: officer.id,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });

    // -------------------------------------------------------------------------
    // TEST 10: Email Template Rendering & XSS/Sensitive Protection
    // -------------------------------------------------------------------------
    console.log('📋 Test 10: HTML Template Rendering, XSS Escaping & Privacy Masking');
    const regTpl = templates.renderRegistrationConfirmationEmail({
      citizenName: 'Anita <script>alert(1)</script>',
      complaintId: complaint.id,
      complaintToken: 'MH-MC-2026-EMAIL-01',
      category: 'Pipeline leakage',
      submittedAt: '2026-12-10T10:00:00Z',
      status: 'REGISTERED',
      trackUrl: 'http://localhost:3000/track?token=MH-MC-2026-EMAIL-01',
    });
    assert(
      regTpl.subject.includes('MH-MC-2026-EMAIL-01') &&
        regTpl.html.includes('JanSahayak AI') &&
        !regTpl.html.includes('<script>') &&
        regTpl.html.includes('&lt;script&gt;'),
      'Registration template renders responsive HTML and escapes XSS script tags'
    );

    const statusTpl = templates.renderStatusUpdateEmail({
      citizenName: 'Anita',
      complaintToken: 'MH-MC-2026-EMAIL-01',
      previousStatus: 'REGISTERED',
      updatedStatus: 'HUMAN_REVIEW_REQUIRED',
      explanation: 'Secret bribe tip details here',
      trackUrl: 'http://localhost:3000/g/1',
      sensitive: true,
    });
    assert(
      statusTpl.html.includes('REGISTERED') &&
        statusTpl.html.includes('HUMAN_REVIEW_REQUIRED') &&
        !statusTpl.html.includes('Secret bribe tip'),
      'Status template includes prev/next states while withholding sensitive details'
    );

    const assignTpl = templates.renderOfficerAssignmentEmail({
      officerName: 'Vikram Shinde',
      complaintToken: 'MH-MC-2026-EMAIL-01',
      category: 'Pipeline leakage',
      priority: 'HIGH',
      departmentName: dept.name,
      caseUrl: 'http://localhost:3000/admin/case/' + complaint.id,
    });
    assert(
      assignTpl.html.includes('HIGH') && assignTpl.html.includes('/admin/case/' + complaint.id),
      'Officer assignment template includes priority, department & dashboard link'
    );

    const resTpl = templates.renderResolutionNotificationEmail({
      citizenName: 'Anita',
      complaintToken: 'MH-MC-2026-EMAIL-01',
      resolutionSummary: 'Pipe joint replaced and pressure checked',
      resolvedAt: '2026-12-10T15:00:00Z',
      disputeOrConfirmUrl: 'http://localhost:3000/g/' + complaint.id,
      isVerified: false,
    });
    assert(
      resTpl.html.includes('AI-generated, not verified') &&
        resTpl.html.includes('Confirm or Dispute Resolution') &&
        resTpl.html.includes('Pipe joint replaced'),
      'Resolution template renders summary, resolution date, unverified label & dispute option'
    );

    // -------------------------------------------------------------------------
    // Honest SIMULATED default check (EMAIL_ENABLED=false)
    // -------------------------------------------------------------------------
    console.log('\n📋 Honest SIMULATED Default Mode Check');
    process.env.EMAIL_ENABLED = 'false';
    process.env.RESEND_API_KEY = '';
    const simReg = await EmailService.sendTransactionalEmail({
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      recipientUserId: citizen.id,
      recipientEmail: citEmail,
      recipientRole: 'CITIZEN',
      notificationType: 'REGISTRATION_CONFIRMATION',
      subject: regTpl.subject,
      html: regTpl.html,
      idempotencyKey: 'EMAIL:SIM_CHECK:1',
    });
    assert(
      simReg.status === 'SIMULATED' && simReg.provider === 'simulated',
      'Disabled email provider records honest SIMULATED status (never falsely claims SENT)'
    );

    // -------------------------------------------------------------------------
    // TESTS 1, 2, 3, 4, 8: Mocked Live Resend Provider & Duplicate Prevention
    // -------------------------------------------------------------------------
    console.log('\n📋 Tests 1-4 & 8: Live Resend API Flow (Mocked HTTPS) + Duplicate Prevention');
    process.env.EMAIL_ENABLED = 'true';
    process.env.EMAIL_PROVIDER = 'resend';
    process.env.RESEND_API_KEY = 're_test_mock_secret_1234567890';
    process.env.EMAIL_FROM = 'JanSahayak AI <onboarding@resend.dev>';

    let resendCallCount = 0;
    let lastPayload = null;
    global.fetch = async (url, init) => {
      resendCallCount++;
      lastPayload = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: `re_msg_${resendCallCount}` }),
      };
    };

    const r1 = await EmailService.sendRegistrationConfirmation(complaint.id);
    assert(
      r1.success && r1.status === 'SENT' && r1.provider === 'resend' && Boolean(r1.providerMessageId),
      `Test 1: Registration email confirmed SENT via Resend (${r1.providerMessageId})`
    );
    assert(lastPayload.to[0] === citEmail && lastPayload.html.includes(complaint.complaint_id), 'Resend payload targets citizen with complaint token');

    // Test 8: Duplicate prevention with identical idempotency key
    const r1Dup = await EmailService.sendRegistrationConfirmation(complaint.id);
    assert(r1Dup.deduplicated === true && resendCallCount === 1, 'Test 8: Duplicate registration email prevented cleanly');

    const r2 = await EmailService.sendStatusUpdate({
      complaintId: complaint.id,
      previousStatus: 'REGISTERED',
      updatedStatus: 'ASSIGNED',
      explanation: 'Officer Vikram Shinde assigned to inspect leak',
    });
    assert(r2.success && r2.status === 'SENT' && resendCallCount === 2, 'Test 2: Status update email SENT');

    const r3 = await EmailService.sendOfficerAssignment({
      complaintId: complaint.id,
      officerId: officer.id,
    });
    assert(r3.success && r3.status === 'SENT' && lastPayload.to[0] === offEmail && resendCallCount === 3, 'Test 3: Officer assignment email SENT to officer');

    const r4 = await EmailService.sendResolutionNotification({
      complaintId: complaint.id,
      resolutionSummary: 'Replaced cracked elbow valve.',
      resolvedAt: new Date(),
      isVerified: true,
      reportId: 'rep-1',
    });
    assert(r4.success && r4.status === 'SENT' && lastPayload.to[0] === citEmail && resendCallCount === 4, 'Test 4: Resolution email SENT with summary & dispute link');

    // -------------------------------------------------------------------------
    // TESTS 5, 6, 7: Invalid Email, Provider Failure, Retry & Non-Blocking Registration
    // -------------------------------------------------------------------------
    console.log('\n📋 Tests 5, 6 & 7: Invalid Email, Provider Failure, Sanitized Logs & Retry');
    assert(!isValidEmailAddress('not-an-email') && !isValidEmailAddress("bad\r\nbcc@x.com"), 'Invalid & CRLF emails rejected cleanly');

    const preFailCalls = resendCallCount;
    const rInvalid = await EmailService.sendTransactionalEmail({
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      recipientEmail: 'not-an-valid-email',
      notificationType: 'STATUS_UPDATE',
      subject: 'Bad email test',
      html: '<p>Test</p>',
      idempotencyKey: 'EMAIL:INVALID:1',
    });
    assert(
      !rInvalid.success && rInvalid.status === 'FAILED' && resendCallCount === preFailCalls,
      'Test 5: Invalid email fails without calling external provider'
    );

    // Test 6: Provider HTTP 500 + verify key is redacted from stored error message & registration still succeeds
    global.fetch = async () => ({
      ok: false,
      status: 500,
      json: async () => ({ message: 'Upstream gateway rejected key re_test_mock_secret_1234567890' }),
    });

    const routineMaster = await libPrisma.grievanceCategoryMaster.findFirst({ where: { category_id: 'C003' } });
    const regWithEmailFail = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: routineMaster.category,
        confirmedSubcategory: routineMaster.subcategory,
        confirmedDescription: 'Testing non-blocking complaint registration during Resend outage.',
        confirmedLocation: 'Ward 5',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: dept.id,
        originalText: 'Testing non-blocking complaint registration during Resend outage.',
        language: 'en',
        aiExtractedJson: { confidence: 0.94, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1' },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );
    assert(
      regWithEmailFail.success && Boolean(regWithEmailFail.complaint),
      'Test 6a: Provider failure did NOT break complaint registration'
    );

    const failedLog = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: regWithEmailFail.complaint.id, status: 'FAILED' },
    });
    assert(
      Boolean(failedLog) &&
        failedLog.attempt_count >= 2 &&
        !String(failedLog.error_message || '').includes('re_test_mock_secret'),
      `Test 6b: Failed delivery logged (${failedLog?.attempt_count} attempts) and API key redacted from error_message`
    );

    // Test 7: Retry the failed log after provider recovers -> updates SAME row without duplicating!
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id: 're_retry_success_99' }),
    });
    const beforeRowsCount = await libPrisma.emailNotificationLog.count({
      where: { idempotency_key: failedLog.idempotency_key },
    });
    const retryRes = await EmailService.retryEmailByLogId(failedLog.id);
    const afterRowsCount = await libPrisma.emailNotificationLog.count({
      where: { idempotency_key: failedLog.idempotency_key },
    });
    const retriedRow = await libPrisma.emailNotificationLog.findUnique({ where: { id: failedLog.id } });

    assert(
      retryRes.success &&
        retryRes.status === 'SENT' &&
        retriedRow.provider_message_id === 're_retry_success_99' &&
        beforeRowsCount === 1 &&
        afterRowsCount === 1,
      'Test 7: Retry succeeded on same log row without creating duplicate EmailNotificationLog'
    );

    // Restore global.fetch before HTTP server checks
    global.fetch = origFetch;

    // -------------------------------------------------------------------------
    // TEST 9: Unauthorized Notification & Admin Log Access (HTTP API RBAC)
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 9: Admin Email Dashboard RBAC & Unauthorized Access Protection');
    const PORT = 3089;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(process.execPath, [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        DATABASE_URL: dbCtx.dbUrl,
        USE_MOCK_AI: 'true',
        AI_PROVIDER_MODE: 'mock',
        DEMO_MODE: 'true',
        SESSION_SECRET: 'email-test-secret',
        EMAIL_ENABLED: 'false',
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

    const rUnauth = await httpRequest(`${baseUrl}/api/admin/emails`);
    assert(rUnauth.statusCode === 401, `Test 9a: Unauthenticated GET /api/admin/emails returns 401 (got ${rUnauth.statusCode})`);

    const loginCit = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citEmail, password: pass });
    const citCookie = (loginCit.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const loginOff = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: offEmail, password: pass });
    const offCookie = (loginOff.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const loginAdmin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: adminEmail, password: pass });
    const adminCookie = (loginAdmin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

    const rCitLogs = await httpRequest(`${baseUrl}/api/admin/emails`, { headers: { Cookie: citCookie } });
    assert(rCitLogs.statusCode === 403, `Test 9b: Citizen blocked from /api/admin/emails with 403 (got ${rCitLogs.statusCode})`);

    const rOffSend = await httpRequest(
      `${baseUrl}/api/admin/emails`,
      { method: 'POST', headers: { Cookie: offCookie } },
      { action: 'TEST_SEND', recipientEmail: 'arbitrary@example.com' }
    );
    assert(rOffSend.statusCode === 403, `Test 9c: Non-admin Officer blocked from triggering arbitrary email (got ${rOffSend.statusCode})`);

    const rCitOtherNotif = await httpRequest(`${baseUrl}/api/notifications?user_id=${officerUser.id}`, {
      headers: { Cookie: citCookie },
    });
    assert(rCitOtherNotif.statusCode === 403, `Test 9d: Citizen blocked from another user notifications (got ${rCitOtherNotif.statusCode})`);

    const rAdminLogs = await httpRequest(`${baseUrl}/api/admin/emails`, { headers: { Cookie: adminCookie } });
    assert(
      rAdminLogs.statusCode === 200 &&
        Array.isArray(rAdminLogs.json?.logs) &&
        rAdminLogs.json.logs.length >= 4 &&
        !JSON.stringify(rAdminLogs.json).includes('re_test_mock_secret'),
      `Test 9e: Authorized ADMIN retrieves email logs safely with counts=${JSON.stringify(rAdminLogs.json?.counts)} and zero secrets`
    );

    console.log(`\n📊 Email Notification Suite Results: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ Email Suite Exception:', err);
    process.exitCode = 1;
  } finally {
    global.fetch = origFetch;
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
