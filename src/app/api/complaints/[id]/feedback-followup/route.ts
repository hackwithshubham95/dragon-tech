import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import { requireMutableStaff, requireStaff } from '@/lib/server-auth';
import { processSilentCitizens } from '@/lib/services/escalation-service';

export const dynamic = 'force-dynamic';

/**
 * Lists pending Human Review assignments for a complaint (for Senior Officer / Admin verification UI).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;

    const key = String(params.id || '').trim();
    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: key }, { complaint_id: key }, { complaint_id: key.toUpperCase() }] },
      select: {
        id: true,
        complaint_id: true,
        status: true,
        department_id: true,
        assigned_officer_id: true,
        assigned_officer: { select: { user_id: true } },
        sensitive_flag: true,
        identity_protection_flag: true,
        reminder_count: true,
        last_reminder_at: true,
      },
    });
    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found.' }, { status: 404 });
    }
    if (
      SecurityGuard.isSensitiveComplaintRecord(complaint) &&
      !SecurityGuard.isAuthorizedSensitiveViewer(auth.user, complaint)
    ) {
      return NextResponse.json({ error: 'Forbidden: restricted sensitive case.' }, { status: 403 });
    }

    const reviews = await prisma.humanReview.findMany({
      where: { complaint_id: complaint.id, status: 'PENDING' },
      include: {
        reviewer: { select: { id: true, name: true, email: true, role: true } },
      },
      orderBy: { created_at: 'desc' },
    });

    return NextResponse.json({
      ok: true,
      sensitive: Boolean(complaint.sensitive_flag || complaint.identity_protection_flag),
      reminder_count: complaint.reminder_count || 0,
      last_reminder_at: complaint.last_reminder_at,
      reviews,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to load feedback follow-up.' }, { status: 500 });
  }
}

/**
 * Triggers unanswered feedback email follow-up for a specific complaint:
 * - Non-sensitive -> sends Reminder Email to citizen (+ in-app notification)
 * - Sensitive -> routes to Senior Officer to assign a person (Human Review) to check resolution
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireMutableStaff(req);
    if ('response' in auth) return auth.response;

    const result = await processSilentCitizens({
      complaintId: params.id,
      minHoursSilent: 0,
    });

    if (result.remindedCount === 0) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Complaint is not currently awaiting citizen feedback (status must be CITIZEN_NOTIFIED, RESOLUTION_REPORTED, or WAITING_FOR_CITIZEN_INFORMATION).',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      item: result.reminded[0],
      ...result,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to process feedback follow-up.' },
      { status: 500 }
    );
  }
}
