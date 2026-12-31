import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isStaffRole, requireAuth, requireMutableStaff } from '@/lib/server-auth';
import {
  createResponseRequest,
  getStaffResponseMonitoring,
  listCitizenResponseRequests,
} from '@/lib/services/ext05-service';

export const dynamic = 'force-dynamic';

/**
 * GET /api/ext05/response-requests
 * - Citizen: returns strictly their own response requests + reminder history.
 * - Staff: returns department-scoped "Citizen Response Monitoring" list with filter support.
 */
export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  try {
    const scope = req.nextUrl.searchParams.get('scope');
    if (isStaffRole(auth.user.role) && scope !== 'mine') {
      const filter = req.nextUrl.searchParams.get('filter') || 'ALL';
      const items = await getStaffResponseMonitoring({
        role: auth.user.role,
        departmentId: auth.user.department_id,
        filter,
      });
      return NextResponse.json({ ok: true, requests: items });
    }

    const items = await listCitizenResponseRequests(auth.user.id);
    return NextResponse.json({ ok: true, requests: items });
  } catch (err: any) {
    console.error('[GET /api/ext05/response-requests]', err?.message || err);
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to load response requests.' }, { status: 500 });
  }
}

/**
 * POST /api/ext05/response-requests
 * Authorized staff creates a tracked request for additional citizen info or confirmation.
 */
export async function POST(req: NextRequest) {
  const auth = requireMutableStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const b = await req.json().catch(() => ({}));
    const complaintId = String(b?.complaint_id || b?.complaintId || '').trim();
    const requestedInfo = String(b?.requested_info || b?.requestedInfo || '').trim();
    const requestType = b?.request_type === 'CONFIRMATION' || b?.requestType === 'CONFIRMATION'
      ? 'CONFIRMATION'
      : 'ADDITIONAL_INFO';

    if (!complaintId || !requestedInfo) {
      return NextResponse.json(
        { ok: false, error: 'complaintId and requestedInfo are required.' },
        { status: 400 }
      );
    }

    // Department scoping check for field/supervisor roles
    const comp = await prisma.complaint.findFirst({
      where: { OR: [{ id: complaintId }, { complaint_id: complaintId }, { complaint_id: complaintId.toUpperCase() }] },
      include: { assigned_officer: { select: { user_id: true } } },
    });
    if (!comp) {
      return NextResponse.json({ ok: false, error: 'Complaint not found.' }, { status: 404 });
    }
    if (
      (auth.user.role === 'FIELD_OFFICER' || auth.user.role === 'DEPARTMENT_SUPERVISOR') &&
      auth.user.department_id &&
      comp.department_id !== auth.user.department_id &&
      comp.assigned_officer?.user_id !== auth.user.id
    ) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: complaint belongs to another department.' },
        { status: 403 }
      );
    }

    const request = await createResponseRequest({
      complaintIdOrToken: comp.id,
      requestedInfo,
      requestType,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
    });

    return NextResponse.json({ ok: true, request }, { status: 201 });
  } catch (err: any) {
    console.error('[POST /api/ext05/response-requests]', err?.message || err);
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to create response request.' }, { status: 400 });
  }
}
