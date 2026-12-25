// JanSahayak AI - Task 7 Officer Verification Backlog Summary & POST /assign Double-Click Protection Suite
// Covers:
// Part A:
// 1. Verifying dept contact via HTTP GET /api/officer-contacts/verify sends 1 summary email (cc admin) listing ONLY open needs_officer=true complaints for that dept (excluding resolved/closed/cancelled & other depts)
// 2. Sensitive & identity-hiding complaints show ONLY complaint ID & priority (no category, description, or citizen data)
// 3. Clears needs_officer for listed complaints while preserving historical SKIPPED_NO_OFFICER rows
// 4. >25 waiting complaints lists 25 + "and N more"; re-verifying after email change sends a new summary for remaining still-flagged open complaints
// 5. Reusing verification link sends nothing; verifying with 0 waiting complaints sends nothing & creates 0 log rows
// 6. Send failure leaves contact verified, logs scrubbed failure, and retries once cleanly
// 7. Officer-level verification notifies ONLY open needs_officer=true complaints assigned to that officer
// Part B:
// 8. Concurrent double-click POST /api/complaints/[id]/assign produces 1 assignment email; genuine later reassignment to another officer sends a new email
// Isolated temp SQLite DB + fake SMTP transport only (zero live emails, zero dev.db mutation).

const crypto = require('crypto');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t7-backlog-db-');

