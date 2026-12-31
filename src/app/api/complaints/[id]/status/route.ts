import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { validateStateTransition, getAvailableNextStates, STATE_METADATA, ComplaintState } from '@/lib/state-machine';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { EmailService } from '@/lib/services/email-service';
import { checkResolutionEvidenceRequirement } from '@/lib/services/evidence-policy';
import { WorkProgressService } from '@/lib/services/work-progress-service';
import { publishRealtimeEvent } from '@/lib/realtime-bus';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Authentication required to update complaint status.' }, { status: 401 });
    }

    const { id } = params;
    const body = await req.json();
    const { to_status, remarks } = body;

    if (!to_status) {
      return NextResponse.json({ error: 'Target status (to_status) is required' }, { status: 400 });
    }

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id }, { complaint_id: id }] },
      include: { citizen: true },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    // STATE MACHINE VALIDATION
    const validation = validateStateTransition(complaint.status, to_status);
    if (!validation.isValid) {
      return NextResponse.json(
        {
          error: validation.error,
          current_status: complaint.status,
          target_status: to_status,
          validation_failed: true,
        },
        { status: 400 }
      );
    }

    // ROLE & SENSITIVE CASE VALIDATION
    if (sessionUser.role === 'CITIZEN' && complaint.citizen_id !== sessionUser.id) {
      return NextResponse.json({ error: 'Access denied: cannot modify another citizen grievance.' }, { status: 403 });
    }
    if (to_status === 'CLOSED' && complaint.sensitive_flag && !['SENIOR_OFFICER', 'ADMIN'].includes(sessionUser.role)) {
      return NextResponse.json(
        { error: 'Statutory Guard: Sensitive cases can only be closed by Senior Officer or Admin.' },
        { status: 403 }
      );
    }
    const roleAllowed = getAvailableNextStates(complaint.status, sessionUser.role);
    if (!roleAllowed.includes(to_status as ComplaintState)) {
      return NextResponse.json(
        { error: `Role '${sessionUser.role}' is not permitted to transition from '${complaint.status}' to '${to_status}'.` },
        { status: 403 }
      );
    }

    if (['RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CLOSED'].includes(to_status)) {
      const evCheck = await checkResolutionEvidenceRequirement(prisma, complaint.id, { note: remarks });
      if (!evCheck.ok) {
        return NextResponse.json(
          { error: evCheck.error, evidence_mode: evCheck.mode, missing: evCheck.missing },
          { status: evCheck.status }
        );
      }
    }

    const changed_by_id = sessionUser.id;

    // Execute state transition
    const updated = await prisma.complaint.update({
      where: { id: complaint.id },
      data: { status: to_status },
    });

    if (to_status === 'CANCELLED_WITH_REASON') {
      await prisma.$transaction(async (tx) => {
        const cycle = await WorkProgressService.ensureActiveCycle(tx, complaint.id);
        const currentStage = await tx.complaintStageState.findFirst({
          where: {
            complaint_id: complaint.id,
            cycle_number: cycle.cycle_number,
            status: { notIn: ['COMPLETED', 'NOT_REQUIRED'] },
          },
          orderBy: { stage_number: 'asc' },
        });
        if (currentStage) {
          await WorkProgressService.syncStageDirect(tx, {
            complaintId: complaint.id,
            stageNumber: currentStage.stage_number,
            toStatus: 'BLOCKED',
            actorId: changed_by_id,
            actorName: sessionUser.name,
            actorRole: sessionUser.role,
            reason: remarks || 'Cancelled with reason',
          });
        }
        await tx.complaintWorkCycle.update({
          where: { id: cycle.id },
          data: { is_active: false, closed_at: new Date() },
        });
      }).catch(() => {});
    }

    // Record Status History
    const statusHist = await prisma.complaintStatusHistory.create({
      data: {
        complaint_id: complaint.id,
        from_status: complaint.status,
        to_status,
        changed_by_id: changed_by_id || null,
        remarks: remarks || `Status changed from ${complaint.status} to ${to_status}`,
      },
    });

    await EmailService.notifyCitizenStatusChange({
      complaintId: complaint.id,
      fromStatus: complaint.status,
      toStatus: to_status,
      historyId: statusHist.id,
    }).catch(() => {});

    // Record Event
    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: 'STATUS_CHANGED',
        actor_id: changed_by_id || null,
        description: `Status transitioned to ${STATE_METADATA[to_status as ComplaintState]?.label || to_status}. Remarks: ${remarks || 'None'}`,
      },
    });

    // Notify Citizen
    await prisma.notification.create({
      data: {
        user_id: complaint.citizen_id,
        complaint_id: complaint.id,
        channel: 'IN_APP',
        title: `Grievance #${complaint.complaint_id} Status Updated`,
        message: `Your grievance has progressed to: ${STATE_METADATA[to_status as ComplaintState]?.label || to_status}.${remarks ? ` Note: ${remarks}` : ''}`,
        is_read: false,
      },
    });

    // Audit Log
    await prisma.auditLog.create({
      data: {
        user_id: changed_by_id || null,
        action: 'UPDATE_STATUS',
        entity_type: 'Complaint',
        entity_id: complaint.id,
        old_values: JSON.stringify({ status: complaint.status }),
        new_values: JSON.stringify({ status: to_status, remarks }),
      },
    });

    const statusEventMap: Record<string, string> = {
      ESCALATED: 'SLA_ESCALATION',
      RESOLUTION_REPORTED: 'COMPLAINT_RESOLVED',
      CITIZEN_NOTIFIED: 'COMPLAINT_RESOLVED',
      CLOSED: 'COMPLAINT_CLOSED',
      REOPENED: 'COMPLAINT_REOPENED',
    };
    const whEventType = statusEventMap[to_status];
    if (whEventType) {
      await AgentToolExecutor.toolDispatchWebhook({
        complaintId: complaint.id,
        eventType: whEventType,
        webhookTarget: 'mock',
        idempotencyKey: `WH:${complaint.id}:${whEventType}:mock`,
        customPayload: { from_status: complaint.status, to_status },
      }).catch((e) => console.warn('[POST status] webhook notice:', e));
    }

    publishRealtimeEvent({
      type: to_status === 'CLOSED' || to_status === 'RESOLUTION_REPORTED' ? 'COMPLAINT_RESOLVED' : 'TASK_HANDOFF',
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      targetDepartmentId: complaint.department_id,
      targetUserId: complaint.citizen_id,
      citizenId: complaint.citizen_id,
      summary: `Status updated for ${complaint.complaint_id} → ${to_status}`,
    });

    return NextResponse.json({
      success: true,
      message: `State changed successfully to ${to_status}`,
      complaint: updated,
    });
  } catch (error: any) {
    console.error('State transition error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

