// JanSahayak AI - Task 6 Citizen Registration Confirmation Email Suite
// Covers:
// 1. Valid new citizen signup (service + HTTP POST /api/auth/login) sends 1 REGISTRATION_CITIZEN email to registrant only, no CC/BCC, no password/token/credential link, plain APP_BASE_URL, 2-line file+track guide, ignore notice, fixed subject
// 2. Missing, invalid, and synthetic addresses send nothing and log SKIPPED_NO_RECIPIENT; signup still succeeds
// 3. Re-signing up with already-registered email returns unchanged 409 response, sends 0 emails, creates 0 new log rows
// 4. Repeated & concurrent calls send strictly ONE email
// 5. Send failure preserves created user & HTTP 200 signup response, scrubs secrets from error_message, and retries once via retryEmailByLogId
// 6. Header injection in name/email cannot alter headers or fixed subject
// 7. Admin-created users & judge/seeded accounts trigger 0 REGISTRATION_CITIZEN emails
// 8. English, Marathi, Hindi & unknown->English fallback
// Runs on isolated temp SQLite DB + fake SMTP transport only.

const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-citizen-reg-db-');

async function run() {
  console.log('📧 Starting Task 6 Citizen Registration Confirmation Email Tests...\n');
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
    libCtx = compileLibToTemp('jansahayak-citizen-reg-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const { CITIZEN_REGISTRATION_COPY } = require(path.join(outDir, 'src/lib/services/email-templates.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));

    let transportCalls = [];
    let transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-reg-${transportCalls.length}` };
    };
    const origHandler = transportHandler;
    EmailService.setSmtpTransportOverride((payload) => transportHandler(payload));

    const smtpSecret = 'TOP_SECRET_TASK6_SMTP_PASS';
    const appBaseUrl = 'http://127.0.0.1:3097';
    process.env.EMAIL_MODE = 'real';
    process.env.ADMIN_NOTIFICATION_EMAIL = 'main.admin.t6@nagarpalika-test.com';
    process.env.APP_BASE_URL = appBaseUrl;
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = smtpSecret;
    process.env.EMAIL_FROM = 'JanSahayak <mailer@nagarpalika-test.com>';

    // -------------------------------------------------------------------------
    // TEST 1: Direct Service Registration Email, Fixed Subject & Privacy Content
    // -------------------------------------------------------------------------
    console.log('📋 Test 1: Service REGISTRATION_CITIZEN Privacy Content & Fixed Subject');
    const passSecret = 'SecretCitPass#987';
    const regUser = await libPrisma.user.create({
      data: {
        name: 'Ananya Deshpande',
        email: 'ananya.reg@nagarpalika-test.com',
        role: 'CITIZEN',
        password_hash: hashPassword(passSecret),
      },
    });
    transportCalls = [];
    const rValid = await EmailService.notifyCitizenRegistered(regUser.id, 'en');
    const logValid = await libPrisma.emailNotificationLog.findUnique({ where: { id: rValid.logId } });

    assert(
      rValid.status === 'SENT' &&
        transportCalls.length === 1 &&
        transportCalls[0].to === 'ananya.reg@nagarpalika-test.com' &&
        !transportCalls[0].cc &&
        !transportCalls[0].bcc &&
        transportCalls[0].subject === '[JanSahayak AI] Citizen Account Registered' &&
        logValid.complaint_id === null &&
        logValid.notification_type === 'REGISTRATION_CITIZEN' &&
        !transportCalls[0].html.includes(passSecret) &&
        !transportCalls[0].html.includes('password') &&
        !transportCalls[0].html.includes('token=') &&
        !transportCalls[0].html.includes('reset') &&
        transportCalls[0].html.includes(appBaseUrl) &&
        transportCalls[0].html.includes('If this was not you, you can ignore this email. No action is needed.'),
      'Valid citizen registration sends 1 welcome email to registrant only with fixed subject, no secret/token/credential link, plain APP_BASE_URL, and ignore notice'
    );

    // -------------------------------------------------------------------------
    // TEST 2: Missing, Invalid & Synthetic Addresses Log SKIPPED_NO_RECIPIENT
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 2: Missing, Invalid & Synthetic Recipient Skipping');
    const uMissing = await libPrisma.user.create({ data: { name: 'NoMail Citizen', email: '', phone: '9800112233', role: 'CITIZEN' } });
    const uInvalid = await libPrisma.user.create({ data: { name: 'BadMail Citizen', email: 'not-valid-email', role: 'CITIZEN' } });
    const uSynth = await libPrisma.user.create({ data: { name: 'Synth Citizen', email: 'synth.reg@jansahayak.gov.in', role: 'CITIZEN' } });
    transportCalls = [];

    const rMiss = await EmailService.notifyCitizenRegistered(uMissing.id);
    const rInv = await EmailService.notifyCitizenRegistered(uInvalid.id);
    const rSyn = await EmailService.notifyCitizenRegistered(uSynth.id);

    assert(
      rMiss.status === 'SKIPPED_NO_RECIPIENT' &&
        rInv.status === 'SKIPPED_NO_RECIPIENT' &&
        rSyn.status === 'SKIPPED_NO_RECIPIENT' &&
        transportCalls.length === 0,
      'Missing, invalid, and synthetic addresses send 0 emails and log SKIPPED_NO_RECIPIENT'
    );

    // -------------------------------------------------------------------------
    // TEST 3: Repeated & Concurrent Calls + Header Injection Defense
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 3: Concurrency Idempotency & Header Injection Prevention');
    const uConc = await libPrisma.user.create({
      data: {
        name: 'Vikram\r\nBcc: attacker@evil.com',
        email: 'vikram.conc@nagarpalika-test.com',
        role: 'CITIZEN',
        password_hash: hashPassword(passSecret),
      },
    });
    const uHdrBadEmail = await libPrisma.user.create({
      data: {
        name: 'Bad Header Email',
        email: 'inj@nagarpalika-test.com\r\nBcc: evil@attacker.com',
        role: 'CITIZEN',
      },
    });
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      await new Promise((r) => setTimeout(r, 30));
      return { ok: true, messageId: `mock-conc-reg-${transportCalls.length}` };
    };
    const [cA, cB, cC] = await Promise.all([
      EmailService.notifyCitizenRegistered(uConc.id, 'en'),
      EmailService.notifyCitizenRegistered(uConc.id, 'en'),
      EmailService.notifyCitizenRegistered(uConc.id, 'en'),
    ]);
    const rSeq = await EmailService.notifyCitizenRegistered(uConc.id, 'en');
    const rBadHdrEmail = await EmailService.notifyCitizenRegistered(uHdrBadEmail.id, 'en');
    transportHandler = origHandler;

    assert(
      [cA, cB, cC].filter((r) => !r.deduplicated && r.status === 'SENT').length === 1 &&
        rSeq.deduplicated === true &&
        transportCalls.length === 1 &&
        transportCalls[0].subject === '[JanSahayak AI] Citizen Account Registered' &&
        !transportCalls[0].cc &&
        !transportCalls[0].bcc &&
        !/[\r\n]/.test(transportCalls[0].subject) &&
        !/[\r\n]/.test(transportCalls[0].to) &&
        rBadHdrEmail.status === 'SKIPPED_NO_RECIPIENT',
      'Concurrent & repeated calls send 1 email cleanly and header injection attempts cannot alter subject or headers'
    );

    // -------------------------------------------------------------------------
    // TEST 4: Marathi, Hindi, English & Fallback + Failure Retry Isolation
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 4: EN / MR / HI / Fallback & Failure Retry Recovery');
    const uMr = await libPrisma.user.create({ data: { name: 'स्नेहा कुलकर्णी', email: 'sneha.mr@nagarpalika-test.com', role: 'CITIZEN' } });
    const uHi = await libPrisma.user.create({ data: { name: 'राहुल शर्मा', email: 'rahul.hi@nagarpalika-test.com', role: 'CITIZEN' } });
    const uFb = await libPrisma.user.create({ data: { name: 'Jean Pierre', email: 'jean.fb@nagarpalika-test.com', role: 'CITIZEN' } });
    transportCalls = [];

    await EmailService.notifyCitizenRegistered(uMr.id, 'mr');
    await EmailService.notifyCitizenRegistered(uHi.id, 'hi');
    await EmailService.notifyCitizenRegistered(uFb.id, 'fr');

    const [mMr, mHi, mFb] = transportCalls;
    assert(
      mMr.subject === '[JanSahayak AI] नागरिक खाते नोंदणी पूर्ण' &&
        mMr.html.includes('तुमचे नागरिक खाते तयार केले आहे') &&
        mHi.subject === '[JanSahayak AI] नागरिक खाता पंजीकरण पूर्ण' &&
        mHi.html.includes('आपका नागरिक खाता बना दिया गया है') &&
        mHi.html.includes('जनसहायक AI') &&
        CITIZEN_REGISTRATION_COPY.hi.footerNote === 'यह जनसहायक AI की ओर से स्वचालित पंजीकरण पुष्टि है।' &&
        mHi.html.includes(CITIZEN_REGISTRATION_COPY.hi.footerNote) &&
        mFb.subject === '[JanSahayak AI] Citizen Account Registered' &&
        mFb.html.includes('If this was not you, you can ignore this email. No action is needed.'),
      'Marathi, Hindi, and unknown->English fallback templates render accurately'
    );

    // Failure -> secret scrubbing -> single retry
    const uFail = await libPrisma.user.create({ data: { name: 'Retry User', email: 'retry.reg@nagarpalika-test.com', role: 'CITIZEN' } });
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: false, error: `SMTP failure with pass=${smtpSecret}` };
    };
    const rFail = await EmailService.notifyCitizenRegistered(uFail.id, 'en');
    const failLog = await libPrisma.emailNotificationLog.findUnique({ where: { id: rFail.logId } });

    transportCalls = [];
    transportHandler = origHandler;
    const retry1 = await EmailService.retryEmailByLogId(failLog.id);
    const retry2 = await EmailService.retryEmailByLogId(failLog.id);

    assert(
      rFail.status === 'FAILED' &&
        failLog.status === 'FAILED' &&
        !String(failLog.error_message || '').includes(smtpSecret) &&
        retry1.status === 'SENT' &&
        retry2.deduplicated === true &&
        transportCalls.length === 1 &&
        transportCalls[0].to === 'retry.reg@nagarpalika-test.com',
      'Send failure logs scrubbed FAILED error and retries exactly once via retryEmailByLogId'
    );

    // -------------------------------------------------------------------------
    // TEST 5: Real HTTP /api/auth/login & Admin Account Provisioning Exclusion
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 5: Isolated Next.js HTTP Signup, Duplicate 409 Parity, Language & Non-Signup Exclusion');
    const adminPass = 'AdminRegTest#2026';
    const adminEmail = 'admin.reg.t6@jansahayak.gov.in';
    await libPrisma.user.upsert({
      where: { email: adminEmail },
      update: { password_hash: hashPassword(adminPass), role: 'ADMIN', name: 'Admin T6' },
      create: { name: 'Admin T6', email: adminEmail, role: 'ADMIN', password_hash: hashPassword(adminPass) },
    });

    const PORT = 3097;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        PORT: String(PORT),
        DATABASE_URL: dbCtx.dbUrl,
        DEMO_MODE: 'false',
        SESSION_SECRET: 'task6-citizen-reg-secret',
        EMAIL_MODE: 'simulated',
        ADMIN_NOTIFICATION_EMAIL: 'main.admin.t6@nagarpalika-test.com',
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

    // 5a: HTTP citizen signup (Marathi + real non-synthetic email) -> unchanged 200 shape + 1 SIMULATED log
    const httpEmail1 = 'citizen.http1@nagarpalika-test.com';
    const rSignup1 = await httpRequest(
      `${baseUrl}/api/auth/login`,
      { method: 'POST' },
      { email: httpEmail1, password: 'CitPassword#1', signup: true, full_name: 'Neha Joshi', language: 'mr' }
    );
    const logsHttp1 = await libPrisma.emailNotificationLog.findMany({
      where: { recipient_email: httpEmail1, notification_type: 'REGISTRATION_CITIZEN' },
    });
    assert(
      rSignup1.statusCode === 200 &&
        rSignup1.json?.success === true &&
        rSignup1.json?.authMode === 'HASHED_SIGNUP_SESSION' &&
        rSignup1.json?.user?.role === 'CITIZEN' &&
        rSignup1.json?.redirectUrl === '/' &&
        logsHttp1.length === 1 &&
        logsHttp1[0].status === 'SIMULATED' &&
        logsHttp1[0].cc === null &&
        String(logsHttp1[0].html_preview || '').includes('तुमचे नागरिक खाते तयार केले आहे'),
      'HTTP citizen signup preserves exact 200 response contract and creates 1 Marathi REGISTRATION_CITIZEN log'
    );

    // 5b: Duplicate email signup -> identical 409 response & 0 new logs / emails
    const rDupSignup = await httpRequest(
      `${baseUrl}/api/auth/login`,
      { method: 'POST' },
      { email: httpEmail1, password: 'DifferentPassword#2', signup: true, full_name: 'Attacker Enum' }
    );
    const logsAfterDup = await libPrisma.emailNotificationLog.findMany({
      where: { recipient_email: httpEmail1, notification_type: 'REGISTRATION_CITIZEN' },
    });
    assert(
      rDupSignup.statusCode === 409 &&
        rDupSignup.json?.error === 'Account already exists with this email.' &&
        logsAfterDup.length === 1,
      'Duplicate signup returns identical 409 error and creates zero new email logs'
    );

    // 5c: HTTP synthetic signup succeeds cleanly with SKIPPED_NO_RECIPIENT
    const rSynthSignup = await httpRequest(
      `${baseUrl}/api/auth/login`,
      { method: 'POST' },
      { email: 'http.synth.t6@jansahayak.gov.in', password: 'CitPassword#3', signup: true, full_name: 'Synth HTTP' }
    );
    const synthLog = await libPrisma.emailNotificationLog.findFirst({
      where: { recipient_email: 'http.synth.t6@jansahayak.gov.in', notification_type: 'REGISTRATION_CITIZEN' },
    });
    assert(
      rSynthSignup.statusCode === 200 && synthLog?.status === 'SKIPPED_NO_RECIPIENT',
      'Synthetic email HTTP signup still returns 200 and logs SKIPPED_NO_RECIPIENT'
    );

    // 5d: Admin-created citizen account & seeded account logins trigger ZERO REGISTRATION_CITIZEN emails
    const admLogin = await httpRequest(
      `${baseUrl}/api/auth/login`,
      { method: 'POST' },
      { email: adminEmail, password: adminPass }
    );
    const admCookie = (admLogin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const rAdminCreateCit = await httpRequest(
      `${baseUrl}/api/admin-accounts`,
      { method: 'POST', headers: { Cookie: admCookie } },
      { full_name: 'Admin Provisioned User', email: 'prov.cit.t6@nagarpalika-test.com', password: 'ProvPass#123', post: 'grievance_desk' }
    );
    const provRegLogs = await libPrisma.emailNotificationLog.count({
      where: { recipient_email: 'prov.cit.t6@nagarpalika-test.com', notification_type: 'REGISTRATION_CITIZEN' },
    });
    const adminLoginRegLogs = await libPrisma.emailNotificationLog.count({
      where: { recipient_email: adminEmail, notification_type: 'REGISTRATION_CITIZEN' },
    });
    assert(
      rAdminCreateCit.statusCode === 201 && provRegLogs === 0 && adminLoginRegLogs === 0,
      'Admin-created accounts and login of existing seeded accounts trigger 0 REGISTRATION_CITIZEN emails'
    );

    console.log(`\n📊 Task 6 Citizen Registration Email Suite: ${passed} Passed, ${failed} Failed`);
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
