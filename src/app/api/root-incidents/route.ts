// JanSahayak AI - Root Incidents & Duplicate Cluster API
// Surfaces grouped incidents (e.g., INC-1001) and all linked individual citizen complaints.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const department_id = searchParams.get('department_id');
    const id = searchParams.get('id');

    if (id) {
      const incident = await prisma.rootIncident.findFirst({
        where: { OR: [{ id }, { incident_code: id }] },
        include: {
          department: true,
          zone: true,
          complaints: {
            include: {
              citizen: { select: { name: true, phone: true } },
              assigned_officer: { include: { user: { select: { name: true } } } },
              events: { orderBy: { created_at: 'desc' }, take: 5 },
            },
            orderBy: { created_at: 'asc' },
          },
        },
      });
      if (!incident) {
        return NextResponse.json({ error: 'Root incident not found' }, { status: 404 });
      }
      const reviews = await prisma.duplicateCandidateReview.findMany({
        where: { root_incident_id: incident.id },
        include: {
          source_complaint: { select: { complaint_id: true } },
          candidate_complaint: { select: { complaint_id: true } },
        },
      });
      return NextResponse.json({ success: true, incident, reviews });
    }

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
          orderBy: { created_at: 'asc' },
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
