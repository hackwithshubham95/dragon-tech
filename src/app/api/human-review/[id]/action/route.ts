// JanSahayak AI - Human Review Action Endpoint
// Allows authorized officers to approve, modify, request more info, escalate, or reject recommendations.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ControlledToolActions } from '@/lib/services/tool-actions';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { EmailService } from '@/lib/services/email-service';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser || sessionUser.role === 'CITIZEN') {
      return NextResponse.json(
        { error: 'Unauthorized: Only municipal staff can execute Human Review decisions.' },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const { id } = params;
    const body = await req.json();
    const {
      action, // 'APPROVE' | 'MODIFY' | 'REQUEST_INFO' | 'ESCALATE' | 'REJECT'
      findings,
      recommendation,
      modified_category,
      modified_department_id,
      rejection_reason,
      citizen_question,
    } = body;

    const review = await prisma.humanReview.findUnique({
      where: { id },
      include: { complaint: true },
    });

    if (!review) {
      return NextResponse.json({ error: 'Review task not found' }, { status: 404 });
    }

    const complaint = review.complaint;
    const context = {
      actorId: sessionUser.id,
      actorRole: sessionUser.role as any,
    };

    let targetStatus = complaint.status;

    if (action === 'APPROVE') {
      // Approve AI recommendation -> move to TRIAGED
      targetStatus = 'TRIAGED';
      await prisma.complaint.update({
        where: { id: complaint.id },
        data: { status: targetStatus },
      });

      await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: targetStatus,
          changed_by_id: context.actorId,
          remarks: `Human Review Approved: ${recommendation || 'AI routing confirmed by desk operator.'}`,
        },
      });

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'HUMAN_REVIEW_APPROVED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Desk Review completed. AI routing validated. Recommendation: ${recommendation || 'Proceed to Department Supervisor'}`,
        },
      });
    } else if (action === 'MODIFY') {
      // Reviewer modifies category or department
      const updateData: any = { status: 'TRIAGED' };
      if (modified_category) updateData.category = modified_category;
      if (modified_department_id) updateData.department_id = modified_department_id;

      await prisma.complaint.update({
        where: { id: complaint.id },
        data: updateData,
      });

      await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: 'TRIAGED',
          changed_by_id: context.actorId,
          remarks: `Human Review Modified: Category set to '${modified_category || complaint.category}'`,
        },
      });

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'HUMAN_REVIEW_MODIFIED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Desk Operator adjusted classification. Category: ${modified_category || complaint.category}`,
        },
      });
      targetStatus = 'TRIAGED';
    } else if (action === 'REQUEST_INFO') {
      await ControlledToolActions.requestMoreInformation(
        {
          complaintId: complaint.id,
          question: citizen_question || 'Please provide additional landmark or evidence for this complaint.',
        },
        context
      );
      targetStatus = 'WAITING_FOR_CITIZEN_INFORMATION';
    } else if (action === 'ESCALATE') {
      await ControlledToolActions.createEscalation(
        {
          complaintId: complaint.id,
          reason: recommendation || findings || 'Escalated by Review Officer for executive sanction.',
        },
        context
      );
      targetStatus = 'ESCALATED';
    } else if (action === 'REJECT') {
      targetStatus = 'CANCELLED_WITH_REASON';
      await prisma.complaint.update({
        where: { id: complaint.id },
        data: { status: targetStatus },
      });

      await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: targetStatus,
          changed_by_id: context.actorId,
          remarks: `Human Review Rejection: ${rejection_reason || 'Out of jurisdiction or invalid report.'}`,
        },
      });

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'HUMAN_REVIEW_REJECTED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `AI Recommendation rejected by Desk Officer. Reason: ${rejection_reason || 'Invalid report.'}`,
        },
      });
    }

    // Update the review task itself
    const updatedReview = await prisma.humanReview.update({
      where: { id: review.id },
      data: {
        status: action === 'REJECT' ? 'REJECTED' : 'APPROVED',
        reviewer_id: context.actorId,
        findings: findings || `Action taken: ${action}`,
        recommendation: recommendation || rejection_reason || citizen_question,
        reviewed_at: new Date(),
      },
    });

    if (targetStatus !== complaint.status) {
      await EmailService.sendStatusUpdate({
        complaintId: complaint.id,
        previousStatus: complaint.status,
        updatedStatus: targetStatus,
        explanation:
          recommendation || rejection_reason || citizen_question || `Human review decision: ${action}.`,
        eventSuffix: `hr-${updatedReview.id}`,
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      message: `Human review action '${action}' recorded.`,
      review: updatedReview,
      new_status: targetStatus,
    });
  } catch (error: any) {
    console.error('Human review action error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
