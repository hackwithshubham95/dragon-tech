import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readGovStore, writeGovStore } from '@/lib/gov-store';
import { isStaffRole, requireAuth } from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const { searchParams } = new URL(req.url);
    const grievanceId = searchParams.get('grievance_id');

    if (!isStaffRole(auth.user.role)) {
      if (!grievanceId) {
        return NextResponse.json({ error: 'Forbidden: grievance_id is required.' }, { status: 403 });
      }
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: String(grievanceId) }, { complaint_id: String(grievanceId) }] },
        select: { id: true, citizen_id: true, sensitive_flag: true },
      });
      if (complaint && complaint.citizen_id !== auth.user.id && complaint.sensitive_flag) {
        return NextResponse.json({ error: 'Forbidden: access denied to sensitive feedback.' }, { status: 403 });
      }
    }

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
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: String(b.grievance_id) }, { complaint_id: String(b.grievance_id) }] },
    });
    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    const isOwner = complaint.citizen_id === auth.user.id;
    const isAuthorizedAdmin = ['ADMIN', 'SENIOR_OFFICER'].includes(auth.user.role);
    if (!isOwner && !isAuthorizedAdmin) {
      return NextResponse.json(
        { error: 'Forbidden: Only the filing citizen or Senior Officer/Admin can submit resolution feedback.' },
        { status: 403 }
      );
    }

    const store = readGovStore();
    const entry = {
      id: Date.now(),
      grievance_id: String(b.grievance_id),
      citizen_user_id: auth.user.id,
      citizen_name: auth.user.name || 'Citizen',
      rating: Number(b.rating) || 5,
      comment: b.comment || '',
      reopened: !!b.reopened,
      created_at: new Date().toISOString(),
    };
    store.feedbacks.unshift(entry);
    writeGovStore(store);

    const nextStatus = b.reopened ? 'REOPENED' : 'CLOSED';
    await prisma.complaint.update({
      where: { id: complaint.id },
      data: { status: nextStatus },
    });
    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: b.reopened ? 'REOPENED' : 'CLOSED',
        actor_id: auth.user.id,
        actor_role: auth.user.role,
        description: b.reopened
          ? `Citizen reopened complaint: ${b.comment || 'Not satisfied with resolution'}`
          : `Citizen rated ${entry.rating}/5 and closed complaint: ${b.comment || 'Resolved satisfactorily'}`,
        payload_json: JSON.stringify({ actor_name: entry.citizen_name }),
      },
    });

    return NextResponse.json(entry, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
