import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readGovStore, writeGovStore } from '@/lib/gov-store';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const grievanceId = searchParams.get('grievance_id');
    const store = readGovStore();
    const list = grievanceId
      ? store.feedbacks.filter((f) => String(f.grievance_id) === String(grievanceId))
      : store.feedbacks;
    return NextResponse.json(list);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json();
    const store = readGovStore();
    const entry = {
      id: Date.now(),
      grievance_id: String(b.grievance_id),
      citizen_user_id: b.citizen_user_id || null,
      citizen_name: b.citizen_name || 'Citizen',
      rating: Number(b.rating) || 5,
      comment: b.comment || '',
      reopened: !!b.reopened,
      created_at: new Date().toISOString(),
    };
    store.feedbacks.unshift(entry);
    writeGovStore(store);

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: String(b.grievance_id) }, { complaint_id: String(b.grievance_id) }] },
    });
    if (complaint) {
      const nextStatus = b.reopened ? 'REOPENED' : 'CLOSED';
      await prisma.complaint.update({
        where: { id: complaint.id },
        data: { status: nextStatus },
      });
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: b.reopened ? 'REOPENED' : 'CLOSED',
          actor_role: 'CITIZEN',
          description: b.reopened
            ? `Citizen reopened complaint: ${b.comment || 'Not satisfied with resolution'}`
            : `Citizen rated ${entry.rating}/5 and closed complaint: ${b.comment || 'Resolved satisfactorily'}`,
          payload_json: JSON.stringify({ actor_name: entry.citizen_name }),
        },
      });
    }

    return NextResponse.json(entry, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
