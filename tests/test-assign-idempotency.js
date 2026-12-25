// JanSahayak AI - Task 12 Part B4: POST /api/complaints/[id]/assign Idempotency Suite
// Covers:
// 1. Sequential repeat POST /assign (same officer, same status) returns HTTP 200 with unchanged=true,
//    same response shape, 0 new ComplaintAssignment rows, 0 emails, 0 duplicate IN_APP notifications.
// 2. 5 concurrent identical POST /assign requests (double-click / storm) yield 1 ComplaintAssignment row,
//    1 ASSIGN_OFFICER email (+ 1 initial citizen status email), 1 set of IN_APP notifications, and 4 unchanged=true 200s.
// 3. Genuine reassignment (Officer A -> Officer B -> Officer A) yields 3 ComplaintAssignment rows, 3 ASSIGN_OFFICER emails,
//    and 3 sets of IN_APP notifications.
// 4. Negative / auth checks unchanged: anonymous -> 401, citizen -> 403, missing complaint -> 404, invalid officer -> 404,
//    missing officer_id -> 400.
// Uses isolated temp SQLite DB + loopback fake SMTP only (zero dev.db mutation, zero live email).

const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t12-assign-db-');

function extractCookie(res) {
  const sc = res?.headers?.['set-cookie'];
  if (!sc) return '';
  return (Array.isArray(sc) ? sc : [sc]).map((c) => String(c).split(';')[0]).join('; ');
}

