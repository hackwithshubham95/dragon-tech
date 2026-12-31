import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser, isReadOnlyStaffRole } from '@/lib/server-auth';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { EmailService } from '@/lib/services/email-service';
import { WorkProgressService } from '@/lib/services/work-progress-service';
import { canCloseComplaint } from '@/lib/services/task-dependency-service';
import { publishRealtimeEvent } from '@/lib/realtime-bus';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Authentication required to close complaints.' }, { status: 401 });
    }

    const { id } = params;
    const body = await req.json();
    const {
      closure_remarks = 'Satisfactory resolution verified and approved by municipal authority.',
      citizen_feedback_rating,
    } = body;

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id }, { complaint_id: id }] },
      include: { citizen: true },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    const user = (await prisma.user.findUnique({ where: { id: sessionUser.id } })) || sessionUser;

    if (isReadOnlyStaffRole(user.role)) {
      return NextResponse.json(
        { error: `Forbidden: Role '${user.role}' is read-only and cannot close complaints.` },
        { status: 403 }
      );
    }

    // Citizens may only confirm closure on their own non-sensitive CITIZEN_NOTIFIED grievance
    if (user.role === 'CITIZEN' && (complaint.citizen_id !== user.id || complaint.status !== 'CITIZEN_NOTIFIED')) {
      return NextResponse.json(
        { error: 'Citizens can only confirm closure for their own grievances after resolution notification.' },
        { status: 403 }
      );
    }

    // Mandatory Rule: Sensitive cases must never be automatically closed,
    // and require Senior Officer or Admin authorization.
    if (complaint.sensitive_flag) {
      const isSeniorOrAdmin = user && ['SENIOR_OFFICER', 'ADMIN'].includes(user.role);
      if (!isSeniorOrAdmin) {
        return NextResponse.json(
          {
            error:
              'Statutory Restriction: Sensitive/enforcement cases can only be closed following Senior Officer (Additional Municipal Commissioner) review.',
          },
          { status: 403 }
        );
      }
    }

    // Extension 03: Grievance must stay open until ALL required linked tasks are completed.
    const taskGate = await canCloseComplaint(complaint.id);
    if (!taskGate.canClose) {
      return NextResponse.json(
        {
          error: `Cannot close grievance while ${taskGate.incomplete.length} required linked task(s) remain incomplete.`,
          incomplete_tasks: taskGate.incomplete,
        },
        { status: 409 }
      );
    }

    // Update Complaint Status to CLOSED
    const updated = await prisma.complaint.update({
      where: { id: complaint.id },
      data: {
        status: 'CLOSED',
      },
    });

    await prisma.$transaction(async (tx) => {
      await WorkProgressService.syncStageDirect(tx, {
        complaintId: complaint.id,
        stageNumber: 8,
        toStatus: 'COMPLETED',
        actorId: user?.id,
        actorName: user?.name,
        actorRole: user?.role,
        remark: closure_remarks,
      });
      await tx.complaintWorkCycle.updateMany({
        where: { complaint_id: complaint.id, is_active: true },
        data: { is_active: false, closed_at: new Date() },
      });
    }).catch(() => {});

    // Record Status History
    const statusHist = await prisma.complaintStatusHistory.create({
      data: {
        complaint_id: complaint.id,
        from_status: complaint.status,
        to_status: 'CLOSED',
        changed_by_id: user?.id,
        remarks: `Formal municipal closure. Remarks: ${closure_remarks}`,
      },
    });

    await EmailService.notifyCitizenStatusChange({
      complaintId: complaint.id,
      fromStatus: complaint.status,
      toStatus: 'CLOSED',
      historyId: statusHist.id,
    }).catch(() => {});

    // Record Event
    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: 'CASE_CLOSED',
        actor_id: user?.id,
        actor_role: user?.role || 'DEPARTMENT_SUPERVISOR',
        description: `Grievance redressed and closed. Remarks: ${closure_remarks}`,
      },
    });

    // Citizen Notification
    await prisma.notification.create({
      data: {
        user_id: complaint.citizen_id,
        complaint_id: complaint.id,
        channel: 'IN_APP',
        title: `Grievance #${complaint.complaint_id} Closed`,
        message: `Your grievance has been closed following verification. Remarks: ${closure_remarks}. Thank you for helping improve our city.`,
        is_read: false,
      },
    });

    // Audit Log
    await prisma.auditLog.create({
      data: {
        user_id: user?.id,
        action: 'CLOSE_COMPLAINT',
        entity_type: 'Complaint',
        entity_id: complaint.id,
        new_values: JSON.stringify({
          status: 'CLOSED',
          closure_remarks,
          citizen_rating: citizen_feedback_rating,
        }),
      },
    });

    await AgentToolExecutor.toolDispatchWebhook({
      complaintId: complaint.id,
      eventType: 'COMPLAINT_CLOSED',
      webhookTarget: 'mock',
      idempotencyKey: `WH:${complaint.id}:COMPLAINT_CLOSED:mock`,
      customPayload: { closed_by: user?.id || null, citizen_rating: citizen_feedback_rating ?? null },
    }).catch((e) => console.warn('[POST close] webhook notice:', e));

    publishRealtimeEvent({
      type: 'COMPLAINT_RESOLVED',
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      targetDepartmentId: complaint.department_id,
      targetUserId: complaint.citizen_id,
      citizenId: complaint.citizen_id,
      summary: `Grievance ${complaint.complaint_id} closed`,
    });

    return NextResponse.json({
      success: true,
      message: `Grievance #${complaint.complaint_id} successfully closed`,
      complaint: updated,
    });
  } catch (error: any) {
    console.error('Case closure error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
