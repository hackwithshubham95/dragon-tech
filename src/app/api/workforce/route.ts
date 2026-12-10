import { NextRequest, NextResponse } from 'next/server';
import { readGovStore, writeGovStore } from '@/lib/gov-store';
import { requireRoles, requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  const store = readGovStore();
  return NextResponse.json({ beats: store.beats, handovers: store.handovers });
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireRoles(req, ['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER', 'ADMIN']);
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const store = readGovStore();

    if (b.kind === 'handover') {
      store.handovers = store.handovers.map((h) =>
        String(h.staff_id) === String(b.staff_id) ? { ...h, active: false } : h
      );
      const entry = {
        id: Date.now(),
        staff_id: String(b.staff_id),
        staff_name: b.staff_name || 'Officer',
        delegate_id: String(b.delegate_id),
        delegate_name: b.delegate_name || 'Relieving Officer',
        from_date: b.from_date,
        to_date: b.to_date,
        reason: b.reason || '',
        pending_count: Number(b.pending_count) || 0,
        active: true,
        created_at: new Date().toISOString(),
      };
      store.handovers.unshift(entry);
      writeGovStore(store);
      return NextResponse.json(entry, { status: 201 });
    }

    const beat = {
      id: Date.now(),
      staff_id: String(b.staff_id),
      staff_name: b.staff_name || 'Officer',
      ward_id: String(b.ward_id),
      beat_note: b.beat_note || 'Primary beat',
      created_at: new Date().toISOString(),
    };
    store.beats.push(beat);
    writeGovStore(store);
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
    const store = readGovStore();
    const idx = store.handovers.findIndex((h) => String(h.id) === String(b.id));
    if (idx >= 0) {
      store.handovers[idx].active = !!b.active;
      writeGovStore(store);
      return NextResponse.json(store.handovers[idx]);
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
    const store = readGovStore();
    if (b.kind === 'handover') {
      store.handovers = store.handovers.filter((h) => String(h.id) !== String(b.id));
    } else {
      store.beats = store.beats.filter((bt) => String(bt.id) !== String(b.id));
    }
    writeGovStore(store);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
