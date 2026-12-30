// HackFusion 4.0 — Extension 05: Offline-Safe Idempotent Submit + Draft Save/Resume
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  try {
    const drafts = await prisma.complaint.findMany({
      where: {
        citizen_id: auth.user.id,
        status: 'DRAFT',
      },
      orderBy: { updated_at: 'desc' },
      take: 10,
      select: {
        id: true,
        complaint_id: true,
        original_text: true,
        category: true,
        location: true,
        taluka: true,
        draft_step: true,
        answers_json: true,
        client_request_id: true,
        updated_at: true,
      },
    });
    return NextResponse.json({ ok: true, drafts });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  try {
    const body = await req.json();
    const { clientRequestId, text, category, location, taluka, isDraft, draftStep, answers } = body;
    const reqKey = String(clientRequestId || '').trim();
    if (!reqKey) {
      return NextResponse.json({ error: 'clientRequestId is required for idempotent submission.' }, { status: 400 });
    }

    // Strict idempotency: retrying after reconnect ALWAYS returns the exact same 1 complaint & reference token!
    const existing = await prisma.complaint.findUnique({
      where: { client_request_id: reqKey },
      include: { department: { select: { name: true, code: true } } },
    });
    if (existing) {
      // If promoting an existing DRAFT to REGISTERED on final submit
      if (existing.status === 'DRAFT' && !isDraft) {
        const promoted = await prisma.complaint.update({
          where: { id: existing.id },
          data: {
            original_text: text || existing.original_text,
            description: text || existing.description,
            location: location || existing.location,
            status: 'REGISTERED',
            draft_step: null,
            ...(answers ? { answers_json: JSON.stringify(answers) } : {}),
          },
          include: { department: { select: { name: true, code: true } } },
        });
        return NextResponse.json({ ok: true, deduplicated: false, promotedFromDraft: true, complaint: promoted });
      }
      return NextResponse.json({ ok: true, deduplicated: true, complaint: existing });
    }

    const dept =
      (await prisma.department.findFirst({ where: { code: 'WTR' } })) ||
      (await prisma.department.findFirst({ where: { is_active: true } }));
    if (!dept) return NextResponse.json({ error: 'No active department configured.' }, { status: 500 });

    const count = await prisma.complaint.count();
    const token = `MH-MC-2026-Q${String(count + 1).padStart(4, '0')}`;
    const created = await prisma.complaint.create({
      data: {
        complaint_id: token,
        citizen_id: auth.user.id,
        client_request_id: reqKey,
        original_text: String(text || 'Draft civic report'),
        description: String(text || 'Draft civic report'),
        category: String(category || 'General Civic Grievance'),
        location: String(location || 'Nanded'),
        taluka: taluka || 'Nanded',
        status: isDraft ? 'DRAFT' : 'REGISTERED',
        draft_step: isDraft ? Number(draftStep || 1) : null,
        answers_json: answers ? JSON.stringify(answers) : null,
        department_id: dept.id,
        sla_deadline: new Date(Date.now() + 5 * 86400_000),
      },
      include: { department: { select: { name: true, code: true } } },
    });

    return NextResponse.json({ ok: true, deduplicated: false, complaint: created }, { status: 201 });
  } catch (err: any) {
    // Handle concurrent retry unique-constraint race cleanly
    if (err?.code === 'P2002') {
      const retryBody = await req.clone().json().catch(() => ({}));
      if (retryBody?.clientRequestId) {
        const winner = await prisma.complaint.findUnique({
          where: { client_request_id: String(retryBody.clientRequestId) },
          include: { department: { select: { name: true, code: true } } },
        });
        if (winner) {
          return NextResponse.json({ ok: true, deduplicated: true, complaint: winner });
        }
      }
    }
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
