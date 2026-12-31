// JanSahayak AI - Live Neon Excel Snapshot Download API (ADMIN only)
// Read-only snapshot transaction against Neon PostgreSQL + 1 AuditLog entry.
// Never uses cache, SQLite, JSON, CSV, or mock fallbacks; returns 503 if DB is not Neon.

import { NextRequest, NextResponse } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import {
  ForbiddenExportError,
  generateLiveExcelSnapshot,
  NonNeonDatabaseError,
} from '@/lib/excel/exporter';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireRoles(req, ['ADMIN']);
  if ('response' in auth) return auth.response;

  try {
    const result = await generateLiveExcelSnapshot({
      id: auth.user.id,
      name: auth.user.name,
      role: auth.user.role,
    });

    return new NextResponse(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${result.fileName}"`,
        'Content-Length': String(result.buffer.length),
        'Cache-Control': 'private, no-store, no-cache, must-revalidate',
        'Pragma': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'X-Export-Id': result.exportId,
        'X-Export-Complaints': String(result.rowCounts.Master_Complaints ?? 0),
      },
    });
  } catch (err: any) {
    if (err instanceof ForbiddenExportError || err?.status === 403) {
      return NextResponse.json(
        { error: err?.message || 'Forbidden: ADMIN role required.' },
        { status: 403 }
      );
    }
    if (err instanceof NonNeonDatabaseError || err?.status === 503) {
      return NextResponse.json(
        { error: err?.message || 'Live Excel export requires Neon PostgreSQL.' },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: err?.message || 'Failed to generate live Excel snapshot.' },
      { status: 500 }
    );
  }
}
