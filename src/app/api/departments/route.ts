import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest) {
  try {
    const [departments, directory] = await Promise.all([
      prisma.department.findMany({
        where: { is_active: true },
        select: {
          id: true,
          name: true,
          code: true,
          description: true,
          contact_email: true,
          is_active: true,
          created_at: true,
          updated_at: true,
          zones: true,
          categories: true,
          officers: {
            select: {
              id: true,
              user_id: true,
              department_id: true,
              designation: true,
              employee_id: true,
              badge_no: true,
              is_available: true,
              user: {
                select: { id: true, name: true },
              },
            },
          },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.departmentDirectory.findMany({
        orderBy: { department_id: 'asc' },
      }),
    ]);

    return NextResponse.json({
      departments,
      department_directory: directory,
      directory_count: directory.length,
      data_origin: 'SYNTHETIC_DEMO',
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
