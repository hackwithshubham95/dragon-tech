// JanSahayak AI - Human Review Action Endpoint
// Allows authorized officers to approve, modify, request more info, escalate, or reject recommendations.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ControlledToolActions } from '@/lib/services/tool-actions';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { EmailService } from '@/lib/services/email-service';
import { SecurityGuard } from '@/lib/security';
import { requireMutableStaff } from '@/lib/server-auth';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireMutableStaff(req);
    if ('response' in auth) return auth.response;
    const sessionUser = auth.user;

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

    let complaint = review?.complaint || null;
    if (!review) {
      const complaintLookupId = id.startsWith('complaint:') ? id.slice('complaint:'.length) : id;
      complaint = await prisma.complaint.findFirst({
        where: {
          OR: [{ id: complaintLookupId }, { complaint_id: complaintLookupId }],
          status: 'HUMAN_REVIEW_REQUIRED',
        },
      });
    }

    if (!complaint) {
      return NextResponse.json({ error: 'Review task not found' }, { status: 404 });
    }
    if (
      SecurityGuard.isSensitiveComplaintRecord(complaint) &&
      !SecurityGuard.canAccessSensitiveDetails(sessionUser, true)
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Sensitive Human Review actions require Supervisor, Senior Officer, or Admin.' },
        { status: 403 }
      );
    }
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

      const hrHist = await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: targetStatus,
          changed_by_id: context.actorId,
          remarks: `Human Review Approved: ${recommendation || 'AI routing confirmed by desk operator.'}`,
        },
      });
      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: targetStatus,
        historyId: hrHist.id,
      }).catch(() => {});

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
      const deptChanged = Boolean(modified_department_id && modified_department_id !== complaint.department_id);
      const targetDept = deptChanged
        ? await prisma.department.findUnique({ where: { id: modified_department_id }, select: { id: true, name: true } })
        : null;

      await prisma.complaint.update({
        where: { id: complaint.id },
        data: updateData,
      });

      const hrModHist = await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: 'TRIAGED',
          changed_by_id: context.actorId,
          remarks: `Human Review Modified: Category set to '${modified_category || complaint.category}'`,
        },
      });
      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: 'TRIAGED',
        historyId: hrModHist.id,
        departmentChanged: deptChanged,
        targetDepartmentId: targetDept?.id || complaint.department_id,
        targetDepartmentName: targetDept?.name || null,
      }).catch(() => {});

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

      const hrRejHist = await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: targetStatus,
          changed_by_id: context.actorId,
          remarks: `Human Review Rejection: ${rejection_reason || 'Out of jurisdiction or invalid report.'}`,
        },
      });
      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: targetStatus,
        historyId: hrRejHist.id,
      }).catch(() => {});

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

    // Update the review task itself, or create the completed record if triggered from a fallback queue item
    const reviewStatus = action === 'REJECT' ? 'REJECTED' : 'APPROVED';
    const reviewFindings = findings || `Action taken: ${action}`;
    const reviewRecommendation = recommendation || rejection_reason || citizen_question;

    const updatedReview = review
      ? await prisma.humanReview.update({
          where: { id: review.id },
          data: {
            status: reviewStatus,
            reviewer_id: context.actorId,
            findings: reviewFindings,
            recommendation: reviewRecommendation,
            reviewed_at: new Date(),
          },
        })
      : await prisma.humanReview.create({
          data: {
            complaint_id: complaint.id,
            review_reason: 'Human Review action executed on fallback status entry',
            status: reviewStatus,
            reviewer_id: context.actorId,
            findings: reviewFindings,
            recommendation: reviewRecommendation,
            reviewed_at: new Date(),
          },
        });

    if (
      (action === 'APPROVE' || action === 'MODIFY') &&
      !complaint.assigned_officer_id &&
      !complaint.sensitive_flag &&
      !complaint.identity_protection_flag
    ) {
      await AgentToolExecutor.toolAutonomousAssignment({
        complaintId: complaint.id,
        targetDepartmentId:
          action === 'MODIFY' ? modified_department_id || complaint.department_id : complaint.department_id,
      }).catch((assignErr) => {
        console.warn('[human-review action] post-approval auto-assignment notice:', assignErr);
      });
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
