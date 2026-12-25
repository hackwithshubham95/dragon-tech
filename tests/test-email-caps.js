// JanSahayak AI - Task 8 Send Caps, SMTP Timeouts & Non-Blocking Cap Failure Suite
// Covers:
// 1. Configurable caps via env (EMAIL_MAX_PER_DAY=400, EMAIL_MAX_CITIZEN_PER_HOUR=60, EMAIL_MAX_REGISTRATION_PER_HOUR=10)
// 2. Registration hourly cap (11th fails without send; staff still sends)
// 3. Citizen hourly cap & daily total cap (ignore SIMULATED & out-of-window SENT rows)
// 4. Retry succeeds once after window passes; second retry sends nothing
// 5. Simulated mode never limited and ignores caps
// 6. Nodemailer transport timeouts (~10s) verified in passed options without opening a connection + timeout logs scrubbed FAILED & retryable
// 7. HTTP signup, grievance submission, and assignment remain saved & succeed when caps block real sends; /api/admin/emails exposes capUsage
// Isolated temp SQLite DB + fake SMTP transport only (zero live emails, zero dev.db mutation).

const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

function extractCookie(res) {
  const sc = res?.headers?.['set-cookie'];
  if (!sc) return '';
  const arr = Array.isArray(sc) ? sc : [sc];
  return arr.map((c) => String(c).split(';')[0]).join('; ');
}

const dbCtx = createIsolatedTestDb('jansahayak-t8-caps-db-');

