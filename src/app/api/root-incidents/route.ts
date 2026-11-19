// JanSahayak AI - Root Incidents & Duplicate Cluster API
// Surfaces grouped incidents (e.g., INC-1001) and all linked individual citizen complaints.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const department_id = searchParams.get('department_id');

    const where: any = {};
    if (department_id && department_id !== 'ALL') {
      where.department_id = department_id;
    }

    const incidents = await prisma.rootIncident.findMany({
      where,
      include: {
        department: true,
        zone: true,
        complaints: {
          include: {
            citizen: { select: { name: true, phone: true } },
            assigned_officer: { include: { user: { select: { name: true } } } },
          },
          orderBy: { created_at: 'desc' },
        },
      },
      orderBy: { created_at: 'desc' },
    });

    return NextResponse.json({
      success: true,
      incidents,
      total: incidents.length,
    });
  } catch (error: any) {
    console.error('Root incidents fetch error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
