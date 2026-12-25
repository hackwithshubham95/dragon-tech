// JanSahayak AI - Task 10 A1 Orchestrator Resilience & A2 Mixed Parallel Workload Suite
// Covers:
// 1. A1: Forcing Step 7 (Agent 06 executeAutonomousBackendPipeline) to throw inside CaseOrchestrator.confirmAndRegister
//    still leaves the complaint saved and dispatches NEW_COMPLAINT (admin), NEW_COMPLAINT_OFFICER (verified dept rule),
//    and COMPLAINT_RECEIVED_CITIZEN (citizen) via Promise.allSettled.
// 2. A1: Step 7 failure on unverified/unconfigured department still sends admin & citizen emails and flags SKIPPED_NO_OFFICER + needs_officer=true.
// 3. A1: Forcing Step 6 / Step 6b failure still reaches Step 7b notification block cleanly without losing the complaint.
// 4. A2: 20-request mixed concurrent workload (5 submit + 5 assign + 5 status change + 5 login) against isolated Next.js
//    production server completes with 0 errors, 0 deadlocks, and 0 timeouts under connection_limit=1 + WAL.
// Isolated temp SQLite DB + fake transport + loopback fake SMTP only (zero live emails, zero dev.db mutation).

const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t10-res-db-');

function extractCookie(res) {
  const sc = res?.headers?.['set-cookie'];
  if (!sc) return '';
  const arr = Array.isArray(sc) ? sc : [sc];
  return arr.map((c) => String(c).split(';')[0]).join('; ');
}

