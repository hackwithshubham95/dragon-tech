// JanSahayak AI - T1 Security & Negative Authorization Verification Suite
// Tests: Password hashing (scrypt), SESSION_SECRET production check, DEMO_MODE=false defaults,
// Env Judge authentication, 401 Unauthenticated & 403 Wrong-Role gates, and Trace API PII masking.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');
const { execFileSync, spawn } = require('child_process');
const http = require('http');
const { createIsolatedTestDb } = require('./tests/test-db-helper');
const isolatedDb = createIsolatedTestDb('jansahayak-sec-');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

function compileLibToTemp() {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jansahayak-t1-sec-'));
  const tsconfigPath = path.join(outDir, 'tsconfig.json');
  const rootDir = __dirname.replace(/\\/g, '/');
  const outDirPosix = outDir.replace(/\\/g, '/');
  fs.writeFileSync(
    tsconfigPath,
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'commonjs',
        moduleResolution: 'node',
        esModuleInterop: true,
        skipLibCheck: true,
        strict: false,
        outDir: outDirPosix,
        rootDir: rootDir,
        baseUrl: rootDir,
        paths: { '@/*': ['src/*'] },
      },
      include: [`${rootDir}/src/lib/server-auth.ts`, `${rootDir}/src/lib/permissions.ts`],
    })
  );
  execFileSync(process.execPath, [path.join(__dirname, 'node_modules/typescript/bin/tsc'), '-p', tsconfigPath], {
    stdio: 'pipe',
  });
  return outDir;
}

