import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { hasPermission } from '@/lib/permissions';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { EmailService } from '@/lib/services/email-service';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser || !hasPermission(sessionUser.role, 'COMPLAINT_ASSIGN')) {
      return NextResponse.json(
        { error: 'Unauthorized: Only Supervisors, Grievance Desk, Senior Officers, or Admin can assign officers.' },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const { id } = params;
    const body = await req.json();
    const { officer_id, notes } = body;

    if (!officer_id) {
      return NextResponse.json({ error: 'officer_id is required' }, { status: 400 });
    }

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id }, { complaint_id: id }] },
      include: {
        citizen: true,
        department: true,
        assigned_officer: { include: { user: true } },
      },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    const officer = await prisma.officer.findUnique({
      where: { id: officer_id },
      include: { user: true, department: true },
    });

    if (!officer) {
      return NextResponse.json({ error: 'Officer record not found' }, { status: 404 });
    }

    // Determine target status
    const previousStatus = complaint.status;
    const newStatus = ['DRAFT', 'REGISTERED', 'TRIAGED'].includes(previousStatus) ? 'ASSIGNED' : previousStatus;

    // Sequential repeat: already assigned to the exact same officer in the same status
    if (complaint.assigned_officer_id === officer.id && previousStatus === newStatus) {
      return NextResponse.json({
        success: true,
        unchanged: true,
        message: `Assigned to ${officer.user.name}`,
        complaint,
      });
    }

    const assignerId = sessionUser.id;
    let preChangeUpdatedAt = complaint.updated_at;
    let effectivePrevStatus = previousStatus;
    let effectiveNewStatus = newStatus;

    const txResult = await prisma.$transaction(async (tx) => {
      // Optimistic concurrency guard on complaint's pre-read updated_at (retry once only if a different state won)
      let currentSnapshot: typeof complaint | null = complaint;
      let updatedComplaint: any = null;

      for (let attempt = 0; attempt < 2; attempt++) {
        preChangeUpdatedAt = currentSnapshot.updated_at;
        effectivePrevStatus = currentSnapshot.status;
        effectiveNewStatus = ['DRAFT', 'REGISTERED', 'TRIAGED'].includes(effectivePrevStatus)
          ? 'ASSIGNED'
          : effectivePrevStatus;

        if (currentSnapshot.assigned_officer_id === officer.id && effectivePrevStatus === effectiveNewStatus) {
          const existingWithOfficer = await tx.complaint.findUnique({
            where: { id: complaint.id },
            include: { assigned_officer: { include: { user: true } } },
          });
          return { kind: 'UNCHANGED' as const, complaint: existingWithOfficer };
        }

        const nextUpdatedAt = new Date(Math.max(Date.now(), preChangeUpdatedAt.getTime() + 1));
        const guard = await tx.complaint.updateMany({
          where: {
            id: complaint.id,
            updated_at: preChangeUpdatedAt,
          },
          data: {
            assigned_officer_id: officer.id,
            status: effectiveNewStatus,
            updated_at: nextUpdatedAt,
          },
        });

        if (guard.count === 1) {
          updatedComplaint = await tx.complaint.findUnique({
            where: { id: complaint.id },
            include: { assigned_officer: { include: { user: true } } },
          });
          break;
        }

        // Lost optimistic race: inspect latest committed row inside transaction
        currentSnapshot = await tx.complaint.findUnique({
          where: { id: complaint.id },
          include: {
            citizen: true,
            department: true,
            assigned_officer: { include: { user: true } },
          },
        });
        if (!currentSnapshot) {
          return { kind: 'NOT_FOUND' as const };
        }
        if (currentSnapshot.assigned_officer_id === officer.id && currentSnapshot.status === effectiveNewStatus) {
          return { kind: 'UNCHANGED' as const, complaint: currentSnapshot };
        }
      }

      if (!updatedComplaint) {
        const latest = await tx.complaint.findUnique({
          where: { id: complaint.id },
          include: { assigned_officer: { include: { user: true } } },
        });
        return { kind: 'UNCHANGED' as const, complaint: latest };
      }

      const priorAssignCount = await tx.complaintAssignment.count({ where: { complaint_id: complaint.id } });
      const isFirstAssignment = priorAssignCount === 0;

      await tx.complaintAssignment.create({
        data: {
          complaint_id: complaint.id,
          assigned_to_user_id: officer.user_id,
          assigned_by_user_id: assignerId,
          role: officer.designation,
          notes: notes || 'Assigned for field action',
        },
      });

      if (effectiveNewStatus !== effectivePrevStatus) {
        await tx.complaintStatusHistory.create({
          data: {
            complaint_id: complaint.id,
            from_status: effectivePrevStatus,
            to_status: effectiveNewStatus,
            changed_by_id: assignerId,
            remarks: `Assigned to ${officer.designation} (${officer.user.name}). ${notes || ''}`,
          },
        });
      }

      await tx.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'OFFICER_ASSIGNED',
          actor_id: assignerId,
          description: `Assigned to ${officer.user.name} (${officer.designation}). Badge: ${officer.badge_no}`,
        },
      });

      await tx.notification.create({
        data: {
          user_id: officer.user_id,
          complaint_id: complaint.id,
          channel: 'IN_APP',
          title: `New Case Assigned: #${complaint.complaint_id}`,
          message: `You have been allocated grievance for "${complaint.category}" at ${complaint.location}.`,
          is_read: false,
        },
      });

      await tx.notification.create({
        data: {
          user_id: complaint.citizen_id,
          complaint_id: complaint.id,
          channel: 'IN_APP',
          title: `Officer Assigned to #${complaint.complaint_id}`,
          message: `Field Officer ${officer.user.name} (${officer.designation}) has been assigned to your grievance.`,
          is_read: false,
        },
      });

      return {
        kind: 'ASSIGNED' as const,
        complaint: updatedComplaint,
        isFirstAssignment,
        preChangeUpdatedAt,
        fromStatus: effectivePrevStatus,
        toStatus: effectiveNewStatus,
      };
    });

    if (txResult.kind === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    if (txResult.kind === 'UNCHANGED') {
      return NextResponse.json({
        success: true,
        unchanged: true,
        message: `Assigned to ${officer.user.name}`,
        complaint: txResult.complaint,
      });
    }

    const updated = txResult.complaint;

    await AgentToolExecutor.toolDispatchWebhook({
      complaintId: complaint.id,
      eventType: 'MANUAL_ASSIGNED',
      webhookTarget: 'mock',
      idempotencyKey: `WH:${complaint.id}:MANUAL_ASSIGNED:${officer.id}:${txResult.preChangeUpdatedAt.getTime()}:mock`,
      customPayload: { assigned_officer_id: officer.id, assigned_by: sessionUser.id },
    }).catch((e) => console.warn('[POST assign] webhook notice:', e));

    const assignTransitionKey = `${officer.department_id}:${officer.id}:${txResult.preChangeUpdatedAt.getTime()}`;

    await Promise.allSettled([
      EmailService.notifyAssignment({
        complaintId: complaint.id,
        departmentId: officer.department_id,
        officerId: officer.id,
        assignmentId: assignTransitionKey,
        mode: 'ASSIGN_OFFICER',
      }).catch(() => {}),
      EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: txResult.fromStatus,
        toStatus: txResult.toStatus,
        historyId: assignTransitionKey,
        departmentChanged: false,
        firstAssignment: txResult.isFirstAssignment,
        targetDepartmentId: complaint.department_id,
        targetDepartmentName: complaint.department?.name || officer.department?.name || null,
      }).catch(() => {}),
    ]);

    return NextResponse.json({
      success: true,
      message: `Assigned to ${officer.user.name}`,
      complaint: updated,
    });
  } catch (error: any) {
    console.error('Assignment error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

