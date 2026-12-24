// Email Notification Facility Verification Suite (Templates, Simulated Default, Mocked SMTP, Retries & RBAC)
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

    const pass = 'EmailTest#2026';
    const citEmail = 'citizen.verify@gmail.com';
    const offEmail = 'officer.verified@gmail.com';
    const adminUserEmail = 'admin.verify@gmail.com';
    const adminNotifEmail = 'main.admin.facility@gmail.com';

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
      where: { email: adminUserEmail },
      update: { password_hash: hashPassword(pass), role: 'ADMIN' },
      create: { name: 'Email Admin', email: adminUserEmail, role: 'ADMIN', password_hash: hashPassword(pass) },
    });

    const dept = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const officer = await libPrisma.officer.upsert({
      where: { user_id: officerUser.id },
      update: { department_id: dept.id, configured_email: offEmail, verified_at: new Date() },
      create: {
        user_id: officerUser.id,
        department_id: dept.id,
        designation: 'Junior Water Engineer',
        employee_id: 'EMP-EMAIL-01',
        badge_no: 'WTR-EMAIL-01',
        phone: '9800000001',
        configured_email: offEmail,
        verified_at: new Date(),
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
    // TEST 1: HTML Template Rendering, XSS Escaping & Sensitive Privacy Guard
    // -------------------------------------------------------------------------
    console.log('📋 Test 1: HTML Template Rendering, XSS Escaping & Privacy Guard');
    const newTpl = templates.renderNewComplaintAdminEmail({
      complaintToken: 'MH-MC-2026-EMAIL-01',
      category: 'Pipeline leakage <script>alert(1)</script>',
      description: 'Water leak near 9876543210; email anita@example.com',
      priority: 'HIGH',
      dashboardUrl: 'http://localhost:3000/admin/case/' + complaint.id,
      sensitive: false,
    });
    assert(
      newTpl.subject.includes('MH-MC-2026-EMAIL-01') &&
        newTpl.html.includes('JanSahayak AI') &&
        !newTpl.html.includes('<script>') &&
        newTpl.html.includes('&lt;script&gt;') &&
        !newTpl.html.includes('9876543210') &&
        !newTpl.html.includes('anita@example.com'),
      'New complaint template renders responsive HTML, escapes XSS, and redacts description PII'
    );

    const sensTpl = templates.renderAssignmentEmail({
      eventType: 'ASSIGN_OFFICER',
      recipientName: 'Vikram Shinde',
      departmentName: dept.name,
      complaintToken: 'MH-MC-2026-EMAIL-01',
      category: 'Vigilance Complaint',
      description: 'SECRET_BRIBE_DETAILS_MUST_NOT_APPEAR',
      priority: 'CRITICAL',
      dashboardUrl: 'http://localhost:3000/admin/case/' + complaint.id,
      sensitive: true,
    });
    assert(
      sensTpl.html.includes('CRITICAL') &&
        sensTpl.html.includes('/admin/case/' + complaint.id) &&
        !sensTpl.html.includes('SECRET_BRIBE_DETAILS_MUST_NOT_APPEAR'),
      'Assignment template includes priority, dashboard link & withholds description on sensitive cases'
    );

    const verTpl = templates.renderOfficerVerificationEmail({
      targetLabel: dept.name,
      recipientName: 'Vikram Shinde',
      verifyUrl: 'http://localhost:3000/api/officer-contacts/verify?token=abc&type=department&id=1',
      expiresHours: 24,
    });
    assert(
      verTpl.html.includes('24 hours') && verTpl.html.includes('/api/officer-contacts/verify'),
      'Verification template renders 24h expiry notice and one-time verify URL'
    );

    // -------------------------------------------------------------------------
    // TEST 2: Honest SIMULATED Default Mode Check
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 2: Honest SIMULATED Default Mode Check');
    process.env.EMAIL_MODE = 'simulated';
    process.env.ADMIN_NOTIFICATION_EMAIL = adminNotifEmail;
    let transportCallCount = 0;
    let lastSmtpPayload = null;
    EmailService.setSmtpTransportOverride(async (payload) => {
      transportCallCount++;
      lastSmtpPayload = payload;
      return { ok: true, messageId: `smtp_msg_${transportCallCount}` };
    });

    const simReg = await EmailService.sendTransactionalEmail({
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      recipientEmail: adminNotifEmail,
      recipientRole: 'ADMIN',
      notificationType: 'NEW_COMPLAINT',
      subject: newTpl.subject,
      html: newTpl.html,
      idempotencyKey: 'EMAIL:SIM_CHECK:1',
    });
    assert(
      simReg.status === 'SIMULATED' && simReg.provider === 'simulated' && transportCallCount === 0,
      'Simulated email mode records honest SIMULATED status with zero network/transport calls'
    );

    // -------------------------------------------------------------------------
    // TEST 3: Mocked Real SMTP Flow, Admin CC, & Duplicate Prevention
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 3: Real Mode SMTP Flow (Injected Fake Transport) & Duplicate Prevention');
    process.env.EMAIL_MODE = 'real';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'sender@test.invalid';
    process.env.SMTP_PASS = 'smtp_secret_password_999';
    process.env.EMAIL_FROM = 'JanSahayak AI <sender@test.invalid>';

    const r1 = await EmailService.notifyNewComplaint(complaint.id);
    assert(
      r1.success && r1.status === 'SENT' && r1.provider === 'smtp' && lastSmtpPayload.to === adminNotifEmail,
      `New complaint email confirmed SENT to ADMIN_NOTIFICATION_EMAIL via SMTP (${r1.providerMessageId})`
    );

    const r1Dup = await EmailService.notifyNewComplaint(complaint.id);
    assert(
      r1Dup.deduplicated === true && transportCallCount === 1,
      'Duplicate new complaint notification prevented cleanly by idempotency key'
    );

    const rAssign = await EmailService.notifyAssignment({
      complaintId: complaint.id,
      departmentId: dept.id,
      officerId: officer.id,
      assignmentId: 'facility-assign-1',
      mode: 'ASSIGN_OFFICER',
    });
    assert(
      rAssign.success &&
        rAssign.status === 'SENT' &&
        lastSmtpPayload.to === offEmail &&
        lastSmtpPayload.cc === adminNotifEmail &&
        transportCallCount === 2,
      'Verified officer assignment email SENT to officer with ADMIN_NOTIFICATION_EMAIL in CC'
    );

    // -------------------------------------------------------------------------
    // TEST 4: Invalid Email, Provider Failure, Secret Scrubbing & Retry
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 4: Invalid Email, Provider Failure, Sanitized Logs & Transactional Retry');
    assert(!isValidEmailAddress('not-an-email') && !isValidEmailAddress("bad\r\nbcc@x.com"), 'Invalid & CRLF emails rejected cleanly');

    const preFailCalls = transportCallCount;
    const rInvalid = await EmailService.sendTransactionalEmail({
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      recipientEmail: 'not-an-valid-email',
      notificationType: 'NEW_COMPLAINT',
      subject: 'Bad email test',
      html: '<p>Test</p>',
      idempotencyKey: 'EMAIL:INVALID:1',
    });
    assert(
      !rInvalid.success && rInvalid.status === 'FAILED' && transportCallCount === preFailCalls,
      'Invalid email fails cleanly without invoking SMTP transport'
    );

    EmailService.setSmtpTransportOverride(async () => ({
      ok: false,
      error: 'SMTP rejected auth secret smtp_secret_password_999',
    }));

    const routineMaster = await libPrisma.grievanceCategoryMaster.findFirst({ where: { category_id: 'C003' } });
    const regWithEmailFail = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: routineMaster.category,
        confirmedSubcategory: routineMaster.subcategory,
        confirmedDescription: 'Testing non-blocking complaint registration during SMTP outage.',
        confirmedLocation: 'Ward 5',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: dept.id,
        originalText: 'Testing non-blocking complaint registration during SMTP outage.',
        language: 'en',
        aiExtractedJson: { confidence: 0.94, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1' },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );
    assert(
      regWithEmailFail.success && Boolean(regWithEmailFail.complaint),
      'SMTP failure did NOT break complaint registration'
    );

    const failedLog = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: regWithEmailFail.complaint.id, status: 'FAILED' },
    });
    assert(
      Boolean(failedLog) && !String(failedLog.error_message || '').includes('smtp_secret_password_999'),
      'Failed delivery logged and SMTP password scrubbed from error_message'
    );

    EmailService.setSmtpTransportOverride(async (payload) => {
      transportCallCount++;
      lastSmtpPayload = payload;
      return { ok: true, messageId: 'smtp_retry_success_99' };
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
        retriedRow.provider_message_id === 'smtp_retry_success_99' &&
        beforeRowsCount === 1 &&
        afterRowsCount === 1,
      'Retry succeeded on same log row without creating duplicate EmailNotificationLog'
    );

    // -------------------------------------------------------------------------
    // TEST 5: Unauthorized Notification & Admin Log Access (HTTP API RBAC)
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 5: Admin Email Dashboard RBAC & Unauthorized Access Protection');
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
        EMAIL_MODE: 'simulated',
        ADMIN_NOTIFICATION_EMAIL: adminNotifEmail,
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
    assert(rUnauth.statusCode === 401, `Unauthenticated GET /api/admin/emails returns 401 (got ${rUnauth.statusCode})`);

    const loginCit = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citEmail, password: pass });
    const citCookie = (loginCit.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const loginOff = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: offEmail, password: pass });
    const offCookie = (loginOff.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const loginAdmin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: adminUserEmail, password: pass });
    const adminCookie = (loginAdmin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

    const rCitLogs = await httpRequest(`${baseUrl}/api/admin/emails`, { headers: { Cookie: citCookie } });
    assert(rCitLogs.statusCode === 403, `Citizen blocked from /api/admin/emails with 403 (got ${rCitLogs.statusCode})`);

    const rOffSend = await httpRequest(
      `${baseUrl}/api/admin/emails`,
      { method: 'POST', headers: { Cookie: offCookie } },
      { action: 'TEST_SEND' }
    );
    assert(rOffSend.statusCode === 403, `Non-admin Officer blocked from triggering TEST_SEND (got ${rOffSend.statusCode})`);

    const rCitOtherNotif = await httpRequest(`${baseUrl}/api/notifications?user_id=${officerUser.id}`, {
      headers: { Cookie: citCookie },
    });
    assert(rCitOtherNotif.statusCode === 403, `Citizen blocked from another user notifications (got ${rCitOtherNotif.statusCode})`);

    const rAdminLogs = await httpRequest(`${baseUrl}/api/admin/emails`, { headers: { Cookie: adminCookie } });
    assert(
      rAdminLogs.statusCode === 200 &&
        Array.isArray(rAdminLogs.json?.logs) &&
        rAdminLogs.json.logs.length >= 4 &&
        !JSON.stringify(rAdminLogs.json).includes('smtp_secret_password_999'),
      `Authorized ADMIN retrieves email logs safely with counts=${JSON.stringify(rAdminLogs.json?.counts)} and zero secrets`
    );

    console.log(`\n📊 Email Notification Suite Results: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ Email Suite Exception:', err);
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
