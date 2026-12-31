import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePermission, requireStaff } from '@/lib/server-auth';
import { SecurityGuard } from '@/lib/security';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const grievanceId = searchParams.get('grievance_id');

    const canViewSensitive = SecurityGuard.canAccessSensitiveDetails(auth.user, true);

    if (grievanceId && !canViewSensitive) {
      const target = await prisma.complaint.findFirst({
        where: { OR: [{ id: grievanceId }, { complaint_id: grievanceId }] },
        select: { sensitive_flag: true, identity_protection_flag: true },
      });
      if (SecurityGuard.isSensitiveComplaintRecord(target)) {
        return NextResponse.json(
          { error: 'Forbidden: Sensitive approval records are restricted to Supervisor, Senior Officer, or Admin.' },
          { status: 403 }
        );
      }
    }

    const where: any = {};
    if (grievanceId) where.complaint_id = grievanceId;

    const approvals = await prisma.approval.findMany({
      where,
      include: {
        approver: { select: { name: true, role: true } },
        complaint: {
          select: {
            sensitive_flag: true,
            identity_protection_flag: true,
            inspection_reports: { orderBy: { created_at: 'desc' }, take: 1, select: { estimated_cost: true } },
          },
        },
      },
      orderBy: { created_at: 'desc' },
    });

    const visibleApprovals = canViewSensitive
      ? approvals
      : approvals.filter((a) => !SecurityGuard.isSensitiveComplaintRecord(a.complaint));

    const mapped = visibleApprovals.map((a) => {
      const estCost = a.complaint?.inspection_reports?.[0]?.estimated_cost ?? 0;
      return {
        id: a.id,
        grievance_id: a.complaint_id,
        inspection_id: null,
        amount: estCost,
        decision:
          a.status === 'APPROVED'
            ? 'sanctioned'
            : a.status === 'RETURNED_FOR_CORRECTION'
            ? 'revise'
            : a.status === 'REJECTED'
            ? 'rejected'
            : 'recommended',
        approver_name: a.approver?.name || 'Senior Officer',
        approver_role: (a.approver?.role || 'SENIOR_OFFICER').toLowerCase(),
        remarks: a.comments || '',
        created_at: a.created_at.toISOString(),
      };
    });

    return NextResponse.json(mapped);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'COMPLAINT_APPROVE');
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: String(b.grievance_id) }, { complaint_id: String(b.grievance_id) }] },
    });
    if (!complaint) return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });

    const approverUser = await prisma.user.findUnique({ where: { id: auth.user.id } });
    if (!approverUser) return NextResponse.json({ error: 'Approver user not found' }, { status: 400 });

    const decisionMap: Record<string, string> = {
      sanctioned: 'APPROVED',
      revise: 'RETURNED_FOR_CORRECTION',
      rejected: 'REJECTED',
      recommended: 'PENDING',
    };
    const dbStatus = decisionMap[b.decision] || 'APPROVED';

    const created = await prisma.approval.create({
      data: {
        complaint_id: complaint.id,
        approver_id: approverUser.id,
        approval_type: Number(b.amount) > 25000 ? 'WORK_ORDER' : 'ROUTINE_WORK',
        status: dbStatus,
        comments: b.remarks || '',
        approved_at: b.decision === 'recommended' ? null : new Date(),
      },
    });

    const nextStatus =
      b.decision === 'sanctioned'
        ? 'WORK_ASSIGNED'
        : b.decision === 'revise'
        ? 'INSPECTION_PENDING'
        : b.decision === 'rejected'
        ? 'ACTION_PLANNED'
        : 'APPROVAL_PENDING';

    await prisma.complaint.update({
      where: { id: complaint.id },
      data: { status: nextStatus },
    });

    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: `APPROVAL_${String(b.decision || 'SANCTIONED').toUpperCase()}`,
        actor_role: approverUser.role,
        description: `${String(b.decision).toUpperCase()} (${Number(b.amount || 0).toLocaleString('en-IN')} INR): ${b.remarks || ''}`,
        payload_json: JSON.stringify({ actor_name: approverUser.name }),
      },
    });

    return NextResponse.json(
      {
        id: created.id,
        grievance_id: created.complaint_id,
        inspection_id: b.inspection_id || null,
        amount: Number(b.amount) || 0,
        decision: b.decision,
        approver_name: approverUser.name,
        approver_role: approverUser.role.toLowerCase(),
        remarks: created.comments || '',
        created_at: created.created_at.toISOString(),
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
