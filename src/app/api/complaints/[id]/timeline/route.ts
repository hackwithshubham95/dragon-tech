import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser, isStaffRole } from '@/lib/server-auth';
import { SecurityGuard } from '@/lib/security';

export const dynamic = 'force-dynamic';

type SequenceState = 'completed' | 'current' | 'locked' | 'pending' | 'frozen';

function sortTasksTopologically<T extends { id: string; depends_on_task_id: string | null; created_at: Date }>(
  tasks: T[]
): T[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const visited = new Set<string>();
  const out: T[] = [];

  const visit = (t: T, stack: Set<string>) => {
    if (visited.has(t.id) || stack.has(t.id)) return;
    stack.add(t.id);
    if (t.depends_on_task_id) {
      const parent = byId.get(t.depends_on_task_id);
      if (parent) visit(parent, stack);
    }
    stack.delete(t.id);
    visited.add(t.id);
    out.push(t);
  };

  for (const t of tasks) visit(t, new Set());
  return out;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const params = await Promise.resolve(context.params);
    const idOrToken = String(params?.id || '').trim();
    if (!idOrToken) {
      return NextResponse.json({ error: 'Complaint id or token is required.' }, { status: 400 });
    }

    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser) {
      return NextResponse.json(
        { error: 'Authentication required to inspect complaint timeline.' },
        { status: 401 }
      );
    }

    const complaint = await prisma.complaint.findFirst({
      where: {
        OR: [
          { id: idOrToken },
          { complaint_id: idOrToken.toUpperCase() },
          { complaint_id: idOrToken },
        ],
      },
      include: {
        department: { select: { id: true, code: true, name: true } },
        assigned_officer: {
          select: {
            id: true,
            user_id: true,
            designation: true,
            user: { select: { name: true } },
          },
        },
        evidence: { orderBy: { created_at: 'asc' } },
        tasks: {
          include: {
            handoffs: { orderBy: { created_at: 'asc' } },
          },
          orderBy: { created_at: 'asc' },
        },
        status_history: {
          orderBy: { created_at: 'asc' },
        },
      },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found.' }, { status: 404 });
    }

    const isOwner = complaint.citizen_id === sessionUser.id;
    const staffAuthorized = isStaffRole(sessionUser.role);
    if (!isOwner && !staffAuthorized) {
      return NextResponse.json(
        { error: 'Forbidden: Citizens can only inspect their own complaint timeline.' },
        { status: 403 }
      );
    }

    if (
      SecurityGuard.isSensitiveComplaintRecord(complaint) &&
      !isOwner &&
      !SecurityGuard.isAuthorizedSensitiveViewer(sessionUser, complaint)
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Sensitive complaint timeline is restricted.' },
        { status: 403 }
      );
    }

    const orderedTasks = sortTasksTopologically(complaint.tasks);
    const taskById = new Map(orderedTasks.map((t) => [t.id, t]));

    const serializedTasks = orderedTasks.map((t, index) => {
      const dep = t.depends_on_task_id ? taskById.get(t.depends_on_task_id) : null;
      const st = String(t.status || '').toUpperCase();
      let sequence_state: SequenceState = 'pending';
      if (st === 'COMPLETED') sequence_state = 'completed';
      else if (st === 'LOOP_FROZEN') sequence_state = 'frozen';
      else if (st === 'BLOCKED' || (dep && dep.status !== 'COMPLETED')) sequence_state = 'locked';
      else if (st === 'IN_PROGRESS' || st === 'READY' || st === 'WARNING_ISSUED') sequence_state = 'current';

      return {
        id: t.id,
        order: index + 1,
        title: t.title,
        department_code: t.department_code,
        department_name: t.department_name,
        owner_name: t.owner_name,
        status: t.status,
        sequence_state,
        depends_on_task_id: t.depends_on_task_id,
        depends_on_dept: dep?.department_code || null,
        depends_on_dept_name: dep?.department_name || null,
        depends_on_status: dep?.status || null,
        required: t.required,
        transfer_count: t.transfer_count,
        updated_at: t.updated_at.toISOString(),
        handoffs: t.handoffs.map((h) => ({
          id: h.id,
          from_dept: h.from_dept,
          to_dept: h.to_dept,
          progress_made: h.progress_made,
          reason: h.reason,
          created_at: h.created_at.toISOString(),
        })),
      };
    });

    const totalHandoffs = serializedTasks.reduce((acc, t) => acc + t.handoffs.length, 0);
    const hasHandoff =
      totalHandoffs > 0 ||
      serializedTasks.some((t) => t.transfer_count > 0) ||
      serializedTasks.length > 1;

    const before_photos = complaint.evidence
      .filter((e) => ['BEFORE', 'INTAKE'].includes(String(e.role || '').toUpperCase()) || !e.role)
      .map((e) => ({
        id: e.id,
        file_url: e.file_url,
        caption: e.caption || 'Before / Citizen submitted',
        role: e.role || 'BEFORE',
        verification_status: e.verification_status || null,
        created_at: e.created_at.toISOString(),
      }));

    const after_photos = complaint.evidence
      .filter((e) => String(e.role || '').toUpperCase() === 'AFTER')
      .map((e) => ({
        id: e.id,
        file_url: e.file_url,
        caption: e.caption || 'After / Officer resolution',
        role: 'AFTER',
        verification_status: e.verification_status || null,
        created_at: e.created_at.toISOString(),
      }));

    return NextResponse.json({
      complaintId: complaint.id,
      token: complaint.complaint_id,
      status: complaint.status,
      department: complaint.department,
      assigned_officer: complaint.assigned_officer
        ? {
            name: complaint.assigned_officer.user?.name || 'Officer',
            designation: complaint.assigned_officer.designation,
          }
        : null,
      latitude: complaint.latitude,
      longitude: complaint.longitude,
      has_handoff: hasHandoff,
      handoff_count: totalHandoffs,
      tasks: serializedTasks,
      evidence: {
        before_photos,
        after_photos,
        total: complaint.evidence.length,
      },
      status_history: complaint.status_history.map((h) => ({
        id: h.id,
        from_status: h.from_status,
        to_status: h.to_status,
        remarks: h.remarks,
        created_at: h.created_at.toISOString(),
      })),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to load timeline.' }, { status: 500 });
  }
}
