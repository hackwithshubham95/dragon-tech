import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRoles, requireStaff } from '@/lib/server-auth';
import {
  advanceSimulatedClock,
  disputeAndEscalateComplaint,
  getSimulatedClock,
  processEscalationCycle,
  processSilentCitizens,
  resetSimulatedClock,
} from '@/lib/services/escalation-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const [clock, events, complaints] = await Promise.all([
      getSimulatedClock(),
      prisma.complaintEscalationEvent.findMany({
        include: { complaint: { select: { complaint_id: true } } },
        orderBy: { created_at: 'desc' },
        take: 30,
      }),
      prisma.complaint.findMany({
        where: { status: { notIn: ['DRAFT', 'CANCELLED_WITH_REASON'] } },
        orderBy: { updated_at: 'desc' },
        take: 20,
        select: {
          id: true,
          complaint_id: true,
          category: true,
          status: true,
          escalation_level: true,
          escalation_deadline: true,
          sla_deadline: true,
          human_intervention_required: true,
          reopen_count: true,
          reminder_count: true,
          created_at: true,
        },
      }),
    ]);

    return NextResponse.json({ clock, events, complaints });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireRoles(req, ['ADMIN']);
  if ('response' in auth) return auth.response;

  try {
    const body = await req.json();
    const { action, hours, complaintId, reason } = body;

    if (action === 'ADVANCE_HOURS') {
      const clock = await advanceSimulatedClock(Number(hours || 25));
      return NextResponse.json({ ok: true, clock });
    }
    if (action === 'RESET_CLOCK') {
      const clock = await resetSimulatedClock();
      return NextResponse.json({ ok: true, clock });
    }
    if (action === 'DISPUTE') {
      const result = await disputeAndEscalateComplaint({
        complaintId: String(complaintId),
        reason: String(reason || 'Citizen disputed resolution during demo check.'),
      });
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === 'RUN_ESCALATION') {
      const result = await processEscalationCycle(complaintId || undefined);
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === 'PROCESS_SILENT_CITIZENS') {
      const result = await processSilentCitizens();
      return NextResponse.json({ ok: true, ...result });
    }
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
