import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createCitizenFeedback, listCitizenFeedbacks } from '@/lib/portal-store';
import { validateStateTransition } from '@/lib/state-machine';
import { isReadOnlyStaffRole, isStaffRole, requireAuth } from '@/lib/server-auth';
import { SecurityGuard } from '@/lib/security';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { EmailService } from '@/lib/services/email-service';
import { WorkProgressService } from '@/lib/services/work-progress-service';

/** SLA extension assumed for reopened cases: 48 hours expedited re-remediation window from reopen timestamp. */
const REOPENED_CASE_SLA_HOURS = 48;

export async function GET(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const { searchParams } = new URL(req.url);
    const grievanceId = searchParams.get('grievance_id');

    if (!isStaffRole(auth.user.role)) {
      if (!grievanceId) {
        return NextResponse.json({ error: 'Forbidden: grievance_id is required.' }, { status: 403 });
      }
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: String(grievanceId) }, { complaint_id: String(grievanceId) }] },
        select: { id: true, citizen_id: true, sensitive_flag: true, identity_protection_flag: true },
      });
      if (complaint && complaint.citizen_id !== auth.user.id && SecurityGuard.isSensitiveComplaintRecord(complaint)) {
        return NextResponse.json({ error: 'Forbidden: access denied to sensitive feedback.' }, { status: 403 });
      }
    } else if (grievanceId && !SecurityGuard.canAccessSensitiveDetails(auth.user, true)) {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: String(grievanceId) }, { complaint_id: String(grievanceId) }] },
        select: { sensitive_flag: true, identity_protection_flag: true },
      });
      if (SecurityGuard.isSensitiveComplaintRecord(complaint)) {
        return NextResponse.json({ error: 'Forbidden: access denied to sensitive feedback.' }, { status: 403 });
      }
    }

    let list = await listCitizenFeedbacks(grievanceId);
    if (isStaffRole(auth.user.role) && !grievanceId && !SecurityGuard.canAccessSensitiveDetails(auth.user, true)) {
      const sensitiveIds = new Set(
        (
          await prisma.complaint.findMany({
            where: { OR: [{ sensitive_flag: true }, { identity_protection_flag: true }] },
            select: { id: true, complaint_id: true },
          })
        ).flatMap((c) => [c.id, c.complaint_id])
      );
      list = list.filter((f) => !sensitiveIds.has(String(f.grievance_id)));
    }
    return NextResponse.json(list);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    if (isReadOnlyStaffRole(auth.user.role)) {
      return NextResponse.json(
        { error: `Forbidden: Role '${auth.user.role}' is read-only.` },
        { status: 403 }
      );
    }

    const b = await req.json();
    const targetId = String(b.grievance_id || b.complaint_id || '').trim();
    if (!targetId) {
      return NextResponse.json({ error: 'grievance_id is required.' }, { status: 400 });
    }

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: targetId }, { complaint_id: targetId }] },
      include: {
        assigned_officer: { select: { user_id: true } },
        status_history: { orderBy: { created_at: 'desc' }, take: 2 },
      },
    });
    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    // Owning citizen ONLY (non-owners always receive 403 Forbidden)
    const isOwner = complaint.citizen_id === auth.user.id;
    if (!isOwner) {
      return NextResponse.json(
        { error: 'Forbidden: Only the owning citizen can confirm or dispute this resolution.' },
        { status: 403 }
      );
    }

    const isDispute = b.action === 'DISPUTE' || Boolean(b.reopened);
    const reasonText = String(b.reason ?? b.comment ?? '').trim();

    if (isDispute && reasonText.length < 3) {
      return NextResponse.json(
        { error: 'Dispute reason is required (minimum 3 characters).' },
        { status: 400 }
      );
    }

    // Idempotent handling if case is already in target outcome
    if (!isDispute && complaint.status === 'CLOSED') {
      const latestRows = await listCitizenFeedbacks([complaint.id, targetId]);
      const latestFb = latestRows[0];
      return NextResponse.json({
        ...(latestFb || {}),
        idempotent: true,
        status: 'CLOSED',
        reopen_count: complaint.reopen_count,
      });
    }

    if (
      isDispute &&
      (complaint.status === 'REOPENED' ||
        (complaint.sensitive_flag &&
          complaint.status === 'HUMAN_REVIEW_REQUIRED' &&
          complaint.status_history.some((h) => h.to_status === 'REOPENED')))
    ) {
      const latestRows = await listCitizenFeedbacks([complaint.id, targetId]);
      const latestFb = latestRows[0];
      return NextResponse.json({
        ...(latestFb || {}),
        idempotent: true,
        status: complaint.status,
        reopen_count: complaint.reopen_count,
      });
    }

    // State-machine validation (invalid current state -> HTTP 409 Conflict)
    if (isDispute) {
      const checkReopen = validateStateTransition(complaint.status, 'REOPENED');
      if (!checkReopen.isValid) {
        return NextResponse.json(
          {
            error: checkReopen.error || `Cannot dispute/reopen grievance from state '${complaint.status}'.`,
            current_status: complaint.status,
          },
          { status: 409 }
        );
      }
      if (complaint.sensitive_flag) {
        const checkHumanReview = validateStateTransition('REOPENED', 'HUMAN_REVIEW_REQUIRED');
        if (!checkHumanReview.isValid) {
          return NextResponse.json(
            { error: checkHumanReview.error || 'Cannot route sensitive reopen to human review.' },
            { status: 409 }
          );
        }
      }
    } else {
      const targetConfirmState = complaint.sensitive_flag ? 'APPROVAL_PENDING' : 'CLOSED';
      const checkConfirm = validateStateTransition(complaint.status, targetConfirmState);
      if (!checkConfirm.isValid) {
        return NextResponse.json(
          {
            error: checkConfirm.error || `Cannot confirm closure from state '${complaint.status}'.`,
            current_status: complaint.status,
          },
          { status: 409 }
        );
      }
    }

    const finalStatus = isDispute
      ? complaint.sensitive_flag
        ? 'HUMAN_REVIEW_REQUIRED'
        : 'REOPENED'
      : complaint.sensitive_flag
      ? 'APPROVAL_PENDING'
      : 'CLOSED';

    const newSlaDeadline = isDispute
      ? new Date(Date.now() + REOPENED_CASE_SLA_HOURS * 3600 * 1000)
      : complaint.sla_deadline;

    const txResult = await prisma.$transaction(async (tx) => {
      const updated = await tx.complaint.update({
        where: { id: complaint.id },
        data: {
          status: finalStatus,
          ...(isDispute ? { reopen_count: { increment: 1 }, sla_deadline: newSlaDeadline } : {}),
        },
      });

      let finalHistoryId: string | null = null;

      if (isDispute) {
        const reopenHist = await tx.complaintStatusHistory.create({
          data: {
            complaint_id: complaint.id,
            from_status: complaint.status,
            to_status: 'REOPENED',
            changed_by_id: auth.user.id,
            remarks: `Citizen disputed resolution: ${reasonText}`,
          },
        });
        finalHistoryId = reopenHist.id;

        if (complaint.sensitive_flag) {
          const hrHist = await tx.complaintStatusHistory.create({
            data: {
              complaint_id: complaint.id,
              from_status: 'REOPENED',
              to_status: 'HUMAN_REVIEW_REQUIRED',
              changed_by_id: auth.user.id,
              remarks: `Sensitive case dispute routed automatically to Human Review Queue.`,
            },
          });
          finalHistoryId = hrHist.id;

          await tx.humanReview.create({
            data: {
              complaint_id: complaint.id,
              status: 'PENDING',
              review_reason: `Citizen disputed sensitive case resolution (#${updated.reopen_count}): ${reasonText}`,
            },
          });
        }
      } else {
        const confirmHist = await tx.complaintStatusHistory.create({
          data: {
            complaint_id: complaint.id,
            from_status: complaint.status,
            to_status: finalStatus,
            changed_by_id: auth.user.id,
            remarks: complaint.sensitive_flag
              ? `Citizen confirmed resolution satisfaction; routed for mandatory Senior Officer closure sign-off.`
              : `Citizen confirmed satisfactory resolution and closed grievance.`,
          },
        });
        finalHistoryId = confirmHist.id;
      }

      await tx.resolutionReport.updateMany({
        where: { complaint_id: complaint.id },
        data: { citizen_signoff: !isDispute },
      });

      await tx.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: isDispute ? 'COMPLAINT_DISPUTED_REOPENED' : 'CITIZEN_CONFIRMED_CLOSURE',
          actor_id: auth.user.id,
          actor_role: auth.user.role,
          description: isDispute
            ? `Citizen disputed resolution and reopened complaint (reopen #${updated.reopen_count}): ${reasonText}`
            : `Citizen confirmed resolution (rating ${Number(b.rating) || 5}/5)${reasonText ? `: ${reasonText}` : '.'}`,
          payload_json: JSON.stringify({
            action: isDispute ? 'DISPUTE' : 'CONFIRM',
            from_status: complaint.status,
            to_status: finalStatus,
            reopen_count: updated.reopen_count,
          }),
        },
      });

      const recipientUserId = complaint.assigned_officer?.user_id || complaint.citizen_id;
      await tx.notification.create({
        data: {
          user_id: recipientUserId,
          complaint_id: complaint.id,
          channel: 'IN_APP',
          title: isDispute
            ? `[SIMULATED] #${complaint.complaint_id} Disputed & Reopened (#${updated.reopen_count})`
            : `[SIMULATED] #${complaint.complaint_id} Citizen Confirmed Resolution`,
          message: isDispute
            ? `Citizen disputed resolution for #${complaint.complaint_id}. Status: ${finalStatus}. Reason: ${reasonText}`
            : `Citizen confirmed resolution for #${complaint.complaint_id}. Status: ${finalStatus}.`,
          is_read: false,
          delivery_status: 'DELIVERED',
        },
      });

      await tx.auditLog.create({
        data: {
          user_id: auth.user.id,
          actor_type: 'HUMAN',
          complaint_id: complaint.id,
          action: isDispute ? 'CITIZEN_DISPUTE_REOPEN' : 'CITIZEN_CONFIRM_CLOSE',
          entity_type: 'Complaint',
          entity_id: complaint.id,
          old_values: JSON.stringify({ status: complaint.status, reopen_count: complaint.reopen_count }),
          new_values: JSON.stringify({
            status: finalStatus,
            reopen_count: updated.reopen_count,
            reason: reasonText,
            rating: isDispute ? 1 : Number(b.rating) || 5,
            sensitive_routed_to_human_review: isDispute && complaint.sensitive_flag,
          }),
        },
      });

      if (isDispute) {
        await WorkProgressService.startNewCycleOnReopen(tx, {
          complaintId: complaint.id,
          actorId: auth.user.id,
          actorName: auth.user.name || 'Citizen',
          actorRole: auth.user.role,
          reason: reasonText,
        });
      } else {
        await WorkProgressService.syncStageDirect(tx, {
          complaintId: complaint.id,
          stageNumber: 8,
          toStatus: 'COMPLETED',
          actorId: auth.user.id,
          actorName: auth.user.name || 'Citizen',
          actorRole: auth.user.role,
          remark: `Citizen confirmed closure (rating: ${Number(b.rating) || 5}/5)`,
        });
      }

      return { updated, finalHistoryId };
    });
    const updatedComplaint = txResult.updated;

    await EmailService.notifyCitizenStatusChange({
      complaintId: complaint.id,
      fromStatus: complaint.status,
      toStatus: finalStatus,
      historyId: txResult.finalHistoryId,
    }).catch(() => {});

    const entry = await createCitizenFeedback({
      grievance_id: String(b.grievance_id || complaint.id),
      complaint_id: complaint.id,
      citizen_user_id: auth.user.id,
      citizen_name: auth.user.name || 'Citizen',
      rating: isDispute ? 1 : Number(b.rating) || 5,
      comment: reasonText,
      reopened: isDispute,
    });

    if (isDispute) {
      await AgentToolExecutor.toolDispatchWebhook({
        complaintId: complaint.id,
        eventType: 'COMPLAINT_REOPENED',
        webhookTarget: 'mock',
        idempotencyKey: `WH:${complaint.id}:COMPLAINT_REOPENED:r${updatedComplaint.reopen_count}:mock`,
        customPayload: {
          reopen_count: updatedComplaint.reopen_count,
          resulting_status: updatedComplaint.status,
          sensitive_flag: complaint.sensitive_flag,
        },
      }).catch((e) => console.warn('[POST /api/feedback] reopen webhook notice:', e));
    } else if (updatedComplaint.status === 'CLOSED') {
      await AgentToolExecutor.toolDispatchWebhook({
        complaintId: complaint.id,
        eventType: 'COMPLAINT_CLOSED',
        webhookTarget: 'mock',
        idempotencyKey: `WH:${complaint.id}:COMPLAINT_CLOSED:mock`,
        customPayload: { confirmed_by_citizen: auth.user.id, rating: entry.rating },
      }).catch((e) => console.warn('[POST /api/feedback] close webhook notice:', e));
    }

    return NextResponse.json(
      {
        ...entry,
        status: updatedComplaint.status,
        reopen_count: updatedComplaint.reopen_count,
        sla_deadline: updatedComplaint.sla_deadline,
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
