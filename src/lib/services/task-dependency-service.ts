// HackFusion 4.0 — Extension 03: Department Dependencies & Hand-Off Loop Detector
// Supports linked tasks under one grievance with parallel vs. blocked dependencies,
// and detects unchanged A -> B -> A transfer loops, freezing transfers & alerting a Senior Officer.

import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { EmailService, getAdminNotificationEmail, isValidEmailAddress } from './email-service';
import { publishRealtimeEvent } from '@/lib/realtime-bus';

export function computeTaskProgressHash(task: { status: string; title: string; department_code: string }, note?: string): string {
  return crypto
    .createHash('sha256')
    .update(`${task.status}|${task.department_code}|${(note || '').trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 16);
}

/** Creates the canonical burst-pipe multi-department workflow under one complaint (idempotent if already seeded). */
export async function createBurstPipeDemoTasks(complaintId: string) {
  const complaint = await prisma.complaint.findFirst({
    where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
  });
  if (!complaint) throw new Error('Complaint not found.');

  const existing = await prisma.complaintTask.findMany({ where: { complaint_id: complaint.id } });
  if (existing.length > 0) {
    return { alreadyExists: true, tasks: existing };
  }

  const now = Date.now();
  const waterTask = await prisma.complaintTask.create({
    data: {
      complaint_id: complaint.id,
      title: 'Repair burst water main pipeline',
      department_code: 'WTR',
      department_name: 'Water Supply Department',
      owner_name: 'Water Supply Duty Officer (Demo)',
      owner_role: 'FIELD_OFFICER',
      deadline_at: new Date(now + 24 * 3600_000),
      status: 'READY',
      required: true,
      last_progress_hash: computeTaskProgressHash({ status: 'READY', title: 'Repair burst water main pipeline', department_code: 'WTR' }),
    },
  });

  const elecTask = await prisma.complaintTask.create({
    data: {
      complaint_id: complaint.id,
      title: 'Inspect affected streetlight & wiring safety (parallel)',
      department_code: 'ELE',
      department_name: 'Electricity Distribution Department',
      owner_name: 'Electricity Duty Officer (Demo)',
      owner_role: 'FIELD_OFFICER',
      deadline_at: new Date(now + 24 * 3600_000),
      status: 'READY',
      required: true,
      last_progress_hash: computeTaskProgressHash({ status: 'READY', title: 'Inspect affected streetlight', department_code: 'ELE' }),
    },
  });

  const roadTask = await prisma.complaintTask.create({
    data: {
      complaint_id: complaint.id,
      title: 'Repair damaged road surface (waits for pipe leak fix)',
      department_code: 'PWD',
      department_name: 'Public Works Department',
      owner_name: 'PWD Road Duty Officer (Demo)',
      owner_role: 'FIELD_OFFICER',
      deadline_at: new Date(now + 72 * 3600_000),
      status: 'BLOCKED',
      depends_on_task_id: waterTask.id,
      required: true,
      last_progress_hash: computeTaskProgressHash({ status: 'BLOCKED', title: 'Repair damaged road', department_code: 'PWD' }),
    },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: complaint.id,
      event_type: 'LINKED_TASKS_CREATED',
      actor_role: 'ADMIN',
      description: 'Created 3 linked tasks: Water Supply (READY), Electricity (READY parallel), PWD Road Repair (BLOCKED until Water Supply finishes).',
    },
  });

  return { alreadyExists: false, tasks: [waterTask, elecTask, roadTask] };
}

/** Updates a task status while strictly enforcing dependency blocking gates. */
export async function updateTaskStatus(params: {
  taskId: string;
  newStatus: 'READY' | 'IN_PROGRESS' | 'COMPLETED';
  actorName?: string;
  progressNote?: string;
}) {
  const task = await prisma.complaintTask.findUnique({ where: { id: params.taskId } });
  if (!task) throw new Error('Task not found.');

  if (task.depends_on_task_id && (params.newStatus === 'IN_PROGRESS' || params.newStatus === 'COMPLETED')) {
    const dep = await prisma.complaintTask.findUnique({ where: { id: task.depends_on_task_id } });
    if (dep && dep.status !== 'COMPLETED') {
      throw new Error(`DEPENDENCY_BLOCKED: '${task.title}' must wait until '${dep.title}' (${dep.department_name}) is COMPLETED (currently ${dep.status}).`);
    }
  }

  const newHash = computeTaskProgressHash(
    { status: params.newStatus, title: task.title, department_code: task.department_code },
    params.progressNote
  );

  const updated = await prisma.complaintTask.update({
    where: { id: task.id },
    data: {
      status: params.newStatus,
      last_progress_hash: newHash,
    },
  });

  const unlockedTasks: string[] = [];
  if (params.newStatus === 'COMPLETED') {
    const dependents = await prisma.complaintTask.findMany({
      where: { depends_on_task_id: task.id, status: 'BLOCKED' },
    });
    for (const d of dependents) {
      await prisma.complaintTask.update({
        where: { id: d.id },
        data: { status: 'READY' },
      });
      unlockedTasks.push(d.title);
    }
  }

  await prisma.complaintEvent.create({
    data: {
      complaint_id: task.complaint_id,
      event_type: 'TASK_STATUS_UPDATED',
      actor_role: 'DEPARTMENT_SUPERVISOR',
      description: `Task '${task.title}' (${task.department_code}) → ${params.newStatus}${unlockedTasks.length ? `. Unlocked dependent task(s): ${unlockedTasks.join(', ')}` : ''}.`,
    },
  });

  const gate = await canCloseComplaint(task.complaint_id);
  const parentComplaint = await prisma.complaint
    .findUnique({ where: { id: task.complaint_id }, select: { citizen_id: true, complaint_id: true } })
    .catch(() => null);

  // Notify admins, next unlocked department officers, AND citizen in real time
  if (unlockedTasks.length > 0) {
    const nextDependents = await prisma.complaintTask.findMany({
      where: { depends_on_task_id: task.id },
      select: { id: true, title: true, department_code: true, department_name: true },
    });
    for (const d of nextDependents) {
      const nextDeptRec = await prisma.department.findFirst({ where: { code: d.department_code }, select: { id: true } }).catch(() => null);
      if (nextDeptRec) {
        const nextOfficers = await prisma.user.findMany({
          where: { department_id: nextDeptRec.id, role: { in: ['FIELD_OFFICER', 'DEPARTMENT_SUPERVISOR'] } },
          select: { id: true },
        });
        for (const off of nextOfficers) {
          await prisma.notification.create({
            data: {
              user_id: off.id,
              complaint_id: task.complaint_id,
              channel: 'IN_APP',
              title: `Stage Unlocked: ${d.title}`,
              message: `Previous department (${task.department_code}) completed its task. Your stage is now READY.`,
            },
          }).catch(() => {});
        }
      }
      if (parentComplaint?.citizen_id) {
        await prisma.notification.create({
          data: {
            user_id: parentComplaint.citizen_id,
            complaint_id: task.complaint_id,
            channel: 'IN_APP',
            title: `Handoff Done • #${parentComplaint.complaint_id}`,
            message: `${task.department_name} completed its step. Handed off to ${d.department_name}.`,
            is_read: false,
            delivery_status: 'DELIVERED',
          },
        }).catch(() => {});
      }
      publishRealtimeEvent({
        type: 'TASK_HANDOFF',
        complaintId: task.complaint_id,
        complaintToken: parentComplaint?.complaint_id,
        taskId: d.id,
        departmentCode: d.department_code,
        targetDepartmentId: nextDeptRec?.id,
        targetUserId: parentComplaint?.citizen_id,
        citizenId: parentComplaint?.citizen_id,
        summary: `Unlocked ${d.department_code}: ${d.title}`,
      });
    }
  }

  publishRealtimeEvent({
    type: params.newStatus === 'COMPLETED' ? 'TASK_COMPLETED' : 'TASK_STARTED',
    complaintId: task.complaint_id,
    complaintToken: parentComplaint?.complaint_id,
    taskId: task.id,
    departmentCode: task.department_code,
    targetUserId: parentComplaint?.citizen_id,
    citizenId: parentComplaint?.citizen_id,
    summary: `Task '${task.title}' (${task.department_code}) → ${params.newStatus}`,
  });

  return { task: updated, unlockedTasks, canCloseParent: gate.canClose, remainingRequired: gate.incomplete };
}

