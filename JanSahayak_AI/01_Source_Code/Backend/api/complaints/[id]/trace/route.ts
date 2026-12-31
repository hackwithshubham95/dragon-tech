// JanSahayak AI - Decision Trace & Audit API
// Returns structured decision trace for a complaint.
// Strictly enforces PUBLIC_MASKED view for anyone who is not authorised municipal staff.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DecisionTraceService } from '@/lib/services/decision-trace';
import { SecurityGuard } from '@/lib/security';
import { getAuthenticatedUser, isStaffRole } from '@/lib/server-auth';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;
    const { searchParams } = new URL(req.url);
    const requestedView = (searchParams.get('view') as 'OFFICER' | 'ADMIN' | 'PUBLIC_MASKED') || 'PUBLIC_MASKED';

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id }, { complaint_id: id }] },
      select: {
        id: true,
        citizen_id: true,
        sensitive_flag: true,
        identity_protection_flag: true,
        assigned_officer_id: true,
        assigned_officer: { select: { user_id: true } },
      },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Grievance not found' }, { status: 404 });
    }

    const sessionUser = getAuthenticatedUser(req);
    const staffAuthorized = isStaffRole(sessionUser?.role);
    const isOwner = Boolean(sessionUser && complaint.citizen_id === sessionUser.id);
    const canViewSensitive = Boolean(
      sessionUser && (isOwner || SecurityGuard.isAuthorizedSensitiveViewer(sessionUser, complaint))
    );

    // Protect sensitive/vigilance/identity-hiding traces from anonymous, non-owner citizens, and junior/read-only staff
    if (SecurityGuard.isSensitiveComplaintRecord(complaint) && !canViewSensitive) {
      if (!sessionUser) {
        return NextResponse.json(
          { error: 'Authentication required to inspect sensitive grievance trace.' },
          { status: 401 }
        );
      }
      return NextResponse.json(
        { error: 'Forbidden: Sensitive case trace restricted to complainant, Supervisor, Senior Officer, or Admin.' },
        { status: 403 }
      );
    }

    // Clamp to PUBLIC_MASKED for any caller who is not authorised municipal staff
    const effectiveView: 'OFFICER' | 'ADMIN' | 'PUBLIC_MASKED' = staffAuthorized
      ? requestedView === 'ADMIN' || requestedView === 'OFFICER' || requestedView === 'PUBLIC_MASKED'
        ? requestedView
        : 'OFFICER'
      : 'PUBLIC_MASKED';

    const auditPkg = await DecisionTraceService.getComplaintAuditPackage(id, effectiveView);

    if (!auditPkg) {
      return NextResponse.json({ error: 'Grievance not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      audit: auditPkg,
    });
  } catch (error: any) {
    console.error('Audit trace fetch error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
