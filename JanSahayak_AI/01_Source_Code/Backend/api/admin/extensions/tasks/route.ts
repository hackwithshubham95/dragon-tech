import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePermission, requireStaff } from '@/lib/server-auth';
import {
  canCloseComplaint,
  createBurstPipeDemoTasks,
  handoffTaskWithLoopGuard,
  updateTaskStatus,
} from '@/lib/services/task-dependency-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const complaintId = new URL(req.url).searchParams.get('complaintId');
    let where: any = {};
    if (complaintId) {
      const c = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
      });
      if (!c) return NextResponse.json({ tasks: [], canClose: true, incomplete: [] });
      where = { complaint_id: c.id };
    }

    const tasks = await prisma.complaintTask.findMany({
      where,
      include: {
        complaint: { select: { id: true, complaint_id: true, status: true, category: true } },
        handoffs: { orderBy: { created_at: 'asc' } },
      },
      orderBy: { created_at: 'asc' },
      take: 60,
    });

    const gate = complaintId && tasks[0] ? await canCloseComplaint(tasks[0].complaint_id) : null;
    return NextResponse.json({ tasks, closureGate: gate });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requirePermission(req, 'COMPLAINT_ASSIGN');
  if ('response' in auth) return auth.response;

  try {
    const body = await req.json();
    const { action, complaintId, taskId, newStatus, toDeptCode, toDeptName, reason, progressMade } = body;

    if (action === 'CREATE_BURST_PIPE_DEMO') {
      const result = await createBurstPipeDemoTasks(String(complaintId || ''));
      return NextResponse.json({ ok: true, ...result });
    }

    if (action === 'UPDATE_STATUS') {
      const result = await updateTaskStatus({
        taskId: String(taskId),
        newStatus,
        actorName: auth.user.name,
        progressNote: reason,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (action === 'HANDOFF') {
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

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    const isBlocked = String(err.message || '').startsWith('DEPENDENCY_BLOCKED');
    return NextResponse.json({ error: err.message, blocked: isBlocked }, { status: isBlocked ? 409 : 500 });
  }
}