/** Transfers a task between departments and detects unchanged A -> B -> A ping-pong loops. */
export async function handoffTaskWithLoopGuard(params: {
  taskId: string;
  toDeptCode: string;
  toDeptName: string;
  reason?: string;
  progressMade?: boolean;
  actorName?: string;
}) {
  const task = await prisma.complaintTask.findUnique({
    where: { id: params.taskId },
    include: {
      complaint: { select: { id: true, complaint_id: true, category: true } },
      handoffs: { orderBy: { created_at: 'asc' } },
    },
  });
  if (!task) throw new Error('Task not found.');

  if (task.status === 'LOOP_FROZEN') {
    return {
      loopDetected: true,
      frozen: true,
      warningIssued: false,
      escalatedToSenior: true,
      strikeCount: task.handoffs.filter((h) => h.triggered_loop).length,
      task,
      seniorOwner: task.owner_name,
      message: `Transfers are frozen on this task because a repeated hand-off loop occurred. ${task.owner_name} holds responsibility.`,
    };
  }

  const fromDept = task.department_code.toUpperCase();
  const toDept = params.toDeptCode.toUpperCase();
  const progressMade = Boolean(params.progressMade);
  const actorLabel = params.actorName || 'Department Officer';
  const complaintToken = task.complaint?.complaint_id || task.complaint_id;

  // Detect unchanged A -> B -> A loop: returning to a department that already held it with zero progress since last visit
  const visitedUnchangedDepts = new Set<string>();
  if (!progressMade) {
    for (const h of task.handoffs) {
      if (!h.progress_made) {
        visitedUnchangedDepts.add(h.from_dept.toUpperCase());
      } else {
        visitedUnchangedDepts.clear();
      }
    }
  }
  const isLoop = !progressMade && visitedUnchangedDepts.has(toDept);
  const priorStrikes = task.handoffs.filter((h) => h.triggered_loop);
  const strikeNumber = isLoop ? priorStrikes.length + 1 : priorStrikes.length;

  // Guard against duplicate back-to-back handoff submissions within 5 seconds
  const latestHop = task.handoffs[task.handoffs.length - 1];
  if (
    latestHop &&
    latestHop.from_dept.toUpperCase() === fromDept &&
    latestHop.to_dept.toUpperCase() === toDept &&
    Date.now() - new Date(latestHop.created_at).getTime() < 5_000
  ) {
    throw new Error(`DUPLICATE_HANDOFF: Identical transfer ${fromDept} → ${toDept} was just submitted.`);
  }

  const handoff = await prisma.taskHandoff.create({
    data: {
      task_id: task.id,
      from_dept: fromDept,
      to_dept: toDept,
      actor_name: actorLabel,
      reason: isLoop
        ? strikeNumber === 1
          ? `[WARNING #1] ${params.reason || 'Unchanged task bounced back without progress — formal warning letter issued.'}`
          : `[STRIKE #${strikeNumber} — ESCALATED TO SENIOR] ${params.reason || 'Repeated unchanged hand-off after Warning #1 — escalated to Senior Officer.'}`
        : params.reason || (progressMade ? 'Hand-off after progress update' : 'Returned unchanged'),
      progress_made: progressMade,
      triggered_loop: isLoop,
    },
  });

  if (isLoop && strikeNumber === 1) {
    // -----------------------------------------------------------------------
    // STRIKE 1 (Pehli Galti): Issue Formal Warning Letter #1 to the officer!
    // Do NOT freeze yet — give one final chance before escalating upward.
    // -----------------------------------------------------------------------
    const warningTask = await prisma.complaintTask.update({
      where: { id: task.id },
      data: {
        status: 'WARNING_ISSUED',
        department_code: toDept,
        department_name: params.toDeptName,
        owner_name: `${params.toDeptName} Duty Officer (Demo)`,
        transfer_count: { increment: 1 },
      },
      include: { handoffs: { orderBy: { created_at: 'asc' } } },
    });

    const warningLetter = {
      type: 'WARNING_LETTER',
      strike: 1,
      complaintToken,
      taskId: task.id,
      taskTitle: task.title,
      offendingDept: fromDept,
      returnedToDept: toDept,
      actorName: actorLabel,
      issuedAt: new Date().toISOString(),
      subject: `[WARNING #1] Repeated Unchanged Transfer on #${complaintToken}`,
      body: `Formal Warning Letter #1: Officer '${actorLabel}' (${fromDept}) bounced task '${task.title}' back to ${toDept} without making progress. If this mistake happens again, the task will be frozen and your full mistake record will be escalated to the Senior Officer (Addl. Commissioner).`,
    };

    await prisma.complaintEvent.create({
      data: {
        complaint_id: task.complaint_id,
        event_type: 'TASK_WARNING_LETTER_ISSUED',
        actor_role: 'DEPARTMENT_SUPERVISOR',
        description: `WARNING LETTER #1 issued to ${fromDept} (${actorLabel}): bounced '${task.title}' → ${toDept} with zero progress. Repeat mistake will escalate to Senior Officer.`,
        payload_json: JSON.stringify(warningLetter),
      },
    });

    await prisma.auditLog.create({
      data: {
        actor_type: 'SYSTEM',
        action: 'TASK_LOOP_WARNING_1',
        entity_type: 'ComplaintTask',
        entity_id: task.id,
        complaint_id: task.complaint_id,
        new_values: JSON.stringify(warningLetter),
      },
    }).catch(() => {});

    // In-app Warning notification to department supervisor / officer
    const deptRecord = await prisma.department
      .findFirst({ where: { code: fromDept }, select: { id: true } })
      .catch(() => null);
    const deptUser =
      (deptRecord
        ? await prisma.user.findFirst({
            where: {
              role: { in: ['DEPARTMENT_SUPERVISOR', 'FIELD_OFFICER'] },
              department_id: deptRecord.id,
            },
          }).catch(() => null)
        : null) ||
      (await prisma.user.findFirst({ where: { role: 'DEPARTMENT_SUPERVISOR' } }).catch(() => null));

    if (deptUser) {
      await prisma.notification.create({
        data: {
          user_id: deptUser.id,
          complaint_id: task.complaint_id,
          channel: 'IN_APP',
          title: `⚠ Warning Letter #1: ${task.title}`,
          message: `You bounced #${complaintToken} (${fromDept} → ${toDept}) with NO progress. Next repeat mistake will be escalated to your Senior Officer with this record.`,
        },
      }).catch(() => {});
    }

    // Best-effort Warning Letter email (officer/supervisor email, else ADMIN_NOTIFICATION_EMAIL)
    const recipientEmail =
      deptUser?.email && isValidEmailAddress(deptUser.email)
        ? deptUser.email
        : getAdminNotificationEmail();
    let emailStatus = 'SKIPPED';
    if (isValidEmailAddress(recipientEmail)) {
      const emailRes = await EmailService.sendTransactionalEmail({
        complaintId: task.complaint_id,
        complaintToken,
        recipientUserId: deptUser?.id || null,
        recipientEmail,
        recipientRole: deptUser?.role || 'DEPARTMENT_SUPERVISOR',
        notificationType: 'OFFICER_BACKLOG_SUMMARY',
        subject: warningLetter.subject,
        html: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #F59E0B;border-radius:10px;overflow:hidden;">
          <div style="background:#B45309;color:#fff;padding:14px 18px;">
            <strong>JanSahayak AI — Official Warning Letter #1</strong>
          </div>
          <div style="padding:18px;font-size:13px;color:#1F2937;line-height:1.5;">
            <p><strong>Complaint:</strong> ${complaintToken}</p>
            <p><strong>Task:</strong> ${task.title}</p>
            <p><strong>Department / Officer:</strong> ${fromDept} (${actorLabel}) → Returned to ${toDept} with <strong>zero progress</strong></p>
            <div style="background:#FFFBEB;border:1px solid #FCD34D;padding:12px;border-radius:8px;margin-top:12px;">
              This is your <strong>1st formal warning</strong>. Passing a task back without recorded progress delays citizen redressal.
              If the same mistake is repeated again, transfers will be <strong>frozen</strong> and this complete mistake record will be escalated to your <strong>Senior Officer (Addl. Commissioner)</strong>.
            </div>
          </div>
        </div>`,
        idempotencyKey: `TASK_WARN_1:${task.id}:${handoff.id}`,
      }).catch(() => null);
      emailStatus = emailRes?.status || 'FAILED';
    }

    return {
      loopDetected: true,
      warningIssued: true,
      escalatedToSenior: false,
      strikeCount: 1,
      frozen: false,
      emailStatus,
      warningLetter,
      handoff,
      task: warningTask,
      message: `Warning Letter #1 issued to ${fromDept} (${actorLabel}): bounced '${task.title}' → ${toDept} without progress. Next repeat mistake will escalate straight to the Senior Officer.`,
    };
  }

  if (isLoop && strikeNumber >= 2) {
    // -----------------------------------------------------------------------
    // STRIKE 2+ (Repeat Mistake): Freeze transfers & report officer's mistake
    // upward to Senior Officer (Addl. Commissioner)!
    // -----------------------------------------------------------------------
    const seniorOwner = 'Dr. Pravin Salunkhe (Senior Officer / Addl. Commissioner)';
    const frozenTask = await prisma.complaintTask.update({
      where: { id: task.id },
      data: {
        status: 'LOOP_FROZEN',
        owner_role: 'SENIOR_OFFICER',
        owner_name: seniorOwner,
        transfer_count: { increment: 1 },
      },
      include: { handoffs: { orderBy: { created_at: 'asc' } } },
    });

    await prisma.complaint.update({
      where: { id: task.complaint_id },
      data: {
        escalation_level: { set: 2 },
        human_intervention_required: true,
      },
    });

    const firstStrike = priorStrikes[0];
    const mistakeDossier = {
      type: 'SENIOR_ESCALATION_REPORT',
      strike: strikeNumber,
      complaintToken,
      taskId: task.id,
      taskTitle: task.title,
      offendingDept: fromDept,
      returnedToDept: toDept,
      actorName: actorLabel,
      previousWarningAt: firstStrike?.created_at || null,
      previousWarningRoute: firstStrike ? `${firstStrike.from_dept} → ${firstStrike.to_dept}` : null,
      previousWarningActor: firstStrike?.actor_name || null,
      totalUnchangedBounces: frozenTask.handoffs.filter((h) => !h.progress_made).length,
      escalatedTo: seniorOwner,
      escalatedAt: new Date().toISOString(),
    };

    await prisma.complaintEvent.create({
      data: {
        complaint_id: task.complaint_id,
        event_type: 'TASK_HANDOFF_LOOP_STOPPED',
        actor_role: 'SENIOR_OFFICER',
        description: `REPEAT MISTAKE (Strike #${strikeNumber}) — ${fromDept} (${actorLabel}) bounced '${task.title}' → ${toDept} again after Warning #1! Transfers FROZEN and mistake report escalated to ${seniorOwner}.`,
        payload_json: JSON.stringify(mistakeDossier),
      },
    });

    await prisma.auditLog.create({
      data: {
        actor_type: 'SYSTEM',
        action: 'TASK_LOOP_SENIOR_ESCALATION',
        entity_type: 'ComplaintTask',
        entity_id: task.id,
        complaint_id: task.complaint_id,
        new_values: JSON.stringify(mistakeDossier),
      },
    }).catch(() => {});

    const seniorUser = await prisma.user.findFirst({ where: { role: 'SENIOR_OFFICER' } });
    if (seniorUser) {
      await prisma.notification.create({
        data: {
          user_id: seniorUser.id,
          complaint_id: task.complaint_id,
          channel: 'IN_APP',
          title: `🚨 Repeat Mistake Escalation (Strike #${strikeNumber}): ${task.title}`,
          message: `After Warning #1 (${mistakeDossier.previousWarningRoute || 'prior bounce'}), ${fromDept} (${actorLabel}) repeated unchanged bounce ${fromDept} → ${toDept} on #${complaintToken}. Transfers frozen; assigned to you.`,
        },
      }).catch(() => {});
    }

    const seniorEmail =
      seniorUser?.email && isValidEmailAddress(seniorUser.email)
        ? seniorUser.email
        : getAdminNotificationEmail();
    let emailStatus = 'SKIPPED';
    if (isValidEmailAddress(seniorEmail)) {
      const emailRes = await EmailService.sendTransactionalEmail({
        complaintId: task.complaint_id,
        complaintToken,
        recipientUserId: seniorUser?.id || null,
        recipientEmail: seniorEmail,
        recipientRole: 'SENIOR_OFFICER',
        notificationType: 'NEW_COMPLAINT',
        subject: `[ESCALATION - STRIKE #${strikeNumber}] Repeated Mistake on #${complaintToken} (${fromDept})`,
        html: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #DC2626;border-radius:10px;overflow:hidden;">
          <div style="background:#B91C1C;color:#fff;padding:14px 18px;">
            <strong>JanSahayak AI — Senior Officer Escalation (Repeated Mistake)</strong>
          </div>
          <div style="padding:18px;font-size:13px;color:#1F2937;line-height:1.5;">
            <p><strong>Complaint:</strong> ${complaintToken}</p>
            <p><strong>Task:</strong> ${task.title}</p>
            <p><strong>Assigned Senior Owner:</strong> ${seniorOwner}</p>
            <hr style="border:none;border-top:1px solid #E5E7EB;margin:12px 0;" />
            <p><strong>Strike #1 (Warning Issued):</strong> ${mistakeDossier.previousWarningRoute || 'N/A'} by ${mistakeDossier.previousWarningActor || 'Officer'}</p>
            <p><strong>Strike #${strikeNumber} (Repeated Mistake):</strong> ${fromDept} → ${toDept} by <strong>${actorLabel}</strong> with zero progress</p>
            <div style="background:#FEF2F2;border:1px solid #FCA5A5;padding:12px;border-radius:8px;margin-top:12px;">
              Transfers on this task are now <strong>FROZEN (LOOP_FROZEN)</strong>. Please review the department's repeated non-compliance and direct corrective action.
            </div>
          </div>
        </div>`,
        idempotencyKey: `TASK_ESC_SENIOR:${task.id}:${handoff.id}`,
      }).catch(() => null);
      emailStatus = emailRes?.status || 'FAILED';
    }

    publishRealtimeEvent({
      type: 'LOOP_FROZEN',
      complaintId: task.complaint_id,
      complaintToken,
      taskId: task.id,
      departmentCode: fromDept,
      summary: `LOOP_FROZEN (Strike #${strikeNumber}) on ${complaintToken}: ${fromDept} → ${toDept} escalated to Senior Officer`,
    });

    return {
      loopDetected: true,
      warningIssued: false,
      escalatedToSenior: true,
      strikeCount: strikeNumber,
      frozen: true,
      emailStatus,
      mistakeDossier,
      handoff,
      task: frozenTask,
      seniorOwner,
      message: `Repeat mistake (Strike #${strikeNumber}) detected! Transfers frozen and ${fromDept} (${actorLabel})'s mistake dossier escalated to ${seniorOwner}.`,
    };
  }

  const movedTask = await prisma.complaintTask.update({
    where: { id: task.id },
    data: {
      department_code: toDept,
      department_name: params.toDeptName,
      owner_name: `${params.toDeptName} Duty Officer (Demo)`,
      transfer_count: { increment: 1 },
    },
    include: { handoffs: { orderBy: { created_at: 'asc' } } },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: task.complaint_id,
      event_type: 'TASK_TRANSFERRED',
      actor_role: 'DEPARTMENT_SUPERVISOR',
      description: `Task '${task.title}' transferred ${fromDept} → ${toDept}${progressMade ? ' (with progress)' : ' (unchanged)'}.`,
    },
  });

  const handoffComplaint = await prisma.complaint
    .findUnique({ where: { id: task.complaint_id }, select: { citizen_id: true, complaint_id: true } })
    .catch(() => null);
  if (handoffComplaint?.citizen_id) {
    await prisma.notification.create({
      data: {
        user_id: handoffComplaint.citizen_id,
        complaint_id: task.complaint_id,
        channel: 'IN_APP',
        title: `Department Handoff Done • #${handoffComplaint.complaint_id}`,
        message: `Task '${task.title}' handed off from ${fromDept} to ${toDept}.`,
        is_read: false,
        delivery_status: 'DELIVERED',
      },
    }).catch(() => {});
    publishRealtimeEvent({
      type: 'TASK_HANDOFF',
      complaintId: task.complaint_id,
      complaintToken: handoffComplaint.complaint_id,
      taskId: task.id,
      departmentCode: toDept,
      targetUserId: handoffComplaint.citizen_id,
      citizenId: handoffComplaint.citizen_id,
      summary: `Handoff ${fromDept} → ${toDept} on #${handoffComplaint.complaint_id}`,
    });
  }

  return {
    loopDetected: false,
    frozen: false,
    handoff,
    task: movedTask,
    message: `Transferred task ${fromDept} → ${toDept}.`,
  };
}

/** Prevents parent grievance closure while any required linked task is incomplete. */
export async function canCloseComplaint(complaintId: string) {
  const tasks = await prisma.complaintTask.findMany({
    where: { complaint_id: complaintId, required: true },
  });
  const incomplete = tasks.filter((t) => t.status !== 'COMPLETED');
  return {
    canClose: incomplete.length === 0,
    totalRequired: tasks.length,
    incomplete: incomplete.map((t) => ({ id: t.id, title: t.title, status: t.status, department_code: t.department_code })),
  };
}

// ============================================================================
// Sequential Multi-Department Workflow Templates (C-001 .. C-010)
// ============================================================================

export interface WorkflowStageDef {
  title: string;
  department_code: string;
  department_name: string;
  sla_hours: number;
  owner_role?: string;
}

export interface WorkflowTemplateDef {
  code: string;
  title: string;
  priority: 'CRITICAL' | 'MEDIUM' | 'LOW';
  category: string;
  description: string;
  location: string;
  stages: WorkflowStageDef[];
}

export const WORKFLOW_TEMPLATES: WorkflowTemplateDef[] = [
  {
    code: 'C-001',
    title: 'Contaminated Drinking Water Supply',
    priority: 'CRITICAL',
    category: 'Water Supply',
    description: 'Residents reporting foul-smelling muddy drinking water with suspected sewage contamination in main supply line.',
    location: 'Shivaji Nagar, Ward 1',
    stages: [
      { title: 'Inspect water pipeline & collect water samples', department_code: 'WTR', department_name: 'Water Supply Department', sla_hours: 12 },
      { title: 'Test water samples & submit contamination report', department_code: 'SAN', department_name: 'Public Health Department', sla_hours: 12 },
      { title: 'Clean affected water tank & disinfect area', department_code: 'SAN', department_name: 'Sanitation Department', sla_hours: 24 },
      { title: 'Repair damaged pipeline & restore water supply', department_code: 'PWD', department_name: 'Municipal Engineering', sla_hours: 24 },
      { title: 'Final Verification: quality test & citizen closure check', department_code: 'WTR', department_name: 'Final Verification', sla_hours: 12, owner_role: 'SENIOR_OFFICER' },
    ],
  },
  {
    code: 'C-002',
    title: 'Fallen Electric Pole Blocking Main Street',
    priority: 'CRITICAL',
    category: 'Street Lighting & Electrical',
    description: 'High-tension pole tilted and collapsed across road after storm; exposed live wiring posing immediate public hazard.',
    location: 'Station Road, Ward 4',
    stages: [
      { title: 'Isolate power supply & secure live wire hazard', department_code: 'ELE', department_name: 'Electricity Department', sla_hours: 6 },
      { title: 'Structural safety assessment & debris clearance', department_code: 'PWD', department_name: 'Municipal Engineering', sla_hours: 12 },
      { title: 'Repair damaged road surface & footpath', department_code: 'PWD', department_name: 'Roads Department', sla_hours: 24 },
      { title: 'Erect replacement pole & restore electricity', department_code: 'ELE', department_name: 'Electricity Restoration', sla_hours: 12 },
    ],
  },
  {
    code: 'C-003',
    title: 'Major Sewage Overflow on Market Road',
    priority: 'CRITICAL',
    category: 'Drainage & Sewage',
    description: 'Continuous sewage overflow submerging pedestrian lane and entering shops, creating severe health hazard.',
    location: 'Main Market Yard, Ward 4',
    stages: [
      { title: 'Clear main sewer blockage with suction jetting unit', department_code: 'SAN', department_name: 'Drainage Department', sla_hours: 12 },
      { title: 'Sanitize flooded street & remove sludge', department_code: 'SWM', department_name: 'Sanitation Department', sla_hours: 12 },
      { title: 'Assess vector/disease risk & issue health advisory', department_code: 'SAN', department_name: 'Public Health Department', sla_hours: 24 },
      { title: 'Repair broken sewer chamber & manhole cover', department_code: 'PWD', department_name: 'Municipal Engineering', sla_hours: 24 },
    ],
  },
  {
    code: 'C-004',
    title: 'Damaged Main Road with Deep Potholes',
    priority: 'MEDIUM',
    category: 'Roads & Infrastructure',
    description: 'Multiple deep potholes across 200m arterial stretch slowing traffic and causing two-wheeler skids.',
    location: 'Bus Stand Road, Ward 2',
    stages: [
      { title: 'Survey road damage & prepare patch estimate', department_code: 'PWD', department_name: 'Roads Department', sla_hours: 24 },
      { title: 'Inspect underground water lines for sub-surface leaks', department_code: 'WTR', department_name: 'Water Supply Inspection', sla_hours: 24 },
      { title: 'Hot-mix resurfacing & roller compaction', department_code: 'PWD', department_name: 'Municipal Engineering', sla_hours: 48 },
    ],
  },
  {
    code: 'C-005',
    title: 'Garbage Accumulation near Residential Colony',
    priority: 'MEDIUM',
    category: 'Solid Waste Management',
    description: 'Uncollected municipal waste piled up for 4 days attracting stray animals and producing foul odour.',
    location: 'Ganesh Colony, Ward 3',
    stages: [
      { title: 'Clear accumulated garbage dump & spray disinfectant', department_code: 'SWM', department_name: 'Sanitation Department', sla_hours: 18 },
      { title: 'Public health vector-control fogging check', department_code: 'SAN', department_name: 'Public Health Department', sla_hours: 24 },
      { title: 'Restore regular tipper collection route schedule', department_code: 'SWM', department_name: 'Waste Management', sla_hours: 24 },
    ],
  },
  {
    code: 'C-006',
    title: 'Government School Building Roof Leakage & Crack',
    priority: 'MEDIUM',
    category: 'Public Works',
    description: 'Plaster flaking and rainwater seeping into Grade 5 classroom ceiling during monsoon showers.',
    location: 'Zilla Parishad School, Ward 3',
    stages: [
      { title: 'Log classroom hazard & relocate students temporarily', department_code: 'PWD', department_name: 'Education Coordination', sla_hours: 12 },
      { title: 'Structural inspection & waterproofing specification', department_code: 'PWD', department_name: 'Municipal Engineering', sla_hours: 36 },
      { title: 'Execute roof slab waterproofing & plaster repair', department_code: 'PWD', department_name: 'PWD', sla_hours: 72 },
      { title: 'Final safety clearance by Education Officer', department_code: 'PWD', department_name: 'Education Verification', sla_hours: 24, owner_role: 'SENIOR_OFFICER' },
    ],
  },
  {
    code: 'C-007',
    title: 'Senior Citizen Pension Payment Delayed',
    priority: 'MEDIUM',
    category: 'Social Welfare',
    description: 'Monthly pension disbursement pending for 3 consecutive months despite active bank KYC.',
    location: 'Municipal Ward Office 2',
    stages: [
      { title: 'Verify beneficiary eligibility & KYC records', department_code: 'SWM', department_name: 'Social Welfare Cell', sla_hours: 24 },
      { title: 'Clear treasury payment batch & voucher approval', department_code: 'SWM', department_name: 'Treasury Desk', sla_hours: 36 },
      { title: 'Bank DBT reconciliation & citizen confirmation', department_code: 'SWM', department_name: 'Bank Coordination', sla_hours: 24 },
    ],
  },
  {
    code: 'C-008',
    title: 'Streetlight Failure along Colony Lane',
    priority: 'LOW',
    category: 'Street Lighting & Electrical',
    description: 'Three LED fixtures along internal lane have stopped glowing after sunset.',
    location: 'Laxmi Nagar Lane 4, Ward 5',
    stages: [
      { title: 'Inspect pole fuse box & supply feeder', department_code: 'ELE', department_name: 'Electricity Department', sla_hours: 36 },
      { title: 'Replace LED fixtures & verify evening glow', department_code: 'ELE', department_name: 'Municipal Lighting', sla_hours: 36 },
    ],
  },
  {
    code: 'C-009',
    title: 'Public Park Maintenance & Broken Bench',
    priority: 'LOW',
    category: 'Garden & Parks',
    description: 'Overgrown grass around jogging track and one damaged wooden seating bench near park entrance.',
    location: 'Nehru Garden, Ward 1',
    stages: [
      { title: 'Trim lawn & prune overhanging branches', department_code: 'SWM', department_name: 'Horticulture Wing', sla_hours: 48 },
      { title: 'Clear green waste & clean walking path', department_code: 'SAN', department_name: 'Sanitation Department', sla_hours: 24 },
      { title: 'Repair seating bench & repaint frame', department_code: 'PWD', department_name: 'Public Works', sla_hours: 48 },
    ],
  },
  {
    code: 'C-010',
    title: 'Public Dustbin Installation Request',
    priority: 'LOW',
    category: 'Solid Waste Management',
    description: 'Request to install twin segregated dry/wet public dustbins near busy evening vegetable market.',
    location: 'Vegetable Market Corner, Ward 5',
    stages: [
      { title: 'Assess footfall & waste volume at corner', department_code: 'SWM', department_name: 'Sanitation Department', sla_hours: 48 },
      { title: 'Approve spot placement & municipal clearance', department_code: 'PWD', department_name: 'Municipal Planning', sla_hours: 48 },
      { title: 'Procure & bolt segregated twin dustbins', department_code: 'SWM', department_name: 'Procurement Cell', sla_hours: 72 },
    ],
  },
];

/** Checks whether linking taskId -> dependsOnId would introduce a circular dependency. */
export async function wouldCreateCycle(taskId: string, dependsOnId: string): Promise<boolean> {
  if (taskId === dependsOnId) return true;
  const visited = new Set<string>([taskId]);
  let cursor: string | null = dependsOnId;
  for (let i = 0; i < 50 && cursor; i++) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    const row: { depends_on_task_id: string | null } | null = await prisma.complaintTask.findUnique({
      where: { id: cursor },
      select: { depends_on_task_id: true },
    });
    cursor = row?.depends_on_task_id || null;
  }
  return false;
}

/** Creates a strict sequential multi-department task chain from one of the 10 templates. */
export async function createSequentialWorkflow(complaintId: string, templateCode: string) {
  const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === templateCode);
  if (!tpl) throw new Error(`Unknown workflow template '${templateCode}'.`);

  const complaint = await prisma.complaint.findFirst({
    where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
  });
  if (!complaint) throw new Error('Complaint not found.');

  const existing = await prisma.complaintTask.findMany({ where: { complaint_id: complaint.id } });
  if (existing.length > 0) {
    return { alreadyExists: true, tasks: existing, template: tpl };
  }

  const createdTasks: any[] = [];
  let prevId: string | null = null;
  let runningHours = 0;

  for (let idx = 0; idx < tpl.stages.length; idx++) {
    const st = tpl.stages[idx];
    runningHours += st.sla_hours;
    const status = idx === 0 ? 'READY' : 'BLOCKED';
    const row: any = await prisma.complaintTask.create({
      data: {
        complaint_id: complaint.id,
        title: `Stage ${idx + 1}: ${st.title}`,
        department_code: st.department_code,
        department_name: st.department_name,
        owner_name: `${st.department_name} Officer`,
        owner_role: st.owner_role || 'FIELD_OFFICER',
        deadline_at: new Date(Date.now() + runningHours * 3600_000),
        status,
        depends_on_task_id: prevId,
        required: true,
        last_progress_hash: computeTaskProgressHash({
          status,
          title: st.title,
          department_code: st.department_code,
        }),
      },
    });
    createdTasks.push(row);
    prevId = row.id;
  }

  await prisma.complaintEvent.create({
    data: {
      complaint_id: complaint.id,
      event_type: 'SEQUENTIAL_WORKFLOW_CREATED',
      actor_role: 'ADMIN',
      description: `Created ${tpl.stages.length}-stage sequential workflow (${tpl.code}: ${tpl.stages.map((s) => s.department_code).join(' → ')}).`,
    },
  });

  publishRealtimeEvent({
    type: 'DEPT_ASSIGNED',
    complaintId: complaint.id,
    complaintToken: complaint.complaint_id,
    departmentCode: tpl.stages[0].department_code,
    summary: `Sequential workflow ${tpl.code} created (${tpl.stages.length} stages)`,
  });

  return { alreadyExists: false, tasks: createdTasks, template: tpl };
}

/** Records formal officer acceptance of a READY task. */
export async function acceptDepartmentTask(params: {
  taskId: string;
  actorId?: string | null;
  actorName: string;
  actorRole: string;
}) {
  const task = await prisma.complaintTask.findUnique({
    where: { id: params.taskId },
    include: { complaint: { select: { id: true, complaint_id: true } } },
  });
  if (!task) throw new Error('Task not found.');
  if (task.status === 'BLOCKED') {
    throw new Error('DEPENDENCY_BLOCKED: Cannot accept a blocked task before its predecessor stage completes.');
  }
  if (task.status === 'LOOP_FROZEN') {
    throw new Error('TASK_FROZEN: Task is frozen pending Senior Officer review.');
  }

  const updated = await prisma.complaintTask.update({
    where: { id: task.id },
    data: {
      status: 'IN_PROGRESS',
      owner_name: params.actorName,
      owner_role: params.actorRole,
      last_progress_hash: computeTaskProgressHash(
        { status: 'IN_PROGRESS', title: task.title, department_code: task.department_code },
        `Accepted by ${params.actorName}`
      ),
    },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: task.complaint_id,
      event_type: 'TASK_ACCEPTED',
      actor_id: params.actorId || null,
      actor_role: params.actorRole,
      description: `${params.actorName} (${task.department_code}) accepted task '${task.title}'.`,
    },
  });

  await prisma.auditLog.create({
    data: {
      user_id: params.actorId || null,
      actor_type: 'HUMAN',
      action: 'TASK_ACCEPTED',
      entity_type: 'ComplaintTask',
      entity_id: task.id,
      complaint_id: task.complaint_id,
      new_values: JSON.stringify({ owner: params.actorName, department: task.department_code, status: 'IN_PROGRESS' }),
    },
  }).catch(() => {});

  publishRealtimeEvent({
    type: 'TASK_ACCEPTED',
    complaintId: task.complaint_id,
    complaintToken: task.complaint?.complaint_id,
    taskId: task.id,
    departmentCode: task.department_code,
    summary: `${params.actorName} accepted '${task.title}' (${task.department_code})`,
  });

  return { task: updated, message: `Task accepted by ${params.actorName}.` };
}

