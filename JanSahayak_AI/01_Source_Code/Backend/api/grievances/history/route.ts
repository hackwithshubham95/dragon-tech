import { NextRequest, NextResponse } from 'next/server';
import { prisma, containsInsensitive } from '@/lib/prisma';
import { requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const categoryId = searchParams.get('category_id');
    const departmentId = searchParams.get('department_id');
    const limit = Math.min(parseInt(searchParams.get('limit') || '30', 10), 100);

    const where: any = {};
    if (categoryId) where.category_id = categoryId;
    if (departmentId) where.department_id = departmentId;
    if (q) {
      where.OR = [
        { complaint_text: containsInsensitive(q) },
        { category: containsInsensitive(q) },
        { broad_location_locality: containsInsensitive(q) },
        { broad_location_taluka: containsInsensitive(q) },
      ];
    }

    const [total, records] = await Promise.all([
      prisma.mockGrievanceHistory.count({ where }),
      prisma.mockGrievanceHistory.findMany({
        where,
        include: {
          category_master: {
            select: { category_id: true, sla_days: true, sensitive: true, default_priority: true },
          },
          department_directory: {
            select: { department_id: true, department_name: true, mock_webhook_id: true },
          },
        },
        take: limit,
        orderBy: { grievance_id: 'asc' },
      }),
    ]);

    return NextResponse.json({
      success: true,
      data_origin: 'SYNTHETIC_DEMO',
      total_matching: total,
      count: records.length,
      records,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
