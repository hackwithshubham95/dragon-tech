import { NextRequest, NextResponse } from 'next/server';
import { requireRoles, requireStaff } from '@/lib/server-auth';
import {
  getAdminExt05Stats,
  getStaffResponseMonitoring,
  updateResponsePolicy,
} from '@/lib/services/ext05-service';

export const dynamic = 'force-dynamic';

/**
 * GET /api/ext05/monitoring
 * Real DB Extension 05 dashboard stats, configurable policy, and response requests.
 */
export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const filter = req.nextUrl.searchParams.get('filter') || 'ALL';
    const [stats, requests] = await Promise.all([
      getAdminExt05Stats(),
      getStaffResponseMonitoring({
        role: auth.user.role,
        departmentId: auth.user.department_id,
        filter,
      }),
    ]);

    return NextResponse.json({ ok: true, stats, requests });
  } catch (err: any) {
    console.error('[GET /api/ext05/monitoring]', err?.message || err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to load monitoring data.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/ext05/monitoring
 * Allows ADMIN to update configurable reminder intervals (24h / 48h / 72h defaults) without code changes.
 */
export async function PATCH(req: NextRequest) {
  const auth = requireRoles(req, ['ADMIN']);
  if ('response' in auth) return auth.response;

  try {
    const b = await req.json().catch(() => ({}));
    const policy = await updateResponsePolicy(
      {
        first_reminder_hours: b?.first_reminder_hours,
        second_reminder_hours: b?.second_reminder_hours,
        human_attention_hours: b?.human_attention_hours,
        urgent_first_reminder_hours: b?.urgent_first_reminder_hours,
        urgent_human_attention_hours: b?.urgent_human_attention_hours,
      },
      auth.user.id
    );
    return NextResponse.json({ ok: true, policy });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to update reminder policy.' },
      { status: 400 }
    );
  }
}
