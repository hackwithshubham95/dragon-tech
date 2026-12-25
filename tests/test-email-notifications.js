// JanSahayak AI - Automatic Admin & Verified-Officer Email Notification Verification Suite
// Isolated temp SQLite DB + injected fake SMTP transport (zero real SMTP network calls, zero dev.db mutation).
const crypto = require('crypto');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-notif-db-');

async function run() {
  console.log('📧 Starting Automatic Admin & Verified-Officer Email Notification Tests...\n');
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
    libCtx = compileLibToTemp('jansahayak-notif-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));
    const { AgentToolExecutor } = require(path.join(outDir, 'src/lib/services/agent-tool-executor.js'));

    // Track all fake SMTP calls without opening any network connection
    let transportCalls = [];
    let nextSmtpResult = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-smtp-${transportCalls.length}` };
    };
    EmailService.setSmtpTransportOverride((payload) => nextSmtpResult(payload));

    const pass = 'TestEmail#2026';
    const citEmail = 'citizen.secret@gmail.com';
    const adminNotifEmail = 'main.admin@nagarpalika-test.com';
    const deptVerifiedEmail1 = 'dept.wtr.v1@nagarpalika-test.com';
    const deptVerifiedEmail2 = 'dept.wtr.v2@nagarpalika-test.com';
    const officerVerifiedEmail = 'field.je.verified@nagarpalika-test.com';

    process.env.ADMIN_NOTIFICATION_EMAIL = adminNotifEmail;
    process.env.APP_BASE_URL = 'http://127.0.0.1:3094';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = 'SUPER_SECRET_APP_PASS_XYZ123';
    process.env.EMAIL_FROM = 'JanSahayak <mailer@nagarpalika-test.com>';

    const citizen = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN', name: 'Suresh Kulkarni', phone: '9822011223' },
      create: { name: 'Suresh Kulkarni', email: citEmail, phone: '9822011223', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const adminUser = await libPrisma.user.upsert({
      where: { email: 'admin.ops@nagarpalika-test.com' },
      update: { password_hash: hashPassword(pass), role: 'ADMIN' },
      create: { name: 'Main Admin', email: 'admin.ops@nagarpalika-test.com', role: 'ADMIN', password_hash: hashPassword(pass) },
    });
    const officerUser = await libPrisma.user.upsert({
      where: { email: 'seeded.officer@jansahayak.gov.in' },
      update: { password_hash: hashPassword(pass), role: 'FIELD_OFFICER' },
      create: { name: 'Seeded JE', email: 'seeded.officer@jansahayak.gov.in', role: 'FIELD_OFFICER', password_hash: hashPassword(pass) },
    });

    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const deptSan = await libPrisma.department.findFirst({ where: { code: 'SAN' } });
    const officer = await libPrisma.officer.upsert({
      where: { user_id: officerUser.id },
      update: { department_id: deptWtr.id, configured_email: null, verified_at: null },
      create: {
        user_id: officerUser.id,
        department_id: deptWtr.id,
        designation: 'Field JE',
        employee_id: 'EMP-NOTIF-01',
        badge_no: 'WTR-NOTIF-01',
        phone: '9800000099',
      },
    });
    // Ensure departments start unverified/unconfigured despite seeded contact_email
    await libPrisma.department.updateMany({
      data: { officer_name: null, officer_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });

    // -----------------------------------------------------------------------
    // TEST 1: Simulated Mode makes ZERO network/transport calls
    // -----------------------------------------------------------------------
    console.log('📋 1. Simulated Mode Default Check');
    process.env.EMAIL_MODE = 'simulated';
    transportCalls = [];
    const simRes = await EmailService.notifyNewComplaint('nonexistent-id');
    const cMaster = await libPrisma.grievanceCategoryMaster.findFirst({ where: { category_id: 'C003' } });
    const simComplaint = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: cMaster.category,
        confirmedSubcategory: cMaster.subcategory,
        confirmedDescription: 'Simulated mode pipeline leak check call 9822011223.',
        confirmedLocation: 'Ward 2 Station Road',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: deptWtr.id,
        originalText: 'Simulated mode pipeline leak check.',
        language: 'en',
        aiExtractedJson: { confidence: 0.94, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1' },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );
    const simLogs = await libPrisma.emailNotificationLog.findMany({ where: { complaint_id: simComplaint.complaint.id } });
    const simAdminLogs = simLogs.filter(
      (l) => l.status === 'SIMULATED' && l.notification_type === 'NEW_COMPLAINT' && l.recipient_email === adminNotifEmail
    );
    const simCitLogs = simLogs.filter(
      (l) =>
        l.status === 'SIMULATED' &&
        l.notification_type === 'COMPLAINT_RECEIVED_CITIZEN' &&
        l.recipient_email === citEmail &&
        !l.cc
    );
    assert(
      simComplaint.success &&
        transportCalls.length === 0 &&
        simAdminLogs.length === 1 &&
        simCitLogs.length === 1 &&
        simLogs.filter((l) => l.status === 'SENT' || l.status === 'SIMULATED').length === 2,
      'Simulated mode records 1 SIMULATED NEW_COMPLAINT (admin) + 1 SIMULATED COMPLAINT_RECEIVED_CITIZEN (citizen) with zero transport/network calls'
    );
    assert(simRes.status === 'FAILED', 'Missing complaint returns clean FAILED without throwing');

    // -----------------------------------------------------------------------
    // TEST 2: Real Mode New Complaint -> emails admin once + redacts PII + sensitive stripping
    // -----------------------------------------------------------------------
    console.log('\n📋 2. Real Mode New Complaint, Idempotency & Sensitive Case Redaction');
    process.env.EMAIL_MODE = 'real';
    transportCalls = [];

    const regRoutine = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: cMaster.category,
        confirmedSubcategory: cMaster.subcategory,
        confirmedDescription: 'Main line leaking heavily; contact 9822011223 or leak@citizen.com immediately.',
        confirmedLocation: 'Ward 4 Main Market',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: deptWtr.id,
        originalText: 'Main line leaking heavily.',
        language: 'en',
        aiExtractedJson: { confidence: 0.95, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1' },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );

    // Repeat call with same complaint -> idempotency must block second send
    const dupNewCall = await EmailService.notifyNewComplaint(regRoutine.complaint.id);
    const sentRoutineCalls = transportCalls.filter((t) => t.html.includes(regRoutine.complaint.complaint_id));
    const routineAdminCalls = sentRoutineCalls.filter((t) => t.to === adminNotifEmail);
    const routineCitCalls = sentRoutineCalls.filter((t) => t.to === citEmail);
    const routineOtherCalls = sentRoutineCalls.filter((t) => t.to !== adminNotifEmail && t.to !== citEmail);
    assert(
      regRoutine.success &&
        routineAdminCalls.length === 1 &&
        routineCitCalls.length === 1 &&
        routineOtherCalls.length === 0 &&
        dupNewCall.deduplicated === true &&
        routineAdminCalls[0].html.includes(`/admin/case/${regRoutine.complaint.id}`) &&
        !routineAdminCalls[0].html.includes('9822011223') &&
        !routineAdminCalls[0].html.includes('leak@citizen.com') &&
        !routineAdminCalls[0].html.includes(citEmail) &&
        !routineCitCalls[0].cc &&
        !routineCitCalls[0].html.includes('Main line leaking heavily'),
      'Routine complaint sends 1 admin email (PII-redacted, no citizen email) + 1 citizen confirmation (no CC, no description)'
    );

    // Sensitive / identity-hiding case must NOT include citizen name, phone, email, address or description
    const sensitiveMaster = await libPrisma.grievanceCategoryMaster.findFirst({ where: { sensitive: true } });
    transportCalls = [];
    const regSensitive = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: sensitiveMaster.category,
        confirmedSubcategory: sensitiveMaster.subcategory,
        confirmedDescription: 'SECRET_BRIBE_DESCRIPTION Officer demanded Rs 5000 from Suresh Kulkarni at House 42',
        confirmedLocation: 'House 42 Secret Lane',
        confirmedUrgency: 'EMERGENCY',
        confirmedDepartmentId: deptSan.id,
        originalText: 'SECRET_BRIBE_DESCRIPTION Officer demanded Rs 5000',
        language: 'en',
        aiExtractedJson: { confidence: 0.92, sensitive: true, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1' },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );
    const sensAdminCalls = transportCalls.filter((t) => t.to === adminNotifEmail);
    const sensCitCalls = transportCalls.filter((t) => t.to === citEmail);
    const sensOtherCalls = transportCalls.filter((t) => t.to !== adminNotifEmail && t.to !== citEmail);
    const sensEmail = sensAdminCalls[0];
    const sensCitEmail = sensCitCalls[0];
    assert(
      regSensitive.success &&
        sensAdminCalls.length === 1 &&
        sensCitCalls.length === 1 &&
        sensOtherCalls.length === 0 &&
        sensEmail.html.includes(regSensitive.complaint.complaint_id) &&
        sensEmail.html.includes(sensitiveMaster.category) &&
        !sensEmail.html.includes('SECRET_BRIBE_DESCRIPTION') &&
        !sensEmail.html.includes('Suresh Kulkarni') &&
        !sensEmail.html.includes('House 42') &&
        !sensEmail.html.includes(citEmail) &&
        !sensCitEmail.cc &&
        sensCitEmail.html.includes(regSensitive.complaint.complaint_id) &&
        !sensCitEmail.html.includes(sensitiveMaster.category) &&
        !sensCitEmail.html.includes('SECRET_BRIBE_DESCRIPTION') &&
        !sensCitEmail.html.includes('Suresh Kulkarni') &&
        !sensCitEmail.html.includes('House 42'),
      'Sensitive complaint sends 1 redacted admin email (no citizen address/PII) + 1 redacted citizen receipt (no category/description/PII)'
    );

    // -----------------------------------------------------------------------
    // TEST 3: Missing / Unverified Officer sends NOTHING & flags "Needs officer"
    // -----------------------------------------------------------------------
    console.log('\n📋 3. Unverified/Missing Officer Skips Send & Flags Needs Officer');
    transportCalls = [];
    const skippedRes = await EmailService.notifyAssignment({
      complaintId: regRoutine.complaint.id,
      departmentId: deptWtr.id,
      officerId: officer.id,
      assignmentId: 'assign-unverified-1',
      mode: 'ASSIGN_OFFICER',
    });
    const flaggedComp = await libPrisma.complaint.findUnique({ where: { id: regRoutine.complaint.id } });
    const skipLog = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: regRoutine.complaint.id, status: 'SKIPPED_NO_OFFICER' },
    });
    assert(
      skippedRes.status === 'SKIPPED_NO_OFFICER' &&
        transportCalls.length === 0 &&
        flaggedComp.needs_officer === true &&
        Boolean(skipLog),
      'Missing/unverified officer sends nothing (even with seeded contact_email), logs SKIPPED_NO_OFFICER, sets needs_officer=true'
    );

    // -----------------------------------------------------------------------
    // TEST 4: Delivery Failure does NOT fail workflow + Safe Concurrent Retry
    // -----------------------------------------------------------------------
    console.log('\n📋 4. Delivery Failure Tolerance, Error Sanitization & Transactional Retry');
    nextSmtpResult = async () => {
      return { ok: false, error: 'Auth failed with pass=SUPER_SECRET_APP_PASS_XYZ123 for 9822011223' };
    };
    const failComp = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: cMaster.category,
        confirmedSubcategory: cMaster.subcategory,
        confirmedDescription: 'Outage resilience check.',
        confirmedLocation: 'Ward 1',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: deptWtr.id,
        originalText: 'Outage resilience check.',
        language: 'en',
        aiExtractedJson: { confidence: 0.94, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1' },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );
    const failedRow = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: failComp.complaint.id, status: 'FAILED' },
    });
    assert(
      failComp.success &&
        Boolean(failedRow) &&
        !String(failedRow.error_message).includes('SUPER_SECRET_APP_PASS_XYZ123') &&
        !String(failedRow.error_message).includes('9822011223'),
      'Delivery failure keeps complaint saved, logs FAILED, and strips secrets + PII from error_message'
    );

    // Recover transport & test concurrent retries -> only ONE send must happen!
    transportCalls = [];
    nextSmtpResult = async (payload) => {
      transportCalls.push(payload);
      await new Promise((r) => setTimeout(r, 40));
      return { ok: true, messageId: `mock-retry-${transportCalls.length}` };
    };
    const [retryA, retryB] = await Promise.all([
      EmailService.retryEmailByLogId(failedRow.id),
      EmailService.retryEmailByLogId(failedRow.id),
    ]);
    const retrySecondSeq = await EmailService.retryEmailByLogId(failedRow.id);
    assert(
      transportCalls.length === 1 &&
        (retryA.status === 'SENT' || retryB.status === 'SENT') &&
        (retryA.deduplicated || retryB.deduplicated) &&
        retrySecondSeq.deduplicated === true,
      'Concurrent and subsequent retries send FAILED row ONCE and never double-send a SENT notification'
    );

    // -----------------------------------------------------------------------
    // TEST 5: HTTP Server — Feature 2 Settings, Verification Flow, Assign Routes & 401/403
    // -----------------------------------------------------------------------
    console.log('\n📋 5. HTTP Admin Settings, One-Time Verification, Assignment Routes & 401/403');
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
        SESSION_SECRET: 'email-notif-test-secret-key',
        EMAIL_MODE: 'simulated',
        ADMIN_NOTIFICATION_EMAIL: adminNotifEmail,
        APP_BASE_URL: baseUrl,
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

    // 401 unauthenticated checks
    const rUnauthContacts = await httpRequest(`${baseUrl}/api/admin/officer-contacts`);
    const rUnauthEmails = await httpRequest(`${baseUrl}/api/admin/emails`);
    assert(
      rUnauthContacts.statusCode === 401 && rUnauthEmails.statusCode === 401,
      `Anonymous calls to settings & email routes return 401 (${rUnauthContacts.statusCode}, ${rUnauthEmails.statusCode})`
    );

    const loginCit = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citEmail, password: pass });
    const citCookie = (loginCit.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const loginOff = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: 'seeded.officer@jansahayak.gov.in', password: pass });
    const offCookie = (loginOff.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const loginAdmin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: 'admin.ops@nagarpalika-test.com', password: pass });
    const adminCookie = (loginAdmin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

    // 403 non-admin checks
    const rCitPut = await httpRequest(
      `${baseUrl}/api/admin/officer-contacts`,
      { method: 'PUT', headers: { Cookie: citCookie } },
      { targetType: 'department', departmentId: deptWtr.id, officerEmail: 'bad@x.com' }
    );
    const rOffRetry = await httpRequest(
      `${baseUrl}/api/admin/emails`,
      { method: 'POST', headers: { Cookie: offCookie } },
      { action: 'RETRY', logId: failedRow.id }
    );
    const rOffContacts = await httpRequest(`${baseUrl}/api/admin/officer-contacts`, { headers: { Cookie: offCookie } });
    assert(
      rCitPut.statusCode === 403 && rOffRetry.statusCode === 403 && rOffContacts.statusCode === 403,
      `Citizen & Officer blocked with 403 on admin settings & retry routes (${rCitPut.statusCode}, ${rOffRetry.statusCode}, ${rOffContacts.statusCode})`
    );

    // Admin sets department officer email -> saved as UNVERIFIED + writes AuditLog + logs OFFICER_VERIFY
    const rSaveDept = await httpRequest(
      `${baseUrl}/api/admin/officer-contacts`,
      { method: 'PUT', headers: { Cookie: adminCookie } },
      {
        targetType: 'department',
        departmentId: deptWtr.id,
        officerName: 'Nitin Patil',
        officerEmail: deptVerifiedEmail1,
      }
    );
    const verifyLog1 = await libPrisma.emailNotificationLog.findFirst({
      where: { notification_type: 'OFFICER_VERIFY', recipient_email: deptVerifiedEmail1 },
    });
    const auditSave = await libPrisma.auditLog.findFirst({
      where: { action: 'UPDATE_OFFICER_CONTACT', entity_id: deptWtr.id },
    });
    assert(
      rSaveDept.statusCode === 200 &&
        rSaveDept.json?.department?.verification_status === 'UNVERIFIED' &&
        Boolean(verifyLog1) &&
        Boolean(auditSave),
      'Saving department officer email marks it UNVERIFIED, logs AuditLog, and dispatches OFFICER_VERIFY link'
    );

    // Extract raw verify URL from saved preview & confirm verifying does NOT silently resend old skipped notifications
    const preSendCount = await libPrisma.emailNotificationLog.count({
      where: { complaint_id: regRoutine.complaint.id, notification_type: { in: ['ASSIGN_DEPARTMENT', 'ASSIGN_OFFICER'] } },
    });
    const matchUrl = String(verifyLog1.html_preview || '').match(/https?:\/\/[^\s"'<>]+\/api\/officer-contacts\/verify\?[^\s"'<>]+/);
    assert(Boolean(matchUrl), 'Verification email contains one-time verify URL');
    const cleanVerifyUrl = matchUrl[0].replace(/&amp;/g, '&') + '&format=json';
    const rVerify1 = await httpRequest(cleanVerifyUrl);
    const rVerifyReuse = await httpRequest(cleanVerifyUrl);
    const postSendCount = await libPrisma.emailNotificationLog.count({
      where: { complaint_id: regRoutine.complaint.id, notification_type: { in: ['ASSIGN_DEPARTMENT', 'ASSIGN_OFFICER'] } },
    });
    assert(
      rVerify1.statusCode === 200 &&
        rVerify1.json?.verified === true &&
        rVerifyReuse.statusCode === 400 &&
        postSendCount === preSendCount,
      'One-time verify link marks email VERIFIED, rejects token reuse, and does NOT silently resend old notifications'
    );

    // Admin clicks "Send now" on the flagged Needs officer complaint -> clears needs_officer=false
    const rSendNow = await httpRequest(
      `${baseUrl}/api/admin/emails`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { action: 'SEND_NOW', complaintId: regRoutine.complaint.id }
    );
    const clearedComp = await libPrisma.complaint.findUnique({ where: { id: regRoutine.complaint.id } });
    assert(
      rSendNow.statusCode === 200 &&
        rSendNow.json?.result?.status === 'SIMULATED' &&
        clearedComp.needs_officer === false,
      'Manual Send now uses verified address and clears Needs officer flag'
    );

    // Changing department officer email resets to UNVERIFIED, then re-verifying uses new address
    const rChangeDept = await httpRequest(
      `${baseUrl}/api/admin/officer-contacts`,
      { method: 'PUT', headers: { Cookie: adminCookie } },
      {
        targetType: 'department',
        departmentId: deptWtr.id,
        officerName: 'Nitin Patil Updated',
        officerEmail: deptVerifiedEmail2,
      }
    );
    assert(
      rChangeDept.statusCode === 200 && rChangeDept.json?.department?.verification_status === 'UNVERIFIED',
      'Changing department officer email resets verification status to UNVERIFIED'
    );

    // Expired token check
    const rawExpired = 'expired-token-sample';
    await libPrisma.department.update({
      where: { id: deptSan.id },
      data: {
        officer_email: 'expired@nagarpalika-test.com',
        verified_at: null,
        verification_token_hash: crypto.createHash('sha256').update(rawExpired).digest('hex'),
        token_expires_at: new Date(Date.now() - 60_000),
      },
    });
    const rExpired = await httpRequest(
      `${baseUrl}/api/officer-contacts/verify?token=${rawExpired}&type=department&id=${deptSan.id}&format=json`
    );
    assert(rExpired.statusCode === 400, 'Expired verification token is rejected cleanly (400)');

    // Verify new dept email v2 + verify individual officer email in direct EmailService test under Real mode
    const v2Row = await libPrisma.emailNotificationLog.findFirst({
      where: { notification_type: 'OFFICER_VERIFY', recipient_email: deptVerifiedEmail2 },
      orderBy: { created_at: 'desc' },
    });
    const v2Url = String(v2Row.html_preview || '').match(/https?:\/\/[^\s"'<>]+\/api\/officer-contacts\/verify\?[^\s"'<>]+/)[0].replace(/&amp;/g, '&') + '&format=json';
    await httpRequest(v2Url);

    await libPrisma.officer.update({
      where: { id: officer.id },
      data: { configured_email: officerVerifiedEmail, verified_at: new Date() },
    });

    // Test PUT /api/grievances department assignment & officer assignment + POST /api/complaints/[id]/assign via HTTP
    const rPutDept = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: adminCookie } },
      { id: regSensitive.complaint.id, department_id: deptWtr.id }
    );
    const rPutOfficer = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: adminCookie } },
      { id: regSensitive.complaint.id, assigned_to: 'Seeded JE (Field JE)' }
    );
    const putAssignmentRow = await libPrisma.complaintAssignment.findFirst({
      where: { complaint_id: regSensitive.complaint.id, assigned_to_user_id: officerUser.id },
    });
    const putAuditRow = await libPrisma.auditLog.findFirst({
      where: { complaint_id: regSensitive.complaint.id, action: 'ASSIGN_OFFICER' },
    });
    assert(
      rPutOfficer.statusCode === 200 && Boolean(putAssignmentRow) && Boolean(putAuditRow),
      'PUT /api/grievances officer assignment writes ComplaintAssignment and AuditLog records cleanly'
    );
    const rPostAssign = await httpRequest(
      `${baseUrl}/api/complaints/${regRoutine.complaint.id}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: officer.id, notes: 'Verify officer route' }
    );
    const deptAssignLog = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: regSensitive.complaint.id, notification_type: 'ASSIGN_DEPARTMENT' },
      orderBy: { created_at: 'desc' },
    });
    const officerAssignLog = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: regRoutine.complaint.id, notification_type: 'ASSIGN_OFFICER', recipient_email: officerVerifiedEmail },
      orderBy: { created_at: 'desc' },
    });
    assert(
      rPutDept.statusCode === 200 &&
        deptAssignLog &&
        deptAssignLog.recipient_email === deptVerifiedEmail2 &&
        deptAssignLog.cc === adminNotifEmail,
      'Department assignment via PUT /api/grievances uses new verified email and CCs admin'
    );
    assert(
      rPostAssign.statusCode === 200 &&
        officerAssignLog &&
        officerAssignLog.recipient_email === officerVerifiedEmail &&
        officerAssignLog.cc === adminNotifEmail,
      'Direct officer assignment via POST /assign emails officer configured verified address and CCs admin'
    );

    // Check autonomous toolAutonomousAssignment assignment path
    const autoAssigned = await AgentToolExecutor.toolAutonomousAssignment({
      complaintId: failComp.complaint.id,
      targetDepartmentId: deptWtr.id,
      targetOfficerId: officer.id,
      reassign: true,
    });
    const autoAssignCall = transportCalls.find(
      (c) => c.to === officerVerifiedEmail && c.html.includes(failComp.complaint.complaint_id)
    );
    assert(
      autoAssigned.success &&
        Boolean(autoAssignCall) &&
        autoAssignCall.cc === adminNotifEmail,
      'toolAutonomousAssignment emails verified officer with admin CC'
    );

    // Check secrets never appear in API /api/admin/emails output
    const rFinalLogs = await httpRequest(`${baseUrl}/api/admin/emails`, { headers: { Cookie: adminCookie } });
    const logsText = JSON.stringify(rFinalLogs.json || {});
    assert(
      rFinalLogs.statusCode === 200 &&
        !logsText.includes('SUPER_SECRET_APP_PASS_XYZ123') &&
        !logsText.includes('email-notif-test-secret-key'),
      'GET /api/admin/emails exposes zero secrets or passwords'
    );

    console.log(`\n📊 Email Notifications Test Suite: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ Test suite fatal error:', err);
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
