// JanSahayak AI - Task 9 Concurrent Notifications, In-Flight Pending Cap & Citizen Daily Budget Suite
// Covers:
// 1. Latency under ~1500ms delayed fake SMTP (EMAIL_MODE=real): POST /api/grievances, POST /api/complaints/register-confirmed,
//    POST /api/complaints/[id]/assign, POST /api/complaints, PUT /api/grievances each complete in ~1 send (< 2.2x)
// 2. Preserved recipients, counts & deduplication (CaseOrchestrator Assignment -> Officer dedup keeps strictly 1 officer email)
// 3. 20 parallel HTTP submissions: all succeed, zero duplicates, zero "database is locked" or unique constraint errors
// 4. Isolated single-recipient SMTP failure never breaks sibling notifications, response status, or saved records
// 5. Parallel requests at limit - 1 count in-flight PENDING (<2m) to prevent overshoot; stale PENDING (>2m) is ignored
// 6. EMAIL_MAX_CITIZEN_PER_DAY (default 250) caps combined REGISTRATION + CITIZEN while reserving remaining budget for STAFF;
//    simulated mode remains unaffected.
// Isolated temp SQLite DB + loopback fake SMTP + fake transport only (zero live emails, zero dev.db mutation).

const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t9-conc-db-');

function extractCookie(res) {
  const sc = res?.headers?.['set-cookie'];
  if (!sc) return '';
  const arr = Array.isArray(sc) ? sc : [sc];
  return arr.map((c) => String(c).split(';')[0]).join('; ');
}

