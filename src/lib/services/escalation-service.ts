// HackFusion 4.0 — Extension 07 (Reopening, Escalation Ladder & Simulated Clock)
// + Extension 05 (Silent Citizen Reminders — silence NEVER counts as closure!)

import { prisma } from '@/lib/prisma';
import { EmailService } from './email-service';
import { parseEscalationHours } from './live-policy-engine';

const LEVEL_OWNERS: Record<number, { role: string; name: string }> = {
  0: { role: 'FIELD_OFFICER', name: 'Duty Officer (Field JE)' },
  1: { role: 'DEPARTMENT_SUPERVISOR', name: 'Er. Anand Gaikwad (Supervisor)' },
  2: { role: 'SENIOR_OFFICER', name: 'Dr. Pravin Salunkhe (Senior Officer)' },
  3: { role: 'ADMIN', name: 'Human Intervention Queue (Executive)' },
};

export async function getSimulatedClock() {
  const row = await prisma.systemClockState.findUnique({ where: { id: 'default' } });
  const offsetHours = row?.offset_hours || 0;
  const effectiveNow = row?.simulated_now
    ? new Date(row.simulated_now)
    : new Date(Date.now() + offsetHours * 3600_000);
  return {
    effectiveNow,
    offsetHours,
    isSimulated: Boolean(row?.simulated_now || offsetHours !== 0),
  };
}

export async function advanceSimulatedClock(hours: number) {
  const cur = await getSimulatedClock();
  const nextNow = new Date(cur.effectiveNow.getTime() + hours * 3600_000);
  const nextOffset = cur.offsetHours + hours;
  await prisma.systemClockState.upsert({
    where: { id: 'default' },
    update: { simulated_now: nextNow, offset_hours: nextOffset },
    create: { id: 'default', simulated_now: nextNow, offset_hours: nextOffset },
  });
  return { effectiveNow: nextNow, offsetHours: nextOffset, isSimulated: true };
}

export async function resetSimulatedClock() {
  await prisma.systemClockState.upsert({
    where: { id: 'default' },
    update: { simulated_now: null, offset_hours: 0 },
    create: { id: 'default', simulated_now: null, offset_hours: 0 },
  });
  return { effectiveNow: new Date(), offsetHours: 0, isSimulated: false };
}

async function getActiveEscalationHours(categoryMasterId?: string | null) {
  if (categoryMasterId) {
    const m = await prisma.grievanceCategoryMaster.findFirst({
      where: { category_id: categoryMasterId, is_active_in_version: true },
      select: { escalation_hours: true },
    }).catch(() =>
      prisma.grievanceCategoryMaster.findUnique({
        where: { category_id: categoryMasterId },
        select: { escalation_hours: true },
      })
    );
    if (m?.escalation_hours) return parseEscalationHours(m.escalation_hours);
  }
  return parseEscalationHours('24|12');
}

/**
 * Reopens the SAME complaint ID on a citizen dispute and escalates one level idempotently.
 * Preserves original created_at age, evidence, previous deadlines, and full history.
 * Repeating the same disputeKey (or duplicate replay) counts strictly ONCE.
 */