function startLoopbackFakeSmtp(delayMs = 5) {
  const deliveries = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let rcpts = [];

    socket.write('220 loopback.t10.smtp ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (inData) {
        const endIdx = buffer.indexOf('\r\n.\r\n');
        if (endIdx !== -1) {
          inData = false;
          buffer = buffer.slice(endIdx + 5);
          deliveries.push({ rcpts: [...rcpts], ts: Date.now() });
          setTimeout(() => {
            if (!socket.destroyed) socket.write('250 2.0.0 OK queued\r\n');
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
          socket.write('250-loopback.t10.smtp\r\n250 AUTH PLAIN LOGIN\r\n');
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
            setTimeout(() => {
              if (!socket.destroyed) socket.write('250 2.0.0 OK queued\r\n');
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
  console.log('🛡️ Starting Task 10 Orchestrator Resilience & Mixed Parallel Workload Tests...\n');
  let passed = 0;
  let failed = 0;
  let libCtx = null;
  let serverChild = null;
  const smtp = await startLoopbackFakeSmtp(5);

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
    libCtx = compileLibToTemp('jansahayak-t10-res-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));
    const { AgentToolExecutor } = require(path.join(outDir, 'src/lib/services/agent-tool-executor.js'));
    const { ControlledToolActions } = require(path.join(outDir, 'src/lib/services/tool-actions.js'));

    let fakeCalls = [];
    EmailService.setSmtpTransportOverride(async (payload) => {
      fakeCalls.push(payload);
      return { ok: true, messageId: `mock-t10-${fakeCalls.length}` };
    });

    process.env.EMAIL_MODE = 'real';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = 'Task10ResiliencePass';
    process.env.ADMIN_NOTIFICATION_EMAIL = 'admin.t10@nagarpalika-test.com';
    process.env.APP_BASE_URL = 'http://127.0.0.1:3092';

    const pass = 'Task10Res#2026';
    const citUser = await libPrisma.user.upsert({
      where: { email: 'cit.t10@nagarpalika-test.com' },
      update: { role: 'CITIZEN', password_hash: hashPassword(pass), name: 'Citizen T10', phone: '9822001122' },
      create: { name: 'Citizen T10', email: 'cit.t10@nagarpalika-test.com', phone: '9822001122', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const adminUser = await libPrisma.user.upsert({
      where: { email: 'admin.login.t10@nagarpalika-test.com' },
      update: { role: 'ADMIN', password_hash: hashPassword(pass), name: 'Admin T10' },
      create: { name: 'Admin T10', email: 'admin.login.t10@nagarpalika-test.com', role: 'ADMIN', password_hash: hashPassword(pass) },
    });

    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const deptPwd = await libPrisma.department.findFirst({ where: { code: 'PWD' } });
    const deptSwm = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    const swmOff = await libPrisma.officer.findFirst({ where: { department_id: deptSwm.id } });

    await libPrisma.department.updateMany({
      data: { officer_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });
    await libPrisma.officer.updateMany({
      data: { configured_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_name: 'WTR Verified T10', officer_email: 'wtr.verified.t10@nagarpalika-test.com', verified_at: new Date() },
    });
    await libPrisma.department.update({
      where: { id: deptSwm.id },
      data: { officer_name: 'SWM Verified T10', officer_email: 'swm.verified.t10@nagarpalika-test.com', verified_at: new Date() },
    });
    await libPrisma.officer.update({
      where: { id: swmOff.id },
      data: { configured_email: 'swm.field.t10@nagarpalika-test.com', verified_at: new Date() },
    });

    // -------------------------------------------------------------------------
    // PART 1 (A1): Step 7 & Step 6/6b Forced Failure Resilience
    // -------------------------------------------------------------------------
    console.log('📋 Part 1 (A1): Step 7 & Step 6/6b Failure Resilience in confirmAndRegister');
    const origPipeline = AgentToolExecutor.executeAutonomousBackendPipeline;
    AgentToolExecutor.executeAutonomousBackendPipeline = async () => {
      throw new Error('Injected Step 7 Agent06 failure');
    };

    try {
      // 1a. Verified department (WTR) with Step 7 throwing
      fakeCalls = [];
      const resVerified = await CaseOrchestrator.confirmAndRegister(
        {
          citizenId: citUser.id,
          confirmedCategory: 'Water Leakage',
          confirmedDescription: 'Main supply pipe bursting near Hospital Chowk Ward 2',
          originalText: 'Main supply pipe bursting near Hospital Chowk Ward 2',
          confirmedLocation: 'Hospital Chowk Ward 2',
          confirmedUrgency: 'HIGH',
          confirmedDepartmentId: deptWtr.id,
          language: 'en',
          requiresFieldWork: true,
        },
        { actorId: citUser.id, actorRole: 'CITIZEN' }
      );
      const savedVerified = resVerified?.complaint?.id
        ? await libPrisma.complaint.findUnique({ where: { id: resVerified.complaint.id } })
        : null;
      const logsVerified = savedVerified
        ? await libPrisma.emailNotificationLog.findMany({ where: { complaint_id: savedVerified.id } })
        : [];

      assert(
        resVerified.success === true &&
          Boolean(savedVerified) &&
          logsVerified.filter((l) => l.notification_type === 'NEW_COMPLAINT' && l.status === 'SENT').length === 1 &&
          logsVerified.filter((l) => l.notification_type === 'NEW_COMPLAINT_OFFICER' && l.status === 'SENT').length === 1 &&
          logsVerified.filter((l) => l.notification_type === 'COMPLAINT_RECEIVED_CITIZEN' && l.status === 'SENT').length === 1 &&
          fakeCalls.length === 3,
        `Step 7 forced failure still saves complaint and sends all 3 emails [ok=${resVerified?.success}, err=${resVerified?.error}, fake=${fakeCalls.length}, logs=${logsVerified.map((l) => l.notification_type + ':' + l.status + '(' + l.error_message + ')').join(',')}]`
      );

      // 1b. Unverified department (PWD) with Step 7 throwing
      fakeCalls = [];
      const resUnverified = await CaseOrchestrator.confirmAndRegister(
        {
          citizenId: citUser.id,
          confirmedCategory: 'Potholes / Damaged Roads',
          confirmedDescription: 'Large potholes near Station Gate Ward 3',
          originalText: 'Large potholes near Station Gate Ward 3',
          confirmedLocation: 'Station Gate Ward 3',
          confirmedUrgency: 'MEDIUM',
          confirmedDepartmentId: deptPwd.id,
          language: 'en',
          requiresFieldWork: true,
        },
        { actorId: citUser.id, actorRole: 'CITIZEN' }
      );
      const savedUnverified = resUnverified?.complaint?.id
        ? await libPrisma.complaint.findUnique({ where: { id: resUnverified.complaint.id } })
        : null;
      const logsUnverified = savedUnverified
        ? await libPrisma.emailNotificationLog.findMany({ where: { complaint_id: savedUnverified.id } })
        : [];

      assert(
        resUnverified.success === true &&
          Boolean(savedUnverified) &&
          savedUnverified.needs_officer === true &&
          logsUnverified.filter((l) => l.notification_type === 'NEW_COMPLAINT' && l.status === 'SENT').length === 1 &&
          logsUnverified.filter((l) => l.notification_type === 'COMPLAINT_RECEIVED_CITIZEN' && l.status === 'SENT').length === 1 &&
          logsUnverified.filter((l) => l.notification_type === 'NEW_COMPLAINT_OFFICER' && l.status === 'SKIPPED_NO_OFFICER').length === 1 &&
          fakeCalls.length === 2,
        `Step 7 forced failure on unverified dept [ok=${resUnverified?.success}, needsOff=${savedUnverified?.needs_officer}, fake=${fakeCalls.length}, logs=${logsUnverified.map((l) => l.notification_type + ':' + l.status).join(',')}]`
      );
    } finally {
      AgentToolExecutor.executeAutonomousBackendPipeline = origPipeline;
    }

    // 1c. Step 6 / Step 6b forced failure resilience
    const origCreateHr = ControlledToolActions.createHumanReviewTask;
    const origMasterFindUnique = libPrisma.grievanceCategoryMaster.findUnique.bind(libPrisma.grievanceCategoryMaster);
    ControlledToolActions.createHumanReviewTask = async () => {
      throw new Error('Injected Step 6 human review DB error');
    };
    libPrisma.grievanceCategoryMaster.findUnique = async () => {
      throw new Error('Injected Step 6b auto-resolve lookup failure');
    };

    try {
      fakeCalls = [];
      const resStep6Fail = await CaseOrchestrator.confirmAndRegister(
        {
          citizenId: citUser.id,
          confirmedCategory: 'Corruption / Bribery',
          confirmedDescription: 'Bribe demanded for water connection Ward 5',
          originalText: 'Bribe demanded for water connection Ward 5',
          confirmedLocation: 'Ward 5 Circle',
          confirmedUrgency: 'EMERGENCY',
          confirmedDepartmentId: deptWtr.id,
          language: 'en',
          requiresFieldWork: false,
        },
        { actorId: citUser.id, actorRole: 'CITIZEN' }
      );
      const savedStep6 = resStep6Fail?.complaint?.id
        ? await libPrisma.complaint.findUnique({ where: { id: resStep6Fail.complaint.id } })
        : null;
      const logsStep6 = savedStep6
        ? await libPrisma.emailNotificationLog.findMany({ where: { complaint_id: savedStep6.id } })
        : [];

      assert(
        resStep6Fail.success === true &&
          Boolean(savedStep6) &&
          logsStep6.filter((l) => l.notification_type === 'NEW_COMPLAINT' && l.status === 'SENT').length === 1 &&
          logsStep6.filter((l) => l.notification_type === 'NEW_COMPLAINT_OFFICER' && l.status === 'SENT').length === 1 &&
          logsStep6.filter((l) => l.notification_type === 'COMPLAINT_RECEIVED_CITIZEN' && l.status === 'SENT').length === 1,
        `Step 6 + Step 6b forced exceptions [ok=${resStep6Fail?.success}, err=${resStep6Fail?.error}, fake=${fakeCalls.length}, logs=${logsStep6.map((l) => l.notification_type + ':' + l.status).join(',')}]`
      );
    } finally {
      ControlledToolActions.createHumanReviewTask = origCreateHr;
      libPrisma.grievanceCategoryMaster.findUnique = origMasterFindUnique;
    }

    EmailService.setSmtpTransportOverride(null);

    // -------------------------------------------------------------------------
    // PART 2 (A2): 20-Request Mixed Parallel HTTP Workload (SQLite single-conn + WAL)
    // -------------------------------------------------------------------------
    console.log('\n📋 Part 2 (A2): 20-Request Mixed Concurrent HTTP Workload (Submit + Assign + Status + Login)');
    const assignTargets = [];
    const statusTargets = [];
    for (let i = 1; i <= 5; i++) {
      const ca = await libPrisma.complaint.create({
        data: {
          complaint_id: `MH-MC-2026-M1A${i}`,
          citizen_id: citUser.id,
          original_text: `Mixed load assign case ${i}`,
          language: 'en',
          category: 'Garbage not collected',
          description: `Mixed load assign case ${i}`,
          location: `Ward ${i}`,
          urgency: 'MEDIUM',
          priority: 'MEDIUM',
          status: 'REGISTERED',
          department_id: deptSwm.id,
          sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
        },
      });
      assignTargets.push(ca.id);

      const cs = await libPrisma.complaint.create({
        data: {
          complaint_id: `MH-MC-2026-M1S${i}`,
          citizen_id: citUser.id,
          original_text: `Mixed load status case ${i}`,
          language: 'en',
          category: 'Water Leakage',
          description: `Mixed load status case ${i}`,
          location: `Ward ${i}`,
          urgency: 'MEDIUM',
          priority: 'MEDIUM',
          status: 'REGISTERED',
          department_id: deptWtr.id,
          sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
        },
      });
      statusTargets.push(cs.id);
    }

    const PORT = 3092;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    const serverEnv = { ...process.env };
    delete serverEnv.EMAIL_MAX_PER_DAY;
    delete serverEnv.EMAIL_MAX_CITIZEN_PER_DAY;
    delete serverEnv.EMAIL_MAX_CITIZEN_PER_HOUR;
    delete serverEnv.EMAIL_MAX_REGISTRATION_PER_HOUR;

    serverChild = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...serverEnv,
        PORT: String(PORT),
        DATABASE_URL: dbCtx.dbUrl,
        DEMO_MODE: 'false',
        SESSION_SECRET: 'task10-mixed-load-secret',
        EMAIL_MODE: 'real',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtp.port),
        SMTP_USER: 'mailer@nagarpalika-test.com',
        SMTP_PASS: 'loopbackpass',
        EMAIL_FROM: 'JanSahayak <mailer@nagarpalika-test.com>',
        ADMIN_NOTIFICATION_EMAIL: 'admin.t10@nagarpalika-test.com',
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

    const mixedTasks = [
      ...Array.from({ length: 5 }, (_, idx) =>
        httpRequest(
          `${baseUrl}/api/grievances`,
          { method: 'POST', headers: { Cookie: citCookie } },
          {
            title: `Mixed parallel submit #${idx + 1}`,
            description: `Garbage overflowing Ward ${idx + 1}`,
            category: 'Garbage not collected',
            department_id: deptSwm.id,
            location_text: `Load Market Ward ${idx + 1}`,
            priority: 'medium',
            language: 'en',
          }
        ).then((r) => ({ type: 'submit', statusCode: r.statusCode, body: r.body }))
      ),
      ...assignTargets.map((cid) =>
        httpRequest(
          `${baseUrl}/api/complaints/${cid}/assign`,
          { method: 'POST', headers: { Cookie: adminCookie } },
          { officer_id: swmOff.id }
        ).then((r) => ({ type: 'assign', statusCode: r.statusCode, body: r.body }))
      ),
      ...statusTargets.map((cid) =>
        httpRequest(
          `${baseUrl}/api/complaints/${cid}/status`,
          { method: 'POST', headers: { Cookie: adminCookie } },
          { to_status: 'TRIAGED', remarks: 'Mixed parallel load status check' }
        ).then((r) => ({ type: 'status', statusCode: r.statusCode, body: r.body }))
      ),
      ...Array.from({ length: 5 }, () =>
        httpRequest(
          `${baseUrl}/api/auth/login`,
          { method: 'POST' },
          { email: citUser.email, password: pass }
        ).then((r) => ({ type: 'login', statusCode: r.statusCode, body: r.body }))
      ),
    ];

    const t0Mixed = Date.now();
    const mixedResults = await Promise.all(mixedTasks);
    const mixedElapsedMs = Date.now() - t0Mixed;

    const failedMixed = mixedResults.filter(
      (r) =>
        r.statusCode < 200 ||
        r.statusCode >= 300 ||
        /locked|timeout|unique constraint/i.test(String(r.body || ''))
    );

    assert(
      mixedResults.length === 20 && failedMixed.length === 0,
      `20 mixed parallel requests (5 submit + 5 assign + 5 status + 5 login) completed in ${mixedElapsedMs}ms with 0 errors, 0 timeouts, 0 deadlocks${
        failedMixed.length ? ` [firstFail=${failedMixed[0].type}:${failedMixed[0].statusCode}:${String(failedMixed[0].body).slice(0, 140)}]` : ''
      }`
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

  console.log(`\n📊 Task 10 Orchestrator Resilience & Mixed Load Suite: ${passed} Passed, ${failed} Failed`);
  if (failed > 0) process.exit(1);
}

run().catch((e) => {
  console.error('FATAL:', e);
  dbCtx.cleanup();
  process.exit(1);
});
