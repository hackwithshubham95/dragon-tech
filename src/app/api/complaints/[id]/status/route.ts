import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { validateStateTransition, STATE_METADATA, ComplaintState } from '@/lib/state-machine';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;
    const body = await req.json();
    const { to_status, remarks, changed_by_id } = body;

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

    // Execute state transition
    const updated = await prisma.complaint.update({
      where: { id: complaint.id },
      data: { status: to_status },
    });

    // Record Status History
    await prisma.complaintStatusHistory.create({
      data: {
        complaint_id: complaint.id,
        from_status: complaint.status,
        to_status,
        changed_by_id: changed_by_id || null,
        remarks: remarks || `Status changed from ${complaint.status} to ${to_status}`,
      },
    });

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