export async function disputeAndEscalateComplaint(params: {
  complaintId: string;
  reason: string;
  disputeKey?: string;
}) {
  const complaint = await prisma.complaint.findFirst({
    where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
  });
  if (!complaint) throw new Error('Complaint not found.');

  const clock = await getSimulatedClock();
  const escWindows = await getActiveEscalationHours(complaint.category_master_id);
  const nextReopenCount = (complaint.reopen_count || 0) + 1;
  const triggerKey = params.disputeKey
    ? `DISPUTE:${complaint.id}:KEY:${String(params.disputeKey).trim().slice(0, 96)}`
    : `DISPUTE:${complaint.id}:R${nextReopenCount}`;

  // Guard: if caller replays the exact same dispute trigger, return existing event without double-escalating
  const existingEv = await prisma.complaintEscalationEvent.findUnique({ where: { trigger_key: triggerKey } });
  if (existingEv) {
    return { complaint, event: existingEv, clock, escWindows, duplicateSkipped: true };
  }

  const fromLevel = complaint.escalation_level || 0;
  const toLevel = Math.min(3, fromLevel + 1);
  const hoursUsed = toLevel === 1 ? escWindows.supervisorHours : toLevel === 2 ? escWindows.seniorHours : 0;
  const previousDeadline = complaint.escalation_deadline || complaint.sla_deadline;
  const newDeadline = hoursUsed > 0 ? new Date(clock.effectiveNow.getTime() + hoursUsed * 3600_000) : null;
  const owner = LEVEL_OWNERS[toLevel];

  let event: any;
  try {
    event = await prisma.complaintEscalationEvent.create({
      data: {
        complaint_id: complaint.id,
        trigger_key: triggerKey,
        trigger_type: 'DISPUTE',
        from_level: fromLevel,
        to_level: toLevel,
        new_owner_role: owner.role,
        new_owner_name: owner.name,
        previous_deadline: previousDeadline,
        new_deadline: newDeadline,
        escalation_hours_used: hoursUsed || null,
        reason: params.reason || 'Citizen disputed resolution — reopened under original complaint ID.',
        simulated_now: clock.effectiveNow,
      },
    });
  } catch (e: any) {
    if (e?.code === 'P2002') {
      const winner = await prisma.complaintEscalationEvent.findUnique({ where: { trigger_key: triggerKey } });
      return { complaint, event: winner, clock, escWindows, duplicateSkipped: true };
    }
    throw e;
  }

  const updated = await prisma.complaint.update({
    where: { id: complaint.id },
    data: {
      status: toLevel >= 3 ? 'HUMAN_REVIEW_REQUIRED' : 'REOPENED',
      reopen_count: nextReopenCount,
      escalation_level: toLevel,
      previous_deadline: previousDeadline,
      escalation_deadline: newDeadline,
      human_intervention_required: toLevel >= 3,
    },
  });

  await prisma.complaintStatusHistory.create({
    data: {
      complaint_id: complaint.id,
      from_status: complaint.status,
      to_status: updated.status,
      remarks: `Dispute #${nextReopenCount}: escalated Level ${fromLevel} → Level ${toLevel} (${owner.name}). New timer: ${hoursUsed}h. Original age preserved (${complaint.created_at.toISOString().slice(0, 10)}).`,
    },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: complaint.id,
      event_type: 'DISPUTE_ESCALATED',
      actor_role: 'CITIZEN',
      description: `Citizen disputed resolution → reopened SAME ID ${complaint.complaint_id}, escalated to ${owner.name} (Level ${toLevel}, deadline ${newDeadline ? newDeadline.toISOString().slice(0, 16).replace('T', ' ') : 'Human Intervention'}).`,
    },
  });

  const targetUser = await prisma.user.findFirst({ where: { role: owner.role } });
  if (targetUser) {
    await prisma.notification.create({
      data: {
        user_id: targetUser.id,
        complaint_id: complaint.id,
        channel: 'IN_APP',
        title: `Escalated Case #${complaint.complaint_id} (Level ${toLevel})`,
        message: `Assigned to ${owner.name} after citizen dispute. Respond within ${hoursUsed || 0}h.`,
      },
    });
  }

  return { complaint: updated, event, clock, escWindows };
}

/**
 * Checks open complaints against the effective (or simulated) clock.
 * Advances each missed deadline ONE level idempotently (unique trigger_key = SLA_MISS:<id>:L<level>).
 * At Level 2 (Senior Officer) overdue -> flags HUMAN_INTERVENTION (Level 3).
 */
