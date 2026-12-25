// JanSahayak AI - Task 2 Email Repair Verification Suite
// Tests:
// 1. PUT /api/grievances changing BOTH department_id and assigned_officer_id sends ONE email (ASSIGN_OFFICER) mentioning both.
// 2. Fallback when officer lacks personal verified email still mentions both department & officer; unverified logs ONE SKIPPED_NO_OFFICER.
// 3. Single-field changes (dept only / officer only) remain unchanged.
// 4. Sequential & concurrent repeated identical PUT requests send nothing new; genuine later reassignment to another officer sends a new email (even with same resolved recipient).
// 5. Failed admin-unconfigured row: retry while unset stays FAILED & sends nothing; after setting ADMIN_NOTIFICATION_EMAIL, retry sends once, updates recipient_email, preserves idempotency_key; second retry deduplicates.
// 6. Normal failed row retry still works.
// Isolated temp SQLite DB + fake SMTP transport only (zero live emails, zero dev.db mutation).

const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-repair-t2-db-');

async function run() {
  console.log('📧 Starting Task 2 Email Repair Verification Suite...\n');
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
    libCtx = compileLibToTemp('jansahayak-repair-t2-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));

    let transportCalls = [];
    let transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-t2-${transportCalls.length}` };
    };
    EmailService.setSmtpTransportOverride((payload) => transportHandler(payload));

    const pass = 'Task2Repair#2026';
    const citEmail = 'citizen.t2@nagarpalika-test.invalid';
    const adminLoginEmail = 'admin.t2@nagarpalika-test.com';
    const adminNotifEmail = 'main.admin.t2@nagarpalika-test.com';
    const wtrDeptEmail = 'wtr.dept.t2@nagarpalika-test.com';
    const pwdDeptEmail = 'pwd.dept.t2@nagarpalika-test.com';
    const swmOfficerEmail = 'swm.officer.t2@nagarpalika-test.com';
    const pwdOfficer1Email = 'pwd.officer1.t2@nagarpalika-test.com';

    const citizen = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN', name: 'Asha Kulkarni', phone: '9822112233' },
      create: { name: 'Asha Kulkarni', email: citEmail, phone: '9822112233', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    await libPrisma.user.upsert({
      where: { email: adminLoginEmail },
      update: { password_hash: hashPassword(pass), role: 'ADMIN' },
      create: { name: 'Task2 Admin', email: adminLoginEmail, role: 'ADMIN', password_hash: hashPassword(pass) },
    });

    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const deptPwd = await libPrisma.department.findFirst({ where: { code: 'PWD' } });
    const deptSwm = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    const deptSan = await libPrisma.department.findFirst({ where: { code: 'SAN' } });
    const deptEle = await libPrisma.department.findFirst({ where: { code: 'ELE' } });
    const zone1 = await libPrisma.departmentZone.findFirst({ where: { department_id: deptWtr.id } });

    // Clean verification states across departments and officers
    await libPrisma.department.updateMany({
      data: { officer_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });
    await libPrisma.officer.updateMany({
      data: { configured_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });

    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_name: 'WTR Desk Chief', officer_email: wtrDeptEmail, verified_at: new Date() },
    });
    await libPrisma.department.update({
      where: { id: deptPwd.id },
      data: { officer_name: 'PWD Desk Chief', officer_email: pwdDeptEmail, verified_at: new Date() },
    });
    await libPrisma.department.update({
      where: { id: deptSwm.id },
      data: { officer_name: 'SWM Desk Chief', officer_email: null, verified_at: null },
    });

    // Create 3 test officers so we can test direct-verified officer, fallback-to-dept officer, and different-officer reassignment
    const pwdUser1 = await libPrisma.user.upsert({
      where: { email: 'pwd.je1.t2@jansahayak.gov.in' },
      update: { password_hash: hashPassword(pass), role: 'FIELD_OFFICER', name: 'PWD Officer Alpha' },
      create: { name: 'PWD Officer Alpha', email: 'pwd.je1.t2@jansahayak.gov.in', role: 'FIELD_OFFICER', password_hash: hashPassword(pass) },
    });
    const pwdOff1 = await libPrisma.officer.upsert({
      where: { user_id: pwdUser1.id },
      update: { department_id: deptPwd.id, configured_email: pwdOfficer1Email, verified_at: new Date() },
      create: {
        user_id: pwdUser1.id,
        department_id: deptPwd.id,
        designation: 'field_engineer',
        employee_id: 'EMP-T2-PWD1',
        badge_no: 'PWD-T2-01',
        phone: '9800001101',
        configured_email: pwdOfficer1Email,
        verified_at: new Date(),
      },
    });

    const pwdUser2 = await libPrisma.user.upsert({
      where: { email: 'pwd.je2.t2@jansahayak.gov.in' },
      update: { password_hash: hashPassword(pass), role: 'FIELD_OFFICER', name: 'PWD Officer Beta' },
      create: { name: 'PWD Officer Beta', email: 'pwd.je2.t2@jansahayak.gov.in', role: 'FIELD_OFFICER', password_hash: hashPassword(pass) },
    });
    // Beta has NO personal verified email -> resolves to deptPwd.officer_email (pwdDeptEmail)
    await libPrisma.officer.upsert({
      where: { user_id: pwdUser2.id },
      update: { department_id: deptPwd.id, configured_email: null, verified_at: null },
      create: {
        user_id: pwdUser2.id,
        department_id: deptPwd.id,
        designation: 'field_engineer',
        employee_id: 'EMP-T2-PWD2',
        badge_no: 'PWD-T2-02',
        phone: '9800001102',
      },
    });

    const pwdUser3 = await libPrisma.user.upsert({
      where: { email: 'pwd.je3.t2@jansahayak.gov.in' },
      update: { password_hash: hashPassword(pass), role: 'FIELD_OFFICER', name: 'PWD Officer Gamma' },
      create: { name: 'PWD Officer Gamma', email: 'pwd.je3.t2@jansahayak.gov.in', role: 'FIELD_OFFICER', password_hash: hashPassword(pass) },
    });
    // Gamma also has NO personal verified email -> resolves to SAME deptPwd.officer_email (pwdDeptEmail)
    await libPrisma.officer.upsert({
      where: { user_id: pwdUser3.id },
      update: { department_id: deptPwd.id, configured_email: null, verified_at: null },
      create: {
        user_id: pwdUser3.id,
        department_id: deptPwd.id,
        designation: 'field_engineer',
        employee_id: 'EMP-T2-PWD3',
        badge_no: 'PWD-T2-03',
        phone: '9800001103',
      },
    });

    const swmUser = await libPrisma.user.upsert({
      where: { email: 'swm.je.t2@jansahayak.gov.in' },
      update: { password_hash: hashPassword(pass), role: 'FIELD_OFFICER', name: 'SWM Officer Verified' },
      create: { name: 'SWM Officer Verified', email: 'swm.je.t2@jansahayak.gov.in', role: 'FIELD_OFFICER', password_hash: hashPassword(pass) },
    });
    await libPrisma.officer.upsert({
      where: { user_id: swmUser.id },
      update: { department_id: deptSwm.id, configured_email: swmOfficerEmail, verified_at: new Date() },
      create: {
        user_id: swmUser.id,
        department_id: deptSwm.id,
        designation: 'field_engineer',
        employee_id: 'EMP-T2-SWM1',
        badge_no: 'SWM-T2-01',
        phone: '9800001104',
        configured_email: swmOfficerEmail,
        verified_at: new Date(),
      },
    });

    const sanUser = await libPrisma.user.upsert({
      where: { email: 'san.je.t2@jansahayak.gov.in' },
      update: { password_hash: hashPassword(pass), role: 'FIELD_OFFICER', name: 'SAN Officer Unverified' },
      create: { name: 'SAN Officer Unverified', email: 'san.je.t2@jansahayak.gov.in', role: 'FIELD_OFFICER', password_hash: hashPassword(pass) },
    });
    await libPrisma.officer.upsert({
      where: { user_id: sanUser.id },
      update: { department_id: deptSan.id, configured_email: null, verified_at: null },
      create: {
        user_id: sanUser.id,
        department_id: deptSan.id,
        designation: 'field_engineer',
        employee_id: 'EMP-T2-SAN1',
        badge_no: 'SAN-T2-01',
        phone: '9800001105',
      },
    });

    // -------------------------------------------------------------------------
    // PART C TESTS (Service level with Real SMTP mode + Fake Transport)
    // -------------------------------------------------------------------------
    console.log('📋 Part C: Admin-Unconfigured Retry & Normal Failed Row Retry');
    process.env.EMAIL_MODE = 'real';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = 'TEST_SECRET_XYZ';
    process.env.EMAIL_FROM = 'JanSahayak <mailer@nagarpalika-test.com>';
    delete process.env.ADMIN_NOTIFICATION_EMAIL;

    const cAdminUnconf = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T2ADM1',
        citizen_id: citizen.id,
        original_text: 'Drainage cover broken near Civic Chowk',
        language: 'en',
        category: 'Drainage',
        description: 'Drainage cover broken near Civic Chowk',
        location: 'Ward 1 Civic Chowk',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: deptWtr.id,
        zone_id: zone1?.id || null,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });

    transportCalls = [];
    const firstTryMissing = await EmailService.notifyNewComplaint(cAdminUnconf.id);
    const unconfRow = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: cAdminUnconf.id, notification_type: 'NEW_COMPLAINT' },
    });
    assert(
      firstTryMissing.status === 'FAILED' &&
        unconfRow &&
        unconfRow.recipient_email === '(admin-email-not-configured)' &&
        unconfRow.idempotency_key === `NEW_COMPLAINT:${cAdminUnconf.id}:ADMIN_UNCONFIGURED` &&
        transportCalls.length === 0,
      'Missing ADMIN_NOTIFICATION_EMAIL records FAILED row with placeholder recipient and zero sends'
    );

    // Retry while ADMIN_NOTIFICATION_EMAIL is STILL unset -> stays FAILED, sends nothing
    const retryWhileUnset = await EmailService.retryEmailByLogId(unconfRow.id);
    const afterStillUnset = await libPrisma.emailNotificationLog.findUnique({ where: { id: unconfRow.id } });
    assert(
      retryWhileUnset.status === 'FAILED' &&
        transportCalls.length === 0 &&
        afterStillUnset.status === 'FAILED' &&
        afterStillUnset.recipient_email === '(admin-email-not-configured)' &&
        Boolean(afterStillUnset.error_message),
      'Retry while ADMIN_NOTIFICATION_EMAIL is still unset stays FAILED and sends nothing'
    );

    // Fix ADMIN_NOTIFICATION_EMAIL and retry -> sends once, updates recipient_email, keeps idempotency_key
    process.env.ADMIN_NOTIFICATION_EMAIL = adminNotifEmail;
    transportCalls = [];
    const retryAfterFix = await EmailService.retryEmailByLogId(unconfRow.id);
    const afterFixedRow = await libPrisma.emailNotificationLog.findUnique({ where: { id: unconfRow.id } });
    const retrySecondAdmin = await EmailService.retryEmailByLogId(unconfRow.id);
    assert(
      retryAfterFix.status === 'SENT' &&
        transportCalls.length === 1 &&
        transportCalls[0].to === adminNotifEmail &&
        transportCalls[0].html.includes(cAdminUnconf.complaint_id) &&
        transportCalls[0].html.includes('Drainage') &&
        afterFixedRow.status === 'SENT' &&
        afterFixedRow.recipient_email === adminNotifEmail &&
        afterFixedRow.idempotency_key === unconfRow.idempotency_key &&
        retrySecondAdmin.deduplicated === true,
      'Retry after configuring ADMIN_NOTIFICATION_EMAIL sends once, updates recipient, keeps idempotency key, and blocks 2nd retry'
    );

    // Normal failed row retry check
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: false, error: 'Simulated 421 temporary failure' };
    };
    const cNormalFail = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T2NRM1',
        citizen_id: citizen.id,
        original_text: 'Streetlight dark near Library',
        language: 'en',
        category: 'Streetlight',
        description: 'Streetlight dark near Library',
        location: 'Ward 2 Library',
        urgency: 'MEDIUM',
        priority: 'MEDIUM',
        status: 'REGISTERED',
        department_id: deptEle.id,
        zone_id: zone1?.id || null,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });
    const normFail = await EmailService.notifyNewComplaint(cNormalFail.id);
    const normLog = await libPrisma.emailNotificationLog.findUnique({ where: { id: normFail.logId } });
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-nrm-ok-${transportCalls.length}` };
    };
    const normRetry1 = await EmailService.retryEmailByLogId(normLog.id);
    const normRetry2 = await EmailService.retryEmailByLogId(normLog.id);
    assert(
      normFail.status === 'FAILED' &&
        normRetry1.status === 'SENT' &&
        transportCalls.length === 1 &&
        transportCalls[0].to === adminNotifEmail &&
        normRetry2.deduplicated === true,
      'Retry of a normal failed row still sends once and blocks repeat retry'
    );

    // Verify rendered HTML content when both department + officer are passed (fallback dept email case too!)
    transportCalls = [];
    const fallbackBothRes = await EmailService.notifyAssignment({
      complaintId: cNormalFail.id,
      departmentId: deptPwd.id,
      officerId: (await libPrisma.officer.findFirst({ where: { employee_id: 'EMP-T2-PWD2' } })).id,
      assignmentId: 'test-both-fallback-render',
      mode: 'ASSIGN_OFFICER',
    });
    assert(
      fallbackBothRes.status === 'SENT' &&
        transportCalls.length === 1 &&
        transportCalls[0].to === pwdDeptEmail &&
        transportCalls[0].cc === adminNotifEmail &&
        transportCalls[0].html.includes(deptPwd.name) &&
        transportCalls[0].html.includes('PWD Officer Beta'),
      'Assignment email text mentions BOTH new department and assigned officer even on department-email fallback'
    );

    // -------------------------------------------------------------------------
    // PART B HTTP TESTS: PUT /api/grievances on Isolated Next.js Server
    // -------------------------------------------------------------------------
    console.log('\n📋 Part B: PUT /api/grievances Duplicate Assignment Fix & Idempotency');
    const PORT = 3096;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(
      process.execPath,
      [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)],
      {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          DATABASE_URL: dbCtx.dbUrl,
          USE_MOCK_AI: 'true',
          AI_PROVIDER_MODE: 'mock',
          DEMO_MODE: 'true',
          SESSION_SECRET: 'task2-repair-http-secret',
          EMAIL_MODE: 'simulated',
          ADMIN_NOTIFICATION_EMAIL: adminNotifEmail,
          APP_BASE_URL: baseUrl,
        },
        stdio: 'ignore',
      }
    );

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
    assert(ready, `Isolated Next.js server ready on port ${PORT}`);

    const loginAdm = await httpRequest(
      `${baseUrl}/api/auth/login`,
      { method: 'POST' },
      { email: adminLoginEmail, password: pass }
    );
    const admCookie = (loginAdm.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    assert(loginAdm.statusCode === 200 && Boolean(admCookie), 'Admin login succeeded against isolated DB');

    // Case 1: Both department_id (WTR -> PWD) and assigned_officer_id (PWD Officer Alpha) changed in ONE PUT
    const cBoth1 = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T2BOTH1',
        citizen_id: citizen.id,
        original_text: 'Pothole blocking Ward 3 intersection',
        language: 'en',
        category: 'Roads',
        description: 'Pothole blocking Ward 3 intersection',
        location: 'Ward 3 Crossing',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: deptWtr.id,
        zone_id: zone1?.id || null,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });

    const rBoth1 = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: admCookie } },
      {
        id: cBoth1.id,
        department_id: deptPwd.id,
        assigned_officer_id: pwdOff1.id,
        stage: 'assigned',
        status: 'in_progress',
      }
    );
    const logsBoth1 = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cBoth1.id, notification_type: { in: ['ASSIGN_DEPARTMENT', 'ASSIGN_OFFICER'] } },
      orderBy: { created_at: 'asc' },
    });
    assert(
      rBoth1.statusCode === 200 &&
        logsBoth1.length === 1 &&
        logsBoth1[0].notification_type === 'ASSIGN_OFFICER' &&
        logsBoth1[0].recipient_email === pwdOfficer1Email &&
        logsBoth1[0].cc === adminNotifEmail &&
        String(logsBoth1[0].html_preview || '').includes(deptPwd.name) &&
        String(logsBoth1[0].html_preview || '').includes('PWD Officer Alpha'),
      'Both dept + officer changed in one PUT sends exactly ONE ASSIGN_OFFICER email with admin CC mentioning both dept and officer'
    );
    const citBoth1Logs = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cBoth1.id, notification_type: 'COMPLAINT_STATUS_CITIZEN' },
    });
    const sentToSynthCount = await libPrisma.emailNotificationLog.count({
      where: { complaint_id: cBoth1.id, recipient_email: citEmail, status: { in: ['SENT', 'SIMULATED'] } },
    });
    assert(
      citBoth1Logs.length === 1 &&
        citBoth1Logs[0].recipient_email === citEmail &&
        citBoth1Logs[0].status === 'SKIPPED_NO_RECIPIENT' &&
        sentToSynthCount === 0,
      'Synthetic citizen records exactly 1 COMPLAINT_STATUS_CITIZEN SKIPPED_NO_RECIPIENT row with 0 emails sent to citizen'
    );

    // Case 2: Both changed in one PUT to unverified dept + unverified officer -> ONE SKIPPED_NO_OFFICER row & needs_officer=true
    const sanOff = await libPrisma.officer.findFirst({ where: { employee_id: 'EMP-T2-SAN1' } });
    const cBothSkip = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T2SKIP1',
        citizen_id: citizen.id,
        original_text: 'Open storm drain near Park',
        language: 'en',
        category: 'Drainage',
        description: 'Open storm drain near Park',
        location: 'Park Corner',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: deptWtr.id,
        zone_id: zone1?.id || null,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });
    const rBothSkip = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: admCookie } },
      {
        id: cBothSkip.id,
        department_id: deptSan.id,
        assigned_officer_id: sanOff.id,
        stage: 'assigned',
      }
    );
    const logsBothSkip = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cBothSkip.id, notification_type: { in: ['ASSIGN_DEPARTMENT', 'ASSIGN_OFFICER'] } },
    });
    const compAfterSkip = await libPrisma.complaint.findUnique({ where: { id: cBothSkip.id } });
    assert(
      rBothSkip.statusCode === 200 &&
        logsBothSkip.length === 1 &&
        logsBothSkip[0].status === 'SKIPPED_NO_OFFICER' &&
        logsBothSkip[0].notification_type === 'ASSIGN_OFFICER' &&
        compAfterSkip.needs_officer === true,
      'Both dept + officer changed with no verified email logs ONE SKIPPED_NO_OFFICER row and sets needs_officer=true'
    );

    // Case 3: Only department changed; only officer changed -> unchanged behaviour
    const cSingle = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T2SGL1',
        citizen_id: citizen.id,
        original_text: 'Water pipeline maintenance check',
        language: 'en',
        category: 'Water Supply',
        description: 'Water pipeline maintenance check',
        location: 'Ward 4',
        urgency: 'MEDIUM',
        priority: 'MEDIUM',
        status: 'REGISTERED',
        department_id: deptWtr.id,
        zone_id: zone1?.id || null,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });
    const rDeptOnly = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: admCookie } },
      { id: cSingle.id, department_id: deptPwd.id }
    );
    const swmOff = await libPrisma.officer.findFirst({ where: { employee_id: 'EMP-T2-SWM1' } });
    const rOffOnly = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: admCookie } },
      { id: cSingle.id, assigned_officer_id: swmOff.id }
    );
    const logsSingle = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cSingle.id, notification_type: { in: ['ASSIGN_DEPARTMENT', 'ASSIGN_OFFICER'] } },
      orderBy: { created_at: 'asc' },
    });
    assert(
      rDeptOnly.statusCode === 200 &&
        rOffOnly.statusCode === 200 &&
        logsSingle.length === 2 &&
        logsSingle[0].notification_type === 'ASSIGN_DEPARTMENT' &&
        logsSingle[0].recipient_email === pwdDeptEmail &&
        logsSingle[1].notification_type === 'ASSIGN_OFFICER' &&
        logsSingle[1].recipient_email === swmOfficerEmail,
      'Single-field PUTs preserve ASSIGN_DEPARTMENT (dept only) and ASSIGN_OFFICER (officer only) behaviour'
    );

    // Case 4: Repeated identical PUT (sequential + concurrent double click) -> nothing new;
    // Genuine later reassignment to another officer (same resolved dept email) -> new email sent!
    const pwdOff2 = await libPrisma.officer.findFirst({ where: { employee_id: 'EMP-T2-PWD2' } });
    const pwdOff3 = await libPrisma.officer.findFirst({ where: { employee_id: 'EMP-T2-PWD3' } });

    const cReassign = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T2RAS1',
        citizen_id: citizen.id,
        original_text: 'Sidewalk repair request',
        language: 'en',
        category: 'Roads',
        description: 'Sidewalk repair request',
        location: 'Ward 5',
        urgency: 'MEDIUM',
        priority: 'MEDIUM',
        status: 'REGISTERED',
        department_id: deptWtr.id,
        zone_id: zone1?.id || null,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });

    // Concurrent double-click PUT changing dept=PWD and officer=Beta -> must produce ONLY 1 email log row!
    const [dblA, dblB] = await Promise.all([
      httpRequest(
        `${baseUrl}/api/grievances`,
        { method: 'PUT', headers: { Cookie: admCookie } },
        { id: cReassign.id, department_id: deptPwd.id, assigned_officer_id: pwdOff2.id, stage: 'assigned' }
      ),
      httpRequest(
        `${baseUrl}/api/grievances`,
        { method: 'PUT', headers: { Cookie: admCookie } },
        { id: cReassign.id, department_id: deptPwd.id, assigned_officer_id: pwdOff2.id, stage: 'assigned' }
      ),
    ]);
    // Sequential identical repeat PUT -> still 1 email log row!
    const seqRepeat = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: admCookie } },
      { id: cReassign.id, department_id: deptPwd.id, assigned_officer_id: pwdOff2.id, stage: 'assigned' }
    );
    const logsAfterDbl = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cReassign.id, notification_type: { in: ['ASSIGN_DEPARTMENT', 'ASSIGN_OFFICER'] } },
    });
    assert(
      dblA.statusCode === 200 &&
        dblB.statusCode === 200 &&
        seqRepeat.statusCode === 200 &&
        logsAfterDbl.length === 1 &&
        logsAfterDbl[0].recipient_email === pwdDeptEmail,
      'Concurrent double-click & sequential identical PUT send strictly ONE email'
    );

    // Genuine later reassignment to PWD Officer Gamma (resolves to SAME pwdDeptEmail!) -> sends a NEW email (2nd row)
    const rReassignGamma = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: admCookie } },
      { id: cReassign.id, assigned_officer_id: pwdOff3.id, stage: 'assigned' }
    );
    const logsAfterGamma = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cReassign.id, notification_type: { in: ['ASSIGN_DEPARTMENT', 'ASSIGN_OFFICER'] } },
      orderBy: { created_at: 'asc' },
    });
    assert(
      rReassignGamma.statusCode === 200 &&
        logsAfterGamma.length === 2 &&
        logsAfterGamma[1].notification_type === 'ASSIGN_OFFICER' &&
        logsAfterGamma[1].recipient_email === pwdDeptEmail &&
        String(logsAfterGamma[1].html_preview || '').includes('PWD Officer Gamma'),
      'Genuine later reassignment to a different officer (even with same resolved dept email) sends a new email'
    );

    console.log(`\n📊 Task 2 Email Repair Suite: ${passed} Passed, ${failed} Failed`);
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
