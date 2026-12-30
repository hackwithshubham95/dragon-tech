import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { EmailService } from '@/lib/services/email-service';
import { WorkProgressService } from '@/lib/services/work-progress-service';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser || !['SENIOR_OFFICER', 'ADMIN', 'DEPARTMENT_SUPERVISOR'].includes(sessionUser.role)) {
      return NextResponse.json(
        { error: 'Unauthorized: Only Senior Officers, Supervisors, or Admin can review sanctions.' },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const { id } = params;
    const body = await req.json();
    const {
      decision,
      approval_type = 'WORK_ORDER',
      comments,
      contractor_or_crew = 'Municipal Maintenance Ward Crew',
    } = body;

    const VALID_DECISIONS = ['APPROVED', 'REJECTED', 'RETURNED_FOR_CORRECTION'];
    if (!decision || !VALID_DECISIONS.includes(decision)) {
      return NextResponse.json(
        { error: `Valid decision is required. Allowed: ${VALID_DECISIONS.join(', ')}` },
        { status: 400 }
      );
    }

    if ((decision === 'REJECTED' || decision === 'RETURNED_FOR_CORRECTION') && !comments) {
      return NextResponse.json(
        { error: 'Administrative comments / reasons are mandatory when rejecting or returning for correction.' },
        { status: 400 }
      );
    }

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id }, { complaint_id: id }] },
      include: {
        inspection_reports: { orderBy: { created_at: 'desc' }, take: 1 },
        citizen: true,
      },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    // Resolve approver user strictly from verified server session
    const approverUser = await prisma.user.findUnique({ where: { id: sessionUser.id } }) || sessionUser;

    // Verify Expenditure Permission if cost exceeds ₹25,000
    const latestCost = complaint.inspection_reports[0]?.estimated_cost || null;
    if (approverUser && !SecurityGuard.canApproveExpenditure({
      id: approverUser.id,
      role: approverUser.role as any,
      email: approverUser.email,
    }, latestCost)) {
      return NextResponse.json(
        { error: 'Unauthorized: Sanctioning expenditure exceeding ₹25,000 requires Senior Officer (Deputy/Additional Commissioner) authority.' },
        { status: 403 }
      );
    }

    // Find any existing pending approval for this complaint
    const existingPendingApproval = await prisma.approval.findFirst({
      where: { complaint_id: complaint.id, status: 'PENDING' },
    });

    let approvalRecord;
    if (existingPendingApproval) {
      approvalRecord = await prisma.approval.update({
        where: { id: existingPendingApproval.id },
        data: {
          approver_id: approverUser?.id || existingPendingApproval.approver_id,
          approval_type,
          status: decision,
          comments: comments || `${decision} by Municipal Authority`,
          approved_at: decision === 'APPROVED' ? new Date() : null,
        },
      });
    } else {
      approvalRecord = await prisma.approval.create({
        data: {
          complaint_id: complaint.id,
          approver_id: approverUser?.id || 'system-senior-officer',
          approval_type,
          status: decision,
          comments: comments || `${decision} by Municipal Authority`,
          approved_at: decision === 'APPROVED' ? new Date() : null,
        },
      });
    }

    // Determine target status according to decision
    let targetStatus = complaint.status;
    let workOrder = null;

    if (decision === 'APPROVED') {
      if (complaint.status === 'APPROVAL_PENDING' || complaint.status === 'ACTION_PLANNED') {
        targetStatus = 'WORK_ASSIGNED';
      } else if (complaint.status === 'ESCALATED') {
        targetStatus = 'ASSIGNED';
      }

      // Generate Work Order if entering WORK_ASSIGNED
      if (targetStatus === 'WORK_ASSIGNED') {
        const orderCode = `WO-${Date.now().toString().slice(-6)}`;
        workOrder = await prisma.workOrder.create({
          data: {
            complaint_id: complaint.id,
            order_code: orderCode,
            contractor_or_crew: contractor_or_crew,
            description: `Sanctioned work order for grievance #${complaint.complaint_id}. Scope: ${complaint.inspection_reports[0]?.required_work || complaint.description}. Approval remarks: ${comments || 'Administrative sanction granted.'}`,
            scheduled_start: new Date(),
            status: 'IN_PROGRESS',
          },
        });
      }
    } else if (decision === 'RETURNED_FOR_CORRECTION') {
      targetStatus = 'INSPECTION_PENDING';
    } else {
      // REJECTED
      targetStatus = 'ACTION_PLANNED';
    }

    // Update Complaint Status
    const updatedComplaint = await prisma.complaint.update({
      where: { id: complaint.id },
      data: { status: targetStatus },
    });

    await prisma.$transaction(async (tx) => {
      if (decision === 'APPROVED') {
        await WorkProgressService.syncStageDirect(tx, {
          complaintId: complaint.id,
          stageNumber: 4,
          toStatus: 'COMPLETED',
          actorId: approverUser?.id,
          actorName: approverUser?.name,
          actorRole: approverUser?.role,
          approverId: approverUser?.id,
          approverName: approverUser?.name,
          approvalDecision: 'APPROVED',
          approvalAmount: latestCost,
          remark: comments || 'Estimate accepted with sanction',
        });
        await WorkProgressService.syncStageDirect(tx, {
          complaintId: complaint.id,
          stageNumber: 5,
          toStatus: 'COMPLETED',
          actorId: approverUser?.id,
          actorName: approverUser?.name,
          actorRole: approverUser?.role,
          approverId: approverUser?.id,
          approverName: approverUser?.name,
          approvalDecision: 'APPROVED',
          approvalAmount: latestCost,
          approvalReference: workOrder?.order_code || approvalRecord.id,
          remark: comments || 'Sanction granted',
        });
      } else if (decision === 'RETURNED_FOR_CORRECTION') {
        await WorkProgressService.syncStageDirect(tx, {
          complaintId: complaint.id,
          stageNumber: 4,
          toStatus: 'RETURNED',
          actorId: approverUser?.id,
          actorName: approverUser?.name,
          actorRole: approverUser?.role,
          approverId: approverUser?.id,
          approverName: approverUser?.name,
          approvalDecision: 'RETURNED_FOR_CORRECTION',
          reason: comments || 'Returned for correction',
        });
      } else {
        await WorkProgressService.syncStageDirect(tx, {
          complaintId: complaint.id,
          stageNumber: 5,
          toStatus: 'REJECTED',
          actorId: approverUser?.id,
          actorName: approverUser?.name,
          actorRole: approverUser?.role,
          approverId: approverUser?.id,
          approverName: approverUser?.name,
          approvalDecision: 'REJECTED',
          reason: comments || 'Sanction rejected',
        });
      }
    }).catch(() => {});

    // Record Status History
    const statusHist = await prisma.complaintStatusHistory.create({
      data: {
        complaint_id: complaint.id,
        from_status: complaint.status,
        to_status: targetStatus,
        changed_by_id: approverUser?.id,
        remarks: `Senior Officer decision: ${decision}. Comments: ${comments || 'None'}`,
      },
    });

    await EmailService.notifyCitizenStatusChange({
      complaintId: complaint.id,
      fromStatus: complaint.status,
      toStatus: targetStatus,
      historyId: statusHist.id,
    }).catch(() => {});

    // Record Complaint Event
    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: `SANCTION_${decision}`,
        actor_id: approverUser?.id,
        actor_role: approverUser?.role || 'SENIOR_OFFICER',
        description: `Executive sanction review completed: ${decision}. ${comments || ''}`,
      },
    });

    // Record Audit Log
    await prisma.auditLog.create({
      data: {
        user_id: approverUser?.id,
        action: `EXECUTIVE_${decision}`,
        entity_type: 'Approval',
        entity_id: approvalRecord.id,
        new_values: JSON.stringify({
          complaint_id: complaint.id,
          decision,
          comments,
          targetStatus,
          workOrder: workOrder?.order_code,
        }),
      },
    });

    return NextResponse.json({
      success: true,
      decision,
      approval: approvalRecord,
      work_order: workOrder,
      complaint: updatedComplaint,
      target_status: targetStatus,
    });
  } catch (error: any) {
    console.error('Approval submission error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
