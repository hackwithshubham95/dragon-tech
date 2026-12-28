// JanSahayak AI - Integrated Server Probing Test
// Starts Next.js dev server, verifies public pages, enforces 401 on protected admin APIs,
// authenticates via env Judge credentials, and verifies 200 OK across protected endpoints.

const crypto = require('crypto');
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const { createIsolatedTestDb } = require('./tests/test-db-helper');

function checkUrl(url, cookie = '', timeoutMs = 8000) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const req = http.get(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        headers: cookie ? { Cookie: cookie } : {},
        timeout: timeoutMs,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          resolve({ statusCode: res.statusCode, dataLength: data.length, headers: res.headers, body: data });
        });
      }
    );

    req.on('error', (err) => {
      resolve({ error: err.message });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({ error: 'Request timeout' });
    });
  });
}

function postJson(url, body, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
        timeout: timeoutMs,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          resolve({ statusCode: res.statusCode, headers: res.headers, body: data });
        });
      }
    );
    req.on('error', (err) => resolve({ error: err.message }));
    req.write(payload);
    req.end();
  });
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run() {
  const port = String(process.env.PORT || '3000').trim() || '3000';
  const baseUrl = `http://127.0.0.1:${port}`;
  const isolatedDb = createIsolatedTestDb('jansahayak-srv-');
  console.log(`🌐 Starting JanSahayak Next.js Server on port ${port}...`);

  const ephemeralJudgePass = crypto.randomBytes(16).toString('hex');
  const nextBin = path.join(__dirname, 'node_modules', 'next', 'dist', 'bin', 'next');
  const child = spawn(process.execPath, [nextBin, 'dev', '-p', port], {
    env: {
      ...process.env,
      DATABASE_URL: isolatedDb.dbUrl,
      PORT: port,
      DEMO_MODE: 'false',
      JUDGE_EMAIL: 'admin@jansahayak.gov.in',
      JUDGE_PASSWORD: ephemeralJudgePass,
      JUDGE_ROLE: 'ADMIN',
    },
    stdio: 'pipe',
  });

  child.stdout.on('data', (d) => {
    const s = d.toString();
    if (s.includes('Ready in') || s.includes('Local:')) {
      console.log('  ' + s.trim());
    }
  });

  child.stderr.on('data', (d) => {
    const s = d.toString();
    if (!s.includes('warn') && !s.includes('ExperimentalWarning')) {
      console.error('  Server log:', s.trim());
    }
  });

  console.log('⏳ Waiting for server to become responsive...');
  let serverReady = false;
  for (let i = 0; i < 30; i++) {
    await sleep(1500);
    const ping = await checkUrl(`${baseUrl}/api/departments`, '', 2000);
    if (ping.statusCode === 200) {
      serverReady = true;
      console.log(`✅ Server is READY and accepting requests! (Attempt ${i + 1})`);
      break;
    }
  }

  if (!serverReady) {
    console.error('❌ Server failed to respond in time.');
    child.kill('SIGTERM');
    isolatedDb.cleanup();
    process.exit(1);
  }

  const publicEndpoints = [
    { name: 'Home Citizen Portal (/)', url: `${baseUrl}/` },
    { name: 'Submit Grievance Page (/citizen/new)', url: `${baseUrl}/citizen/new` },
    { name: 'My Complaints Page (/citizen/complaints)', url: `${baseUrl}/citizen/complaints` },
    { name: 'CFC Grievance Desk (/staff/grievance-desk)', url: `${baseUrl}/staff/grievance-desk` },
    { name: 'Dept Supervisor Portal (/staff/supervisor)', url: `${baseUrl}/staff/supervisor` },
    { name: 'Field Officer Portal (/staff/field-officer)', url: `${baseUrl}/staff/field-officer` },
    { name: 'Senior Officer Portal (/staff/senior-officer)', url: `${baseUrl}/staff/senior-officer` },
    { name: 'Admin Governance (/staff/admin)', url: `${baseUrl}/staff/admin` },
    { name: 'Agent 2 & 3 Studio (/agents)', url: `${baseUrl}/agents` },
    { name: 'Live Trace Hub (/trace)', url: `${baseUrl}/trace` },
    { name: 'Login Page (/login)', url: `${baseUrl}/login` },
    { name: 'API: Departments (/api/departments)', url: `${baseUrl}/api/departments` },
    { name: 'API: Complaints List (/api/complaints)', url: `${baseUrl}/api/complaints?limit=5` },
  ];

  const protectedStaffApis = [
    { name: 'API: Admin Metrics (/api/admin/metrics)', url: `${baseUrl}/api/admin/metrics` },
    { name: 'API: Human Review Queue (/api/human-review)', url: `${baseUrl}/api/human-review` },
    { name: 'API: SLA Risk Radar (/api/sla-risks)', url: `${baseUrl}/api/sla-risks` },
    { name: 'API: Root Incidents (/api/root-incidents)', url: `${baseUrl}/api/root-incidents` },
  ];

  console.log('\n🔍 Probing all pages and API routes...');
  let failed = 0;

  for (const ep of publicEndpoints) {
    const res = await checkUrl(ep.url);
    if (res.statusCode >= 200 && res.statusCode < 400) {
      console.log(`  ✅ [${res.statusCode}] ${ep.name} (${res.dataLength} bytes)`);
    } else {
      console.error(`  ❌ [${res.statusCode || 'ERR'}] ${ep.name}: ${res.error || 'Failed'}`);
      failed++;
    }
  }

  for (const ep of protectedStaffApis) {
    const unauth = await checkUrl(ep.url);
    if (unauth.statusCode === 401) {
      console.log(`  ✅ [401] Unauthenticated ${ep.name} denied cleanly`);
    } else {
      console.error(`  ❌ [${unauth.statusCode || 'ERR'}] Unauthenticated ${ep.name} should return 401`);
      failed++;
    }
  }

  const loginRes = await postJson(`${baseUrl}/api/auth/login`, {
    email: 'admin@jansahayak.gov.in',
    password: ephemeralJudgePass,
  });
  const adminCookie = (loginRes.headers?.['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
  if (loginRes.statusCode !== 200 || !adminCookie.includes('jansahayak_session=')) {
    console.error(`  ❌ Admin env judge authentication failed (${loginRes.statusCode})`);
    failed++;
  } else {
    for (const ep of protectedStaffApis) {
      const res = await checkUrl(ep.url, adminCookie);
      if (res.statusCode >= 200 && res.statusCode < 400) {
        console.log(`  ✅ [${res.statusCode}] Authenticated ${ep.name} (${res.dataLength} bytes)`);
      } else {
        console.error(`  ❌ [${res.statusCode || 'ERR'}] Authenticated ${ep.name}: ${res.error || 'Failed'}`);
        failed++;
      }
    }
  }

  console.log('\n🛑 Shutting down test server...');
  child.kill('SIGTERM');
  await sleep(1000);
  isolatedDb.cleanup();

  if (failed === 0) {
    console.log('\n🎉 ALL 17 ENDPOINTS & AUTH GATES PROBED SUCCESSFULLY!');
    process.exit(0);
  } else {
    console.error(`\n❌ ${failed} endpoints failed.`);
    process.exit(1);
  }
}

run();
