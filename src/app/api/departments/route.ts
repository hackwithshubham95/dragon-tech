import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest) {
  try {
    const [departments, directory] = await Promise.all([
      prisma.department.findMany({
        where: { is_active: true },
        include: {
          zones: true,
          categories: true,
          officers: {
            include: {
              user: {
                select: { id: true, name: true, email: true },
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
