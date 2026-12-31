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
    const status = searchParams.get('status');

    const canViewSensitive = SecurityGuard.canAccessSensitiveDetails(auth.user, true);

    if (grievanceId && !canViewSensitive) {
      const target = await prisma.complaint.findFirst({
        where: { OR: [{ id: grievanceId }, { complaint_id: grievanceId }] },
        select: { sensitive_flag: true, identity_protection_flag: true },
      });
      if (SecurityGuard.isSensitiveComplaintRecord(target)) {
        return NextResponse.json(
          { error: 'Forbidden: Sensitive inspection records are restricted to Supervisor, Senior Officer, or Admin.' },
          { status: 403 }
        );
      }
    }

    const where: any = {};
    if (grievanceId) where.complaint_id = grievanceId;

    const reports = await prisma.inspectionReport.findMany({
      where,
      include: {
        inspector: { select: { name: true } },
        complaint: {
          select: {
            status: true,
            sensitive_flag: true,
            identity_protection_flag: true,
            evidence: { orderBy: { created_at: 'desc' }, take: 1 },
          },
        },
      },
      orderBy: { created_at: 'desc' },
    });

    const visibleReports = canViewSensitive
      ? reports
      : reports.filter((r) => !SecurityGuard.isSensitiveComplaintRecord(r.complaint));

    let mapped = visibleReports.map((r) => ({
      id: r.id,
      grievance_id: r.complaint_id,
      engineer_name: r.inspector?.name || 'Junior Engineer',
      findings: r.findings,
      severity: (r.severity || 'moderate').toLowerCase(),
      estimated_cost: r.estimated_cost || 0,
      materials: r.materials_required || '',
      recommendation: r.recommended_action,
      photo_url: r.complaint?.evidence?.[0]?.file_url || null,
      status: r.complaint?.status === 'ACTION_PLANNED' ? 'submitted' : 'reviewed',
      created_at: r.created_at.toISOString(),
    }));

    if (status === 'submitted') {
      mapped = mapped.filter((m) => m.status === 'submitted');
    }

    return NextResponse.json(mapped);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'COMPLAINT_INSPECT');
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: String(b.grievance_id) }, { complaint_id: String(b.grievance_id) }] },
    });
    if (!complaint) return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });

    const officerUser = await prisma.user.findUnique({ where: { id: auth.user.id } });
    if (!officerUser) return NextResponse.json({ error: 'Inspector user not found' }, { status: 400 });

    const created = await prisma.inspectionReport.create({
      data: {
        complaint_id: complaint.id,
        inspector_id: officerUser.id,
        location_verified: true,
        problem_confirmed: true,
        severity: String(b.severity || 'MEDIUM').toUpperCase(),
        required_work: b.recommendation || b.findings,
        materials_required: b.materials || null,
        findings: b.findings,
        estimated_cost: Number(b.estimated_cost) || 0,
        recommended_action: b.recommendation || b.findings,
      },
    });

    if (b.photo_url) {
      await prisma.complaintEvidence.create({
        data: {
          complaint_id: complaint.id,
          file_url: b.photo_url,
          file_type: 'IMAGE',
          caption: 'Field inspection site photograph',
          uploaded_by_id: officerUser.id,
        },
      });
    }

    const cost = Number(b.estimated_cost) || 0;
    const nextStatus = cost > 25000 ? 'APPROVAL_PENDING' : 'ACTION_PLANNED';

    await prisma.complaint.update({
      where: { id: complaint.id },
      data: { status: nextStatus },
    });

    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: 'INSPECTION_SUBMITTED',
        actor_role: 'FIELD_OFFICER',
        description: `Site inspection submitted by ${officerUser.name}. Estimate: ₹${cost.toLocaleString('en-IN')}.`,
        payload_json: JSON.stringify({ actor_name: officerUser.name, attachment_url: b.photo_url || null }),
      },
    });

    return NextResponse.json(
      {
        id: created.id,
        grievance_id: created.complaint_id,
        engineer_name: officerUser.name,
        findings: created.findings,
        severity: created.severity.toLowerCase(),
        estimated_cost: created.estimated_cost || 0,
        materials: created.materials_required || '',
        recommendation: created.recommended_action,
        photo_url: b.photo_url || null,
        status: 'submitted',
        created_at: created.created_at.toISOString(),
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
