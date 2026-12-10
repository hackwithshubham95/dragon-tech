import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const limit = Math.min(parseInt(searchParams.get('limit') || '50', 10), 150);

    const [auditLogs, agentEvents] = await Promise.all([
      prisma.auditLog.findMany({
        include: { user: { select: { name: true, role: true } } },
        orderBy: { created_at: 'desc' },
        take: limit,
      }),
      prisma.complaintEvent.findMany({
        include: { complaint: { select: { complaint_id: true, category: true, status: true } } },
        orderBy: { created_at: 'desc' },
        take: limit,
      }),
    ]);

    return NextResponse.json({
      success: true,
      audit_logs: auditLogs,
      agent_and_workflow_events: agentEvents,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
