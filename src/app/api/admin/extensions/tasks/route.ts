import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/server-auth';
import {
  acceptDepartmentTask,
  canCloseComplaint,
  createBurstPipeDemoTasks,
  createSequentialWorkflow,
  handoffTaskWithLoopGuard,
  rejectHandoffWithReturn,
  updateTaskStatus,
  WORKFLOW_TEMPLATES,
} from '@/lib/services/task-dependency-service';

export const dynamic = 'force-dynamic';

/**
 * Enforces strict department-level authorization:
 * - ADMIN, SENIOR_OFFICER, GRIEVANCE_DESK_OPERATOR may manage cross-department workflows.
 * - FIELD_OFFICER & DEPARTMENT_SUPERVISOR may ONLY act on tasks assigned to their own department.
 * - AUDITOR is strictly read-only.
 */
async function assertDepartmentAccess(
  user: { id: string; role: string; department_id?: string | null },
  taskId: string
): Promise<NextResponse | null> {
  if (user.role === 'AUDITOR') {
    return NextResponse.json(
      { error: 'Forbidden: AUDITOR role is strictly read-only.' },
      { status: 403 }
    );
  }
  if (['ADMIN', 'SENIOR_OFFICER', 'GRIEVANCE_DESK_OPERATOR'].includes(user.role)) {
    return null;
  }
  if (user.role === 'FIELD_OFFICER' || user.role === 'DEPARTMENT_SUPERVISOR') {
    const task = await prisma.complaintTask.findUnique({
      where: { id: taskId },
      select: { department_code: true },
    });
    if (!task) {
      return NextResponse.json({ error: 'Task not found.' }, { status: 404 });
    }
    if (!user.department_id) {
      return NextResponse.json(
        { error: 'Forbidden: No department assigned to your officer account.' },
        { status: 403 }
      );
    }
    const userDept = await prisma.department.findUnique({
      where: { id: user.department_id },
      select: { code: true },
    });
    if (!userDept || userDept.code.toUpperCase() !== task.department_code.toUpperCase()) {
      return NextResponse.json(
        {
          error: `Forbidden: Officer of department '${userDept?.code || 'UNKNOWN'}' cannot modify tasks belonging to '${task.department_code}'.`,
        },
        { status: 403 }
      );
    }
    return null;
  }
  return NextResponse.json(
    { error: `Forbidden: Role '${user.role}' cannot modify department tasks.` },
    { status: 403 }
  );
}

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const sp = new URL(req.url).searchParams;
    const complaintId = sp.get('complaintId');
    const matrixMode = sp.get('matrix') === 'true';

    let where: any = {};
    if (complaintId) {
      const c = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
      });
      if (!c) return NextResponse.json({ tasks: [], canClose: true, incomplete: [] });
      where = { complaint_id: c.id };
    } else if (
      (auth.user.role === 'FIELD_OFFICER' || auth.user.role === 'DEPARTMENT_SUPERVISOR') &&
      auth.user.department_id &&
      !matrixMode
    ) {
      const dept = await prisma.department.findUnique({
        where: { id: auth.user.department_id },
        select: { code: true },
      });
      if (dept) where = { department_code: dept.code };
    }

    const tasks = await prisma.complaintTask.findMany({
      where,
      include: {
        complaint: {
          select: {
            id: true,
            complaint_id: true,
            status: true,
            category: true,
            priority: true,
            description: true,
            location: true,
            sla_deadline: true,
            escalation_level: true,
            human_intervention_required: true,
          },
        },
        handoffs: { orderBy: { created_at: 'asc' } },
      },
      orderBy: { created_at: 'asc' },
      take: matrixMode ? 250 : 60,
    });

    if (matrixMode) {
      const [recentHandoffs, escalations, slaAlerts] = await Promise.all([
        prisma.taskHandoff.findMany({
          include: {
            task: {
              select: {
                title: true,
                complaint: { select: { id: true, complaint_id: true } },
              },
            },
          },
          orderBy: { created_at: 'desc' },
          take: 40,
        }),
        prisma.complaintEscalationEvent.findMany({
          include: { complaint: { select: { id: true, complaint_id: true, priority: true } } },
          orderBy: { created_at: 'desc' },
          take: 30,
        }),
        prisma.slaRiskAlert.findMany({
          where: { status: 'OPEN' },
          include: { complaint: { select: { id: true, complaint_id: true, priority: true } } },
          orderBy: { created_at: 'desc' },
          take: 30,
        }),
      ]);

      // Build department-wise live counts strictly from Neon PostgreSQL rows
      const deptStats: Record<
        string,
        { code: string; ready: number; in_progress: number; blocked: number; warning: number; frozen: number; completed: number; total: number }
      > = {};
      for (const t of tasks) {
        const code = t.department_code.toUpperCase();
        if (!deptStats[code]) {
          deptStats[code] = { code, ready: 0, in_progress: 0, blocked: 0, warning: 0, frozen: 0, completed: 0, total: 0 };
        }
        deptStats[code].total++;
        if (t.status === 'READY') deptStats[code].ready++;
        else if (t.status === 'IN_PROGRESS') deptStats[code].in_progress++;
        else if (t.status === 'BLOCKED') deptStats[code].blocked++;
        else if (t.status === 'WARNING_ISSUED') deptStats[code].warning++;
        else if (t.status === 'LOOP_FROZEN') deptStats[code].frozen++;
        else if (t.status === 'COMPLETED') deptStats[code].completed++;
      }

      return NextResponse.json({
        tasks,
        departmentMatrix: Object.values(deptStats).sort((a, b) => a.code.localeCompare(b.code)),
        recentHandoffs,
        escalations,
        slaAlerts,
        templates: WORKFLOW_TEMPLATES.map((t) => ({
          code: t.code,
          title: t.title,
          priority: t.priority,
          stageCount: t.stages.length,
          sequence: t.stages.map((s) => s.department_code).join(' → '),
        })),
      });
    }

    const gate = complaintId && tasks[0] ? await canCloseComplaint(tasks[0].complaint_id) : null;
    return NextResponse.json({ tasks, closureGate: gate });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const body = await req.json();
    const {
      action,
      complaintId,
      templateCode,
      taskId,
      newStatus,
      toDeptCode,
      toDeptName,
      reason,
      progressMade,
    } = body;

    if (action === 'CREATE_BURST_PIPE_DEMO') {
      if (!['ADMIN', 'SENIOR_OFFICER', 'GRIEVANCE_DESK_OPERATOR', 'DEPARTMENT_SUPERVISOR'].includes(auth.user.role)) {
        return NextResponse.json({ error: 'Forbidden: Insufficient role to create workflow.' }, { status: 403 });
      }
      const result = await createBurstPipeDemoTasks(String(complaintId || ''));
      return NextResponse.json({ ok: true, ...result });
    }

    if (action === 'CREATE_SEQUENTIAL_WORKFLOW') {
      if (!['ADMIN', 'SENIOR_OFFICER', 'GRIEVANCE_DESK_OPERATOR', 'DEPARTMENT_SUPERVISOR'].includes(auth.user.role)) {
        return NextResponse.json({ error: 'Forbidden: Insufficient role to create workflow.' }, { status: 403 });
      }
      const result = await createSequentialWorkflow(String(complaintId || ''), String(templateCode || 'C-001'));
      return NextResponse.json({ ok: true, ...result });
    }

    if (action === 'ACCEPT_TASK') {
      const denied = await assertDepartmentAccess(auth.user, String(taskId));
      if (denied) return denied;
      const result = await acceptDepartmentTask({
        taskId: String(taskId),
        actorId: auth.user.id,
        actorName: auth.user.name,
        actorRole: auth.user.role,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (action === 'UPDATE_STATUS') {
      const denied = await assertDepartmentAccess(auth.user, String(taskId));
      if (denied) return denied;
      const result = await updateTaskStatus({
        taskId: String(taskId),
        newStatus,
        actorName: auth.user.name,
        progressNote: reason,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (action === 'HANDOFF') {
      const denied = await assertDepartmentAccess(auth.user, String(taskId));
      if (denied) return denied;
      const result = await handoffTaskWithLoopGuard({
        taskId: String(taskId),
        toDeptCode: String(toDeptCode || 'PWD'),
        toDeptName: String(toDeptName || 'Public Works Department'),
        reason,
        progressMade: Boolean(progressMade),
        actorName: auth.user.name,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (action === 'REJECT_HANDOFF') {
      const denied = await assertDepartmentAccess(auth.user, String(taskId));
      if (denied) return denied;
      const result = await rejectHandoffWithReturn({
        taskId: String(taskId),
        reason: String(reason || ''),
        actorId: auth.user.id,
        actorName: auth.user.name,
        actorRole: auth.user.role,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    const msg = String(err.message || '');
    const isBlocked =
      msg.startsWith('DEPENDENCY_BLOCKED') ||
      msg.startsWith('DUPLICATE_HANDOFF') ||
      msg.startsWith('TASK_FROZEN');
    return NextResponse.json({ error: msg, blocked: isBlocked }, { status: isBlocked ? 409 : 500 });
  }
}
