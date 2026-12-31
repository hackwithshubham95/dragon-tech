import { NextRequest, NextResponse } from 'next/server';
import { requireMutableStaff } from '@/lib/server-auth';
import { processPendingResponseReminders } from '@/lib/services/ext05-service';

export const dynamic = 'force-dynamic';

/**
 * POST /api/ext05/reminders/run
 * Processes due citizen reminders using the configurable schedule (24h / 48h / 72h defaults).
 * simulateOffsetHours is restricted strictly to ADMIN / SENIOR_OFFICER for testing.
 */
export async function POST(req: NextRequest) {
  const auth = requireMutableStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const b = await req.json().catch(() => ({}));
    const rawOffset = Number(b?.simulateOffsetHours || 0);
    const canSimulate = auth.user.role === 'ADMIN' || auth.user.role === 'SENIOR_OFFICER';
    const simulateOffsetHours =
      canSimulate && Number.isFinite(rawOffset) && rawOffset >= 0 && rawOffset <= 720
        ? rawOffset
        : 0;

    const result = await processPendingResponseReminders({
      complaintId: typeof b?.complaintId === 'string' && b.complaintId.trim() ? b.complaintId.trim() : undefined,
      requestId: typeof b?.requestId === 'string' && b.requestId.trim() ? b.requestId.trim() : undefined,
      simulateOffsetHours,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    console.error('[POST /api/ext05/reminders/run]', err?.message || err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Reminder sweep failed.' },
      { status: 500 }
    );
  }
}
