import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import { getAuthenticatedUser, requireMutableStaff } from '@/lib/server-auth';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;

    const complaint = await prisma.complaint.findFirst({
      where: {
        OR: [{ id }, { complaint_id: id }],
      },
      include: {
        citizen: {
          select: { id: true, name: true, phone: true, email: true },
        },
        department: {
          select: { id: true, name: true, code: true, description: true, is_active: true },
        },
        zone: true,
        assigned_officer: {
          select: {
            id: true,
            user_id: true,
            department_id: true,
            designation: true,
            employee_id: true,
            badge_no: true,
            is_available: true,
            user: { select: { id: true, name: true } },
          },
        },
        events: {
          orderBy: { created_at: 'desc' },
        },
        status_history: {
          include: {
            changed_by: { select: { id: true, name: true, role: true } },
          },
          orderBy: { created_at: 'desc' },
        },
        evidence: {
          orderBy: { created_at: 'desc' },
        },
        inspection_reports: {
          include: {
            inspector: { select: { id: true, name: true, role: true } },
          },
          orderBy: { created_at: 'desc' },
        },
        work_orders: {
          orderBy: { created_at: 'desc' },
        },
        resolution_reports: {
          include: {
            resolved_by: { select: { id: true, name: true, role: true } },
          },
          orderBy: { created_at: 'desc' },
        },
        approvals: {
          include: {
            approver: { select: { id: true, name: true, role: true } },
          },
          orderBy: { created_at: 'desc' },
        },
        human_reviews: {
          include: {
            reviewer: { select: { id: true, name: true, role: true } },
          },
          orderBy: { created_at: 'desc' },
        },
        parent_relations: {
          include: { related: true },
        },
        child_relations: {
          include: { parent: true },
        },
      },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    // Citizen Data Isolation & Sensitive Case Protection (verified via signed server session)
    const sessionUser = getAuthenticatedUser(req);
    if (
      sessionUser &&
      (sessionUser.role === 'FIELD_OFFICER' || sessionUser.role === 'DEPARTMENT_SUPERVISOR') &&
      sessionUser.department_id &&
      complaint.department_id !== sessionUser.department_id
    ) {
      return NextResponse.json(
        { error: 'Forbidden: You can only access grievances assigned to your department.' },
        { status: 403 }
      );
    }
    const userRole = sessionUser?.role || null;
    const userId = sessionUser?.id || null;

    if (userRole === 'CITIZEN' && userId) {
      if (!SecurityGuard.canCitizenAccessComplaint({ id: userId, role: 'CITIZEN', email: '' }, complaint.citizen_id)) {
        return NextResponse.json(
          { error: 'Access denied: Citizens are permitted to view only their own filed grievances.' },
          { status: 403 }
        );
      }
    }

    const isSensitive = SecurityGuard.isSensitiveComplaintRecord(complaint);
    const isOwner = Boolean(userRole === 'CITIZEN' && userId && userId === complaint.citizen_id);
    const isAllowedSensitiveStaff = SecurityGuard.isAuthorizedSensitiveViewer(sessionUser, complaint);

    if (isSensitive && !isAllowedSensitiveStaff && !isOwner) {
      return NextResponse.json(
        { error: 'Access restricted: Sensitive enforcement / vigilance case requiring authorized access.' },
        { status: sessionUser ? 403 : 401 }
      );
    }

    if (!sessionUser) {
      const masked = {
        ...complaint,
        citizen_id: '',
        original_text: SecurityGuard.redactPiiText(String(complaint.original_text || '')),
        description: SecurityGuard.redactPiiText(String(complaint.description || '')),
        location: SecurityGuard.redactPiiText(String(complaint.location || '')),
        citizen: complaint.citizen
          ? { id: '', name: 'Protected identity', phone: '', email: '' }
          : null,
        identity_masked: true,
      };
      return NextResponse.json({ complaint: masked });
    }

    if (isSensitive && !isOwner) {
      return NextResponse.json({
        complaint: SecurityGuard.maskSensitivePrismaForAuthorizedScreen(complaint),
      });
    }

    if (!isOwner) {
      return NextResponse.json({
        complaint: {
          ...complaint,
          citizen_id: '',
          citizen: complaint.citizen
            ? { id: '', name: 'Protected identity', phone: '', email: '' }
            : null,
          identity_masked: true,
        },
      });
    }

    return NextResponse.json({ complaint });
  } catch (error: any) {
    console.error('Error fetching complaint details:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireMutableStaff(req);
    if ('response' in auth) return auth.response;

    const { id } = params;
    const body = await req.json();
    const {
      department_id,
      zone_id,
      priority,
      urgency,
      sensitive_flag,
      identity_protection_flag,
      notes,
    } = body;

    const existing = await prisma.complaint.findFirst({
      where: { OR: [{ id }, { complaint_id: id }] },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    const updateData: any = {};
    if (department_id) updateData.department_id = department_id;
    if (zone_id) updateData.zone_id = zone_id;
    if (priority) updateData.priority = priority;
    if (urgency) updateData.urgency = urgency;
    if (sensitive_flag !== undefined) updateData.sensitive_flag = Boolean(sensitive_flag);
    if (identity_protection_flag !== undefined)
      updateData.identity_protection_flag = Boolean(identity_protection_flag);

    const updated = await prisma.complaint.update({
      where: { id: existing.id },
      data: updateData,
    });

    // Log Event
    await prisma.complaintEvent.create({
      data: {
        complaint_id: existing.id,
        event_type: 'METADATA_UPDATED',
        actor_id: auth.user.id,
        actor_role: auth.user.role,
        description: `Complaint details updated: ${notes || Object.keys(updateData).join(', ')}`,
      },
    });

    return NextResponse.json({ success: true, complaint: updated });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

