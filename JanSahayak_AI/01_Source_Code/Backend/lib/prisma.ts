import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaSqliteConfigured: boolean | undefined;
};

export function isPostgresProvider(): boolean {
  const url = (process.env.DATABASE_URL || '').trim().toLowerCase();
  return url.startsWith('postgres://') || url.startsWith('postgresql://');
}

/**
 * Provider-aware case-insensitive substring filter.
 * SQLite rejects `mode: 'insensitive'`, while PostgreSQL requires it for case-insensitive matching.
 */
export function containsInsensitive(value: string): any {
  return isPostgresProvider()
    ? { contains: value, mode: 'insensitive' }
    : { contains: value };
}

function buildPrismaOptions(): ConstructorParameters<typeof PrismaClient>[0] {
  const baseUrl = (process.env.DATABASE_URL || '').trim();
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

  const lower = baseUrl.toLowerCase();
  if (lower.startsWith('postgres://') || lower.startsWith('postgresql://')) {
    const sep = baseUrl.includes('?') ? '&' : '?';
    const extras: string[] = [];
    if (!lower.includes('connect_timeout=')) extras.push('connect_timeout=30');
    if (!lower.includes('pool_timeout=')) extras.push('pool_timeout=30');
    if (lower.includes('-pooler') && !lower.includes('pgbouncer=')) extras.push('pgbouncer=true');
    const tunedUrl = extras.length > 0 ? `${baseUrl}${sep}${extras.join('&')}` : baseUrl;
    return { log, datasourceUrl: tunedUrl };
  }

  return { log };
}

export const prisma = globalForPrisma.prisma ?? new PrismaClient(buildPrismaOptions());

if (
  !globalForPrisma.prismaSqliteConfigured &&
  Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.startsWith('file:'))
) {
  globalForPrisma.prismaSqliteConfigured = true;
  prisma
    .$queryRawUnsafe('PRAGMA busy_timeout = 15000;')
    .then(() => prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;'))
    .catch(() => {});
}

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

