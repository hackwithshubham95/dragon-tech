import { NextRequest, NextResponse } from 'next/server';
import {
  createStaffBeat,
  createStaffHandover,
  deleteStaffBeat,
  deleteStaffHandover,
  getWorkforceStore,
  updateStaffHandoverActive,
} from '@/lib/portal-store';
import { requireRoles, requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  const data = await getWorkforceStore();
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireRoles(req, ['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER', 'ADMIN']);
    if ('response' in auth) return auth.response;

    const b = await req.json();

    if (b.kind === 'handover') {
      const entry = await createStaffHandover({
        staff_id: String(b.staff_id),
        staff_name: b.staff_name || 'Officer',
        delegate_id: String(b.delegate_id),
        delegate_name: b.delegate_name || 'Relieving Officer',
        from_date: b.from_date,
        to_date: b.to_date,
        reason: b.reason || '',
        pending_count: Number(b.pending_count) || 0,
      });
      return NextResponse.json(entry, { status: 201 });
    }

    const beat = await createStaffBeat({
      staff_id: String(b.staff_id),
      staff_name: b.staff_name || 'Officer',
      ward_id: String(b.ward_id),
      beat_note: b.beat_note || 'Primary beat',
    });
    return NextResponse.json(beat, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = requireRoles(req, ['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER', 'ADMIN']);
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const updated = await updateStaffHandoverActive(b.id, !!b.active);
    if (updated) {
      return NextResponse.json(updated);
    }
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = requireRoles(req, ['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER', 'ADMIN']);
    if ('response' in auth) return auth.response;

    const b = await req.json();
    if (b.kind === 'handover') {
      await deleteStaffHandover(b.id);
    } else {
      await deleteStaffBeat(b.id);
    }
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
