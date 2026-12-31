import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';
import { mapPrismaStatusToStage } from '@/lib/prisma-mappers';
import { getAuthenticatedUser, isReadOnlyStaffRole, isStaffRole, requireAuth } from '@/lib/server-auth';
import { SecurityGuard } from '@/lib/security';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const grievanceId = searchParams.get('grievance_id');
    if (!grievanceId) return NextResponse.json([]);

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: grievanceId }, { complaint_id: grievanceId }] },
      include: { assigned_officer: { select: { user_id: true } } },
    });
    if (!complaint) return NextResponse.json([]);

    const sessionUser = getAuthenticatedUser(req);
    const owner = Boolean(sessionUser && sessionUser.id === complaint.citizen_id);
    const isProtected = SecurityGuard.isSensitiveComplaintRecord(complaint);
    const canViewSensitive = Boolean(
      sessionUser && (owner || SecurityGuard.isAuthorizedSensitiveViewer(sessionUser, complaint))
    );
    if (isProtected && !canViewSensitive) {
      return NextResponse.json(
        { error: 'Unauthorized: sensitive case events require owner, assigned officer, Supervisor, Senior Officer, or Admin authentication.' },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const events = await prisma.complaintEvent.findMany({
      where: { complaint_id: complaint.id },
      orderBy: { created_at: 'asc' },
    });

    const mapped = events.map((e) => {
      let extra: any = {};
      try {
        extra = e.payload_json ? JSON.parse(e.payload_json) : {};
      } catch {
        extra = {};
      }
      return {
        id: e.id,
        grievance_id: e.complaint_id,
        stage: mapPrismaStatusToStage(complaint.status),
        action: e.event_type.toLowerCase(),
        actor_name:
          isProtected && (e.actor_id === complaint.citizen_id || String(e.actor_role || '').toUpperCase() === 'CITIZEN')
            ? 'Protected identity'
            : extra.actor_name || e.actor_role || 'Municipal System',
        actor_role: (e.actor_role || 'system').toLowerCase(),
        remarks: isProtected ? SecurityGuard.redactPiiText(e.description) : e.description,
        remarks_mr: isProtected && extra.remarks_mr ? SecurityGuard.redactPiiText(String(extra.remarks_mr)) : extra.remarks_mr || '',
        attachment_url: extra.attachment_url || null,
        created_at: e.created_at.toISOString(),
      };
    });

    return NextResponse.json(mapped);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    if (isReadOnlyStaffRole(auth.user.role)) {
      return NextResponse.json(
        { error: `Forbidden: Role '${auth.user.role}' is read-only and cannot add case notes.` },
        { status: 403 }
      );
    }

    const b = await req.json();
    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: String(b.grievance_id) }, { complaint_id: String(b.grievance_id) }] },
    });
    if (!complaint) return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });

    if (!isStaffRole(auth.user.role) && complaint.citizen_id !== auth.user.id) {
      return NextResponse.json({ error: 'Forbidden: cannot add events to another citizen grievance.' }, { status: 403 });
    }

    const created = await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: String(b.action || 'NOTE').toUpperCase(),
        actor_id: auth.user.id,
        actor_role: auth.user.role,
        description: b.remarks || '',
        payload_json: JSON.stringify({
          actor_name: auth.user.name,
          remarks_mr: b.remarks_mr || '',
          attachment_url: b.attachment_url || null,
        }),
      },
    });

    return NextResponse.json({
      id: created.id,
      grievance_id: created.complaint_id,
      stage: b.stage || mapPrismaStatusToStage(complaint.status),
      action: b.action || 'note',
      actor_name: b.actor_name || 'Official',
      actor_role: b.actor_role || 'admin',
      remarks: created.description,
      remarks_mr: b.remarks_mr || '',
      attachment_url: b.attachment_url || null,
      created_at: created.created_at.toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
