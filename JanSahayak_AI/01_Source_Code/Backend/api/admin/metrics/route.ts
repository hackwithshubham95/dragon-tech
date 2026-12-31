import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const totalComplaints = await prisma.complaint.count();
    const closedCount = await prisma.complaint.count({ where: { status: 'CLOSED' } });
    const activeCount = totalComplaints - closedCount;

    const escalatedCount = await prisma.complaint.count({
      where: {
        OR: [
          { status: 'ESCALATED' },
          { urgency: 'EMERGENCY' },
          { priority: 'CRITICAL' },
        ],
      },
    });

    const now = new Date();
    const slaBreachedCount = await prisma.complaint.count({
      where: {
        status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] },
        sla_deadline: { lt: now },
      },
    });

    // Count by department
    const departments = await prisma.department.findMany({
      include: {
        _count: { select: { complaints: true } },
      },
    });

    // Count by status
    const statuses = await prisma.complaint.groupBy({
      by: ['status'],
      _count: { _all: true },
    });

    return NextResponse.json({
      totalComplaints,
      closedCount,
      activeCount,
      escalatedCount,
      slaBreachedCount,
      departments: departments.map((d) => ({
        id: d.id,
        name: d.name,
        code: d.code,
        complaintsCount: d._count.complaints,
      })),
      statusDistribution: statuses.map((s) => ({
        status: s.status,
        count: s._count._all,
      })),
      isDemoData: true,
      nagarpalika: 'Maharashtra Nagarpalika Grievance Redressal (Simulated)',
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

