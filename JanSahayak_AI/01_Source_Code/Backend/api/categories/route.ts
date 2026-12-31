import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const sensitiveOnly = searchParams.get('sensitive') === 'true';
    const departmentId = searchParams.get('department_id');

    const where: any = {};
    if (sensitiveOnly) where.sensitive = true;
    if (departmentId) where.responsible_department_id = departmentId;

    const categories = await prisma.grievanceCategoryMaster.findMany({
      where,
      include: {
        department: {
          select: {
            department_id: true,
            department_name: true,
            mock_webhook_id: true,
            contact_email_demo: true,
          },
        },
      },
      orderBy: { category_id: 'asc' },
    });

    return NextResponse.json({
      success: true,
      source_of_truth: 'grievance_category_master.csv',
      count: categories.length,
      categories,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