/** Rejects a handoff with mandatory reason and returns task to the previous department, preserving history. */
export async function rejectHandoffWithReturn(params: {
  taskId: string;
  reason: string;
  actorId?: string | null;
  actorName: string;
  actorRole: string;
}) {
  const cleanReason = String(params.reason || '').trim();
  if (cleanReason.length < 4) {
    throw new Error('Rejection reason is required (minimum 4 characters).');
  }

  const task = await prisma.complaintTask.findUnique({
    where: { id: params.taskId },
    include: {
      complaint: { select: { id: true, complaint_id: true } },
      handoffs: { orderBy: { created_at: 'desc' } },
    },
  });
  if (!task) throw new Error('Task not found.');

  // Determine return destination: last handoff's from_dept, or predecessor task's department
  let returnDeptCode = task.handoffs[0]?.from_dept || '';
  if (!returnDeptCode && task.depends_on_task_id) {
    const pred = await prisma.complaintTask.findUnique({
      where: { id: task.depends_on_task_id },
      select: { department_code: true, department_name: true },
    });
    if (pred) returnDeptCode = pred.department_code;
  }
  if (!returnDeptCode) {
    returnDeptCode = task.department_code === 'PWD' ? 'WTR' : 'PWD';
  }

  const returnDeptRec = await prisma.department
    .findFirst({ where: { code: returnDeptCode }, select: { id: true, name: true } })
    .catch(() => null);
  const returnDeptName = returnDeptRec?.name || `${returnDeptCode} Department`;

  const handoff = await prisma.taskHandoff.create({
    data: {
      task_id: task.id,
      from_dept: task.department_code,
      to_dept: returnDeptCode,
      actor_name: params.actorName,
      reason: `[REJECTED] ${cleanReason}`,
      progress_made: false,
      triggered_loop: false,
    },
  });

  const updated = await prisma.complaintTask.update({
    where: { id: task.id },
    data: {
      status: 'READY',
      department_code: returnDeptCode,
      department_name: returnDeptName,
      owner_name: `${returnDeptName} Officer`,
      transfer_count: { increment: 1 },
    },
    include: { handoffs: { orderBy: { created_at: 'asc' } } },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: task.complaint_id,
      event_type: 'HANDOFF_REJECTED',
      actor_id: params.actorId || null,
      actor_role: params.actorRole,
      description: `Handoff rejected by ${params.actorName} (${task.department_code}) → returned to ${returnDeptCode}. Reason: ${cleanReason}`,
    },
  });

  await prisma.auditLog.create({
    data: {
      user_id: params.actorId || null,
      actor_type: 'HUMAN',
      action: 'HANDOFF_REJECTED',
      entity_type: 'ComplaintTask',
      entity_id: task.id,
      complaint_id: task.complaint_id,
      new_values: JSON.stringify({
        fromDept: task.department_code,
        returnedToDept: returnDeptCode,
        reason: cleanReason,
      }),
    },
  }).catch(() => {});

  if (returnDeptRec) {
    const prevOfficers = await prisma.user.findMany({
      where: { department_id: returnDeptRec.id, role: { in: ['FIELD_OFFICER', 'DEPARTMENT_SUPERVISOR'] } },
      select: { id: true },
    });
    for (const u of prevOfficers) {
      await prisma.notification.create({
        data: {
          user_id: u.id,
          complaint_id: task.complaint_id,
          channel: 'IN_APP',
          title: `Handoff Returned: ${task.complaint?.complaint_id || ''}`,
          message: `${task.department_code} rejected '${task.title}'. Reason: ${cleanReason}`,
        },
      }).catch(() => {});
    }
  }

  publishRealtimeEvent({
    type: 'TASK_REJECTED',
    complaintId: task.complaint_id,
    complaintToken: task.complaint?.complaint_id,
    taskId: task.id,
    departmentCode: returnDeptCode,
    targetDepartmentId: returnDeptRec?.id,
    summary: `Handoff rejected (${task.department_code} → ${returnDeptCode}): ${cleanReason}`,
  });

  return {
    task: updated,
    handoff,
    returnedToDept: returnDeptCode,
    message: `Handoff rejected and returned to ${returnDeptCode} with reason preserved.`,
  };
}
