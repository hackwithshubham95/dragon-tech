// Reusable test database & Next.js compiler helper for T3-T15 tests.
// Always copies prisma/dev.db into os.tmpdir() and overrides DATABASE_URL so prisma/dev.db is never mutated.

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const http = require('http');
const { execFileSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');

function assertSafeTestDatabaseEnv(env = process.env) {
  for (const name of ['DATABASE_URL', 'DIRECT_URL']) {
    const raw = String(env[name] || '').trim();
    if (!raw) continue;
    const lower = raw.toLowerCase();
    if (lower.startsWith('file:')) continue;
    if (lower.includes('neon.tech')) {
      throw new Error(
        `Blocked test run: ${name} points to a Neon remote database. Tests must never touch remote or production databases.`
      );
    }
    if (lower.startsWith('postgres://') || lower.startsWith('postgresql://')) {
      let host = '';
      try {
        host = new URL(raw).hostname.toLowerCase();
      } catch {
        throw new Error(
          `Blocked test run: ${name} contains an unparseable PostgreSQL URL. Refusing to run tests.`
        );
      }
      if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
        throw new Error(
          `Blocked test run: ${name} points to a non-localhost PostgreSQL host. Tests must never touch remote databases.`
        );
      }
    }
  }
}

function createIsolatedTestDb(prefix = 'jansahayak-testdb-') {
  assertSafeTestDatabaseEnv(process.env);
  const srcDb = path.join(ROOT_DIR, 'prisma', 'dev.db');
  if (!fs.existsSync(srcDb)) {
    throw new Error(`Source SQLite database not found at ${srcDb}`);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const dbPath = path.join(dir, 'test.db');
  fs.copyFileSync(srcDb, dbPath);
  for (const suffix of ['-wal', '-shm']) {
    const srcSidecar = `${srcDb}${suffix}`;
    if (fs.existsSync(srcSidecar)) {
      fs.copyFileSync(srcSidecar, `${dbPath}${suffix}`);
    }
  }
  const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
  process.env.DATABASE_URL = dbUrl;
  process.env.DIRECT_URL = '';
  process.env.DISABLE_SLA_SCHEDULER = 'true';

  return {
    dir,
    dbPath,
    dbUrl,
    cleanup() {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
    },
  };
}

function compileLibToTemp(prefix = 'jansahayak-lib-') {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const tsconfigPath = path.join(outDir, 'tsconfig.json');
  const rootDirPosix = ROOT_DIR.replace(/\\/g, '/');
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
        rootDir: rootDirPosix,
        outDir: outDirPosix,
        baseUrl: rootDirPosix,
        paths: { '@/*': ['src/*'] },
      },
      include: [`${rootDirPosix}/src/lib/**/*.ts`],
    })
  );

  execFileSync(
    process.execPath,
    [path.join(ROOT_DIR, 'node_modules/typescript/bin/tsc'), '-p', tsconfigPath],
    { stdio: 'pipe' }
  );

  const origResolve = Module._resolveFilename;
  const repoNodeModules = path.join(ROOT_DIR, 'node_modules');
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request.startsWith('@/')) {
      const mapped = path.join(outDir, 'src', request.slice(2));
      return origResolve.call(this, mapped, parent, isMain, options);
    }
    try {
      return origResolve.call(this, request, parent, isMain, options);
    } catch {
      return origResolve.call(this, request, parent, isMain, {
        ...(options || {}),
        paths: [repoNodeModules, ...((options && options.paths) || [])],
      });
    }
  };

  return {
    outDir,
    cleanup() {
      try {
        fs.rmSync(outDir, { recursive: true, force: true });
      } catch {}
    },
  };
}

function httpRequest(urlStr, options = {}, bodyObj = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const bodyStr = bodyObj
      ? typeof bodyObj === 'string'
        ? bodyObj
        : JSON.stringify(bodyObj)
      : null;
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method: options.method || 'GET',
        headers: {
          ...(bodyStr ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bodyStr) } : {}),
          ...(options.headers || {}),
        },
        timeout: 15000,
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
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

module.exports = {
  ROOT_DIR,
  assertSafeTestDatabaseEnv,
  createIsolatedTestDb,
  compileLibToTemp,
  httpRequest,
};
