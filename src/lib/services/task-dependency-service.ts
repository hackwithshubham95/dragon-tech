// HackFusion 4.0 — Extension 03: Department Dependencies & Hand-Off Loop Detector
// Supports linked tasks under one grievance with parallel vs. blocked dependencies,
// and detects unchanged A -> B -> A transfer loops, freezing transfers & alerting a Senior Officer.

import crypto from 'crypto';
import { prisma } from '@/lib/prisma';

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
    include: { handoffs: { orderBy: { created_at: 'asc' } } },
  });
  if (!task) throw new Error('Task not found.');

  if (task.status === 'LOOP_FROZEN') {
    return {
      loopDetected: true,
      frozen: true,
      task,
      seniorOwner: task.owner_name,
      message: `Transfers are frozen on this task because a hand-off loop was already detected. ${task.owner_name} holds responsibility.`,
    };
  }

  const fromDept = task.department_code.toUpperCase();
  const toDept = params.toDeptCode.toUpperCase();
  const progressMade = Boolean(params.progressMade);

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

  const handoff = await prisma.taskHandoff.create({
    data: {
      task_id: task.id,
      from_dept: fromDept,
      to_dept: toDept,
      actor_name: params.actorName || 'Department Officer',
      reason: params.reason || (progressMade ? 'Hand-off after progress update' : 'Returned unchanged'),
      progress_made: progressMade,
      triggered_loop: isLoop,
    },
  });

  if (isLoop) {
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

    await prisma.complaintEvent.create({
      data: {
        complaint_id: task.complaint_id,
        event_type: 'TASK_HANDOFF_LOOP_STOPPED',
        actor_role: 'SENIOR_OFFICER',
        description: `LOOP DETECTED (${fromDept} → ${toDept} unchanged): transfers frozen on '${task.title}'. Responsibility assigned to ${seniorOwner}.`,
      },
    });

    const seniorUser = await prisma.user.findFirst({ where: { role: 'SENIOR_OFFICER' } });
    if (seniorUser) {
      await prisma.notification.create({
        data: {
          user_id: seniorUser.id,
          complaint_id: task.complaint_id,
          channel: 'IN_APP',
          title: `Hand-off Loop Alert: ${task.title}`,
          message: `Unchanged task bounced ${fromDept} → ${toDept}. Transfers frozen; you now hold responsibility.`,
        },
      });
    }

    return {
      loopDetected: true,
      frozen: true,
      handoff,
      task: frozenTask,
      seniorOwner,
      message: `Unchanged hand-off loop detected (${fromDept} → ${toDept}). Transfers stopped and responsibility escalated to ${seniorOwner}.`,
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
