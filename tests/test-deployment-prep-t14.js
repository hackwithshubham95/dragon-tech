// T14 Verification Suite: External Scheduler CRON_SECRET Auth & Deployment Prep Guards
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t14-db-');

async function run() {
  console.log('🚀 Starting T14 Deployment Preparation & CRON_SECRET Verification Suite...\n');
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
    libCtx = compileLibToTemp('jansahayak-t14-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));

    const pass = 'T14Pass#2026';
    const citEmail = 't14.citizen@jansahayak.gov.in';
    const staffEmail = 't14.staff@jansahayak.gov.in';
    await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN' },
      create: { name: 'T14 Citizen', email: citEmail, role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    await libPrisma.user.upsert({
      where: { email: staffEmail },
      update: { password_hash: hashPassword(pass), role: 'ADMIN' },
      create: { name: 'T14 Admin', email: staffEmail, role: 'ADMIN', password_hash: hashPassword(pass) },
    });

    const PORT = 3098;
    const CRON_SECRET = 't14-super-secret-cron-token-2026';
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(process.execPath, [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        DATABASE_URL: dbCtx.dbUrl,
        USE_MOCK_AI: 'true',
        AI_PROVIDER_MODE: 'mock',
        DEMO_MODE: 'true',
        SESSION_SECRET: 't14-test-session-secret',
        CRON_SECRET,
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

    // 1. Unauthenticated POST /api/sla-risks denied (401)
    const rUnauth = await httpRequest(`${baseUrl}/api/sla-risks`, { method: 'POST' }, { action: 'RUN_MONITORING' });
    assert(rUnauth.statusCode === 401, `Unauthenticated POST /api/sla-risks denied with 401 (got ${rUnauth.statusCode})`);

    // 2. Wrong x-cron-secret rejected (401)
    const rBadCron = await httpRequest(
      `${baseUrl}/api/sla-risks`,
      { method: 'POST', headers: { 'x-cron-secret': 'wrong-secret' } },
      { action: 'RUN_MONITORING' }
    );
    assert(rBadCron.statusCode === 401, `Invalid x-cron-secret rejected with 401 (got ${rBadCron.statusCode})`);

    // 3. Citizen session rejected (403)
    const loginCit = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citEmail, password: pass });
    const citCookie = (loginCit.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const rCit = await httpRequest(
      `${baseUrl}/api/sla-risks`,
      { method: 'POST', headers: { Cookie: citCookie } },
      { action: 'RUN_MONITORING' }
    );
    assert(rCit.statusCode === 403, `Citizen POST /api/sla-risks denied with 403 (got ${rCit.statusCode})`);

    // 4. Valid x-cron-secret triggers SCHEDULED monitoring run
    const rGoodCron = await httpRequest(
      `${baseUrl}/api/sla-risks`,
      { method: 'POST', headers: { 'x-cron-secret': CRON_SECRET } },
      { action: 'RUN_MONITORING' }
    );
    assert(
      rGoodCron.statusCode === 200 && rGoodCron.json?.success === true && rGoodCron.json?.trigger_type === 'SCHEDULED',
      `Valid x-cron-secret executed SCHEDULED monitoring run (status=${rGoodCron.statusCode})`
    );

    // 5. Authorization: Bearer <CRON_SECRET> also supported
    const rBearerCron = await httpRequest(
      `${baseUrl}/api/sla-risks`,
      { method: 'POST', headers: { Authorization: `Bearer ${CRON_SECRET}` } },
      { action: 'RUN_MONITORING' }
    );
    assert(
      rBearerCron.statusCode === 200 && rBearerCron.json?.trigger_type === 'SCHEDULED',
      'Authorization: Bearer CRON_SECRET supported cleanly'
    );

    // 6. Cron caller blocked from staff-only ACKNOWLEDGE_ALERT (403)
    const rCronAck = await httpRequest(
      `${baseUrl}/api/sla-risks`,
      { method: 'POST', headers: { 'x-cron-secret': CRON_SECRET } },
      { action: 'ACKNOWLEDGE_ALERT', alertId: 'non-existent' }
    );
    assert(rCronAck.statusCode === 403, `Cron caller blocked from ACKNOWLEDGE_ALERT with 403 (got ${rCronAck.statusCode})`);

    // 7. Existing staff role authentication remains intact
    const loginStaff = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: staffEmail, password: pass });
    const staffCookie = (loginStaff.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const rStaff = await httpRequest(
      `${baseUrl}/api/sla-risks`,
      { method: 'POST', headers: { Cookie: staffCookie } },
      { action: 'RUN_MONITORING' }
    );
    assert(
      rStaff.statusCode === 200 && rStaff.json?.trigger_type === 'MANUAL',
      'Authenticated staff POST /api/sla-risks preserves MANUAL role-based execution'
    );

    // 8. Verify docs/DEPLOYMENT.md and approved PostgreSQL + preserved SQLite schemas
    const depDoc = fs.readFileSync(path.join(ROOT_DIR, 'docs/DEPLOYMENT.md'), 'utf8');
    const schemaSrc = fs.readFileSync(path.join(ROOT_DIR, 'prisma/schema.prisma'), 'utf8');
    const sqliteSchemaSrc = fs.readFileSync(path.join(ROOT_DIR, 'prisma/schema.sqlite.prisma'), 'utf8');
    assert(
      depDoc.includes('NOT IMPLEMENTED') && depDoc.includes('CRON_SECRET') && depDoc.includes('DEMO_MODE'),
      'docs/DEPLOYMENT.md documents CRON_SECRET, env vars, and unapproved NOT IMPLEMENTED storage/DB items'
    );
    assert(
      /provider\s*=\s*"postgresql"/.test(schemaSrc) &&
        schemaSrc.includes('directUrl') &&
        /provider\s*=\s*"sqlite"/.test(sqliteSchemaSrc),
      'prisma/schema.prisma uses approved PostgreSQL with directUrl and schema.sqlite.prisma preserves SQLite schema for tests'
    );

    console.log(`\n📊 T14 Results: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ T14 Suite Exception:', err);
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