async function run() {
  console.log('📧 Starting Task 7 Officer Verification Backlog & POST /assign Protection Tests...\n');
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
    libCtx = compileLibToTemp('jansahayak-t7-backlog-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));

    let transportCalls = [];
    let transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-t7b-${transportCalls.length}` };
    };
    const origHandler = transportHandler;
    EmailService.setSmtpTransportOverride((payload) => transportHandler(payload));

    const pass = 'Task7Backlog#2026';
    const adminNotifEmail = 'main.admin.t7@nagarpalika-test.com';
    const adminLoginEmail = 'admin.login.t7@nagarpalika-test.com';
    const citEmail = 'citizen.priv.t7@nagarpalika-test.com';
    const wtrDeptEmail1 = 'wtr.chief1.t7@nagarpalika-test.com';
    const wtrDeptEmail2 = 'wtr.chief2.t7@nagarpalika-test.com';
    const pwdDeptEmail = 'pwd.chief.t7@nagarpalika-test.com';
    const swmOfficerEmail = 'swm.je.t7@nagarpalika-test.com';
    const eleFailEmail = 'ele.fail.t7@nagarpalika-test.com';
    const smtpSecret = 'TOP_SECRET_TASK7_SMTP_PASS';

    process.env.EMAIL_MODE = 'real';
    process.env.ADMIN_NOTIFICATION_EMAIL = adminNotifEmail;
    process.env.APP_BASE_URL = 'http://127.0.0.1:3096';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = smtpSecret;
    process.env.EMAIL_FROM = 'JanSahayak <mailer@nagarpalika-test.com>';

    const citizen = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN', name: 'Sunil Patil Privacy', phone: '9822778899' },
      create: { name: 'Sunil Patil Privacy', email: citEmail, phone: '9822778899', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const adminUser = await libPrisma.user.upsert({
      where: { email: adminLoginEmail },
      update: { password_hash: hashPassword(pass), role: 'ADMIN', name: 'Chief Admin T7' },
      create: { name: 'Chief Admin T7', email: adminLoginEmail, role: 'ADMIN', password_hash: hashPassword(pass) },
    });

    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const deptPwd = await libPrisma.department.findFirst({ where: { code: 'PWD' } });
    const deptSwm = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    const deptEle = await libPrisma.department.findFirst({ where: { code: 'ELE' } });
    const zone1 = await libPrisma.departmentZone.findFirst({ where: { department_id: deptWtr.id } });

    await libPrisma.department.updateMany({
      data: { officer_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });
    await libPrisma.officer.updateMany({
      data: { configured_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });
    // Mark seeded open complaints not needs_officer so test isolation on backlog counts is exact
    await libPrisma.complaint.updateMany({ data: { needs_officer: false } });

    const swmUserA = await libPrisma.user.create({
      data: { name: 'SWM Officer One', email: 'swm.one.t7@jansahayak.gov.in', role: 'FIELD_OFFICER', department_id: deptSwm.id, password_hash: hashPassword(pass) },
    });
    const swmUserB = await libPrisma.user.create({
      data: { name: 'SWM Officer Two', email: 'swm.two.t7@jansahayak.gov.in', role: 'FIELD_OFFICER', department_id: deptSwm.id, password_hash: hashPassword(pass) },
    });
    const swmOffA = await libPrisma.officer.create({
      data: { user_id: swmUserA.id, department_id: deptSwm.id, designation: 'Sanitary Inspector', badge_no: 'SWM-T7A', employee_id: 'EMP-T7-SWMA', phone: '9822330001', is_available: true },
    });
    const swmOffB = await libPrisma.officer.create({
      data: { user_id: swmUserB.id, department_id: deptSwm.id, designation: 'Field Officer', badge_no: 'SWM-T7B', employee_id: 'EMP-T7-SWMB', phone: '9822330002', is_available: true },
    });

    // -------------------------------------------------------------------------
    // TEST 1: >25 Open Waiting Complaints + Sensitive Privacy + Filtering + Re-Verification
    // -------------------------------------------------------------------------
    console.log('📋 Test 1: >25 Open Complaints, Sensitive Privacy, Filtering & Re-Verification');
    const createdWtrOpen = [];
    for (let i = 1; i <= 26; i++) {
      const c = await libPrisma.complaint.create({
        data: {
          complaint_id: `MH-MC-2026-W7${String(i).padStart(3, '0')}`,
          citizen_id: citizen.id,
          original_text: `Water leak ${i} near Sunil Patil Privacy phone 9822778899`,
          language: 'en',
          category: 'Water Supply',
          description: `Water leak ${i} near Sunil Patil Privacy phone 9822778899 email ${citEmail}`,
          location: `Sector ${i}`,
          urgency: 'MEDIUM',
          priority: i === 26 ? 'CRITICAL' : 'MEDIUM',
          status: 'REGISTERED',
          department_id: deptWtr.id,
          zone_id: zone1?.id || null,
          needs_officer: true,
          created_at: new Date(Date.now() - (30 - i) * 60_000),
          sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
        },
      });
      createdWtrOpen.push(c);
    }

    // 1 sensitive open complaint (most recent so guaranteed inside top 25) + 1 identity-hiding open complaint
    const cSensWtr = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-W7SEN',
        citizen_id: citizen.id,
        original_text: 'SENSITIVE_WHISTLEBLOWER_WATER_T7',
        language: 'en',
        category: 'Bribery / Corruption',
        description: 'SECRET_BRIBE_RAW_DESC_NEVER_SHOW Sunil Patil Privacy 9822778899',
        location: 'Ward 2',
        urgency: 'EMERGENCY',
        priority: 'CRITICAL',
        status: 'HUMAN_REVIEW_REQUIRED',
        department_id: deptWtr.id,
        zone_id: zone1?.id || null,
        sensitive_flag: true,
        needs_officer: true,
        created_at: new Date(Date.now() + 10_000),
        sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    const cIdentWtr = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-W7IDN',
        citizen_id: citizen.id,
        original_text: 'IDENTITY_PROTECTED_T7',
        language: 'en',
        category: 'Harassment Case',
        description: 'SECRET_IDENTITY_DESC_NEVER_SHOW',
        location: 'Ward 3',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: deptWtr.id,
        zone_id: zone1?.id || null,
        identity_protection_flag: true,
        needs_officer: true,
        created_at: new Date(Date.now() + 15_000),
        sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    // Non-open complaints in WTR (resolved/closed/cancelled) + open complaint in OTHER dept (PWD)
    const cWtrResolved = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-W7RES',
        citizen_id: citizen.id,
        original_text: 'Resolved in WTR',
        language: 'en',
        category: 'Water Supply',
        description: 'Resolved in WTR',
        location: 'Ward 4',
        urgency: 'LOW',
        priority: 'LOW',
        status: 'RESOLUTION_REPORTED',
        department_id: deptWtr.id,
        needs_officer: true,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });
    const cWtrClosed = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-W7CLS',
        citizen_id: citizen.id,
        original_text: 'Closed in WTR',
        language: 'en',
        category: 'Water Supply',
        description: 'Closed in WTR',
        location: 'Ward 4',
        urgency: 'LOW',
        priority: 'LOW',
        status: 'CLOSED',
        department_id: deptWtr.id,
        needs_officer: true,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });
    const cPwdOpen = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-PWD71',
        citizen_id: citizen.id,
        original_text: 'PWD open road case',
        language: 'en',
        category: 'Roads',
        description: 'PWD open road case',
        location: 'Ward 5',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: deptPwd.id,
        needs_officer: true,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });

    // Historical SKIPPED_NO_OFFICER row must remain preserved after verification
    const histSkipLog = await libPrisma.emailNotificationLog.create({
      data: {
        complaint_id: createdWtrOpen[25].id,
        complaint_token: createdWtrOpen[25].complaint_id,
        recipient_email: '(unverified-or-missing-officer)',
        recipient_role: 'DEPARTMENT_OFFICER',
        notification_type: 'ASSIGN_DEPARTMENT',
        subject: 'Needs Officer History',
        provider: 'smtp',
        status: 'SKIPPED_NO_OFFICER',
        idempotency_key: `HIST_SKIP:${createdWtrOpen[25].id}`,
        attempt_count: 1,
      },
    });

    // Wait: 28 open waiting WTR complaints total (26 routine + cSensWtr + cIdentWtr) -> 25 listed + "and 3 more"
    const verTime1 = new Date();
    const rawWtrTok1 = 'wtr-tok-verify-1';
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: {
        officer_name: 'WTR Ver Chief',
        officer_email: wtrDeptEmail1,
        verified_at: verTime1,
        verification_token_hash: null,
        token_expires_at: null,
      },
    });

    // Call backlog directly + check idempotent repeat with same verifiedAt timestamp
    transportCalls = [];
    const sumRes1 = await EmailService.notifyVerifiedContactBacklog({
      targetType: 'department',
      targetId: deptWtr.id,
      verifiedAt: verTime1,
    });
    const sumRes1Dup = await EmailService.notifyVerifiedContactBacklog({
      targetType: 'department',
      targetId: deptWtr.id,
      verifiedAt: verTime1,
    });

    const listedNewestIds = [cIdentWtr.id, cSensWtr.id, ...createdWtrOpen.slice(3).map((x) => x.id)];
    const unListedOldestIds = createdWtrOpen.slice(0, 3).map((x) => x.id);
    const clearedCheck = await libPrisma.complaint.count({
      where: { id: { in: listedNewestIds }, needs_officer: false },
    });
    const remainingStillFlagged = await libPrisma.complaint.count({
      where: { id: { in: unListedOldestIds }, needs_officer: true },
    });
    const nonOpenStillFlagged = await libPrisma.complaint.count({
      where: { id: { in: [cWtrResolved.id, cWtrClosed.id, cPwdOpen.id] }, needs_officer: true },
    });
    const histSkipStillThere = await libPrisma.emailNotificationLog.findUnique({ where: { id: histSkipLog.id } });

    const sumMail1 = transportCalls[0];
    assert(
      sumRes1.status === 'SENT' &&
        sumRes1Dup.deduplicated === true &&
        transportCalls.length === 1 &&
        sumMail1.to === wtrDeptEmail1 &&
        sumMail1.cc === adminNotifEmail &&
        sumMail1.html.includes('28') &&
        sumMail1.html.includes('and 3 more') &&
        sumMail1.html.includes(cSensWtr.complaint_id) &&
        sumMail1.html.includes(cIdentWtr.complaint_id) &&
        !sumMail1.html.includes('Bribery / Corruption') &&
        !sumMail1.html.includes('Harassment Case') &&
        !sumMail1.html.includes('SECRET_BRIBE_RAW_DESC_NEVER_SHOW') &&
        !sumMail1.html.includes('SECRET_IDENTITY_DESC_NEVER_SHOW') &&
        !sumMail1.html.includes(cWtrResolved.complaint_id) &&
        !sumMail1.html.includes(cWtrClosed.complaint_id) &&
        !sumMail1.html.includes(cPwdOpen.complaint_id) &&
        !sumMail1.html.includes('9822778899') &&
        !sumMail1.html.includes(citEmail) &&
        clearedCheck === 25 &&
        remainingStillFlagged === 3 &&
        nonOpenStillFlagged === 3 &&
        histSkipStillThere?.status === 'SKIPPED_NO_OFFICER',
      'Backlog summary lists 25 open dept cases + "and 3 more", redacts sensitive cases to ID+priority, clears needs_officer on listed 25, and preserves history'
    );

    // Re-verifying later after address change notifies ONLY the remaining 3 open still-flagged cases!
    const verTime2 = new Date(verTime1.getTime() + 5000);
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_email: wtrDeptEmail2, verified_at: verTime2 },
    });
    transportCalls = [];
    const sumRes2 = await EmailService.notifyVerifiedContactBacklog({
      targetType: 'department',
      targetId: deptWtr.id,
      verifiedAt: verTime2,
    });
    const remainingClearedAfterReverify = await libPrisma.complaint.count({
      where: { id: { in: unListedOldestIds }, needs_officer: false },
    });
    assert(
      sumRes2.status === 'SENT' &&
        transportCalls.length === 1 &&
        transportCalls[0].to === wtrDeptEmail2 &&
        transportCalls[0].html.includes('<strong>3</strong>') &&
        !transportCalls[0].html.includes('more open') &&
        remainingClearedAfterReverify === 3,
      'Re-verifying later sends new summary only for remaining 3 open still-flagged complaints'
    );

    // Nothing waiting -> sends nothing & creates 0 new logs
    const preEmptyLogs = await libPrisma.emailNotificationLog.count();
    transportCalls = [];
    const sumEmpty = await EmailService.notifyVerifiedContactBacklog({
      targetType: 'department',
      targetId: deptWtr.id,
      verifiedAt: new Date(verTime2.getTime() + 5000),
    });
    const postEmptyLogs = await libPrisma.emailNotificationLog.count();
    assert(
      sumEmpty.status === 'SKIPPED_INTERNAL' && transportCalls.length === 0 && postEmptyLogs === preEmptyLogs,
      'Verifying when zero open flagged complaints are waiting sends nothing and logs nothing'
    );

    // -------------------------------------------------------------------------
    // TEST 2: Failed Summary Send Recovery via Retry & Officer-Level Verification
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 2: Failure Recovery via Existing Retry & Officer-Specific Backlog');
    const cEleFail = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-ELEF1',
        citizen_id: citizen.id,
        original_text: 'Streetlight dark near crossroad',
        language: 'en',
        category: 'Streetlight Outage',
        description: 'Streetlight dark near crossroad',
        location: 'Crossroad',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: deptEle.id,
        needs_officer: true,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });
    const verEleTime = new Date();
    await libPrisma.department.update({
      where: { id: deptEle.id },
      data: { officer_name: 'ELE Chief', officer_email: eleFailEmail, verified_at: verEleTime },
    });
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: false, error: `SMTP failure pass=${smtpSecret}` };
    };
    const rEleFail = await EmailService.notifyVerifiedContactBacklog({
      targetType: 'department',
      targetId: deptEle.id,
      verifiedAt: verEleTime,
    });
    const eleFailLog = await libPrisma.emailNotificationLog.findUnique({ where: { id: rEleFail.logId } });
    const eleCompBeforeRetry = await libPrisma.complaint.findUnique({ where: { id: cEleFail.id } });

    transportCalls = [];
    transportHandler = origHandler;
    const eleRetry1 = await EmailService.retryEmailByLogId(eleFailLog.id);
    const eleRetry2 = await EmailService.retryEmailByLogId(eleFailLog.id);
    const eleCompAfterRetry = await libPrisma.complaint.findUnique({ where: { id: cEleFail.id } });

    assert(
      rEleFail.status === 'FAILED' &&
        !String(eleFailLog.error_message || '').includes(smtpSecret) &&
        eleCompBeforeRetry.needs_officer === true &&
        eleRetry1.status === 'SENT' &&
        eleRetry2.deduplicated === true &&
        transportCalls.length === 1 &&
        eleCompAfterRetry.needs_officer === false,
      'Failed backlog send logs scrubbed failure, preserves needs_officer until retry, retries once cleanly, and clears needs_officer'
    );

    // -------------------------------------------------------------------------
    // TEST 3: Isolated HTTP Verify Link + Concurrent POST /api/complaints/[id]/assign
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 3: Real HTTP Verify Route & Concurrent POST /assign Double-Click Protection');
    // Prepare HTTP PWD verify token (1 open case cPwdOpen already waiting!)
    const rawPwdVerify = 'http-pwd-verify-token-xyz';
    await libPrisma.department.update({
      where: { id: deptPwd.id },
      data: {
        officer_name: 'PWD Chief HTTP',
        officer_email: pwdDeptEmail,
        verified_at: null,
        verification_token_hash: crypto.createHash('sha256').update(rawPwdVerify).digest('hex'),
        token_expires_at: new Date(Date.now() + 3600_000),
      },
    });
    // Also prepare SWM officer verify token + 1 waiting complaint assigned to swmOffA + 1 waiting complaint NOT assigned to swmOffA
    const rawSwmOffVerify = 'http-swmoff-verify-token-abc';
    await libPrisma.officer.update({
      where: { id: swmOffA.id },
      data: {
        configured_email: swmOfficerEmail,
        verified_at: null,
        verification_token_hash: crypto.createHash('sha256').update(rawSwmOffVerify).digest('hex'),
        token_expires_at: new Date(Date.now() + 3600_000),
      },
    });
    const cSwmForA = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-SWMA1',
        citizen_id: citizen.id,
        original_text: 'SWM assigned to A waiting verification',
        language: 'en',
        category: 'Garbage',
        description: 'SWM assigned to A waiting verification',
        location: 'Ward 7',
        urgency: 'MEDIUM',
        priority: 'MEDIUM',
        status: 'ASSIGNED',
        department_id: deptSwm.id,
        assigned_officer_id: swmOffA.id,
        needs_officer: true,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });
    const cSwmUnassigned = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-SWMU1',
        citizen_id: citizen.id,
        original_text: 'SWM unassigned should not go to swmOffA backlog',
        language: 'en',
        category: 'Garbage',
        description: 'SWM unassigned should not go to swmOffA backlog',
        location: 'Ward 8',
        urgency: 'MEDIUM',
        priority: 'MEDIUM',
        status: 'REGISTERED',
        department_id: deptSwm.id,
        needs_officer: true,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });

    const PORT = 3096;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        PORT: String(PORT),
        DATABASE_URL: dbCtx.dbUrl,
        DEMO_MODE: 'false',
        SESSION_SECRET: 'task7-officer-backlog-secret',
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
    assert(ready, `Isolated Next.js server ready on port ${PORT}`);

    // Hit real HTTP verify link for PWD + reuse link
    const rPwdVerify1 = await httpRequest(
      `${baseUrl}/api/officer-contacts/verify?token=${rawPwdVerify}&type=department&id=${deptPwd.id}&format=json`
    );
    const rPwdVerifyReuse = await httpRequest(
      `${baseUrl}/api/officer-contacts/verify?token=${rawPwdVerify}&type=department&id=${deptPwd.id}&format=json`
    );
    const pwdSummaryLogs = await libPrisma.emailNotificationLog.findMany({
      where: { recipient_email: pwdDeptEmail, notification_type: 'OFFICER_BACKLOG_SUMMARY' },
    });
    const pwdCaseAfterHttp = await libPrisma.complaint.findUnique({ where: { id: cPwdOpen.id } });

    assert(
      rPwdVerify1.statusCode === 200 &&
        rPwdVerify1.json?.verified === true &&
        rPwdVerifyReuse.statusCode === 400 &&
        pwdSummaryLogs.length === 1 &&
        pwdSummaryLogs[0].cc === adminNotifEmail &&
        String(pwdSummaryLogs[0].html_preview || '').includes(cPwdOpen.complaint_id) &&
        pwdCaseAfterHttp.needs_officer === false,
      'Real HTTP verify route sends 1 summary email, rejects link reuse without sending again, and clears needs_officer'
    );

    // Hit real HTTP verify link for Officer A (SWM) -> gets ONLY cSwmForA, NOT unassigned cSwmUnassigned
    const rSwmOffVerify = await httpRequest(
      `${baseUrl}/api/officer-contacts/verify?token=${rawSwmOffVerify}&type=officer&id=${swmOffA.id}&format=json`
    );
    const swmOffSummaryLogs = await libPrisma.emailNotificationLog.findMany({
      where: { recipient_email: swmOfficerEmail, notification_type: 'OFFICER_BACKLOG_SUMMARY' },
    });
    const swmUnassignedAfter = await libPrisma.complaint.findUnique({ where: { id: cSwmUnassigned.id } });

    assert(
      rSwmOffVerify.statusCode === 200 &&
        swmOffSummaryLogs.length === 1 &&
        String(swmOffSummaryLogs[0].html_preview || '').includes(cSwmForA.complaint_id) &&
        !String(swmOffSummaryLogs[0].html_preview || '').includes(cSwmUnassigned.complaint_id) &&
        swmUnassignedAfter.needs_officer === true,
      'Officer-level HTTP verification lists ONLY open needs_officer complaints assigned to that officer'
    );

    // Concurrent identical POST /api/complaints/[id]/assign -> 1 ASSIGN_OFFICER email; later reassignment -> new email!
    const admLogin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: adminLoginEmail, password: pass });
    const admCookie = (admLogin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

    // Also configure & verify SWM Officer B with same or separate email & verify department SWM fallback
    await libPrisma.officer.update({
      where: { id: swmOffB.id },
      data: { configured_email: 'swm.je2.t7@nagarpalika-test.com', verified_at: new Date() },
    });

    const cDoubleAssign = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-DBL71',
        citizen_id: citizen.id,
        original_text: 'Drain blockage double click test',
        language: 'en',
        category: 'Garbage',
        description: 'Drain blockage double click test',
        location: 'Ward 9',
        urgency: 'MEDIUM',
        priority: 'MEDIUM',
        status: 'REGISTERED',
        department_id: deptSwm.id,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });

    const [pAsg1, pAsg2] = await Promise.all([
      httpRequest(
        `${baseUrl}/api/complaints/${cDoubleAssign.id}/assign`,
        { method: 'POST', headers: { Cookie: admCookie } },
        { officer_id: swmOffA.id, notes: 'Concurrent assign A' }
      ),
      httpRequest(
        `${baseUrl}/api/complaints/${cDoubleAssign.id}/assign`,
        { method: 'POST', headers: { Cookie: admCookie } },
        { officer_id: swmOffA.id, notes: 'Concurrent assign A' }
      ),
    ]);
    const dblLogsAfterFirst = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cDoubleAssign.id, notification_type: 'ASSIGN_OFFICER' },
    });

    // Wait briefly & reassign to swmOffB -> genuine later reassignment sends 1 new ASSIGN_OFFICER email
    await new Promise((r) => setTimeout(r, 50));
    const rReassignB = await httpRequest(
      `${baseUrl}/api/complaints/${cDoubleAssign.id}/assign`,
      { method: 'POST', headers: { Cookie: admCookie } },
      { officer_id: swmOffB.id, notes: 'Later reassign to Officer B' }
    );
    const dblLogsAfterB = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cDoubleAssign.id, notification_type: 'ASSIGN_OFFICER' },
      orderBy: { created_at: 'asc' },
    });

    assert(
      pAsg1.statusCode === 200 &&
        pAsg2.statusCode === 200 &&
        dblLogsAfterFirst.length === 1 &&
        dblLogsAfterFirst[0].recipient_email === swmOfficerEmail &&
        rReassignB.statusCode === 200 &&
        dblLogsAfterB.length === 2 &&
        dblLogsAfterB[1].recipient_email === 'swm.je2.t7@nagarpalika-test.com',
      'Concurrent identical POST /assign requests produce 1 ASSIGN_OFFICER email; later reassignment to another officer sends a new email'
    );

    console.log(`\n📊 Task 7 Officer Backlog & Assign Protection Suite: ${passed} Passed, ${failed} Failed`);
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
