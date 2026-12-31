'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  Undo2,
  UserCheck,
} from 'lucide-react';
import { Button, Card, cx } from '@/components/ui';
import { useRealtimeEvents } from '@/lib/use-realtime';

interface TaskHandoffItem {
  id: string;
  from_dept: string;
  to_dept: string;
  actor_name: string;
  reason?: string | null;
  progress_made: boolean;
  triggered_loop: boolean;
  created_at: string;
}

interface LinkedTaskItem {
  id: string;
  title: string;
  department_code: string;
  department_name: string;
  owner_name: string;
  owner_role: string;
  status: string;
  depends_on_task_id?: string | null;
  required: boolean;
  transfer_count: number;
  handoffs?: TaskHandoffItem[];
}

interface ClosureGateInfo {
  canClose: boolean;
  totalRequired: number;
  incomplete: Array<{ id: string; title: string; status: string; department_code: string }>;
}

const DEPT_OPTIONS: Array<{ code: string; name: string }> = [
  { code: 'WTR', name: 'Water Supply Department' },
  { code: 'ELE', name: 'Electricity Distribution Department' },
  { code: 'PWD', name: 'Public Works Department' },
  { code: 'SAN', name: 'Sanitation & Drainage Department' },
  { code: 'SWM', name: 'Solid Waste Management' },
];

