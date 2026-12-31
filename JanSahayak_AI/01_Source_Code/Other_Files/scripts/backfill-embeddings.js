// Idempotent, resumable, rate-limited CLI backfill of MockGrievanceHistory dense embeddings (T4).
// Usage: node scripts/backfill-embeddings.js [--limit=800] [--batch=20] [--delay=150] [--resume=GRV-00100]

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function parseArgs() {
  const args = {};
  for (const a of process.argv.slice(2)) {
    const m = a.match(/^--([^=]+)=(.+)$/);
    if (m) args[m[1]] = m[2];
  }
  return args;
}

async function main() {
  const args = parseArgs();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jansahayak-backfill-'));
  try {
    const tsconfigPath = path.join(outDir, 'tsconfig.json');
    const rootPosix = ROOT.replace(/\\/g, '/');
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
          rootDir: rootPosix,
          outDir: outDir.replace(/\\/g, '/'),
          baseUrl: rootPosix,
          paths: { '@/*': ['src/*'] },
        },
        include: [`${rootPosix}/src/lib/**/*.ts`],
      })
    );
    execFileSync(process.execPath, [path.join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', tsconfigPath], {
      stdio: 'pipe',
    });

    const origResolve = Module._resolveFilename;
    const repoNodeModules = path.join(ROOT, 'node_modules');
    Module._resolveFilename = function (request, parent, isMain, options) {
      if (request.startsWith('@/')) {
        return origResolve.call(this, path.join(outDir, 'src', request.slice(2)), parent, isMain, options);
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

    const { backfillHistoricalEmbeddings } = require(path.join(outDir, 'src/lib/services/embedding-service.js'));
    const res = await backfillHistoricalEmbeddings({
      limit: args.limit ? parseInt(args.limit, 10) : 800,
      batchSize: args.batch ? parseInt(args.batch, 10) : 20,
      delayMs: args.delay ? parseInt(args.delay, 10) : 150,
      resumeAfterId: args.resume || undefined,
    });
    console.log(JSON.stringify(res, null, 2));
    if (res.failed_count > 0 && res.embedded_count === 0 && res.skipped_existing === 0) {
      process.exitCode = 1;
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
