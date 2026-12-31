import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRoles, requireStaff } from '@/lib/server-auth';
import { analyzeHotspots, proposePreventiveInspection } from '@/lib/services/hotspot-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const result = await analyzeHotspots();
    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireRoles(req, ['ADMIN']);
  if ('response' in auth) return auth.response;

  try {
    const body = await req.json();
    if (body?.action === 'SEED_HOTSPOT_DEMO') {
      const [citizen, wtrDept, pwdDept] = await Promise.all([
        prisma.user.findFirst({ where: { role: 'CITIZEN' }, select: { id: true } }),
        prisma.department.findFirst({ where: { code: 'WTR' }, select: { id: true } }),
        prisma.department.findFirst({ where: { code: 'PWD' }, select: { id: true } }),
      ]);
      const fallbackDept = wtrDept || pwdDept || (await prisma.department.findFirst({ select: { id: true } }));
      if (!citizen || !fallbackDept) {
        return NextResponse.json({ error: 'Seeded citizen and department records are required.' }, { status: 400 });
      }

      const now = Date.now();
      const day = 86400_000;
      const samples = [
        // Single-incident cluster (<= 14 days apart — same event, multiple citizen reports)
        {
          client_request_id: 'HOTSPOT-DEMO-SINGLE-1',
          complaint_id: 'HF-HS-S1',
          category: 'water',
          description: 'Water pipeline leakage near Shivaji Chowk Demo Cluster',
          location: 'Shivaji Chowk Demo Cluster, Ward 4, Nanded',
          department_id: wtrDept?.id || fallbackDept.id,
          status: 'REGISTERED',
          created_at: new Date(now - 3 * day),
        },
        {
          client_request_id: 'HOTSPOT-DEMO-SINGLE-2',
          complaint_id: 'HF-HS-S2',
          category: 'water',
          description: 'Same bursting water line flooding Shivaji Chowk Demo Cluster',
          location: 'Shivaji Chowk Demo Cluster, Ward 4, Nanded',
          department_id: wtrDept?.id || fallbackDept.id,
          status: 'REGISTERED',
          created_at: new Date(now - 1 * day),
        },
        // Recurring hotspot (>= 21 days apart — repeated failures in same locality)
        {
          client_request_id: 'HOTSPOT-DEMO-RECUR-1',
          complaint_id: 'HF-HS-R1',
          category: 'water',
          description: 'Underground water seepage at Main Market Demo Hotspot',
          location: 'Main Market Demo Hotspot, Ward 2, Nanded',
          department_id: wtrDept?.id || fallbackDept.id,
          status: 'CLOSED',
          created_at: new Date(now - 95 * day),
        },
        {
          client_request_id: 'HOTSPOT-DEMO-RECUR-2',
          complaint_id: 'HF-HS-R2',
          category: 'road',
          description: 'Road cave-in / pothole after patching at Main Market Demo Hotspot',
          location: 'Main Market Demo Hotspot, Ward 2, Nanded',
          department_id: pwdDept?.id || fallbackDept.id,
          status: 'CLOSED',
          created_at: new Date(now - 50 * day),
        },
        {
          client_request_id: 'HOTSPOT-DEMO-RECUR-3',
          complaint_id: 'HF-HS-R3',
          category: 'water',
          description: 'Repeated water main leak resurfacing at Main Market Demo Hotspot',
          location: 'Main Market Demo Hotspot, Ward 2, Nanded',
          department_id: wtrDept?.id || fallbackDept.id,
          status: 'REGISTERED',
          created_at: new Date(now - 2 * day),
        },
      ];

      let createdCount = 0;
      for (const s of samples) {
        const exists = await prisma.complaint.findFirst({
          where: { OR: [{ client_request_id: s.client_request_id }, { complaint_id: s.complaint_id }] },
          select: { id: true },
        });
        if (exists) continue;
        await prisma.complaint.create({
          data: {
            complaint_id: s.complaint_id,
            client_request_id: s.client_request_id,
            citizen_id: citizen.id,
            original_text: s.description,
            language: 'en',
            category: s.category,
            description: s.description,
            location: s.location,
            taluka: 'Nanded',
            department_id: s.department_id,
            status: s.status,
            priority: 'HIGH',
            urgency: 'HIGH',
            sla_deadline: new Date(s.created_at.getTime() + 4 * day),
            created_at: s.created_at,
            created_by: 'hotspot-demo-seed',
          },
        });
        createdCount++;
      }

      const fresh = await analyzeHotspots();
      return NextResponse.json({
        ok: true,
        seeded: createdCount,
        skippedExisting: samples.length - createdCount,
        ...fresh,
      });
    }

    const { complaintId, locality, possibleRootCause, citedCaseIds } = body;
    const review = await proposePreventiveInspection({
      complaintId: String(complaintId),
      locality: String(locality || 'Nanded'),
      possibleRootCause: String(possibleRootCause || 'Recurring failure pattern'),
      citedCaseIds: Array.isArray(citedCaseIds) ? citedCaseIds : [],
    });
    return NextResponse.json({ ok: true, review });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
