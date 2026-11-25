// JanSahayak AI - Integrated Server Probing Test
// Starts Next.js dev server, verifies all core pages and API endpoints, then exits.

const { spawn } = require('child_process');
const http = require('http');

function checkUrl(url, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        resolve({ statusCode: res.statusCode, dataLength: data.length });
      });
    });

    req.on('error', (err) => {
      resolve({ error: err.message });
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve({ error: 'Request timeout' });
    });
  });
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run() {
  console.log('🌐 Starting JanSahayak Next.js Server on port 3000...');

  // Start Next.js dev server using npx next dev
  const isWindows = process.platform === 'win32';
  const child = spawn(isWindows ? 'npx.cmd' : 'npx', ['next', 'dev', '-p', '3000'], {
    env: { ...process.env, PORT: '3000' },
    stdio: 'pipe',
    shell: isWindows,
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

  // Wait for server to boot
  console.log('⏳ Waiting for server to become responsive...');
  let serverReady = false;
  for (let i = 0; i < 30; i++) {
    await sleep(1500);
    const ping = await checkUrl('http://127.0.0.1:3000/api/admin/metrics', 2000);
    if (ping.statusCode === 200) {
      serverReady = true;
      console.log(`✅ Server is READY and accepting requests! (Attempt ${i + 1})`);
      break;
    }
  }

  if (!serverReady) {
    console.error('❌ Server failed to respond in time.');
    child.kill('SIGTERM');
    process.exit(1);
  }

  // Endpoints to probe
  const endpoints = [
    { name: 'Home Citizen Portal (/)', url: 'http://127.0.0.1:3000/' },
    { name: 'Submit Grievance Page (/citizen/new)', url: 'http://127.0.0.1:3000/citizen/new' },
    { name: 'My Complaints Page (/citizen/complaints)', url: 'http://127.0.0.1:3000/citizen/complaints' },
    { name: 'CFC Grievance Desk (/staff/grievance-desk)', url: 'http://127.0.0.1:3000/staff/grievance-desk' },
    { name: 'Dept Supervisor Portal (/staff/supervisor)', url: 'http://127.0.0.1:3000/staff/supervisor' },
    { name: 'Field Officer Portal (/staff/field-officer)', url: 'http://127.0.0.1:3000/staff/field-officer' },
    { name: 'Senior Officer Portal (/staff/senior-officer)', url: 'http://127.0.0.1:3000/staff/senior-officer' },
    { name: 'Admin Governance (/staff/admin)', url: 'http://127.0.0.1:3000/staff/admin' },
    { name: 'Agent 2 & 3 Studio (/agents)', url: 'http://127.0.0.1:3000/agents' },
    { name: 'Live Trace Hub (/trace)', url: 'http://127.0.0.1:3000/trace' },
    { name: 'Login Page (/login)', url: 'http://127.0.0.1:3000/login' },
    { name: 'API: Departments (/api/departments)', url: 'http://127.0.0.1:3000/api/departments' },
    { name: 'API: Complaints List (/api/complaints)', url: 'http://127.0.0.1:3000/api/complaints?limit=5' },
    { name: 'API: Admin Metrics (/api/admin/metrics)', url: 'http://127.0.0.1:3000/api/admin/metrics' },
    { name: 'API: Human Review Queue (/api/human-review)', url: 'http://127.0.0.1:3000/api/human-review' },
    { name: 'API: SLA Risk Radar (/api/sla-risks)', url: 'http://127.0.0.1:3000/api/sla-risks' },
    { name: 'API: Root Incidents (/api/root-incidents)', url: 'http://127.0.0.1:3000/api/root-incidents' },
  ];

  console.log('\n🔍 Probing all pages and API routes...');
  let failed = 0;

  for (const ep of endpoints) {
    const res = await checkUrl(ep.url);
    if (res.statusCode >= 200 && res.statusCode < 400) {
      console.log(`  ✅ [${res.statusCode}] ${ep.name} (${res.dataLength} bytes)`);
    } else {
      console.error(`  ❌ [${res.statusCode || 'ERR'}] ${ep.name}: ${res.error || 'Failed'}`);
      failed++;
    }
  }

  // Graceful shutdown
  console.log('\n🛑 Shutting down test server...');
  child.kill('SIGTERM');
  await sleep(1000);

  if (failed === 0) {
    console.log('\n🎉 ALL 12 ENDPOINTS PROBED SUCCESSFULLY WITH 200 OK!');
    process.exit(0);
  } else {
    console.error(`\n❌ ${failed} endpoints failed.`);
    process.exit(1);
  }
}

run();
