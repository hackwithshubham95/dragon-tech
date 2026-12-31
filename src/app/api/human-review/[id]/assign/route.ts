import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRoles } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

/**
 * Allows a Senior Officer or Admin to assign a staff person (Human Review)
 * to check whether a sensitive complaint's issue is genuinely resolved.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireRoles(req, ['SENIOR_OFFICER', 'ADMIN']);
    if ('response' in auth) return auth.response;

    const body = await req.json().catch(() => ({}));
    const reviewerId = String(body?.reviewer_id || '').trim();
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 1000) : '';

    if (!reviewerId) {
      return NextResponse.json({ error: 'Please select a staff member to assign.' }, { status: 400 });
    }

    const review = await prisma.humanReview.findUnique({
      where: { id: params.id },
      include: {
        complaint: {
          select: { id: true, complaint_id: true, status: true, sensitive_flag: true },
        },
      },
    });
    if (!review) {
      return NextResponse.json({ error: 'Human review task not found.' }, { status: 404 });
    }

    const reviewer = await prisma.user.findUnique({
      where: { id: reviewerId },
      select: { id: true, name: true, email: true, role: true },
    });
    if (!reviewer || reviewer.role === 'CITIZEN') {
      return NextResponse.json({ error: 'Selected reviewer must be an active staff account.' }, { status: 400 });
    }

    const actorById = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { id: true } });
    const actorByEmail =
      !actorById && auth.user.email
        ? await prisma.user.findFirst({ where: { email: auth.user.email.toLowerCase() }, select: { id: true } })
        : null;
    const safeActorId = actorById?.id || actorByEmail?.id || null;

    const updated = await prisma.$transaction(async (tx) => {
      const nextReview = await tx.humanReview.update({
        where: { id: review.id },
        data: {
          reviewer_id: reviewer.id,
          findings: note
            ? `[Assigned by ${auth.user.name}] ${note}`
            : review.findings || `[Assigned by ${auth.user.name}] Verify whether the sensitive issue is genuinely resolved.`,
        },
        include: {
          reviewer: { select: { id: true, name: true, email: true, role: true } },
        },
      });

      await tx.complaintEvent.create({
        data: {
          complaint_id: review.complaint.id,
          event_type: 'HUMAN_REVIEWER_ASSIGNED',
          actor_id: safeActorId,
          actor_role: auth.user.role,
          payload_json: JSON.stringify({
            review_id: review.id,
            reviewer_id: reviewer.id,
            reviewer_name: reviewer.name,
            reviewer_role: reviewer.role,
            note,
          }),
          description: `Senior Officer (${auth.user.name}) assigned ${reviewer.name} (${reviewer.role}) for human resolution verification on #${review.complaint.complaint_id}.`,
        },
      });

      await tx.auditLog.create({
        data: {
          user_id: safeActorId,
          actor_type: 'HUMAN',
          complaint_id: review.complaint.id,
          action: 'ASSIGN_HUMAN_REVIEWER',
          entity_type: 'HumanReview',
          entity_id: review.id,
          old_values: JSON.stringify({ reviewer_id: review.reviewer_id }),
          new_values: JSON.stringify({ reviewer_id: reviewer.id, reviewer_name: reviewer.name, note }),
        },
      });

      await tx.notification.create({
        data: {
          user_id: reviewer.id,
          complaint_id: review.complaint.id,
          channel: 'IN_APP',
          title: `Resolution Check Assigned: #${review.complaint.complaint_id}`,
          message: `${auth.user.name} assigned you to verify whether sensitive complaint #${review.complaint.complaint_id} is resolved.${note ? ` Note: ${note}` : ''}`,
          is_read: false,
          delivery_status: 'DELIVERED',
        },
      });

      return nextReview;
    });

    return NextResponse.json({ ok: true, review: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to assign reviewer.' }, { status: 500 });
  }
}