function httpRequest(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method: options.method || 'GET',
        headers: options.headers || {},
        timeout: 10000,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch {}
          resolve({ statusCode: res.statusCode, headers: res.headers, body: data, json });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

async function run() {
  console.log('🔒 Starting JanSahayak AI T1 Security & Negative Authorization Suite...\n');
  let passed = 0;
  let failed = 0;
  let serverChild = null;
  let outDir = null;
  const createdEmails = [];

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
    outDir = compileLibToTemp();
    const originalResolve = Module._resolveFilename;
    Module._resolveFilename = function (request, parent, isMain, options) {
      if (request.startsWith('@/')) {
        const mapped = path.join(outDir, 'src', request.slice(2));
        return originalResolve.call(this, mapped, parent, isMain, options);
      }
      if (parent && parent.filename && parent.filename.startsWith(outDir) && !request.startsWith('.')) {
        return originalResolve.call(
          this,
          request,
          { ...parent, paths: Module._nodeModulePaths(__dirname) },
          isMain,
          options
        );
      }
      return originalResolve.call(this, request, parent, isMain, options);
    };

    const serverAuth = require(path.join(outDir, 'src/lib/server-auth.js'));

    // 1. Password hashing & verification tests
    const pwSample = 'StrongCivicPass#2026';
    const h1 = serverAuth.hashPassword(pwSample);
    const h2 = serverAuth.hashPassword(pwSample);
    assert(h1.startsWith('scrypt$') && h1 !== h2, 'hashPassword generates unique salted scrypt hashes');
    assert(serverAuth.verifyPassword(pwSample, h1) === true, 'verifyPassword accepts matching password');
    assert(serverAuth.verifyPassword('wrong-pass', h1) === false, 'verifyPassword rejects wrong password');
    assert(
      serverAuth.verifyPassword('demo123', 'demo123', { allowLegacyPlaintext: true }) === false,
      'verifyPassword rejects plaintext demo password when DEMO_MODE is off'
    );

    // 2. Production SESSION_SECRET enforcement
    const prevNodeEnv = process.env.NODE_ENV;
    const prevSecret = process.env.SESSION_SECRET;
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = '';
    let threwMissingSecret = false;
    try {
      serverAuth.signSessionToken({
        id: 'u1',
        name: 'Test',
        email: 'test@jansahayak.gov.in',
        role: 'ADMIN',
      });
    } catch {
      threwMissingSecret = true;
    }
    assert(threwMissingSecret, 'Production mode rejects missing SESSION_SECRET without fallback');

    process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
    const signed = serverAuth.signSessionToken({
      id: 'u1',
      name: 'Test',
      email: 'test@jansahayak.gov.in',
      role: 'ADMIN',
    });
    assert(serverAuth.verifySessionToken(signed)?.role === 'ADMIN', 'Valid signed token verifies with strong SESSION_SECRET');
    assert(serverAuth.verifySessionToken(signed.slice(0, -4) + 'AAAA') === null, 'Tampered HMAC session token rejected');

    process.env.NODE_ENV = prevNodeEnv;
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;

    // 3. Boot Next.js server with DEMO_MODE=false and Judge env accounts configured
    const judgeAdminPass = crypto.randomBytes(16).toString('hex');
    const judgeFieldPass = crypto.randomBytes(16).toString('hex');
    const judgeSeniorPass = crypto.randomBytes(16).toString('hex');
    const judgeEnvEmail = `judge.eval.${Date.now()}@jansahayak.gov.in`;
    createdEmails.push(judgeEnvEmail);

    serverChild = spawn(
      process.execPath,
      [path.join(__dirname, 'node_modules/next/dist/bin/next'), 'dev', '-p', '3094'],
      {
        env: {
          ...process.env,
          DATABASE_URL: isolatedDb.dbUrl,
          PORT: '3094',
          DEMO_MODE: 'false',
          JUDGE_EMAIL: judgeEnvEmail,
          JUDGE_PASSWORD: judgeAdminPass,
          JUDGE_ROLE: 'ADMIN',
          JUDGE_NAME: 'HackFusion Judge Evaluator',
          JUDGE_FIELD_EMAIL: 'field.swm@jansahayak.gov.in',
          JUDGE_FIELD_PASSWORD: judgeFieldPass,
          JUDGE_SENIOR_EMAIL: 'senior@jansahayak.gov.in',
          JUDGE_SENIOR_PASSWORD: judgeSeniorPass,
        },
        stdio: 'pipe',
      }
    );

    let ready = false;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const ping = await httpRequest('http://127.0.0.1:3094/api/departments');
        if (ping.statusCode === 200) {
          ready = true;
          break;
        }
      } catch {}
    }
    assert(ready, 'Next.js server started cleanly on port 3094 with DEMO_MODE=false');

    if (ready) {
      const base = 'http://127.0.0.1:3094';

      // A. DEMO_MODE=false gates
      const meUnauth = await httpRequest(`${base}/api/auth/me`);
      const meCookies = (meUnauth.headers['set-cookie'] || []).join(';');
      assert(
        meUnauth.statusCode === 200 &&
          meUnauth.json?.authenticated === false &&
          meUnauth.json?.user === null &&
          meUnauth.json?.demoMode === false &&
          !meCookies.includes('jansahayak_session='),
        'GET /api/auth/me disables auto-citizen login when DEMO_MODE=false'
      );

      const roleSwitchBlocked = await httpRequest(
        `${base}/api/auth/login`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { role: 'ADMIN' }
      );
      assert(roleSwitchBlocked.statusCode === 403, 'One-click { role } switching blocked (403) when DEMO_MODE=false');

      const demoPassBlocked = await httpRequest(
        `${base}/api/auth/login`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { email: 'admin@jansahayak.gov.in', password: 'demo123' }
      );
      assert(demoPassBlocked.statusCode === 401, 'Demo password (demo123) rejected (401) when DEMO_MODE=false');

      // B. Citizen signup hashes password and issues CITIZEN session
      const citizenEmail = `sec.citizen.${Date.now()}@jansahayak.gov.in`;
      createdEmails.push(citizenEmail);
      const citizenPass = 'CitizenSec#987';
      const signupRes = await httpRequest(
        `${base}/api/auth/login`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { email: citizenEmail, password: citizenPass, signup: true, full_name: 'Sec Test Citizen' }
      );
      const citizenCookie = (signupRes.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
      assert(
        signupRes.statusCode === 200 && signupRes.json?.user?.role === 'CITIZEN' && citizenCookie.includes('jansahayak_session='),
        'Citizen signup succeeds and issues signed CITIZEN session cookie'
      );

      const dbCitizen = await prisma.user.findUnique({ where: { email: citizenEmail } });
      assert(Boolean(dbCitizen?.password_hash?.startsWith('scrypt$')), 'Signup stores salted scrypt hash in DB (not plaintext)');

      const wrongCitizenPw = await httpRequest(
        `${base}/api/auth/login`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { email: citizenEmail, password: 'wrong-password' }
      );
      assert(wrongCitizenPw.statusCode === 401, 'Login rejects incorrect password for hashed citizen account (401)');

      // C. Judge env login
      const badJudge = await httpRequest(
        `${base}/api/auth/login`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { email: judgeEnvEmail, password: 'wrong-judge-password' }
      );
      assert(badJudge.statusCode === 401, 'Judge account rejects wrong password (401)');

      const judgeLogin = await httpRequest(
        `${base}/api/auth/login`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { email: judgeEnvEmail, password: judgeAdminPass }
      );
      const adminCookie = (judgeLogin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
      assert(
        judgeLogin.statusCode === 200 && judgeLogin.json?.authMode === 'JUDGE_ENV_SESSION' && adminCookie.includes('jansahayak_session='),
        'Configured Judge env account authenticates cleanly with ADMIN session'
      );

      const fieldLogin = await httpRequest(
        `${base}/api/auth/login`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { email: 'field.swm@jansahayak.gov.in', password: judgeFieldPass }
      );
      const fieldCookie = (fieldLogin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
      assert(fieldLogin.statusCode === 200 && fieldCookie.includes('jansahayak_session='), 'Field Officer env account authenticates');

      // D. 401 Unauthenticated Negative Sweep
      const unauthTargets = [
        ['POST', '/api/admin-accounts', { full_name: 'Attacker', email: 'atk@x.com', post: 'admin', password: 'Password123' }],
        ['GET', '/api/admin/metrics'],
        ['GET', '/api/governance'],
        ['PUT', '/api/governance', { confidence_threshold: 0.1 }],
        ['GET', '/api/grievances'],
        ['POST', '/api/grievances', { title: 'Test', description: 'Test grievance text', category: 'water' }],
        ['PUT', '/api/grievances', { id: 'MH-MC-2026-DEMO-01', status: 'closed' }],
        ['GET', '/api/approvals'],
        ['POST', '/api/approvals', { grievance_id: 'MH-MC-2026-DEMO-01', decision: 'sanctioned' }],
        ['GET', '/api/inspections'],
        ['POST', '/api/inspections', { grievance_id: 'MH-MC-2026-DEMO-01', findings: 'x' }],
        ['GET', '/api/sla-rules'],
        ['POST', '/api/sla-rules', { category: 'x', hours: 1 }],
        ['GET', '/api/workforce'],
        ['POST', '/api/workforce', { staff_id: '1', ward_id: '1' }],
        ['GET', '/api/notifications'],
        ['PATCH', '/api/notifications', { mark_all_read: true, user_id: 'x' }],
        ['GET', '/api/ledger'],
        ['POST', '/api/ledger', { grievance_id: '1' }],
        ['GET', '/api/profiles'],
        ['PUT', '/api/profiles', { user_id: '1', full_name: 'Hacked' }],
        ['GET', '/api/audit'],
        ['POST', '/api/audit', { action: 'HACK' }],
        ['GET', '/api/audit-logs'],
        ['GET', '/api/human-review'],
        ['GET', '/api/duplicates'],
        ['GET', '/api/sla-risks'],
        ['POST', '/api/sla-risks', { action: 'RUN_MONITORING' }],
        ['GET', '/api/root-incidents'],
        ['GET', '/api/agent/tools/logs'],
        ['POST', '/api/agent/tools/execute', { toolName: 'tool_dispatch_webhook' }],
        ['GET', '/api/dataset?type=summary'],
        ['GET', '/api/grievances/history'],
        ['POST', '/api/upload', { contentType: 'image/jpeg', fileBase64: 'abc' }],
        ['POST', '/api/feedback', { grievance_id: 'MH-MC-2026-DEMO-01', reopened: true }],
        ['POST', '/api/events', { grievance_id: 'MH-MC-2026-DEMO-01', remarks: 'fake' }],
        ['POST', '/api/complaints', { description: 'unauth complaint' }],
        ['PATCH', '/api/complaints/MH-MC-2026-DEMO-01', { sensitive_flag: false }],
        ['GET', '/api/observability'],
      ];

      let all401 = true;
      const bad401 = [];
      for (const [m, p, b] of unauthTargets) {
        const res = await httpRequest(
          `${base}${p}`,
          { method: m, headers: b ? { 'Content-Type': 'application/json' } : {} },
          b || null
        );
        if (res.statusCode !== 401) {
          all401 = false;
          bad401.push(`${m} ${p} -> ${res.statusCode}`);
        }
      }
      assert(all401, `All ${unauthTargets.length} unauthenticated protected API calls return 401${bad401.length ? ' (Failed: ' + bad401.join(', ') + ')' : ''}`);

      // E. 403 Wrong-Role Negative Sweep (CITIZEN cookie against Staff/Admin APIs)
      const citizenForbiddenTargets = [
        ['POST', '/api/admin-accounts', { full_name: 'Attacker', email: 'atk2@x.com', post: 'admin', password: 'Password123' }],
        ['GET', '/api/admin/metrics'],
        ['GET', '/api/governance'],
        ['PUT', '/api/governance', { confidence_threshold: 0.1 }],
        ['GET', '/api/grievances?citizen_user_id=someone-else'],
        ['PUT', '/api/grievances', { id: 'MH-MC-2026-DEMO-01', status: 'closed' }],
        ['GET', '/api/approvals'],
        ['POST', '/api/approvals', { grievance_id: 'MH-MC-2026-DEMO-01', decision: 'sanctioned' }],
        ['GET', '/api/inspections'],
        ['POST', '/api/inspections', { grievance_id: 'MH-MC-2026-DEMO-01', findings: 'x' }],
        ['GET', '/api/sla-rules'],
        ['POST', '/api/sla-rules', { category: 'x', hours: 1 }],
        ['GET', '/api/workforce'],
        ['POST', '/api/workforce', { staff_id: '1', ward_id: '1' }],
        ['GET', '/api/notifications?user_id=someone-else'],
        ['GET', '/api/ledger'],
        ['POST', '/api/ledger', { grievance_id: '1' }],
        ['GET', '/api/profiles?email=admin@jansahayak.gov.in'],
        ['PUT', '/api/profiles', { user_id: 'another-user-id', full_name: 'Hacked' }],
        ['GET', '/api/audit'],
        ['POST', '/api/audit', { action: 'HACK' }],
        ['GET', '/api/audit-logs'],
        ['GET', '/api/human-review'],
        ['GET', '/api/duplicates'],
        ['GET', '/api/sla-risks'],
        ['POST', '/api/sla-risks', { action: 'RUN_MONITORING' }],
        ['GET', '/api/root-incidents'],
        ['GET', '/api/agent/tools/logs'],
        ['POST', '/api/agent/tools/execute', { toolName: 'tool_dispatch_webhook' }],
        ['GET', '/api/dataset?type=summary'],
        ['GET', '/api/grievances/history'],
        ['PATCH', '/api/complaints/MH-MC-2026-DEMO-01', { sensitive_flag: false }],
        ['GET', '/api/observability'],
      ];

      let all403 = true;
      const bad403 = [];
      for (const [m, p, b] of citizenForbiddenTargets) {
        const res = await httpRequest(
          `${base}${p}`,
          { method: m, headers: { Cookie: citizenCookie, ...(b ? { 'Content-Type': 'application/json' } : {}) } },
          b || null
        );
        if (res.statusCode !== 403) {
          all403 = false;
          bad403.push(`${m} ${p} -> ${res.statusCode}`);
        }
      }
      assert(all403, `All ${citizenForbiddenTargets.length} CITIZEN wrong-role API calls return 403${bad403.length ? ' (Failed: ' + bad403.join(', ') + ')' : ''}`);

      // F. Staff Role-Boundary Negative Checks (403 across staff ranks)
      const fieldAdminCreate = await httpRequest(
        `${base}/api/admin-accounts`,
        { method: 'POST', headers: { Cookie: fieldCookie, 'Content-Type': 'application/json' } },
        { full_name: 'Unauthorized Admin', email: 'no@x.com', post: 'admin', password: 'Password123' }
      );
      const fieldApprove = await httpRequest(
        `${base}/api/approvals`,
        { method: 'POST', headers: { Cookie: fieldCookie, 'Content-Type': 'application/json' } },
        { grievance_id: 'MH-MC-2026-DEMO-01', decision: 'sanctioned' }
      );
      const fieldGov = await httpRequest(
        `${base}/api/governance`,
        { method: 'PUT', headers: { Cookie: fieldCookie, 'Content-Type': 'application/json' } },
        { confidence_threshold: 0.2 }
      );
      assert(
        fieldAdminCreate.statusCode === 403 && fieldApprove.statusCode === 403 && fieldGov.statusCode === 403,
        'FIELD_OFFICER blocked (403) from ADMIN account provisioning, SENIOR approvals, and CONFIG_MANAGE governance'
      );

      // G. Trace API PII Masking Verification
      const unauthTraceDefault = await httpRequest(`${base}/api/complaints/MH-MC-2026-DEMO-01/trace`);
      const unauthTraceAdminAttempt = await httpRequest(`${base}/api/complaints/MH-MC-2026-DEMO-01/trace?view=ADMIN`);
      const citizenTraceOfficerAttempt = await httpRequest(
        `${base}/api/complaints/MH-MC-2026-DEMO-01/trace?view=OFFICER`,
        { headers: { Cookie: citizenCookie } }
      );
      const staffTraceAdmin = await httpRequest(
        `${base}/api/complaints/MH-MC-2026-DEMO-01/trace?view=ADMIN`,
        { headers: { Cookie: adminCookie } }
      );
      const sensitiveTraceUnauth = await httpRequest(`${base}/api/complaints/MH-MC-2026-DEMO-02/trace`);
      const sensitiveTraceWrongCitizen = await httpRequest(
        `${base}/api/complaints/MH-MC-2026-DEMO-02/trace`,
        { headers: { Cookie: citizenCookie } }
      );

      assert(
        unauthTraceDefault.statusCode === 200 &&
          unauthTraceDefault.json?.audit?.view_mode === 'PUBLIC_MASKED' &&
          String(unauthTraceDefault.json?.audit?.citizen_profile?.name || '').includes('*'),
        'Unauthenticated trace defaults to PUBLIC_MASKED with masked citizen PII'
      );
      assert(
        unauthTraceAdminAttempt.statusCode === 200 &&
          unauthTraceAdminAttempt.json?.audit?.view_mode === 'PUBLIC_MASKED' &&
          citizenTraceOfficerAttempt.json?.audit?.view_mode === 'PUBLIC_MASKED',
        'Trace clamps ?view=ADMIN/OFFICER to PUBLIC_MASKED for unauthenticated callers and CITIZEN role'
      );
      assert(
        staffTraceAdmin.statusCode === 200 && staffTraceAdmin.json?.audit?.view_mode === 'ADMIN',
        'Authorised staff receives requested ADMIN trace view'
      );
      assert(
        sensitiveTraceUnauth.statusCode === 401 && sensitiveTraceWrongCitizen.statusCode === 403,
        'Sensitive case trace blocks unauthenticated callers (401) and non-owner citizens (403)'
      );

      // Token tracking isolation: unauth blocked (401); second citizen sees 0 rows for another citizen's token or partial prefix
      const unauthTokenRes = await httpRequest(`${base}/api/grievances?token=MH-MC-2026-DEMO-01`);
      const otherCitizenTokenRes = await httpRequest(`${base}/api/grievances?token=MH-MC-2026-DEMO-01`, {
        headers: { Cookie: citizenCookie },
      });
      const otherCitizenPartialRes = await httpRequest(`${base}/api/grievances?token=MH-MC`, {
        headers: { Cookie: citizenCookie },
      });
      assert(
        unauthTokenRes.statusCode === 401 &&
          otherCitizenTokenRes.statusCode === 200 &&
          Array.isArray(otherCitizenTokenRes.json) &&
          otherCitizenTokenRes.json.length === 0 &&
          Array.isArray(otherCitizenPartialRes.json) &&
          otherCitizenPartialRes.json.length === 0,
        'Citizen token tracking (/track & /api/grievances?token=) blocks anonymous (401) and never leaks another citizen token or partial prefix'
      );

      // F. Signup always enforces CITIZEN role regardless of client-supplied role
      const citizenPrivescAttemptEmail = `privesc.citizen.${Date.now()}@jansahayak.gov.in`;
      createdEmails.push(citizenPrivescAttemptEmail);
      const citizenPrivescRes = await httpRequest(
        `${base}/api/auth/login`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        {
          email: citizenPrivescAttemptEmail,
          password: 'CitizenSecPassword#9',
          signup: true,
          role: 'ADMIN',
          full_name: 'Escalation Test Citizen',
        }
      );
      assert(
        citizenPrivescRes.statusCode === 200 && citizenPrivescRes.json?.user?.role === 'CITIZEN',
        'Self-registration attempting role=ADMIN always forces CITIZEN role'
      );
    }

    console.log('\n======================================================');
    console.log(`T1 SECURITY SUITE: ${passed} Passed, ${failed} Failed`);
    console.log('======================================================\n');
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('❌ T1 Security test fatal error:', err);
    process.exitCode = 1;
  } finally {
    if (serverChild) serverChild.kill('SIGTERM');
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } }).catch(() => {});
    }
    if (outDir && fs.existsSync(outDir)) {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
    await prisma.$disconnect();
    isolatedDb.cleanup();
  }
}

run();