export default function TaskDependenciesCard({
  complaintId,
  readOnly = false,
  onChanged,
}: {
  complaintId: string;
  readOnly?: boolean;
  onChanged?: () => void;
}) {
  const [tasks, setTasks] = useState<LinkedTaskItem[]>([]);
  const [closureGate, setClosureGate] = useState<ClosureGateInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [handoffTarget, setHandoffTarget] = useState<Record<string, string>>({});

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/admin/extensions/tasks?complaintId=${encodeURIComponent(complaintId)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = await res.json();
      setTasks(Array.isArray(data.tasks) ? data.tasks : []);
      setClosureGate(data.closureGate || null);
    } catch {
      // Keep quiet on transient network errors
    } finally {
      setLoading(false);
    }
  }, [complaintId]);

  useEffect(() => {
    if (complaintId) loadTasks();
  }, [complaintId, loadTasks]);

  // Real-time SSE auto-refresh when any task/handoff/escalation updates for this complaint
  useRealtimeEvents(
    (ev) => {
      if (!ev.complaintId || ev.complaintId === complaintId) {
        void loadTasks();
      }
    },
    { enabled: Boolean(complaintId) }
  );

  const acceptTask = (taskId: string) =>
    runAction(async () => {
      const res = await fetch('/api/admin/extensions/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ACCEPT_TASK', taskId }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Could not accept task');
      setBanner({ kind: 'ok', text: d.message || 'Task accepted.' });
    });

  const rejectHandoff = (taskId: string) => {
    const reason = window.prompt('Enter mandatory reason for rejecting/returning this handoff:');
    if (!reason || reason.trim().length < 4) return;
    void runAction(async () => {
      const res = await fetch('/api/admin/extensions/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REJECT_HANDOFF', taskId, reason: reason.trim() }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Could not reject handoff');
      setBanner({ kind: 'warn', text: d.message || 'Handoff rejected and returned.' });
    });
  };

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setBanner(null);
    try {
      await fn();
      await loadTasks();
      onChanged?.();
    } catch (e: any) {
      setBanner({ kind: 'err', text: e?.message || 'Task action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const createDemoWorkflow = () =>
    runAction(async () => {
      const res = await fetch('/api/admin/extensions/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CREATE_BURST_PIPE_DEMO', complaintId }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed to create linked tasks');
      setBanner({
        kind: 'ok',
        text: d.alreadyExists
          ? 'Linked department tasks already exist for this complaint.'
          : 'Created 3 linked tasks: Water Supply (READY), Electricity (READY parallel), PWD Road Repair (BLOCKED until Water completes).',
      });
    });

  const updateStatus = (taskId: string, newStatus: 'IN_PROGRESS' | 'COMPLETED') =>
    runAction(async () => {
      const res = await fetch('/api/admin/extensions/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'UPDATE_STATUS', taskId, newStatus }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Could not update task status');
      setBanner({
        kind: 'ok',
        text:
          newStatus === 'COMPLETED'
            ? `Task marked COMPLETED${
                d.unlockedTasks?.length ? ` — Unlocked: ${d.unlockedTasks.join(', ')}` : ''
              }.`
            : 'Task moved to IN_PROGRESS.',
      });
    });

  const handoffTask = (task: LinkedTaskItem, progressMade: boolean) =>
    runAction(async () => {
      const fallbackCode = task.department_code === 'PWD' ? 'WTR' : 'PWD';
      const targetCode = handoffTarget[task.id] || fallbackCode;
      const targetDept = DEPT_OPTIONS.find((x) => x.code === targetCode) || {
        code: targetCode,
        name: targetCode === 'WTR' ? 'Water Supply Department' : 'Public Works Department',
      };
      const res = await fetch('/api/admin/extensions/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'HANDOFF',
          taskId: task.id,
          toDeptCode: targetDept.code,
          toDeptName: targetDept.name,
          progressMade,
          reason: progressMade ? 'Handed off after progress update' : 'Returned unchanged without progress',
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Hand-off failed');
      const emailNote =
        d.emailStatus && d.emailStatus !== 'SKIPPED' ? ` (Email: ${d.emailStatus})` : '';
      setBanner({
        kind: d.escalatedToSenior ? 'err' : d.warningIssued ? 'warn' : 'ok',
        text: `${d.message}${emailNote}`,
      });
    });

  const taskById = new Map(tasks.map((t) => [t.id, t]));

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-brand" />
            Department Dependencies &amp; Hand-off Loop Detector
          </h2>
          <p className="text-[12px] text-muted mt-0.5">
            Enforces task order (blocked tasks auto-unlock when prerequisite finishes) &amp; 2-strike loop guard:
            Strike 1 sends Warning Letter #1 · Strike 2 freezes transfers &amp; escalates to Senior Officer.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" loading={loading} onClick={loadTasks}>
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </Button>
          {!readOnly && tasks.length === 0 && (
            <Button size="sm" loading={busy} onClick={createDemoWorkflow}>
              Create 3-Task Burst-Pipe Workflow
            </Button>
          )}
        </div>
      </div>

      {banner && (
        <div
          role="alert"
          className={cx(
            'rounded-xl border px-3.5 py-2.5 text-[12px] font-medium flex items-start gap-2',
            banner.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : banner.kind === 'warn'
                ? 'bg-orange-50 border-orange-300 text-orange-950'
                : 'bg-rose-50 border-rose-300 text-rose-900'
          )}
        >
          {banner.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : banner.kind === 'warn' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {closureGate && tasks.length > 0 && (
        <div
          className={cx(
            'rounded-xl border px-3.5 py-2 text-[12px] font-semibold flex items-center gap-2',
            closureGate.canClose
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          )}
        >
          {closureGate.canClose ? (
            <>
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Parent Closure Gate: All {closureGate.totalRequired} required task(s) COMPLETED — complaint may close.
            </>
          ) : (
            <>
              <Lock className="w-4 h-4 shrink-0" />
              Parent Closure Gate: BLOCKED — {closureGate.incomplete.length} of {closureGate.totalRequired} required task(s) still open.
            </>
          )}
        </div>
      )}

      {tasks.length === 0 ? (
        <p className="text-[12.5px] text-muted bg-paper border border-dashed border-line rounded-xl p-4">
          No multi-department tasks linked yet. Click <strong>Create 3-Task Burst-Pipe Workflow</strong> to test parallel tasks, dependency blocking (PWD waits for Water), and 2-strike loop escalation.
        </p>
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => {
            const strikes = (task.handoffs || []).filter((h) => h.triggered_loop).length;
            const prereq = task.depends_on_task_id ? taskById.get(task.depends_on_task_id) : null;
            const isFrozen = task.status === 'LOOP_FROZEN';
            const isWarned = task.status === 'WARNING_ISSUED';
            const isBlocked = task.status === 'BLOCKED';
            const isDone = task.status === 'COMPLETED';
            const selectedDest =
              handoffTarget[task.id] || (task.department_code === 'PWD' ? 'WTR' : 'PWD');

            const statusCls = isDone
              ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
              : isBlocked
                ? 'bg-amber-100 text-amber-950 border-amber-300'
                : isWarned
                  ? 'bg-orange-100 text-orange-950 border-orange-300'
                  : isFrozen
                    ? 'bg-rose-100 text-rose-900 border-rose-300'
                    : 'bg-blue-100 text-blue-900 border-blue-300';

            return (
              <div
                key={task.id}
                className={cx(
                  'rounded-xl border p-3.5 text-xs space-y-2.5',
                  isFrozen
                    ? 'border-rose-300 bg-rose-50/60'
                    : isWarned
                      ? 'border-orange-300 bg-orange-50/50'
                      : isBlocked
                        ? 'border-amber-200 bg-amber-50/40'
                        : 'border-line bg-paper'
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={cx('px-2 py-0.5 rounded-full border font-bold text-[10px]', statusCls)}>
                        {task.status}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-200/80 text-slate-800 font-mono font-bold text-[10px]">
                        {task.department_code}
                      </span>
                      {strikes > 0 && (
                        <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-bold text-[10px]">
                          Strike {strikes}/2
                        </span>
                      )}
                      {prereq && (
                        <span className="text-[10.5px] text-amber-900 font-medium inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" /> Waits for {prereq.department_code} ({prereq.status})
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] font-bold text-ink">{task.title}</p>
                  </div>

                  <div className="text-right text-[11px] text-muted">
                    <div>
                      Owner: <strong className="text-ink">{task.owner_name}</strong>
                    </div>
                    <div>Transfers: {task.transfer_count}</div>
                  </div>
                </div>

                {isWarned && (
                  <div className="rounded-lg border border-orange-300 bg-orange-100/80 px-3 py-1.5 text-[11px] text-orange-950">
                    <strong>Warning Letter #1 Issued:</strong> Unchanged bounce detected. One more repeat mistake will freeze transfers and escalate the mistake dossier to the Senior Officer (Addl. Commissioner).
                  </div>
                )}

                {isFrozen && (
                  <div className="rounded-lg border border-rose-300 bg-rose-100/80 px-3 py-1.5 text-[11px] text-rose-950">
                    <strong>LOOP_FROZEN — Escalated to Senior Officer:</strong> Transfers locked after repeat mistake. Complaint flagged for human intervention (Level 2).
                  </div>
                )}

                {!readOnly && !isDone && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!isBlocked && task.status === 'READY' && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || isFrozen}
                        onClick={() => acceptTask(task.id)}
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Accept
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || isFrozen}
                      onClick={() => updateStatus(task.id, 'IN_PROGRESS')}
                    >
                      <Play className="w-3 h-3" /> Start
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy || isFrozen}
                      onClick={() => updateStatus(task.id, 'COMPLETED')}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Complete
                    </Button>
                    {!isBlocked && !isFrozen && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => rejectHandoff(task.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        <Undo2 className="w-3 h-3" /> Reject Handoff
                      </button>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                      <select
                        value={selectedDest}
                        disabled={isFrozen}
                        onChange={(e) =>
                          setHandoffTarget((prev) => ({ ...prev, [task.id]: e.target.value }))
                        }
                        className="px-2 py-1 rounded-lg border border-line bg-white text-[11px] font-semibold"
                      >
                        {DEPT_OPTIONS.filter((d) => d.code !== task.department_code).map((d) => (
                          <option key={d.code} value={d.code}>
                            {d.code} — {d.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy || isFrozen}
                        onClick={() => handoffTask(task, false)}
                        className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-bold cursor-pointer disabled:opacity-40"
                      >
                        {isWarned
                          ? 'Repeat Unchanged Hand-off (Escalate)'
                          : 'Hand-off Unchanged'}
                      </button>
                      <button
                        type="button"
                        disabled={busy || isFrozen}
                        onClick={() => handoffTask(task, true)}
                        className="px-2.5 py-1.5 rounded-lg border border-line bg-white hover:bg-slate-100 text-ink text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                      >
                        Hand-off w/ Progress
                      </button>
                    </div>
                  </div>
                )}

                {task.handoffs && task.handoffs.length > 0 && (
                  <div className="pt-2 border-t border-line flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted">
                    <strong className="text-ink">History:</strong>
                    {task.handoffs.map((h, i) => (
                      <span key={h.id} className="inline-flex items-center gap-1">
                        <span
                          className={cx(
                            'px-1.5 py-0.5 rounded border font-medium',
                            h.triggered_loop
                              ? String(h.reason || '').includes('WARNING #1')
                                ? 'bg-orange-100 text-orange-900 border-orange-300'
                                : 'bg-rose-100 text-rose-900 border-rose-300'
                              : h.progress_made
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-white text-slate-700 border-slate-200'
                          )}
                        >
                          {h.from_dept}→{h.to_dept}
                          {h.triggered_loop
                            ? String(h.reason || '').includes('WARNING #1')
                              ? ' [WARNING #1]'
                              : ' [SENIOR ESCALATION]'
                            : h.progress_made
                              ? ' [progress]'
                              : ''}
                        </span>
                        {i < task.handoffs!.length - 1 && <ArrowRight className="w-3 h-3 text-slate-400" />}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