export async function processEscalationCycle(targetComplaintId?: string) {
  const clock = await getSimulatedClock();
  const where: any = {
    status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON', 'DRAFT'] },
  };
  if (targetComplaintId) {
    where.OR = [{ id: targetComplaintId }, { complaint_id: targetComplaintId }];
  }

  const complaints = await prisma.complaint.findMany({ where });
  const processed: any[] = [];
  const skippedDuplicates: string[] = [];

  for (const c of complaints) {
    const activeDeadline = c.escalation_deadline || c.sla_deadline;
    if (!activeDeadline || clock.effectiveNow.getTime() < activeDeadline.getTime()) continue;
    if ((c.escalation_level || 0) >= 3) continue;

    const fromLevel = c.escalation_level || 0;
    const toLevel = Math.min(3, fromLevel + 1);
    const triggerKey = `SLA_MISS:${c.id}:L${fromLevel}`;

    // Strictly process each trigger once!
    const existing = await prisma.complaintEscalationEvent.findUnique({ where: { trigger_key: triggerKey } });
    if (existing) {
      skippedDuplicates.push(triggerKey);
      continue;
    }

    const escWindows = await getActiveEscalationHours(c.category_master_id);
    const hoursUsed = toLevel === 1 ? escWindows.supervisorHours : toLevel === 2 ? escWindows.seniorHours : 0;
    const newDeadline = hoursUsed > 0 ? new Date(clock.effectiveNow.getTime() + hoursUsed * 3600_000) : null;
    const owner = LEVEL_OWNERS[toLevel];

    let ev: any;
    try {
      ev = await prisma.complaintEscalationEvent.create({
        data: {
          complaint_id: c.id,
          trigger_key: triggerKey,
          trigger_type: 'SLA_MISS',
          from_level: fromLevel,
          to_level: toLevel,
          new_owner_role: owner.role,
          new_owner_name: owner.name,
          previous_deadline: activeDeadline,
          new_deadline: newDeadline,
          escalation_hours_used: hoursUsed || null,
          reason:
            toLevel >= 3
              ? `Senior Officer missed escalation deadline (${activeDeadline.toISOString().slice(0, 16)} UTC). Flagged for immediate human intervention.`
              : `Missed Level ${fromLevel} deadline (${activeDeadline.toISOString().slice(0, 16)} UTC). Escalated to ${owner.name} with ${hoursUsed}h timer.`,
          simulated_now: clock.effectiveNow,
        },
      });
    } catch (e: any) {
      if (e?.code === 'P2002') {
        skippedDuplicates.push(triggerKey);
        continue;
      }
      throw e;
    }

    await prisma.complaint.update({
      where: { id: c.id },
      data: {
        escalation_level: toLevel,
        previous_deadline: activeDeadline,
        escalation_deadline: newDeadline,
        human_intervention_required: toLevel >= 3,
        status: toLevel >= 3 ? 'HUMAN_REVIEW_REQUIRED' : 'ESCALATED',
      },
    });

    await prisma.complaintEvent.create({
      data: {
        complaint_id: c.id,
        event_type: toLevel >= 3 ? 'HUMAN_INTERVENTION_FLAGGED' : 'SLA_MISSED_ESCALATED',
        actor_role: owner.role,
        description: ev.reason,
      },
    });

    processed.push({ complaint_id: c.complaint_id, fromLevel, toLevel, owner: owner.name, newDeadline, triggerKey });
  }

  return { clock, processed, skippedDuplicates };
}

/**
 * Extension 05 — Silent Citizen Safeguard:
 * - Non-sensitive complaint with unanswered feedback email -> sends reminder EMAIL + in-app Notification.
 * - Sensitive complaint with unanswered feedback email -> pauses automated reminders, flags for Senior Officer
 *   to assign a human reviewer (deduplicated PENDING HumanReview row + Senior Officer alert email).
 * SILENCE NEVER COUNTS AS AGREEMENT OR CLOSES A CASE!
 */