function startLoopbackFakeSmtp() {
  const deliveries = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let rcpts = [];
    socket.write('220 loopback.t12assign.smtp ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (inData) {
        const endIdx = buffer.indexOf('\r\n.\r\n');
        if (endIdx !== -1) {
          inData = false;
          buffer = buffer.slice(endIdx + 5);
          deliveries.push({ rcpts: [...rcpts], ts: Date.now() });
          socket.write('250 2.0.0 OK queued\r\n');
        }
        return;
      }
      let nl;
      while ((nl = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-loopback.t12assign.smtp\r\n250 AUTH PLAIN LOGIN\r\n');
        } else if (upper.startsWith('AUTH ')) {
          socket.write(upper.includes('LOGIN') ? '334 VXNlcm5hbWU6\r\n' : '235 2.7.0 Ok\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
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
            deliveries.push({ rcpts: [...rcpts], ts: Date.now() });
            socket.write('250 2.0.0 OK queued\r\n');
          }
          break;
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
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
  console.log('🛡️ Starting Task 12 Part B4 Assign Idempotency Tests...\n');
  let passed = 0;
  let failed = 0;
  let libCtx = null;
  let serverChild = null;
  const smtp = await startLoopbackFakeSmtp();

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
    libCtx = compileLibToTemp('jansahayak-t12-assign-lib-');
    const outDir = libCtx.outDir;

    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));

    const pass = 'Task12Assign#2026';
    const adminUser = await libPrisma.user.upsert({
      where: { email: 'admin.t12assign@nagarpalika-test.com' },
      update: { role: 'ADMIN', password_hash: hashPassword(pass), name: 'Admin T12Assign' },
      create: { name: 'Admin T12Assign', email: 'admin.t12assign@nagarpalika-test.com', role: 'ADMIN', password_hash: hashPassword(pass) },
    });
    const citUser = await libPrisma.user.upsert({
      where: { email: 'cit.t12assign@nagarpalika-test.com' },
      update: { role: 'CITIZEN', password_hash: hashPassword(pass), name: 'Citizen T12Assign', phone: '9822445566' },
      create: {
        name: 'Citizen T12Assign',
        email: 'cit.t12assign@nagarpalika-test.com',
        phone: '9822445566',
        role: 'CITIZEN',
        password_hash: hashPassword(pass),
      },
    });

    const deptSwm = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    const zone = await libPrisma.departmentZone.findFirst({ where: { department_id: deptSwm.id } });

    await libPrisma.department.update({
      where: { id: deptSwm.id },
      data: { officer_name: 'SWM Dept Head T12', officer_email: 'swm.dept.t12@nagarpalika-test.com', verified_at: new Date() },
    });

    const existingOfficers = await libPrisma.officer.findMany({ where: { department_id: deptSwm.id }, take: 2 });
    const offA = existingOfficers[0];
    let offB = existingOfficers[1];
    if (!offB) {
      const offBUser = await libPrisma.user.upsert({
        where: { email: 'offb.user.t12@nagarpalika-test.com' },
        update: { role: 'FIELD_OFFICER', department_id: deptSwm.id },
        create: { name: 'Officer B T12', email: 'offb.user.t12@nagarpalika-test.com', role: 'FIELD_OFFICER', department_id: deptSwm.id },
      });
      offB = await libPrisma.officer.create({
        data: {
          user_id: offBUser.id,
          department_id: deptSwm.id,
          designation: 'Field Engineer',
          employee_id: `EMP-T12B-${Date.now()}`,
          phone: '9822447788',
          badge_no: 'SWM-T12-B',
          configured_email: 'offb.t12assign@nagarpalika-test.com',
          verified_at: new Date(),
        },
      });
    } else {
      await libPrisma.officer.update({
        where: { id: offB.id },
        data: { configured_email: 'offb.t12assign@nagarpalika-test.com', verified_at: new Date() },
      });
    }
    await libPrisma.officer.update({
      where: { id: offA.id },
      data: { configured_email: 'offa.t12assign@nagarpalika-test.com', verified_at: new Date() },
    });

    const makeComplaint = async (seq) =>
      libPrisma.complaint.create({
        data: {
          complaint_id: `MH-MC-2026-912${seq}`,
          citizen_id: citUser.id,
          department_id: deptSwm.id,
          zone_id: zone.id,
          original_text: `Overflowing garbage bin near Market Gate #${seq}`,
          language: 'en',
          category: 'Solid Waste Management',
          subcategory: 'Garbage Collection',
          description: `Overflowing garbage bin near Market Gate #${seq}`,
          location: `Market Gate ${seq}`,
          urgency: 'MEDIUM',
          priority: 'MEDIUM',
          status: 'REGISTERED',
          sla_deadline: new Date(Date.now() + 48 * 3600000),
          sensitive_flag: false,
          identity_protection_flag: false,
        },
      });

    const cSeq = await makeComplaint(1);
    const cConc = await makeComplaint(2);
    const cABA = await makeComplaint(3);
    await libPrisma.$disconnect();

    const PORT = 3104;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(
      process.execPath,
      [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)],
      {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          PORT: String(PORT),
          DATABASE_URL: dbCtx.dbUrl,
          DEMO_MODE: 'false',
          SESSION_SECRET: 'task12-assign-idempotency-secret',
          EMAIL_MODE: 'real',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: String(smtp.port),
          SMTP_USER: 'mailer@nagarpalika-test.com',
          SMTP_PASS: 'loopbackt12',
          EMAIL_FROM: 'JanSahayak <mailer@nagarpalika-test.com>',
          ADMIN_NOTIFICATION_EMAIL: 'admin.alerts.t12@nagarpalika-test.com',
          APP_BASE_URL: baseUrl,
        },
        stdio: 'ignore',
      }
    );

    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await httpRequest(`${baseUrl}/api/departments`);
        if (res && res.statusCode === 200) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    assert(ready, `Isolated Next.js server ready on port ${PORT}`);

    const adminLogin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: adminUser.email, password: pass });
    const adminCookie = extractCookie(adminLogin);
    const citLogin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citUser.email, password: pass });
    const citCookie = extractCookie(citLogin);

    const { prisma: p2 } = require(path.join(outDir, 'src/lib/prisma.js'));

    // 1. Sequential repeat
    console.log('📋 1. Sequential repeat POST /assign');
    smtp.deliveries.length = 0;
    const seqR1 = await httpRequest(
      `${baseUrl}/api/complaints/${cSeq.id}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: offA.id, notes: 'First sequential assignment' }
    );
    const seqB1 = JSON.parse(seqR1.body || '{}');
    const smtpAfterFirst = smtp.deliveries.length;

    const seqR2 = await httpRequest(
      `${baseUrl}/api/complaints/${cSeq.id}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: offA.id, notes: 'Second sequential identical click' }
    );
    const seqB2 = JSON.parse(seqR2.body || '{}');
    const smtpAfterSecond = smtp.deliveries.length - smtpAfterFirst;

    const seqAssignRows = await p2.complaintAssignment.count({ where: { complaint_id: cSeq.id } });
    const seqNotifs = await p2.notification.count({ where: { complaint_id: cSeq.id, channel: 'IN_APP' } });
    const seqAssignEmails = await p2.emailNotificationLog.count({
      where: { complaint_id: cSeq.id, notification_type: 'ASSIGN_OFFICER', status: 'SENT' },
    });

    assert(
      seqR1.statusCode === 200 && seqB1.success === true && !seqB1.unchanged,
      `First sequential assign returns 200 with unchanged unset [status=${seqR1.statusCode}]`
    );
    assert(
      seqR2.statusCode === 200 &&
        seqB2.success === true &&
        seqB2.unchanged === true &&
        typeof seqB2.message === 'string' &&
        seqB2.complaint?.assigned_officer_id === offA.id,
      `Sequential repeat returns 200 with unchanged=true and same response shape [status=${seqR2.statusCode}]`
    );
    assert(
      seqAssignRows === 1 && seqAssignEmails === 1 && smtpAfterSecond === 0 && seqNotifs === 2,
      `Sequential repeat created 0 extra assignments/emails/IN_APP notifications [assigns=${seqAssignRows}, assignEmails=${seqAssignEmails}, smtpDelta=${smtpAfterSecond}, notifs=${seqNotifs}]`
    );

    // 2. 5 concurrent identical requests
    console.log('\n📋 2. 5 concurrent identical POST /assign requests');
    smtp.deliveries.length = 0;
    const concResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        httpRequest(
          `${baseUrl}/api/complaints/${cConc.id}/assign`,
          { method: 'POST', headers: { Cookie: adminCookie } },
          { officer_id: offA.id, notes: 'Concurrent click' }
        )
      )
    );
    const concBodies = concResponses.map((r) => JSON.parse(r.body || '{}'));
    const winners = concBodies.filter((b) => b.success && !b.unchanged);
    const losers = concBodies.filter((b) => b.success && b.unchanged === true);
    const concAssignRows = await p2.complaintAssignment.count({ where: { complaint_id: cConc.id } });
    const concAssignEmails = await p2.emailNotificationLog.count({
      where: { complaint_id: cConc.id, notification_type: 'ASSIGN_OFFICER', status: 'SENT' },
    });
    const concNotifs = await p2.notification.count({ where: { complaint_id: cConc.id, channel: 'IN_APP' } });

    assert(
      concResponses.every((r) => r.statusCode === 200) && winners.length === 1 && losers.length === 4,
      `5 concurrent identical requests return 200 (1 winner + 4 unchanged=true) [statuses=${concResponses.map((r) => r.statusCode).join(',')}, win=${winners.length}, unchanged=${losers.length}]`
    );
    assert(
      concAssignRows === 1 && concAssignEmails === 1 && concNotifs === 2,
      `5 concurrent identical requests yield strictly 1 row, 1 ASSIGN_OFFICER email, 2 IN_APP notifications [rows=${concAssignRows}, emails=${concAssignEmails}, notifs=${concNotifs}]`
    );

    // 3. Genuine A -> B -> A reassignment
    console.log('\n📋 3. Genuine A -> B -> A reassignment');
    const aba1 = await httpRequest(
      `${baseUrl}/api/complaints/${cABA.id}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: offA.id, notes: 'Assign A' }
    );
    const aba2 = await httpRequest(
      `${baseUrl}/api/complaints/${cABA.id}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: offB.id, notes: 'Reassign B' }
    );
    const aba3 = await httpRequest(
      `${baseUrl}/api/complaints/${cABA.id}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: offA.id, notes: 'Reassign back to A' }
    );
    const abaBodies = [aba1, aba2, aba3].map((r) => JSON.parse(r.body || '{}'));
    const abaRows = await p2.complaintAssignment.count({ where: { complaint_id: cABA.id } });
    const abaEmails = await p2.emailNotificationLog.count({
      where: { complaint_id: cABA.id, notification_type: 'ASSIGN_OFFICER', status: 'SENT' },
    });
    const abaNotifs = await p2.notification.count({ where: { complaint_id: cABA.id, channel: 'IN_APP' } });

    assert(
      [aba1, aba2, aba3].every((r) => r.statusCode === 200) && abaBodies.every((b) => b.success && !b.unchanged),
      'Genuine A -> B -> A assignments all succeed without unchanged=true'
    );
    assert(
      abaRows === 3 && abaEmails === 3 && abaNotifs === 6,
      `Genuine A -> B -> A yields 3 rows, 3 ASSIGN_OFFICER emails, 6 IN_APP notifications [rows=${abaRows}, emails=${abaEmails}, notifs=${abaNotifs}]`
    );

    // 4. Negative & Auth checks unchanged
    console.log('\n📋 4. Auth and validation negative checks');
    const rAnon = await httpRequest(
      `${baseUrl}/api/complaints/${cSeq.id}/assign`,
      { method: 'POST' },
      { officer_id: offA.id }
    );
    const rCit = await httpRequest(
      `${baseUrl}/api/complaints/${cSeq.id}/assign`,
      { method: 'POST', headers: { Cookie: citCookie } },
      { officer_id: offA.id }
    );
    const rMissingComp = await httpRequest(
      `${baseUrl}/api/complaints/non-existent-id-999/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: offA.id }
    );
    const rInvalidOff = await httpRequest(
      `${baseUrl}/api/complaints/${cSeq.id}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { officer_id: 'invalid-officer-999' }
    );
    const rMissingOff = await httpRequest(
      `${baseUrl}/api/complaints/${cSeq.id}/assign`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      {}
    );

    assert(rAnon.statusCode === 401, `Anonymous POST /assign returns 401 [got=${rAnon.statusCode}]`);
    assert(rCit.statusCode === 403, `Citizen POST /assign returns 403 [got=${rCit.statusCode}]`);
    assert(rMissingComp.statusCode === 404, `Missing complaint POST /assign returns 404 [got=${rMissingComp.statusCode}]`);
    assert(rInvalidOff.statusCode === 404, `Invalid officer POST /assign returns 404 [got=${rInvalidOff.statusCode}]`);
    assert(rMissingOff.statusCode === 400, `Missing officer_id POST /assign returns 400 [got=${rMissingOff.statusCode}]`);

    await p2.$disconnect();
    console.log(`\n📊 Task 12 Assign Idempotency Suite: ${passed} Passed, ${failed} Failed`);
    if (failed > 0) process.exit(1);
  } catch (err) {
    console.error('FATAL:', err);
    process.exit(1);
  } finally {
    if (serverChild) {
      try { serverChild.kill(); } catch {}
    }
    smtp.server.close();
    dbCtx.cleanup();
    if (libCtx) libCtx.cleanup();
  }
}

run();