function startLoopbackFakeSmtp(delayRef, failRecipientRef) {
  const deliveries = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let rcpts = [];
    let mailFrom = '';

    socket.write('220 loopback.fake.smtp ESMTP\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (inData) {
        const endIdx = buffer.indexOf('\r\n.\r\n');
        if (endIdx !== -1) {
          inData = false;
          buffer = buffer.slice(endIdx + 5);
          const delayMs = delayRef.ms;
          const failTarget = (failRecipientRef.email || '').toLowerCase();
          const shouldFail = failTarget && rcpts.some((r) => r.toLowerCase().includes(failTarget));
          if (!shouldFail) {
            deliveries.push({ mailFrom, rcpts: [...rcpts], ts: Date.now() });
          }
          setTimeout(() => {
            if (!socket.destroyed) {
              socket.write(shouldFail ? '451 4.3.0 Simulated single-recipient SMTP failure\r\n' : '250 2.0.0 OK queued\r\n');
            }
          }, delayMs);
        }
        return;
      }

      let nl;
      while ((nl = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        const upper = line.toUpperCase();

        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-loopback.fake.smtp\r\n250 AUTH PLAIN LOGIN\r\n');
        } else if (upper.startsWith('AUTH ')) {
          socket.write(upper.includes('LOGIN') ? '334 VXNlcm5hbWU6\r\n' : '235 2.7.0 Authentication successful\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          mailFrom = line.slice(10).trim();
          rcpts = [];
          socket.write('250 2.1.0 Ok\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          rcpts.push(line.slice(8).trim());
          socket.write('250 2.1.5 Ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          const endIdx = buffer.indexOf('\r\n.\r\n');
          if (endIdx !== -1) {
            inData = false;
            buffer = buffer.slice(endIdx + 5);
            const delayMs = delayRef.ms;
            const failTarget = (failRecipientRef.email || '').toLowerCase();
            const shouldFail = failTarget && rcpts.some((r) => r.toLowerCase().includes(failTarget));
            if (!shouldFail) {
              deliveries.push({ mailFrom, rcpts: [...rcpts], ts: Date.now() });
            }
            setTimeout(() => {
              if (!socket.destroyed) {
                socket.write(shouldFail ? '451 4.3.0 Simulated single-recipient SMTP failure\r\n' : '250 2.0.0 OK queued\r\n');
              }
            }, delayMs);
          }
          break;
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else if (upper === 'NOOP' || upper === 'RSET') {
          socket.write('250 2.0.0 Ok\r\n');
        } else {
          socket.write('235 2.7.0 Ok\r\n');
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, deliveries }));
  });
}

async function run() {
  console.log('⚡ Starting Task 9 Email Concurrency, In-Flight Pending Cap & Staff Reserve Tests...\n');
  let passed = 0;
  let failed = 0;
  let libCtx = null;
  let serverChild = null;
  const delayRef = { ms: 1500 };
  const failRecipientRef = { email: '' };
  const smtp = await startLoopbackFakeSmtp(delayRef, failRecipientRef);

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
    libCtx = compileLibToTemp('jansahayak-t9-conc-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService, getEmailSendCapsConfig } = require(path.join(outDir, 'src/lib/services/email-service.js'));

    // -------------------------------------------------------------------------
    // PART B & C SERVICE TESTS: In-Flight PENDING (<2m vs >2m) & EMAIL_MAX_CITIZEN_PER_DAY
    // -------------------------------------------------------------------------
    console.log('📋 Part 1: In-Flight PENDING Window, Race Guard & EMAIL_MAX_CITIZEN_PER_DAY Reserve');
    delete process.env.EMAIL_MAX_PER_DAY;
    delete process.env.EMAIL_MAX_CITIZEN_PER_DAY;
    delete process.env.EMAIL_MAX_CITIZEN_PER_HOUR;
    delete process.env.EMAIL_MAX_REGISTRATION_PER_HOUR;
    const defaultCfg = getEmailSendCapsConfig();
    assert(
      defaultCfg.dailyMax === 400 && defaultCfg.citizenDailyMax === 250,
      'Default EMAIL_MAX_CITIZEN_PER_DAY is 250 out of 400 EMAIL_MAX_PER_DAY (reserving 150 for STAFF)'
    );

    process.env.EMAIL_MODE = 'real';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = 'Task9SecretPass';
    process.env.ADMIN_NOTIFICATION_EMAIL = 'admin.t9@nagarpalika-test.com';
    process.env.APP_BASE_URL = 'http://127.0.0.1:3093';

    let fakeCalls = [];
    let fakeDelay = 0;
    EmailService.setSmtpTransportOverride(async (payload) => {
      if (fakeDelay > 0) await new Promise((r) => setTimeout(r, fakeDelay));
      fakeCalls.push(payload);
      return { ok: true, messageId: `mock-t9-${fakeCalls.length}` };
    });

    // Test 1b: Concurrent requests at limit - 1 count in-flight PENDING (<2m) + ignore stale PENDING (>2m)
    await libPrisma.emailNotificationLog.deleteMany({});
    process.env.EMAIL_MAX_PER_DAY = '100';
    process.env.EMAIL_MAX_CITIZEN_PER_DAY = '100';
    process.env.EMAIL_MAX_REGISTRATION_PER_HOUR = '3';
    process.env.EMAIL_MAX_CITIZEN_PER_HOUR = '50';

    const nowMs = Date.now();
    // Seed 2 SENT in last hour + 2 stale PENDING created 3 minutes ago (ignored!)
    for (let i = 1; i <= 2; i++) {
      await libPrisma.emailNotificationLog.create({
        data: {
          recipient_email: `sentreg${i}@nagarpalika-test.com`,
          notification_type: 'REGISTRATION_CITIZEN',
          subject: 'Sent reg',
          provider: 'smtp',
          status: 'SENT',
          idempotency_key: `T9_SENT_REG_${i}`,
          sent_at: new Date(nowMs - 5 * 60 * 1000),
        },
      });
      await libPrisma.emailNotificationLog.create({
        data: {
          recipient_email: `stalepending${i}@nagarpalika-test.com`,
          notification_type: 'REGISTRATION_CITIZEN',
          subject: 'Stale pending',
          provider: 'smtp',
          status: 'PENDING',
          idempotency_key: `T9_STALE_PEND_${i}`,
          created_at: new Date(nowMs - 3 * 60 * 1000),
        },
      });
    }

    const pass = 'Task9Conc#2026';
    const parallelUsers = [];
    for (let i = 1; i <= 4; i++) {
      const u = await libPrisma.user.create({
        data: {
          name: `Parallel Reg ${i}`,
          email: `par.reg.${i}.t9@nagarpalika-test.com`,
          role: 'CITIZEN',
          password_hash: hashPassword(pass),
        },
      });
      parallelUsers.push(u);
    }

    fakeDelay = 250;
    fakeCalls = [];
    const parallelRegResults = await Promise.all(
      parallelUsers.map((u) => EmailService.notifyCitizenRegistered(u.id, 'en'))
    );
    const sentRegParallel = parallelRegResults.filter((r) => r.status === 'SENT');
    const cappedRegParallel = parallelRegResults.filter((r) => r.status === 'FAILED');

    // Now test fresh PENDING (<2m) explicitly: clean DB, put 2 SENT + 1 fresh PENDING (<2m), verify 4th call blocks!
    await libPrisma.emailNotificationLog.create({
      data: {
        recipient_email: 'freshpending@nagarpalika-test.com',
        notification_type: 'REGISTRATION_CITIZEN',
        subject: 'Fresh pending',
        provider: 'smtp',
        status: 'PENDING',
        idempotency_key: 'T9_FRESH_PEND',
        created_at: new Date(Date.now() - 30 * 1000),
      },
    });
    process.env.EMAIL_MAX_REGISTRATION_PER_HOUR = '4'; // 2 sent + 1 from above (3 total SENT) + 1 fresh PENDING = 4!
    fakeDelay = 0;
    const extraRegUser = await libPrisma.user.create({
      data: {
        name: 'Extra Reg',
        email: 'extra.reg.t9@nagarpalika-test.com',
        role: 'CITIZEN',
        password_hash: hashPassword(pass),
      },
    });
    const blockedByFreshPending = await EmailService.notifyCitizenRegistered(extraRegUser.id, 'en');

    assert(
      sentRegParallel.length === 1 &&
        cappedRegParallel.length === 3 &&
        fakeCalls.length === 1 &&
        blockedByFreshPending.status === 'FAILED' &&
        String(blockedByFreshPending.error || '').includes('Send cap reached (hourly registration)'),
      'Parallel sends at limit - 1 allow strictly 1 send (stale >2m PENDING ignored; fresh <2m PENDING blocks overflow)'
    );

    // Test 1c: Combined EMAIL_MAX_CITIZEN_PER_DAY blocks both REGISTRATION & CITIZEN while STAFF sends up to EMAIL_MAX_PER_DAY
    await libPrisma.emailNotificationLog.deleteMany({});
    process.env.EMAIL_MAX_PER_DAY = '5';
    process.env.EMAIL_MAX_CITIZEN_PER_DAY = '3';
    process.env.EMAIL_MAX_CITIZEN_PER_HOUR = '50';
    process.env.EMAIL_MAX_REGISTRATION_PER_HOUR = '50';
    fakeCalls = [];

    const comb1 = await EmailService.sendTransactionalEmail({
      recipientEmail: 'comb.reg1@nagarpalika-test.com',
      notificationType: 'REGISTRATION_CITIZEN',
      subject: 'Reg 1',
      html: '<p>R1</p>',
      idempotencyKey: 'T9_COMB_1',
    });
    const comb2 = await EmailService.sendTransactionalEmail({
      recipientEmail: 'comb.cit1@nagarpalika-test.com',
      notificationType: 'COMPLAINT_RECEIVED_CITIZEN',
      subject: 'Cit 1',
      html: '<p>C1</p>',
      idempotencyKey: 'T9_COMB_2',
    });
    const comb3 = await EmailService.sendTransactionalEmail({
      recipientEmail: 'comb.cit2@nagarpalika-test.com',
      notificationType: 'COMPLAINT_STATUS_CITIZEN',
      subject: 'Cit 2',
      html: '<p>C2</p>',
      idempotencyKey: 'T9_COMB_3',
    });
    const combBlockedCit = await EmailService.sendTransactionalEmail({
      recipientEmail: 'comb.cit3@nagarpalika-test.com',
      notificationType: 'COMPLAINT_STATUS_CITIZEN',
      subject: 'Cit 3 blocked',
      html: '<p>C3</p>',
      idempotencyKey: 'T9_COMB_BLOCK_CIT',
    });
    const combBlockedReg = await EmailService.sendTransactionalEmail({
      recipientEmail: 'comb.reg2@nagarpalika-test.com',
      notificationType: 'REGISTRATION_CITIZEN',
      subject: 'Reg 2 blocked',
      html: '<p>R2</p>',
      idempotencyKey: 'T9_COMB_BLOCK_REG',
    });
    // Staff still gets 4th & 5th sends out of 5 daily total!
    const staff4 = await EmailService.sendTransactionalEmail({
      recipientEmail: 'staff4@nagarpalika-test.com',
      notificationType: 'NEW_COMPLAINT',
      subject: 'Staff 4',
      html: '<p>S4</p>',
      idempotencyKey: 'T9_STAFF_4',
    });
    const staff5 = await EmailService.sendTransactionalEmail({
      recipientEmail: 'staff5@nagarpalika-test.com',
      notificationType: 'ASSIGN_OFFICER',
      subject: 'Staff 5',
      html: '<p>S5</p>',
      idempotencyKey: 'T9_STAFF_5',
    });
    const staff6Blocked = await EmailService.sendTransactionalEmail({
      recipientEmail: 'staff6@nagarpalika-test.com',
      notificationType: 'NEW_COMPLAINT',
      subject: 'Staff 6 blocked at daily max',
      html: '<p>S6</p>',
      idempotencyKey: 'T9_STAFF_6_BLOCKED',
    });

    // Simulated mode bypasses EMAIL_MAX_CITIZEN_PER_DAY
    process.env.EMAIL_MODE = 'simulated';
    const simBypassCombined = await EmailService.sendTransactionalEmail({
      recipientEmail: 'sim.comb@nagarpalika-test.com',
      notificationType: 'REGISTRATION_CITIZEN',
      subject: 'Sim uncapped',
      html: '<p>Sim</p>',
      idempotencyKey: 'T9_SIM_COMB',
    });

    assert(
      comb1.status === 'SENT' &&
        comb2.status === 'SENT' &&
        comb3.status === 'SENT' &&
        combBlockedCit.status === 'FAILED' &&
        combBlockedReg.status === 'FAILED' &&
        String(combBlockedCit.error || '').includes('Send cap reached (daily citizen & registration)') &&
        String(combBlockedReg.error || '').includes('Send cap reached (daily citizen & registration)') &&
        staff4.status === 'SENT' &&
        staff5.status === 'SENT' &&
        staff6Blocked.status === 'FAILED' &&
        String(staff6Blocked.error || '').includes('Send cap reached (daily total)') &&
        simBypassCombined.status === 'SIMULATED' &&
        fakeCalls.length === 5,
      'EMAIL_MAX_CITIZEN_PER_DAY blocks combined citizen+registration at 3/3 while STAFF sends 2 more up to 5/5 daily total (simulated uncapped)'
    );

    // Reset EmailService override before launching HTTP server tests
    EmailService.setSmtpTransportOverride(null);

    // -------------------------------------------------------------------------
    // PART 2: PRODUCTION HTTP SERVER LATENCY, DEDUP, ISOLATED FAILURE & 20-PARALLEL STORM
    // -------------------------------------------------------------------------
    console.log('\n📋 Part 2: HTTP Concurrency Latency (~1500ms SMTP), Deduplication, Failure Isolation & 20 Parallel Submissions');
    await libPrisma.emailNotificationLog.deleteMany({});

    const adminUser = await libPrisma.user.upsert({
      where: { email: 'admin.login.t9@nagarpalika-test.com' },
      update: { role: 'ADMIN', password_hash: hashPassword(pass) },
      create: { name: 'Admin T9', email: 'admin.login.t9@nagarpalika-test.com', role: 'ADMIN', password_hash: hashPassword(pass) },
    });
    const citUser = await libPrisma.user.upsert({
      where: { email: 'cit.conc.t9@nagarpalika-test.com' },
      update: { role: 'CITIZEN', password_hash: hashPassword(pass), name: 'Citizen T9', phone: '9822990011' },
      create: { name: 'Citizen T9', email: 'cit.conc.t9@nagarpalika-test.com', phone: '9822990011', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });

    const deptSwm = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    await libPrisma.department.update({
      where: { id: deptSwm.id },
      data: { officer_name: 'SWM Dept Chief T9', officer_email: 'swm.dept.t9@nagarpalika-test.com', verified_at: new Date() },
    });
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_name: 'WTR Dept Chief T9', officer_email: 'wtr.dept.t9@nagarpalika-test.com', verified_at: new Date() },
    });
    const swmOff = await libPrisma.officer.findFirst({ where: { department_id: deptSwm.id } });
    await libPrisma.officer.update({
      where: { id: swmOff.id },
      data: { configured_email: 'swm.field.t9@nagarpalika-test.com', verified_at: new Date() },
    });

    const cleanServerEnv = { ...process.env };
    delete cleanServerEnv.EMAIL_MAX_PER_DAY;
    delete cleanServerEnv.EMAIL_MAX_CITIZEN_PER_DAY;
    delete cleanServerEnv.EMAIL_MAX_CITIZEN_PER_HOUR;
    delete cleanServerEnv.EMAIL_MAX_REGISTRATION_PER_HOUR;

    const PORT = 3093;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...cleanServerEnv,
        PORT: String(PORT),
        DATABASE_URL: dbCtx.dbUrl,
        DEMO_MODE: 'false',
        SESSION_SECRET: 'task9-concurrency-http-secret',
        EMAIL_MODE: 'real',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtp.port),
        SMTP_USER: 'mailer@nagarpalika-test.com',
        SMTP_PASS: 'loopbackpass',
        EMAIL_FROM: 'JanSahayak <mailer@nagarpalika-test.com>',
        ADMIN_NOTIFICATION_EMAIL: 'admin.alerts.t9@nagarpalika-test.com',
        APP_BASE_URL: baseUrl,
      },
      stdio: 'ignore',
    });

    let ready = false;
    for (let i = 0; i < 30; i++) {
      try {
        const res = await httpRequest(`${baseUrl}/api/departments`);
        if (res && res.statusCode === 200) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    assert(ready, `Isolated Next.js production server ready on port ${PORT}`);

    const rCitLogin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citUser.email, password: pass });
    const citCookie = extractCookie(rCitLogin);
    const rAdminLogin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: adminUser.email, password: pass });
    const adminCookie = extractCookie(rAdminLogin);

    // 2a. Latency under 1500ms delayed SMTP (< 2.2 * 1500 = 3300ms)
    delayRef.ms = 1500;
    const maxAllowedMs = Math.round(1500 * 2.2);

    smtp.deliveries.length = 0;
    const t0Griev = Date.now();
    const rGriev = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        title: 'Garbage heap outside Market Gate T9',
        description: 'Garbage pile not picked up near Market Gate T9.',
        category: 'Garbage not collected',
        department_id: deptSwm.id,
        location_text: 'Market Gate Ward 3',
        priority: 'high',
        language: 'en',
      }
    );
    const grievElapsed = Date.now() - t0Griev;
    const grievSends = smtp.deliveries.length;
    const grievId = rGriev.json?.id;
    const grievLogs = await libPrisma.emailNotificationLog.findMany({ where: { complaint_id: grievId } });

    assert(
      rGriev.statusCode === 201 &&
        grievSends === 3 &&
        grievElapsed < maxAllowedMs &&
        grievLogs.some((l) => l.notification_type === 'NEW_COMPLAINT' && l.status === 'SENT') &&
        grievLogs.some((l) => l.notification_type === 'NEW_COMPLAINT_OFFICER' && l.status === 'SENT') &&
        grievLogs.some((l) => l.notification_type === 'COMPLAINT_RECEIVED_CITIZEN' && l.status === 'SENT'),
      `POST /api/grievances sent 3 emails concurrently in ${grievElapsed}ms (< ${maxAllowedMs}ms) [before: ~4802ms]`
    );

    smtp.deliveries.length = 0;
    const t0RegConf = Date.now();
    const rRegConf = await httpRequest(
      `${baseUrl}/api/complaints/register-confirmed`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        confirmedCategory: 'Garbage not collected',
        confirmedDescription: 'Bins overflowing behind Ward 4 school.',
        confirmedLocation: 'Ward 4 School',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: deptSwm.id,
        language: 'en',
        requiresFieldWork: true,
      }
    );
    const regConfElapsed = Date.now() - t0RegConf;
    const regConfSends = smtp.deliveries.length;
    const regConfId = rRegConf.json?.complaint?.id;
    const regConfLogs = await libPrisma.emailNotificationLog.findMany({ where: { complaint_id: regConfId } });

    assert(
      rRegConf.statusCode === 200 &&
        regConfSends === 3 &&
        regConfElapsed < maxAllowedMs &&
        regConfLogs.filter((l) => l.notification_type === 'NEW_COMPLAINT' && l.status === 'SENT').length === 1 &&
        regConfLogs.filter((l) => l.notification_type === 'ASSIGN_OFFICER' && l.status === 'SENT').length === 1 &&
        regConfLogs.filter((l) => l.notification_type === 'NEW_COMPLAINT_OFFICER').length === 0 &&
        regConfLogs.filter((l) => l.notification_type === 'COMPLAINT_RECEIVED_CITIZEN' && l.status === 'SENT').length === 1,
      `POST /api/complaints/register-confirmed sent 3 emails in ${regConfElapsed}ms [status=${rRegConf.statusCode}, sends=${regConfSends}, types=${regConfLogs.map((l) => l.notification_type + ':' + l.status).join(',')}]`
    );

    smtp.deliveries.length = 0;
    const t0Assign = Date.now();
    const rAssign = await httpRequest(
      `${baseUrl}/api/complaints/${grievId}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: swmOff.id }
    );
    const assignElapsed = Date.now() - t0Assign;
    const assignSends = smtp.deliveries.length;
    assert(
      rAssign.statusCode === 200 && assignSends === 2 && assignElapsed < maxAllowedMs,
      `POST /api/complaints/[id]/assign sent 2 emails concurrently in ${assignElapsed}ms [status=${rAssign.statusCode}, sends=${assignSends}, body=${String(rAssign.body || '').slice(0, 140)}]`
    );

    smtp.deliveries.length = 0;
    const t0Complaints = Date.now();
    const rCompPost = await httpRequest(
      `${baseUrl}/api/complaints`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        original_text: 'Drain choked near bus stop Ward 5',
        category: 'Drainage Blockage',
        description: 'Drain choked near bus stop Ward 5',
        location: 'Bus Stop Ward 5',
        urgency: 'HIGH',
        department_id: deptSwm.id,
        language: 'en',
        is_draft: false,
      }
    );
    const compPostElapsed = Date.now() - t0Complaints;
    assert(
      rCompPost.statusCode === 201 && smtp.deliveries.length === 3 && compPostElapsed < maxAllowedMs,
      `POST /api/complaints (non-draft) sent 3 emails concurrently in ${compPostElapsed}ms [status=${rCompPost.statusCode}, sends=${smtp.deliveries.length}]`
    );

    smtp.deliveries.length = 0;
    const t0Put = Date.now();
    const rGrievPut = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: adminCookie } },
      { id: grievId, department_id: deptWtr.id }
    );
    const putElapsed = Date.now() - t0Put;
    assert(
      rGrievPut.statusCode === 200 && smtp.deliveries.length === 2 && putElapsed < maxAllowedMs,
      `PUT /api/grievances dept change sent 2 emails concurrently in ${putElapsed}ms [status=${rGrievPut.statusCode}, sends=${smtp.deliveries.length}, body=${String(rGrievPut.body || '').slice(0, 140)}]`
    );

    // 2b. Single recipient failure under Promise.allSettled must NOT fail sibling emails or request
    delayRef.ms = 100;
    failRecipientRef.email = 'swm.dept.t9@nagarpalika-test.com';
    smtp.deliveries.length = 0;
    const rIsoFail = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        title: 'Isolated officer failure test',
        description: 'Testing single recipient SMTP failure isolation',
        category: 'Garbage not collected',
        department_id: deptSwm.id,
        location_text: 'Shivaji Nagar Ward 2',
        priority: 'medium',
        language: 'en',
      }
    );
    failRecipientRef.email = '';
    const isoId = rIsoFail.json?.id;
    const isoLogs = await libPrisma.emailNotificationLog.findMany({ where: { complaint_id: isoId } });
    assert(
      rIsoFail.statusCode === 201 &&
        Boolean(isoId) &&
        isoLogs.find((l) => l.notification_type === 'NEW_COMPLAINT')?.status === 'SENT' &&
        isoLogs.find((l) => l.notification_type === 'COMPLAINT_RECEIVED_CITIZEN')?.status === 'SENT' &&
        isoLogs.find((l) => l.notification_type === 'NEW_COMPLAINT_OFFICER')?.status === 'FAILED',
      `Single-recipient SMTP error leaves complaint saved [status=${rIsoFail.statusCode}, logs=${isoLogs.map((l) => l.notification_type + ':' + l.status + '(' + l.error_message + ')').join(',')}]`
    );

    // 2c. 20 Parallel Submissions: zero DB locks, zero P2002 token collisions, zero duplicate email logs
    delayRef.ms = 10;
    await libPrisma.emailNotificationLog.deleteMany({});
    const stormResponses = await Promise.all(
      Array.from({ length: 20 }, (_, idx) =>
        httpRequest(
          `${baseUrl}/api/grievances`,
          { method: 'POST', headers: { Cookie: citCookie } },
          {
            title: `Parallel storm complaint #${idx + 1}`,
            description: `Parallel load item ${idx + 1} at Ward ${(idx % 5) + 1}`,
            category: 'Garbage not collected',
            department_id: deptSwm.id,
            location_text: `Load Ward ${(idx % 5) + 1}`,
            priority: 'medium',
            language: 'en',
          }
        )
      )
    );

    const stormIds = stormResponses.map((r) => r.json?.id).filter(Boolean);
    const stormTokens = new Set(stormResponses.map((r) => r.json?.token).filter(Boolean));
    const anyServerErr = stormResponses.some((r) => {
      const b = String(r.body || '').toLowerCase();
      return r.statusCode >= 400 || b.includes('locked') || b.includes('unique constraint');
    });
    const stormLogs = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: { in: stormIds } },
    });
    const sentAdmin = stormLogs.filter((l) => l.notification_type === 'NEW_COMPLAINT' && l.status === 'SENT').length;
    const sentOfficer = stormLogs.filter((l) => l.notification_type === 'NEW_COMPLAINT_OFFICER' && l.status === 'SENT').length;
    const sentCitizen = stormLogs.filter((l) => l.notification_type === 'COMPLAINT_RECEIVED_CITIZEN' && l.status === 'SENT').length;

    const firstErr = stormResponses.find((r) => r.statusCode >= 400);
    assert(
      !anyServerErr &&
        stormIds.length === 20 &&
        stormTokens.size === 20 &&
        sentAdmin === 20 &&
        sentOfficer === 20 &&
        sentCitizen === 20 &&
        stormLogs.length === 60,
      `20 parallel POST /api/grievances [ids=${stormIds.length}, tokens=${stormTokens.size}, statuses=${stormResponses.map((r) => r.statusCode).join(',')}, logs=${sentAdmin}/${sentOfficer}/${sentCitizen}/${stormLogs.length}${firstErr ? `, firstErr=${String(firstErr.body).slice(-320)}` : ''}]`
    );
  } finally {
    if (serverChild && !serverChild.killed) {
      try {
        serverChild.kill('SIGTERM');
      } catch {}
    }
    smtp.server.close();
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }

  console.log(`\n📊 Task 9 Email Concurrency & Budget Reserve Suite: ${passed} Passed, ${failed} Failed`);
  if (failed > 0) process.exit(1);
}

run().catch((e) => {
  console.error('FATAL:', e);
  dbCtx.cleanup();
  process.exit(1);
});