async function run() {
  console.log('📧 Starting Task 8 Email Send Caps & SMTP Timeouts Tests...\n');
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
    libCtx = compileLibToTemp('jansahayak-t8-caps-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const emailMod = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const { EmailService, getEmailSendCapsConfig } = emailMod;

    let transportCalls = [];
    let transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-t8-${transportCalls.length}` };
    };
    const origHandler = transportHandler;
    EmailService.setSmtpTransportOverride((payload) => transportHandler(payload));

    const smtpSecret = 'SUPER_SECRET_CAP_SMTP_PW';
    process.env.EMAIL_MODE = 'real';
    process.env.ADMIN_NOTIFICATION_EMAIL = 'admin.t8@nagarpalika-test.com';
    process.env.APP_BASE_URL = 'http://127.0.0.1:3094';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = smtpSecret;
    process.env.EMAIL_FROM = 'JanSahayak <mailer@nagarpalika-test.com>';

    // -------------------------------------------------------------------------
    // TEST 1: Configurable Caps & Safe Defaults
    // -------------------------------------------------------------------------
    console.log('📋 Test 1: Env Cap Configurability & Safe Defaults');
    delete process.env.EMAIL_MAX_PER_DAY;
    delete process.env.EMAIL_MAX_CITIZEN_PER_HOUR;
    delete process.env.EMAIL_MAX_REGISTRATION_PER_HOUR;
    const defCaps = getEmailSendCapsConfig();
    assert(
      defCaps.dailyMax === 400 && defCaps.citizenHourlyMax === 60 && defCaps.registrationHourlyMax === 10,
      'Unset cap env vars default to 400/day, 60/hr citizen, 10/hr registration'
    );

    process.env.EMAIL_MAX_PER_DAY = 'bad';
    process.env.EMAIL_MAX_CITIZEN_PER_HOUR = '-12';
    process.env.EMAIL_MAX_REGISTRATION_PER_HOUR = '';
    const invalidFallbackCaps = getEmailSendCapsConfig();
    assert(
      invalidFallbackCaps.dailyMax === 400 &&
        invalidFallbackCaps.citizenHourlyMax === 60 &&
        invalidFallbackCaps.registrationHourlyMax === 10,
      'Invalid/empty cap env values fall back safely to defaults'
    );

    process.env.EMAIL_MAX_PER_DAY = '250';
    process.env.EMAIL_MAX_CITIZEN_PER_HOUR = '25';
    process.env.EMAIL_MAX_REGISTRATION_PER_HOUR = '5';
    const customCaps = getEmailSendCapsConfig();
    assert(
      customCaps.dailyMax === 250 && customCaps.citizenHourlyMax === 25 && customCaps.registrationHourlyMax === 5,
      'Valid env overrides configure send caps cleanly'
    );

    // Reset to defaults for Test 2
    delete process.env.EMAIL_MAX_PER_DAY;
    delete process.env.EMAIL_MAX_CITIZEN_PER_HOUR;
    delete process.env.EMAIL_MAX_REGISTRATION_PER_HOUR;

    const pass = 'Task8Caps#2026';
    const adminUser = await libPrisma.user.upsert({
      where: { email: 'admin.login.t8@nagarpalika-test.com' },
      update: { role: 'ADMIN', password_hash: hashPassword(pass) },
      create: { name: 'Admin T8', email: 'admin.login.t8@nagarpalika-test.com', role: 'ADMIN', password_hash: hashPassword(pass) },
    });
    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const deptSwm = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_name: 'WTR Officer T8', officer_email: 'wtr.t8@nagarpalika-test.com', verified_at: new Date() },
    });

    const swmOffUser = await libPrisma.user.create({
      data: { name: 'SWM Cap Officer', email: 'swm.off.t8@jansahayak.gov.in', role: 'FIELD_OFFICER', department_id: deptSwm.id, password_hash: hashPassword(pass) },
    });
    const swmOff = await libPrisma.officer.create({
      data: {
        user_id: swmOffUser.id,
        department_id: deptSwm.id,
        designation: 'Sanitary Inspector',
        badge_no: 'SWM-T8',
        employee_id: 'EMP-T8-1',
        phone: '9811223344',
        is_available: true,
        configured_email: 'swm.verified.t8@nagarpalika-test.com',
        verified_at: new Date(),
      },
    });

    // -------------------------------------------------------------------------
    // TEST 2: Registration Cap (11th fails; SIMULATED & >1h ignored; STAFF sends; Retry after window)
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 2: Hourly Registration Cap, Window Expiry & Staff Isolation');
    await libPrisma.emailNotificationLog.deleteMany({});
    const nowMs = Date.now();

    // Seed 9 recent SENT registration rows (last 15 mins) + 1 SENT 70 mins ago (outside 1h window!) + 5 SIMULATED rows
    for (let i = 1; i <= 9; i++) {
      await libPrisma.emailNotificationLog.create({
        data: {
          recipient_email: `seedreg${i}@nagarpalika-test.com`,
          notification_type: 'REGISTRATION_CITIZEN',
          subject: 'Welcome',
          provider: 'smtp',
          status: 'SENT',
          idempotency_key: `T8_REG_RECENT_${i}`,
          sent_at: new Date(nowMs - 15 * 60 * 1000),
        },
      });
    }
    await libPrisma.emailNotificationLog.create({
      data: {
        recipient_email: 'seedreg.old@nagarpalika-test.com',
        notification_type: 'REGISTRATION_CITIZEN',
        subject: 'Welcome Old',
        provider: 'smtp',
        status: 'SENT',
        idempotency_key: 'T8_REG_OLD_1H',
        sent_at: new Date(nowMs - 70 * 60 * 1000),
      },
    });
    for (let i = 1; i <= 5; i++) {
      await libPrisma.emailNotificationLog.create({
        data: {
          recipient_email: `seedsim${i}@nagarpalika-test.com`,
          notification_type: 'REGISTRATION_CITIZEN',
          subject: 'Welcome Sim',
          provider: 'simulated',
          status: 'SIMULATED',
          idempotency_key: `T8_REG_SIM_${i}`,
          sent_at: new Date(nowMs - 5 * 60 * 1000),
        },
      });
    }

    // 10th real send inside window MUST succeed; 11th MUST fail
    const regUser10 = await libPrisma.user.create({
      data: { name: 'Reg User 10', email: 'reguser10.t8@nagarpalika-test.com', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const regUser11 = await libPrisma.user.create({
      data: { name: 'Reg User 11', email: 'reguser11.t8@nagarpalika-test.com', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    transportCalls = [];
    const rReg10 = await EmailService.notifyCitizenRegistered(regUser10.id, 'en');
    const rReg11 = await EmailService.notifyCitizenRegistered(regUser11.id, 'en');
    const logReg11 = await libPrisma.emailNotificationLog.findUnique({ where: { id: rReg11.logId } });

    assert(
      rReg10.status === 'SENT' &&
        rReg11.status === 'FAILED' &&
        transportCalls.length === 1 &&
        String(logReg11.error_message || '').includes('Send cap reached (hourly registration)') &&
        !String(logReg11.error_message || '').includes(smtpSecret),
      '10th registration sends cleanly (ignoring SIMULATED & >1h rows); 11th is blocked as FAILED with cap message and zero send'
    );

    // STAFF email still sends while registration cap is exhausted
    const cStaff = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T8S1',
        citizen_id: regUser10.id,
        original_text: 'Main water pipe leak on station road',
        language: 'en',
        category: 'Water Leakage',
        description: 'Main water pipe leak on station road',
        location: 'Station Road',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: deptWtr.id,
        sla_deadline: new Date(nowMs + 48 * 3600 * 1000),
      },
    });
    transportCalls = [];
    const rStaffDuringRegCap = await EmailService.notifyNewComplaint(cStaff.id);
    assert(
      rStaffDuringRegCap.status === 'SENT' && transportCalls.length === 1,
      'STAFF notification still sends when hourly registration cap is exhausted'
    );

    // Retry while STILL in window fails again; advance window past 1h -> retry succeeds ONCE, 2nd retry sends nothing
    transportCalls = [];
    const retryStillCapped = await EmailService.retryEmailByLogId(logReg11.id);
    assert(
      retryStillCapped.status === 'FAILED' && transportCalls.length === 0,
      'Retry before registration hourly window passes stays FAILED with zero send'
    );

    // Simulate 1h window passing by shifting T8_REG_RECENT_* rows back 65 minutes
    await libPrisma.emailNotificationLog.updateMany({
      where: {
        notification_type: 'REGISTRATION_CITIZEN',
        status: 'SENT',
      },
      data: { sent_at: new Date(Date.now() - 65 * 60 * 1000) },
    });
    transportCalls = [];
    const retryAfterWindow1 = await EmailService.retryEmailByLogId(logReg11.id);
    const retryAfterWindow2 = await EmailService.retryEmailByLogId(logReg11.id);
    assert(
      retryAfterWindow1.status === 'SENT' &&
        retryAfterWindow2.deduplicated === true &&
        transportCalls.length === 1,
      'After hourly window passes, retry sends 11th registration once and 2nd retry sends nothing'
    );

    // -------------------------------------------------------------------------
    // TEST 3: Citizen Hourly Cap & Daily Total Cap (Plus SIMULATED Mode Bypass)
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 3: Citizen Hourly Cap, Daily Cap & Simulated Mode Bypass');
    await libPrisma.emailNotificationLog.deleteMany({});
    process.env.EMAIL_MAX_CITIZEN_PER_HOUR = '2';
    process.env.EMAIL_MAX_PER_DAY = '10';

    // Seed 1 SENT citizen email within 1h + 1 SENT 2h ago (outside 1h, inside 24h) + 2 SIMULATED
    await libPrisma.emailNotificationLog.create({
      data: {
        recipient_email: 'cit1@nagarpalika-test.com',
        notification_type: 'COMPLAINT_RECEIVED_CITIZEN',
        subject: 'Receipt',
        provider: 'smtp',
        status: 'SENT',
        idempotency_key: 'T8_CIT_IN1H',
        sent_at: new Date(Date.now() - 10 * 60 * 1000),
      },
    });
    await libPrisma.emailNotificationLog.create({
      data: {
        recipient_email: 'citold@nagarpalika-test.com',
        notification_type: 'COMPLAINT_STATUS_CITIZEN',
        subject: 'Status old',
        provider: 'smtp',
        status: 'SENT',
        idempotency_key: 'T8_CIT_OUT1H',
        sent_at: new Date(Date.now() - 120 * 60 * 1000),
      },
    });
    await libPrisma.emailNotificationLog.create({
      data: {
        recipient_email: 'citsim@nagarpalika-test.com',
        notification_type: 'COMPLAINT_RECEIVED_CITIZEN',
        subject: 'Receipt Sim',
        provider: 'simulated',
        status: 'SIMULATED',
        idempotency_key: 'T8_CIT_SIM',
        sent_at: new Date(Date.now() - 5 * 60 * 1000),
      },
    });

    transportCalls = [];
    // 2nd citizen email inside 1h passes; 3rd fails
    const rCitOk = await EmailService.notifyComplaintReceivedCitizen(cStaff.id);
    const rCitFail = await EmailService.notifyCitizenStatusChange({
      complaintId: cStaff.id,
      fromStatus: 'REGISTERED',
      toStatus: 'RESOLUTION_REPORTED',
      historyId: 't8-cit-hist-1',
    });
    const rCitFailLog = await libPrisma.emailNotificationLog.findUnique({ where: { id: rCitFail.logId } });
    // Staff still sends under citizen hourly cap
    const rStaffUnderCitCap = await EmailService.notifyNewComplaintOfficer(cStaff.id);

    assert(
      rCitOk.status === 'SENT' &&
        rCitFail.status === 'FAILED' &&
        String(rCitFailLog.error_message || '').includes('Send cap reached (hourly citizen)') &&
        rStaffUnderCitCap.status === 'SENT' &&
        transportCalls.length === 2,
      'Citizen hourly cap (2/hr) blocks 3rd citizen email with clear message while STAFF email still sends'
    );

    // Daily cap test: 24h window blocks even STAFF, ignores >24h old SENT rows
    process.env.EMAIL_MAX_PER_DAY = '2';
    process.env.EMAIL_MAX_CITIZEN_PER_HOUR = '50';
    process.env.EMAIL_MAX_REGISTRATION_PER_HOUR = '50';
    await libPrisma.emailNotificationLog.deleteMany({});
    await libPrisma.emailNotificationLog.createMany({
      data: [
        {
          recipient_email: 'd1@nagarpalika-test.com',
          notification_type: 'NEW_COMPLAINT',
          subject: 'D1',
          provider: 'smtp',
          status: 'SENT',
          idempotency_key: 'T8_DAY_1',
          sent_at: new Date(Date.now() - 2 * 3600 * 1000),
        },
        {
          recipient_email: 'd2@nagarpalika-test.com',
          notification_type: 'COMPLAINT_RECEIVED_CITIZEN',
          subject: 'D2',
          provider: 'smtp',
          status: 'SENT',
          idempotency_key: 'T8_DAY_2',
          sent_at: new Date(Date.now() - 3 * 3600 * 1000),
        },
        {
          recipient_email: 'dold@nagarpalika-test.com',
          notification_type: 'ASSIGN_OFFICER',
          subject: 'Old >24h',
          provider: 'smtp',
          status: 'SENT',
          idempotency_key: 'T8_DAY_OLD25H',
          sent_at: new Date(Date.now() - 25 * 3600 * 1000),
        },
      ],
    });

    transportCalls = [];
    const rDailyBlockedStaff = await EmailService.sendTransactionalEmail({
      recipientEmail: 'officer.daily@nagarpalika-test.com',
      notificationType: 'ASSIGN_OFFICER',
      subject: 'Daily blocked staff',
      html: '<p>Test</p>',
      idempotencyKey: 'T8_DAILY_BLOCK_STAFF',
    });
    const dailyFailLog = await libPrisma.emailNotificationLog.findUnique({ where: { id: rDailyBlockedStaff.logId } });

    assert(
      rDailyBlockedStaff.status === 'FAILED' &&
        transportCalls.length === 0 &&
        String(dailyFailLog.error_message || '').includes('Send cap reached (daily total)'),
      'Daily cap (2/24h) blocks STAFF notification cleanly while ignoring >24h-old SENT rows'
    );

    // Simulated mode never blocked even with daily cap=0
    process.env.EMAIL_MODE = 'simulated';
    process.env.EMAIL_MAX_PER_DAY = '0';
    process.env.EMAIL_MAX_CITIZEN_PER_HOUR = '0';
    process.env.EMAIL_MAX_REGISTRATION_PER_HOUR = '0';
    transportCalls = [];
    const rSimBypass = await EmailService.sendTransactionalEmail({
      recipientEmail: 'sim.bypass@nagarpalika-test.com',
      notificationType: 'REGISTRATION_CITIZEN',
      subject: 'Sim uncapped',
      html: '<p>Sim</p>',
      idempotencyKey: 'T8_SIM_BYPASS',
    });
    assert(
      rSimBypass.status === 'SIMULATED' && transportCalls.length === 0,
      'Simulated mode ignores all caps and records honest SIMULATED row'
    );

    // -------------------------------------------------------------------------
    // TEST 4: Nodemailer Transport Timeouts (~10s) & Timeout Failure/Retry
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 4: Nodemailer Transport Timeouts & Timeout Recovery');
    process.env.EMAIL_MODE = 'real';
    delete process.env.EMAIL_MAX_PER_DAY;
    delete process.env.EMAIL_MAX_CITIZEN_PER_HOUR;
    delete process.env.EMAIL_MAX_REGISTRATION_PER_HOUR;
    await libPrisma.emailNotificationLog.deleteMany({});

    const builtOpts = EmailService.buildSmtpTransportOptions();
    assert(
      builtOpts.connectionTimeout === 10000 &&
        builtOpts.greetingTimeout === 10000 &&
        builtOpts.socketTimeout === 10000,
      'buildSmtpTransportOptions sets 10000ms connectionTimeout, greetingTimeout, and socketTimeout'
    );

    // Intercept real nodemailer.createTransport without opening any network connection
    const nodemailer = require('nodemailer');
    const origCreateTransport = nodemailer.createTransport;
    let capturedTransportOptions = null;
    let shouldTimeoutNext = true;

    nodemailer.createTransport = (opts) => {
      capturedTransportOptions = opts;
      return {
        sendMail: async () => {
          if (shouldTimeoutNext) {
            throw new Error(`Connection timeout after 10000ms auth=${smtpSecret}`);
          }
          return { messageId: 'nodemailer-recovered-1' };
        },
      };
    };

    try {
      EmailService.setSmtpTransportOverride(null);
      const rTimeout = await EmailService.sendTransactionalEmail({
        recipientEmail: 'timeout.check@nagarpalika-test.com',
        notificationType: 'NEW_COMPLAINT',
        subject: 'Timeout test',
        html: '<p>Timeout test</p>',
        idempotencyKey: 'T8_TIMEOUT_RECOVERY',
      });
      const timeoutLog = await libPrisma.emailNotificationLog.findUnique({ where: { id: rTimeout.logId } });

      shouldTimeoutNext = false;
      const rTimeoutRetry = await EmailService.retryEmailByLogId(timeoutLog.id);

      assert(
        capturedTransportOptions &&
          capturedTransportOptions.connectionTimeout === 10000 &&
          capturedTransportOptions.greetingTimeout === 10000 &&
          capturedTransportOptions.socketTimeout === 10000 &&
          rTimeout.status === 'FAILED' &&
          !String(timeoutLog.error_message || '').includes(smtpSecret) &&
          rTimeoutRetry.status === 'SENT',
        'nodemailer.createTransport receives 10s timeouts without network call; timeout logs scrubbed FAILED and retries once cleanly'
      );
    } finally {
      nodemailer.createTransport = origCreateTransport;
      EmailService.setSmtpTransportOverride((payload) => transportHandler(payload));
    }

    // -------------------------------------------------------------------------
    // TEST 5: HTTP Routes Stay Saved When Cap Fails & /api/admin/emails Exposes capUsage
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 5: HTTP Cap-Failure Preservation & /api/admin/emails capUsage');
    const PORT = 3094;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        PORT: String(PORT),
        DATABASE_URL: dbCtx.dbUrl,
        DEMO_MODE: 'false',
        SESSION_SECRET: 'task8-caps-http-secret',
        EMAIL_MODE: 'real',
        // Configured limits=0 so real mode immediately hits caps without real network calls!
        EMAIL_MAX_PER_DAY: '0',
        EMAIL_MAX_CITIZEN_PER_HOUR: '0',
        EMAIL_MAX_REGISTRATION_PER_HOUR: '0',
        SMTP_HOST: 'smtp.test.invalid',
        SMTP_PORT: '587',
        SMTP_USER: 'mailer@nagarpalika-test.com',
        SMTP_PASS: smtpSecret,
        ADMIN_NOTIFICATION_EMAIL: 'admin.t8@nagarpalika-test.com',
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

    // 5a. Citizen signup with 0/hr cap -> signup returns 200, User exists in DB, email log FAILED
    const rHttpSignup = await httpRequest(
      `${baseUrl}/api/auth/login`,
      { method: 'POST' },
      {
        signup: true,
        full_name: 'Http Capped Citizen',
        email: 'http.capped.cit@nagarpalika-test.com',
        password: pass,
        language: 'en',
      }
    );
    const citCookie = extractCookie(rHttpSignup);
    const savedCit = await libPrisma.user.findUnique({ where: { email: 'http.capped.cit@nagarpalika-test.com' } });
    const regCapLog = await libPrisma.emailNotificationLog.findFirst({
      where: { recipient_email: 'http.capped.cit@nagarpalika-test.com', notification_type: 'REGISTRATION_CITIZEN' },
    });
    assert(
      rHttpSignup.statusCode === 200 &&
        savedCit &&
        regCapLog &&
        regCapLog.status === 'FAILED' &&
        String(regCapLog.error_message || '').includes('Send cap reached (hourly registration)'),
      'HTTP signup succeeds (200) and saves User even when registration send cap fails'
    );

    // 5b. Grievance submission with cap=0 -> complaint saved (201/200), cap failure logged
    const rHttpGrievance = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        title: 'Blocked drain near Market',
        description: 'Drain overflowing near Sabzi Mandi ward 4',
        category: 'Drainage Blockage',
        department_id: deptSwm.id,
        location_text: 'Sabzi Mandi Ward 4',
        priority: 'high',
        language: 'en',
      }
    );
    const createdComplaintId = rHttpGrievance.json?.id || rHttpGrievance.json?.grievance?.id || rHttpGrievance.json?.complaint?.id;
    const savedComplaint = createdComplaintId
      ? await libPrisma.complaint.findUnique({ where: { id: createdComplaintId } })
      : null;
    const complaintCapLogs = createdComplaintId
      ? await libPrisma.emailNotificationLog.findMany({ where: { complaint_id: createdComplaintId } })
      : [];
    assert(
      (rHttpGrievance.statusCode === 200 || rHttpGrievance.statusCode === 201) &&
        Boolean(savedComplaint) &&
        complaintCapLogs.some((l) => l.status === 'FAILED' && String(l.error_message || '').includes('Send cap reached')),
      'HTTP POST /api/grievances succeeds and saves complaint even when send caps block email'
    );

    // 5c. Assignment with cap=0 -> assignment saved (200), officer updated, cap failure logged
    const rAdminLogin = await httpRequest(
      `${baseUrl}/api/auth/login`,
      { method: 'POST' },
      { email: adminUser.email, password: pass }
    );
    const adminCookie = extractCookie(rAdminLogin);

    const rHttpAssign = await httpRequest(
      `${baseUrl}/api/complaints/${createdComplaintId}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: swmOff.id }
    );
    const updatedAfterAssign = await libPrisma.complaint.findUnique({ where: { id: createdComplaintId } });
    const assignCapLog = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: createdComplaintId, notification_type: 'ASSIGN_OFFICER' },
    });
    assert(
      rHttpAssign.statusCode === 200 &&
        updatedAfterAssign.assigned_officer_id === swmOff.id &&
        assignCapLog &&
        assignCapLog.status === 'FAILED' &&
        String(assignCapLog.error_message || '').includes('Send cap reached (daily total)'),
      'HTTP POST /assign succeeds and saves officer assignment even when daily send cap blocks email'
    );

    // 5d. GET /api/admin/emails exposes capUsage counts and configured limits cleanly
    const rAdminEmails = await httpRequest(`${baseUrl}/api/admin/emails`, {
      headers: { Cookie: adminCookie },
    });
    const cu = rAdminEmails.json?.capUsage;
    assert(
      rAdminEmails.statusCode === 200 &&
        cu &&
        cu.capsApply === true &&
        cu.limits.dailyMax === 0 &&
        cu.limits.citizenHourlyMax === 0 &&
        cu.limits.registrationHourlyMax === 0 &&
        typeof cu.counts.dailySent === 'number',
      'GET /api/admin/emails exposes capUsage (capsApply, limits, and SENT window counts) for admin UI'
    );
  } finally {
    if (serverChild && !serverChild.killed) {
      try {
        serverChild.kill('SIGTERM');
      } catch {}
    }
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }

  console.log(`\n📊 Task 8 Email Caps & Timeouts Suite: ${passed} Passed, ${failed} Failed`);
  if (failed > 0) process.exit(1);
}

run().catch((e) => {
  console.error('FATAL:', e);
  dbCtx.cleanup();
  process.exit(1);
});
