// Safe read-only database connectivity check for JanSahayak AI startup (run.bat)
// Retries briefly to handle Neon PostgreSQL auto-suspend cold starts without ever
// running destructive schema pushes (--accept-data-loss) on a live database.

const { PrismaClient } = require('@prisma/client');

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 3000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const dbUrl = String(process.env.DATABASE_URL || '');
  const isPostgres = /^postgres(ql)?:\/\//i.test(dbUrl);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const prisma = new PrismaClient();
    try {
      await prisma.$queryRawUnsafe('SELECT 1 AS ok');
      const userCount = await prisma.user.count();
      console.log(
        `[OK] ${isPostgres ? 'PostgreSQL' : 'Database'} connected (${userCount} user account(s) found).`
      );
      if (userCount === 0) {
        console.log('[WARN] Database is reachable but empty. Run: node prisma/seed.js');
      }
      await prisma.$disconnect();
      process.exit(0);
    } catch (err) {
      await prisma.$disconnect().catch(() => {});
      const code = err && err.code ? String(err.code) : '';
      const msg = err && err.message ? String(err.message) : String(err);

      // Table missing (P2021) means DB is reachable but schema not pushed yet
      if (code === 'P2021') {
        console.error('[WARN] Database is reachable, but tables are missing.');
        console.error('       Run: npx prisma db push && node prisma/seed.js');
        process.exit(2);
      }

      if (attempt < MAX_ATTEMPTS) {
        console.log(
          `[WAIT] Database wake-up attempt ${attempt}/${MAX_ATTEMPTS} failed (${code || 'network'}). Retrying in ${RETRY_DELAY_MS / 1000}s...`
        );
        await sleep(RETRY_DELAY_MS);
        continue;
      }

      console.error(`[ERROR] Could not reach database after ${MAX_ATTEMPTS} attempts.`);
      console.error(`        ${code ? code + ': ' : ''}${msg.split('\n')[0]}`);
      console.error('        Check your internet connection / VPN / Neon dashboard status.');
      process.exit(1);
    }
  }
}

main();
