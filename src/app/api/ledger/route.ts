import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readGovStore, writeGovStore } from '@/lib/gov-store';
import { requirePermission, requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const store = readGovStore();
    let expenditures = store.expenditures;

    if (expenditures.length === 0) {
      const approved = await prisma.approval.findMany({
        where: { status: 'APPROVED' },
        include: {
          complaint: {
            select: {
              inspection_reports: { orderBy: { created_at: 'desc' }, take: 1, select: { estimated_cost: true } },
            },
          },
        },
        take: 10,
      });
      expenditures = approved.map((a, idx) => {
        const amt = Number(a.complaint?.inspection_reports?.[0]?.estimated_cost || 32000);
        return {
          id: idx + 1,
          grievance_id: a.complaint_id,
          approved_amount: amt,
          actual_amount: idx % 2 === 0 ? Math.round(amt * 0.96) : 0,
          bill_no: idx % 2 === 0 ? `BILL-2026-0${idx + 1}` : '',
          vendor: idx % 2 === 0 ? 'Sahyadri Civil Contractors Pvt Ltd' : 'Municipal Ward Crew',
          paid_on: new Date().toISOString(),
        };
      });
    }

    return NextResponse.json({ quotes: store.quotes, expenditures });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'COMPLAINT_APPROVE');
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const store = readGovStore();
    const entry = {
      id: Date.now(),
      grievance_id: String(b.grievance_id),
      approved_amount: Number(b.approved_amount) || 0,
      actual_amount: Number(b.actual_amount) || 0,
      bill_no: b.bill_no || '',
      vendor: b.vendor || 'Municipal Contractor',
      paid_on: new Date().toISOString(),
    };
    store.expenditures.unshift(entry);
    writeGovStore(store);
    return NextResponse.json(entry, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'COMPLAINT_APPROVE');
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const store = readGovStore();
    const idx = store.expenditures.findIndex((e) => String(e.id) === String(b.id));
    if (idx >= 0) {
      store.expenditures[idx] = {
        ...store.expenditures[idx],
        actual_amount: Number(b.actual_amount) || 0,
        bill_no: b.bill_no ?? store.expenditures[idx].bill_no,
      };
      writeGovStore(store);
      return NextResponse.json(store.expenditures[idx]);
    }
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
