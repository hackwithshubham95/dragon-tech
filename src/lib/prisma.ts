import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaSqliteConfigured: boolean | undefined;
};

function buildPrismaOptions(): ConstructorParameters<typeof PrismaClient>[0] {
  const baseUrl = process.env.DATABASE_URL || '';
  const log: ('warn' | 'error')[] =
    process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'];

  if (baseUrl.startsWith('file:')) {
    const sep = baseUrl.includes('?') ? '&' : '?';
    const extras: string[] = [];
    if (!baseUrl.includes('connection_limit=')) extras.push('connection_limit=1');
    if (!baseUrl.includes('socket_timeout=')) extras.push('socket_timeout=30');
    if (!baseUrl.includes('pool_timeout=')) extras.push('pool_timeout=30');
    const tunedUrl = extras.length > 0 ? `${baseUrl}${sep}${extras.join('&')}` : baseUrl;
    return { log, datasourceUrl: tunedUrl };
  }
  return { log };
}

export const prisma = globalForPrisma.prisma ?? new PrismaClient(buildPrismaOptions());

if (
  !globalForPrisma.prismaSqliteConfigured &&
  (!process.env.DATABASE_URL || process.env.DATABASE_URL.startsWith('file:'))
) {
  globalForPrisma.prismaSqliteConfigured = true;
  prisma
    .$queryRawUnsafe('PRAGMA busy_timeout = 15000;')
    .then(() => prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;'))
    .catch(() => {});
}

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

