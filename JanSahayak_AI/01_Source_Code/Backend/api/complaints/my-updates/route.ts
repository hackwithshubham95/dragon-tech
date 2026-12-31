import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/server-auth';
import { mapEventToWorkUpdate } from '@/lib/work-update-mapper';

export const dynamic = 'force-dynamic';

/**
 * Returns Extension 01 Work Updates strictly scoped to the signed-in citizen's own complaints.
 * Zero cross-user leakage: always filters by complaint.citizen_id = auth.user.id.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const events = await prisma.complaintEvent.findMany({
      where: {
        event_type: 'WORK_UPDATE_EXT01',
        complaint: {
          citizen_id: auth.user.id,
        },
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
          },
        },
      },
      orderBy: { created_at: 'desc' },
      take: 25,
    });

    return NextResponse.json({
      ok: true,
      updates: events.map(mapEventToWorkUpdate),
    });
  } catch (error: any) {
    console.error('[GET my-updates]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to load your complaint updates.' },
      { status: 500 }
    );
  }
}
