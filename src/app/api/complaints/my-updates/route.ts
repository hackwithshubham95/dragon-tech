import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/server-auth';
import { SecurityGuard } from '@/lib/security';
import { mapEventToWorkUpdate } from '@/lib/work-update-mapper';

export const dynamic = 'force-dynamic';

/**
 * Returns Extension 01 Work Updates.
 * - For citizens / non-admin accounts: strictly scoped to complaint.citizen_id = auth.user.id (zero cross-user leakage).
 * - For ADMIN viewing the home page: returns recent updates across complaints with sensitive/identity-protected
 *   text masked per Step 1 privacy rules.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const isAdminViewer = auth.user.role === 'ADMIN';

    const events = await prisma.complaintEvent.findMany({
      where: {
        event_type: 'WORK_UPDATE_EXT01',
        ...(isAdminViewer
          ? {}
          : {
              complaint: {
                citizen_id: auth.user.id,
              },
            }),
      },
      include: {
        complaint: {
          select: {
            id: true,
            complaint_id: true,
            category: true,
            description: true,
            created_at: true,
            policy_version: true,
            sensitive_flag: true,
            identity_protection_flag: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
      take: 25,
    });

    const updates = events.map((ev) => {
      const mapped = mapEventToWorkUpdate(ev);
      if (isAdminViewer && SecurityGuard.isSensitiveComplaintRecord(ev.complaint)) {
        const token = ev.complaint.identity_protection_flag
          ? '[REDACTED - IDENTITY PROTECTED]'
          : '[REDACTED - SENSITIVE]';
        return {
          ...mapped,
          complaint_title: token,
          officer_review_report: token,
        };
      }
      return mapped;
    });

    return NextResponse.json({
      ok: true,
      scope: isAdminViewer ? 'ADMIN_ALL' : 'OWNER_ONLY',
      updates,
    });
  } catch (error: any) {
    console.error('[GET my-updates]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to load your complaint updates.' },
      { status: 500 }
    );
  }
}
