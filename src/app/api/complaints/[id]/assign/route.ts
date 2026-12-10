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
      include: { citizen: true },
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

    // Update Complaint
    const updated = await prisma.complaint.update({
      where: { id: complaint.id },
      data: {
        assigned_officer_id: officer.id,
        status: newStatus,
      },
      include: {
        assigned_officer: { include: { user: true } },
      },
    });

    // Create Assignment Record
    const assignerId = sessionUser.id;

    await prisma.complaintAssignment.create({
      data: {
        complaint_id: complaint.id,
        assigned_to_user_id: officer.user_id,
        assigned_by_user_id: assignerId,
        role: officer.designation,
        notes: notes || 'Assigned for field action',
      },
    });

    // If status changed to ASSIGNED, record history
    if (newStatus !== previousStatus) {
      await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: previousStatus,
          to_status: newStatus,
          changed_by_id: assignerId,
          remarks: `Assigned to ${officer.designation} (${officer.user.name}). ${notes || ''}`,
        },
      });
    }

    // Record Event
    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: 'OFFICER_ASSIGNED',
        actor_id: assignerId,
        description: `Assigned to ${officer.user.name} (${officer.designation}). Badge: ${officer.badge_no}`,
      },
    });

    // Notify Officer
    await prisma.notification.create({
      data: {
        user_id: officer.user_id,
        complaint_id: complaint.id,
        channel: 'IN_APP',
        title: `New Case Assigned: #${complaint.complaint_id}`,
        message: `You have been allocated grievance for "${complaint.category}" at ${complaint.location}.`,
        is_read: false,
      },
    });

    // Notify Citizen
    await prisma.notification.create({
      data: {
        user_id: complaint.citizen_id,
        complaint_id: complaint.id,
        channel: 'IN_APP',
        title: `Officer Assigned to #${complaint.complaint_id}`,
        message: `Field Officer ${officer.user.name} (${officer.designation}) has been assigned to your grievance.`,
        is_read: false,
      },
    });

    await AgentToolExecutor.toolDispatchWebhook({
      complaintId: complaint.id,
      eventType: 'MANUAL_ASSIGNED',
      webhookTarget: 'mock',
      idempotencyKey: `WH:${complaint.id}:MANUAL_ASSIGNED:${officer.id}:mock`,
      customPayload: { assigned_officer_id: officer.id, assigned_by: sessionUser.id },
    }).catch((e) => console.warn('[POST assign] webhook notice:', e));

    await EmailService.sendOfficerAssignment({
      complaintId: complaint.id,
      officerId: officer.id,
    }).catch(() => {});

    if (complaint.status !== 'ASSIGNED') {
      await EmailService.sendStatusUpdate({
        complaintId: complaint.id,
        previousStatus: complaint.status,
        updatedStatus: 'ASSIGNED',
        explanation: `Assigned to municipal officer ${officer.user.name} (${officer.designation}).`,
        eventSuffix: `assign-${officer.id}`,
      }).catch(() => {});
    }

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