export async function processSilentCitizens(options?: {
  complaintId?: string;
  minHoursSilent?: number;
}) {
  const clock = await getSimulatedClock();
  const minHours = options?.minHoursSilent ?? 24;
  const where: any = {
    status: { in: ['WAITING_FOR_CITIZEN_INFORMATION', 'CITIZEN_NOTIFIED', 'RESOLUTION_REPORTED'] },
  };
  if (options?.complaintId) {
    const key = String(options.complaintId).trim();
    where.OR = [{ id: key }, { complaint_id: key }, { complaint_id: key.toUpperCase() }];
  }

  const candidates = await prisma.complaint.findMany({
    where,
    include: { citizen: true, department: { select: { name: true } } },
  });

  const reminded: any[] = [];
  for (const c of candidates) {
    const waitingSince = c.awaiting_citizen_reply_since || c.updated_at;
    const hoursSilent = Math.max(
      0,
      Math.round((clock.effectiveNow.getTime() - waitingSince.getTime()) / 3600_000)
    );
    if (!options?.complaintId && hoursSilent < minHours && c.reminder_count > 0) continue;

    const isSensitive = Boolean(c.sensitive_flag || c.identity_protection_flag);

    if (isSensitive) {
      // Sensitive case: Senior Officer must assign a person (Human Review) to verify resolution.
      let review = await prisma.humanReview.findFirst({
        where: {
          complaint_id: c.id,
          status: 'PENDING',
          review_reason: { contains: 'SILENT_CITIZEN_SENSITIVE' },
        },
        orderBy: { created_at: 'desc' },
      });

      const createdNewReview = !review;
      if (!review) {
        review = await prisma.humanReview.create({
          data: {
            complaint_id: c.id,
            review_reason: `[SILENT_CITIZEN_SENSITIVE] No citizen response to feedback email after work completion (${hoursSilent}h). Senior Officer must assign a person to verify resolution on site.`,
            recommendation: 'ASSIGN_RESOLUTION_VERIFIER',
            status: 'PENDING',
          },
        });
      }

      await prisma.complaint.update({
        where: { id: c.id },
        data: {
          human_intervention_required: true,
          awaiting_citizen_reply_since: waitingSince,
        },
      });

      if (createdNewReview) {
        await prisma.complaintEvent.create({
          data: {
            complaint_id: c.id,
            event_type: 'SENSITIVE_NO_FEEDBACK_REVIEW_CREATED',
            actor_role: 'SYSTEM',
            description: `Sensitive complaint #${c.complaint_id} received no citizen feedback (${hoursSilent}h). Routed to Senior Officer to assign a human reviewer to verify resolution.`,
          },
        });

        const seniors = await prisma.user.findMany({
          where: { role: { in: ['SENIOR_OFFICER', 'ADMIN'] } },
          select: { id: true, role: true },
          take: 10,
        });
        const targets = seniors.some((u) => u.role === 'SENIOR_OFFICER')
          ? seniors.filter((u) => u.role === 'SENIOR_OFFICER')
          : seniors;
        for (const tUser of targets) {
          await prisma.notification.create({
            data: {
              user_id: tUser.id,
              complaint_id: c.id,
              channel: 'IN_APP',
              title: `Assign Reviewer: Sensitive Case #${c.complaint_id}`,
              message: `Citizen has not replied to the feedback email (${hoursSilent}h). Assign a staff member (Human Review) to verify whether the issue is resolved.`,
            },
          });
        }
      }

      const emailRes = await EmailService.notifySeniorOfficerSilentSensitive(
        c.id,
        review.id,
        hoursSilent
      ).catch(() => ({ success: false, status: 'FAILED' as const }));

      reminded.push({
        complaint_id: c.complaint_id,
        sensitive: true,
        action: 'SENIOR_OFFICER_HUMAN_REVIEW',
        reviewId: review.id,
        createdNewReview,
        statusStill: c.status,
        autoClosed: false,
        emailStatus: emailRes.status,
      });
      continue;
    }

    // Non-sensitive case: send feedback reminder EMAIL + in-app Notification
    const nextReminderCount = (c.reminder_count || 0) + 1;
    await prisma.complaint.update({
      where: { id: c.id },
      data: {
        reminder_count: nextReminderCount,
        last_reminder_at: clock.effectiveNow,
        awaiting_citizen_reply_since: waitingSince,
      },
    });

    await prisma.notification.create({
      data: {
        user_id: c.citizen_id,
        complaint_id: c.id,
        channel: 'IN_APP',
        title: `Reminder #${nextReminderCount}: Feedback Requested on #${c.complaint_id}`,
        message: 'We have not heard back yet. Silence never closes your complaint — please rate the completed work or reopen if unresolved.',
      },
    });

    await prisma.complaintEvent.create({
      data: {
        complaint_id: c.id,
        event_type: 'FEEDBACK_REMINDER_SENT',
        actor_role: 'SYSTEM',
        description: `Non-sensitive complaint #${c.complaint_id}: sent Feedback Reminder #${nextReminderCount} to citizen after ${hoursSilent}h without reply.`,
      },
    });

    const emailRes = await EmailService.notifyCitizenFeedbackReminder(
      c.id,
      nextReminderCount
    ).catch(() => ({ success: false, status: 'FAILED' as const }));

    reminded.push({
      complaint_id: c.complaint_id,
      sensitive: false,
      action: 'CITIZEN_REMINDER_EMAIL',
      statusStill: c.status,
      autoClosed: false,
      reminderCount: nextReminderCount,
      emailStatus: emailRes.status,
    });
  }

  return { clock, remindedCount: reminded.length, reminded };
}
