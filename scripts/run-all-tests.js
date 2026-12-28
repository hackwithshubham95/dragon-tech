// JanSahayak AI - Unified Sequential Test Runner
// Discovers and runs tsc, scripts/check-i18n-parity.js, root test-*.js, test-server.js (on PORT),
// and tests/test-*.js sequentially. Detects spawn calls for `next start` vs `next dev` and ensures
// `next build` is executed before any `next start` suite and again if an intervening `next dev`
// suite invalidated `.next`. Never kills processes and never prints secrets.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { assertSafeTestDatabaseEnv } = require('../tests/test-db-helper');

const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = (process.env.PORT || '3101').trim() || '3101';

function detectNextUsage(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const usesNextStart =
    /spawn\([\s\S]{0,240}?(?:bin\/next|['"]next['"]|\bnextBin\b)[\s\S]{0,100}?['"]start['"]/m.test(src);
  const usesNextDev =
    /spawn\([\s\S]{0,240}?(?:bin\/next|['"]next['"]|\bnextBin\b)[\s\S]{0,100}?['"]dev['"]/m.test(src);
  return { usesNextStart, usesNextDev };
}

function parseCounts(kind, output, exitCode) {
  if (kind === 'probe') {
    const okMatches = output.match(/✅\s+\[/g) || [];
    const failMatches = output.match(/❌\s+/g) || [];
    return {
      passed: okMatches.length,
      failed: failMatches.length > 0 ? failMatches.length : exitCode === 0 ? 0 : 1,
    };
  }
  if (kind === 'gate') {
    return { passed: exitCode === 0 ? 1 : 0, failed: exitCode === 0 ? 0 : 1 };
  }

  let match = null;
  let last = null;
  const reComma = /(\d+)\s+Passed,\s*(\d+)\s+Failed/gi;
  while ((match = reComma.exec(output)) !== null) {
    last = { passed: Number(match[1]), failed: Number(match[2]) };
  }
  if (!last) {
    const rePipe = /Passed:\s*(\d+)\s*\|\s*Failed:\s*(\d+)/gi;
    while ((match = rePipe.exec(output)) !== null) {
      last = { passed: Number(match[1]), failed: Number(match[2]) };
    }
  }
  if (last) return last;

  const passLines = (output.match(/✅\s+PASS:/g) || []).length;
  const failLines = (output.match(/❌\s+FAIL:/g) || []).length;
  return {
    passed: passLines,
    failed: failLines > 0 ? failLines : exitCode === 0 ? 0 : 1,
  };
}

function runProcess(label, cmdArgs, extraEnv, kind) {
  const startMs = Date.now();
  process.stdout.write(`\n▶ Running ${label}...\n`);
  const childEnv = {
    ...process.env,
    DIRECT_URL: '',
    EMAIL_MODE: 'simulated',
    DISABLE_SLA_SCHEDULER: 'true',
    ...(extraEnv || {}),
  };
  const res = spawnSync(process.execPath, cmdArgs, {
    cwd: ROOT_DIR,
    env: childEnv,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });

  const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
  if (res.status !== 0) {
    const tail = combined.trim().split('\n').slice(-25).join('\n');
    process.stderr.write(`${tail}\n`);
  } else {
    const summaryLine = combined
      .split('\n')
      .filter((l) => /Passed|SUMMARY|PROBED|Parity|✓ Generating static pages/i.test(l))
      .slice(-2)
      .join(' | ')
      .trim();
    if (summaryLine) process.stdout.write(`  ${summaryLine}\n`);
  }

  const exitCode = typeof res.status === 'number' ? res.status : 1;
  const { passed, failed } = parseCounts(kind, combined, exitCode);
  return {
    suite: label,
    kind,
    passed,
    failed,
    exitCode,
    durationSec: ((Date.now() - startMs) / 1000).toFixed(1),
  };
}

function buildPlan() {
  const rootFiles = fs
    .readdirSync(ROOT_DIR)
    .filter((f) => /^test-.*\.js$/i.test(f) && f !== 'test-server.js')
    .sort()
    .map((f) => ({
      label: f,
      relPath: f,
      absPath: path.join(ROOT_DIR, f),
      kind: 'suite',
      ...detectNextUsage(path.join(ROOT_DIR, f)),
    }));

  const serverPath = path.join(ROOT_DIR, 'test-server.js');
  const serverEntry = {
    label: `test-server.js (PORT=${PORT})`,
    relPath: 'test-server.js',
    absPath: serverPath,
    kind: 'probe',
    extraEnv: { PORT },
    ...detectNextUsage(serverPath),
  };

  const testsDir = path.join(ROOT_DIR, 'tests');
  const subFiles = fs
    .readdirSync(testsDir)
    .filter((f) => /^test-.*\.js$/i.test(f) && f !== 'test-db-helper.js')
    .sort()
    .map((f) => {
      const rel = `tests/${f}`;
      const abs = path.join(testsDir, f);
      return {
        label: rel,
        relPath: rel,
        absPath: abs,
        kind: 'suite',
        ...detectNextUsage(abs),
      };
    });

  return [...rootFiles, serverEntry, ...subFiles];
}

function pad(str, width, alignRight = false) {
  const s = String(str);
  if (s.length >= width) return s;
  return alignRight ? ' '.repeat(width - s.length) + s : s + ' '.repeat(width - s.length);
}

function main() {
  assertSafeTestDatabaseEnv(process.env);
  const rows = [];
  let prodBuildFresh = false;
  let buildNum = 0;

  // 1. Validate active PostgreSQL schema + TypeScript compilation + i18n parity first
  rows.push(
    runProcess(
      'prisma generate (PostgreSQL)',
      ['node_modules/prisma/build/index.js', 'generate', '--schema', 'prisma/schema.prisma'],
      { DATABASE_URL: 'postgresql://placeholder:placeholder@localhost:5432/placeholder', DIRECT_URL: 'postgresql://placeholder:placeholder@localhost:5432/placeholder' },
      'gate'
    )
  );
  rows.push(runProcess('tsc --noEmit (PostgreSQL)', ['node_modules/typescript/bin/tsc', '--noEmit'], null, 'gate'));
  rows.push(runProcess('scripts/check-i18n-parity.js', ['scripts/check-i18n-parity.js'], null, 'gate'));

  const sqliteSchemaExists = fs.existsSync(path.join(ROOT_DIR, 'prisma', 'schema.sqlite.prisma'));
  const sqliteTestEnv = {
    DATABASE_URL: 'file:./prisma/test-placeholder.db',
    DIRECT_URL: '',
  };

  try {
    // 2. Temporarily generate SQLite Prisma Client so all isolated temp SQLite test suites run safely
    if (sqliteSchemaExists) {
      rows.push(
        runProcess(
          'prisma generate (SQLite tests)',
          ['node_modules/prisma/build/index.js', 'generate', '--schema', 'prisma/schema.sqlite.prisma'],
          sqliteTestEnv,
          'gate'
        )
      );
      rows.push(runProcess('tsc --noEmit (SQLite)', ['node_modules/typescript/bin/tsc', '--noEmit'], null, 'gate'));
    }

    const plan = buildPlan();

    for (const item of plan) {
      if (item.usesNextStart && !prodBuildFresh) {
        buildNum++;
        const buildRow = runProcess(
          `next build (#${buildNum}, before ${item.relPath})`,
          ['node_modules/next/dist/bin/next', 'build'],
          sqliteTestEnv,
          'gate'
        );
        rows.push(buildRow);
        prodBuildFresh = buildRow.exitCode === 0;
      }

      const row = runProcess(
        item.label,
        [item.relPath],
        { ...sqliteTestEnv, ...(item.extraEnv || {}) },
        item.kind
      );
      rows.push(row);

      if (item.usesNextDev) {
        prodBuildFresh = false;
      }
    }
  } finally {
    // 3. Always restore active PostgreSQL Prisma Client (wait/retry until Windows releases query_engine DLL handle)
    let restoreRow = null;
    for (let attempt = 1; attempt <= 8; attempt++) {
      try {
        const prismaDir = path.join(ROOT_DIR, 'node_modules', '.prisma', 'client');
        if (fs.existsSync(prismaDir)) {
          for (const f of fs.readdirSync(prismaDir)) {
            if (/\.tmp\d+$/i.test(f)) fs.rmSync(path.join(prismaDir, f), { force: true });
          }
        }
      } catch {}
      if (attempt === 1) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
      }
      restoreRow = runProcess(
        'prisma generate (Restore PG)',
        ['node_modules/prisma/build/index.js', 'generate', '--schema', 'prisma/schema.prisma'],
        { DATABASE_URL: 'postgresql://placeholder:placeholder@localhost:5432/placeholder', DIRECT_URL: 'postgresql://placeholder:placeholder@localhost:5432/placeholder' },
        'gate'
      );
      if (restoreRow.exitCode === 0) break;
      if (attempt < 8) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
      }
    }
    if (restoreRow) rows.push(restoreRow);
  }

  console.log('\n================================================================================');
  console.log('JanSahayak AI — Unified Test Runner Summary');
  console.log('================================================================================');
  const colW = 46;
  console.log(
    `${pad('Suite', colW)} | ${pad('Passed', 6, true)} | ${pad('Failed', 6, true)} | ${pad('Exit', 4, true)} | Time`
  );
  console.log(`${'-'.repeat(colW)}-+--------+--------+------+------`);

  let suitePassed = 0;
  let suiteFailed = 0;
  let suiteCount = 0;
  let probePassed = 0;
  let probeFailed = 0;
  let gatePassed = 0;
  let gateFailed = 0;
  let anyFailure = false;

  for (const r of rows) {
    if (r.exitCode !== 0 || r.failed > 0) anyFailure = true;
    if (r.kind === 'suite') {
      suiteCount++;
      suitePassed += r.passed;
      suiteFailed += r.failed;
    } else if (r.kind === 'probe') {
      probePassed += r.passed;
      probeFailed += r.failed;
    } else {
      gatePassed += r.passed;
      gateFailed += r.failed;
    }
    console.log(
      `${pad(r.suite, colW)} | ${pad(r.passed, 6, true)} | ${pad(r.failed, 6, true)} | ${pad(r.exitCode, 4, true)} | ${r.durationSec}s`
    );
  }

  console.log(`${'-'.repeat(colW)}-+--------+--------+------+------`);
  console.log(
    `Suites (${suiteCount}): Passed=${suitePassed}, Failed=${suiteFailed} | Probes: Passed=${probePassed}, Failed=${probeFailed} | Gates: Passed=${gatePassed}, Failed=${gateFailed}`
  );
  console.log(
    `TOTAL Assertions/Probes/Gates: Passed=${suitePassed + probePassed + gatePassed}, Failed=${suiteFailed + probeFailed + gateFailed}`
  );

  if (anyFailure) {
    process.exit(1);
  }
}

main();
