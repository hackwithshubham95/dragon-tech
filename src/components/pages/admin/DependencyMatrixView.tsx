'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  GitBranch,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Timer,
  Undo2,
  UserCheck,
} from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from './shared';
import { useAuth } from '@/context/AuthContext';
import { useRealtimeEvents } from '@/lib/use-realtime';
import { GButton, Panel, PanelHead, PageTitle, cx } from '@/components/gov-ui';

interface HandoffRow {
  id: string;
  task_id: string;
  from_dept: string;
  to_dept: string;
  actor_name?: string | null;
  reason?: string | null;
  progress_made: boolean;
  triggered_loop: boolean;
  created_at: string;
  task?: {
    title: string;
    complaint?: { id: string; complaint_id: string };
  };
}

interface TaskRow {
  id: string;
  complaint_id: string;
  title: string;
  department_code: string;
  department_name: string;
  owner_name: string;
  owner_role: string;
  deadline_at?: string | null;
  status: string;
  depends_on_task_id?: string | null;
  required: boolean;
  transfer_count: number;
  handoffs: HandoffRow[];
  complaint: {
    id: string;
    complaint_id: string;
    status: string;
    category: string;
    priority: string;
    description: string;
    location: string;
    sla_deadline: string;
    escalation_level: number;
    human_intervention_required: boolean;
  };
}

interface DeptMatrixRow {
  code: string;
  ready: number;
  in_progress: number;
  blocked: number;
  warning: number;
  frozen: number;
  completed: number;
  total: number;
}

interface EscalationRow {
  id: string;
  trigger_type: string;
  from_level: number;
  to_level: number;
  new_owner_name: string;
  reason: string;
  created_at: string;
  complaint?: { id: string; complaint_id: string; priority: string };
}

interface SlaAlertRow {
  id: string;
  risk_level: string;
  risk_score: number;
  reason: string;
  recommended_action?: string;
  created_at: string;
  complaint?: { id: string; complaint_id: string; priority: string };
}

type MatrixTab = 'pipelines' | 'handoffs' | 'escalations';

export default function DependencyMatrixView() {
  const { user, designation } = useAuth();
  const [tab, setTab] = useState<MatrixTab>('pipelines');
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [deptMatrix, setDeptMatrix] = useState<DeptMatrixRow[]>([]);
  const [handoffs, setHandoffs] = useState<HandoffRow[]>([]);
  const [escalations, setEscalations] = useState<EscalationRow[]>([]);
  const [slaAlerts, setSlaAlerts] = useState<SlaAlertRow[]>([]);
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | 'CRITICAL' | 'MEDIUM' | 'LOW'>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [slaBusy, setSlaBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [rejectModalTask, setRejectModalTask] = useState<TaskRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const readOnly = designation === 'auditor';

  const loadMatrix = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/admin/extensions/tasks?matrix=true', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load workflow matrix.');
      setTasks(Array.isArray(data.tasks) ? data.tasks : []);
      setDeptMatrix(Array.isArray(data.departmentMatrix) ? data.departmentMatrix : []);
      setHandoffs(Array.isArray(data.recentHandoffs) ? data.recentHandoffs : []);
      setEscalations(Array.isArray(data.escalations) ? data.escalations : []);
      setSlaAlerts(Array.isArray(data.slaAlerts) ? data.slaAlerts : []);
    } catch (e: any) {
      if (!silent) setBanner({ kind: 'err', text: e?.message || 'Could not load dependency matrix.' });
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatrix(false);
  }, [loadMatrix]);

  // Live 1-second clock ONLY for displaying accurate SLA countdown against real DB deadlines
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Real-time SSE sync — refreshes DB state automatically across all connected dashboards
  const { connected } = useRealtimeEvents(
    (ev) => {
      setBanner({
        kind: ev.type === 'LOOP_FROZEN' || ev.type === 'SLA_BREACHED' ? 'err' : ev.type === 'TASK_WARNING' || ev.type === 'TASK_REJECTED' ? 'warn' : 'ok',
        text: `[LIVE] ${ev.summary}`,
      });
      void loadMatrix(true);
    },
    { enabled: Boolean(user) }
  );

  const runTaskAction = async (taskId: string, body: Record<string, any>) => {
    setBusyId(taskId);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/extensions/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, taskId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action denied or failed.');
      setBanner({
        kind: data.escalatedToSenior ? 'err' : data.warningIssued ? 'warn' : 'ok',
        text: data.message || 'Workflow updated and persisted to Neon PostgreSQL.',
      });
      await loadMatrix(true);
    } catch (e: any) {
      setBanner({ kind: 'err', text: e?.message || 'Task action failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const runSlaCheck = async () => {
    setSlaBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/sla-risks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RUN_MONITORING' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'SLA monitoring check failed.');
      setBanner({
        kind: 'ok',
        text: `SLA monitoring cycle completed (${data.alerts_created ?? data.created_alerts_count ?? 0} alert(s) updated, trace: ${data.trace_id || 'OK'}).`,
      });
      await loadMatrix(true);
    } catch (e: any) {
      setBanner({ kind: 'err', text: e?.message || 'SLA check failed.' });
    } finally {
      setSlaBusy(false);
    }
  };

  // Group real tasks by parent complaint, sorted CRITICAL -> MEDIUM -> LOW
  const groupedWorkflows = useMemo(() => {
    const map = new Map<string, { complaint: TaskRow['complaint']; tasks: TaskRow[] }>();
    for (const t of tasks) {
      if (!t.complaint) continue;
      if (!map.has(t.complaint.id)) {
        map.set(t.complaint.id, { complaint: t.complaint, tasks: [] });
      }
      map.get(t.complaint.id)!.tasks.push(t);
    }
    const prioRank: Record<string, number> = { CRITICAL: 0, EMERGENCY: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    return Array.from(map.values())
      .filter(({ complaint, tasks: ts }) => {
        if (priorityFilter !== 'ALL' && complaint.priority.toUpperCase() !== priorityFilter) return false;
        if (deptFilter !== 'ALL' && !ts.some((x) => x.department_code === deptFilter)) return false;
        return true;
      })
      .sort((a, b) => {
        const pa = prioRank[a.complaint.priority.toUpperCase()] ?? 2;
        const pb = prioRank[b.complaint.priority.toUpperCase()] ?? 2;
        if (pa !== pb) return pa - pb;
        return a.complaint.complaint_id.localeCompare(b.complaint.complaint_id);
      });
  }, [tasks, priorityFilter, deptFilter]);

  const formatSlaLeft = (iso?: string | null) => {
    if (!iso) return '—';
    const diffSec = Math.floor((new Date(iso).getTime() - nowMs) / 1000);
    const over = diffSec <= 0;
    const abs = Math.abs(diffSec);
    const h = Math.floor(abs / 3600);
    const m = Math.floor((abs % 3600) / 60);
    return over ? `${h}h ${m}m OVERDUE` : `${h}h ${m}m left`;
  };

  return (
    <AdminShell>
      <AccessGate module="workflows">
        <div className="space-y-5">
          <PageTitle
            title="Department Dependency Matrix & Handoff Monitor"
            sub="Live PostgreSQL-backed sequential workflows, strict RBAC officer handoffs, 2-strike loop guard, and SLA escalation center."
            icon={<GitBranch className="w-5 h-5" />}
            right={
              <>
                <span
                  className={cx(
                    'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10.5px] font-bold uppercase tracking-wide',
                    connected
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : 'bg-amber-50 border-amber-300 text-amber-800'
                  )}
                >
                  <span
                    className={cx(
                      'w-2 h-2 rounded-full',
                      connected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                    )}
                  />
                  {connected ? 'SSE Live' : 'Reconnecting'}
                </span>
                {!readOnly && (
                  <GButton variant="outline" loading={slaBusy} onClick={runSlaCheck}>
                    <Timer className="w-3.5 h-3.5" /> Run SLA Check
                  </GButton>
                )}
                <GButton variant="outline" loading={loading} onClick={() => loadMatrix(false)}>
                  <RefreshCw className="w-3.5 h-3.5" /> Refresh DB
                </GButton>
              </>
            }
          />

          {banner && (
            <div
              role="alert"
              className={cx(
                'rounded-xl border px-4 py-2.5 text-xs font-semibold flex items-start gap-2',
                banner.kind === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : banner.kind === 'warn'
                    ? 'bg-orange-50 border-orange-300 text-orange-950'
                    : 'bg-rose-50 border-rose-300 text-rose-900'
              )}
            >
              {banner.kind === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{banner.text}</span>
            </div>
          )}

          {/* Department Dependency Matrix (Live DB counts) */}
          <Panel>
            <PanelHead
              title="Department Dependency Matrix"
              sub="Real-time stage load aggregated directly from Neon PostgreSQL complaint_tasks."
              icon={<Activity className="w-4 h-4" />}
            />
            <div className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {deptMatrix.map((d) => {
                const active = deptFilter === d.code;
                return (
                  <button
                    key={d.code}
                    type="button"
                    onClick={() => setDeptFilter(active ? 'ALL' : d.code)}
                    className={cx(
                      'text-left rounded-xl border p-3 transition cursor-pointer',
                      active
                        ? 'border-orange-500 bg-orange-50 ring-1 ring-orange-400'
                        : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-sm font-bold text-slate-900">{d.code}</span>
                      <span className="text-[11px] font-bold text-slate-500">{d.total} stages</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1 mt-2 text-[10.5px]">
                      <span className="text-blue-700 font-semibold">Ready: {d.ready}</span>
                      <span className="text-indigo-700 font-semibold">Active: {d.in_progress}</span>
                      <span className="text-amber-700 font-semibold">Blocked: {d.blocked}</span>
                      <span className="text-emerald-700 font-semibold">Done: {d.completed}</span>
                      {(d.warning > 0 || d.frozen > 0) && (
                        <>
                          <span className="text-orange-700 font-bold">Warn: {d.warning}</span>
                          <span className="text-rose-700 font-bold">Frozen: {d.frozen}</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </Panel>

          {/* View Tabs + Priority Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
              {([
                ['pipelines', `Sequential Pipelines (${groupedWorkflows.length})`],
                ['handoffs', `Handoff Monitor (${handoffs.length})`],
                ['escalations', `Escalation Center (${escalations.length + slaAlerts.length})`],
              ] as Array<[MatrixTab, string]>).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={cx(
                    'px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer',
                    tab === id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-white'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'pipelines' && (
              <div className="flex flex-wrap gap-1">
                {(['ALL', 'CRITICAL', 'MEDIUM', 'LOW'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriorityFilter(p)}
                    className={cx(
                      'px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer',
                      priorityFilter === p
                        ? 'bg-orange-600 text-white border-orange-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    {p}
                  </button>
                ))}
                {deptFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setDeptFilter('ALL')}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-slate-300 bg-white text-slate-700 cursor-pointer"
                  >
                    Clear {deptFilter} ×
                  </button>
                )}
              </div>
            )}
          </div>

          {/* TAB 1: SEQUENTIAL MULTI-DEPARTMENT PIPELINES */}
          {tab === 'pipelines' && (
            <div className="space-y-4">
              {groupedWorkflows.length === 0 ? (
                <Panel>
                  <p className="p-6 text-xs text-slate-500">
                    No multi-department workflows match these filters.
                  </p>
                </Panel>
              ) : (
                groupedWorkflows.map(({ complaint, tasks: wfTasks }) => {
                  const completedCount = wfTasks.filter((x) => x.status === 'COMPLETED').length;
                  const prioCls =
                    complaint.priority === 'CRITICAL'
                      ? 'bg-red-600 text-white'
                      : complaint.priority === 'LOW'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-500 text-white';

                  return (
                    <Panel key={complaint.id} className="overflow-hidden">
                      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-slate-900">
                              {complaint.complaint_id}
                            </span>
                            <span className={cx('px-2 py-0.5 rounded-full text-[10px] font-bold uppercase', prioCls)}>
                              {complaint.priority}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold text-slate-700">
                              {completedCount}/{wfTasks.length} Done
                            </span>
                            {complaint.escalation_level > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-100 border border-rose-300 text-rose-800 text-[10px] font-bold">
                                Escalation L{complaint.escalation_level}
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {complaint.description}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {complaint.category} · {complaint.location}
                          </p>
                        </div>

                        <Link
                          href={`/admin/case/${complaint.id}`}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 shrink-0"
                        >
                          Open Case File →
                        </Link>
                      </div>

                      {/* Interactive Stage Chain */}
                      <div className="p-4 flex gap-3 overflow-x-auto">
                        {wfTasks.map((task, idx) => {
                          const isBusy = busyId === task.id;
                          const isDone = task.status === 'COMPLETED';
                          const isBlocked = task.status === 'BLOCKED';
                          const isFrozen = task.status === 'LOOP_FROZEN';
                          const isWarned = task.status === 'WARNING_ISSUED';
                          const overdue = !isDone && task.deadline_at && new Date(task.deadline_at).getTime() <= nowMs;

                          const cardCls = isDone
                            ? 'border-emerald-300 bg-emerald-50/70'
                            : isFrozen
                              ? 'border-rose-400 bg-rose-50'
                              : isWarned
                                ? 'border-orange-300 bg-orange-50'
                                : overdue
                                  ? 'border-rose-300 bg-rose-50/50'
                                  : isBlocked
                                    ? 'border-slate-200 bg-slate-50/80 opacity-85'
                                    : 'border-blue-300 bg-blue-50/50';

                          return (
                            <React.Fragment key={task.id}>
                              <div className={cx('w-64 shrink-0 rounded-xl border p-3 flex flex-col justify-between gap-2.5', cardCls)}>
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900 text-white">
                                      {task.department_code}
                                    </span>
                                    <span className="text-[10px] font-bold uppercase text-slate-700">
                                      {task.status}
                                    </span>
                                  </div>
                                  <p className="text-xs font-bold text-slate-900 leading-snug">
                                    {task.title}
                                  </p>
                                  <p className="text-[10.5px] text-slate-600">
                                    Owner: <strong>{task.owner_name}</strong>
                                  </p>
                                  <p className={cx('text-[10px] font-mono flex items-center gap-1', overdue ? 'text-rose-700 font-bold' : 'text-slate-500')}>
                                    <Clock className="w-3 h-3" /> {isDone ? 'Completed' : formatSlaLeft(task.deadline_at)}
                                  </p>
                                </div>

                                {!readOnly && !isDone && !isFrozen && (
                                  <div className="flex flex-wrap gap-1 pt-2 border-t border-slate-200/80">
                                    {!isBlocked && task.status === 'READY' && (
                                      <button
                                        disabled={isBusy}
                                        onClick={() => runTaskAction(task.id, { action: 'ACCEPT_TASK' })}
                                        className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                                      >
                                        <UserCheck className="w-3 h-3" /> Accept
                                      </button>
                                    )}
                                    <button
                                      disabled={isBusy}
                                      onClick={() => runTaskAction(task.id, { action: 'UPDATE_STATUS', newStatus: 'COMPLETED' })}
                                      className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                                    >
                                      {isBlocked ? <Lock className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                                      Complete
                                    </button>
                                    {!isBlocked && (
                                      <button
                                        disabled={isBusy}
                                        onClick={() => {
                                          setRejectModalTask(task);
                                          setRejectReason('');
                                        }}
                                        className="px-2 py-1 rounded border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                                      >
                                        <Undo2 className="w-3 h-3" /> Reject
                                      </button>
                                    )}
                                    {!isBlocked && (
                                      <button
                                        disabled={isBusy}
                                        onClick={() => {
                                          const dest = task.department_code === 'PWD' ? 'WTR' : 'PWD';
                                          void runTaskAction(task.id, {
                                            action: 'HANDOFF',
                                            toDeptCode: dest,
                                            toDeptName: dest === 'WTR' ? 'Water Supply Department' : 'Public Works Department',
                                            progressMade: false,
                                            reason: 'Returned unchanged',
                                          });
                                        }}
                                        className="px-2 py-1 rounded border border-amber-300 bg-amber-100 hover:bg-amber-200 text-amber-950 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                                      >
                                        <RotateCcw className="w-3 h-3" /> Pass
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                              {idx < wfTasks.length - 1 && (
                                <div className="flex items-center shrink-0">
                                  <ArrowRight className="w-4 h-4 text-slate-400" />
                                </div>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </Panel>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 2: SEQUENTIAL HANDOFF MONITOR */}
          {tab === 'handoffs' && (
            <Panel>
              <PanelHead
                title="Live Sequential Handoff Log"
                sub="Every persisted task transfer, warning letter, rejection, and senior escalation from task_handoffs."
                icon={<ArrowRight className="w-4 h-4" />}
              />
              <div className="divide-y divide-slate-100">
                {handoffs.length === 0 ? (
                  <p className="p-6 text-xs text-slate-500">No handoffs recorded yet.</p>
                ) : (
                  handoffs.map((h) => (
                    <div key={h.id} className="p-3.5 text-xs flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900">
                            {h.task?.complaint?.complaint_id || '—'}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[10.5px] font-bold">
                            {h.from_dept} → {h.to_dept}
                          </span>
                          {h.triggered_loop && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                              {String(h.reason || '').includes('WARNING #1') ? 'WARNING #1' : 'ESCALATED'}
                            </span>
                          )}
                          {String(h.reason || '').startsWith('[REJECTED]') && (
                            <span className="px-2 py-0.5 rounded-full bg-orange-100 border border-orange-300 text-orange-900 text-[10px] font-bold">
                              REJECTED
                            </span>
                          )}
                        </div>
                        <p className="text-slate-700">
                          <strong>{h.task?.title || 'Task'}</strong> — {h.reason || 'Transferred'}
                        </p>
                      </div>
                      <div className="text-right text-[10.5px] text-slate-500">
                        <div>By: <strong>{h.actor_name || 'Officer'}</strong></div>
                        <div>{new Date(h.created_at).toLocaleString('en-IN')}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Panel>
          )}

          {/* TAB 3: ESCALATION & SLA CENTER */}
          {tab === 'escalations' && (
            <div className="grid lg:grid-cols-2 gap-4">
              <Panel>
                <PanelHead
                  title="Recorded Escalations"
                  sub="Persisted in complaint_escalation_events."
                  icon={<ShieldAlert className="w-4 h-4" />}
                />
                <div className="divide-y divide-slate-100">
                  {escalations.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500">No escalation events recorded.</p>
                  ) : (
                    escalations.map((e) => (
                      <div key={e.id} className="p-3 text-xs space-y-0.5">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-slate-900">
                            {e.complaint?.complaint_id || '—'} · L{e.from_level}→L{e.to_level}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                            {e.trigger_type}
                          </span>
                        </div>
                        <p className="text-slate-700">{e.reason}</p>
                        <p className="text-[10.5px] text-slate-500">
                          Owner: {e.new_owner_name} · {new Date(e.created_at).toLocaleString('en-IN')}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </Panel>

              <Panel>
                <PanelHead
                  title="Open SLA Risk Alerts"
                  sub="Generated by Agent 05 background SLA monitoring."
                  icon={<Timer className="w-4 h-4" />}
                />
                <div className="divide-y divide-slate-100">
                  {slaAlerts.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500">No open SLA alerts. Click “Run SLA Check” to scan live deadlines.</p>
                  ) : (
                    slaAlerts.map((a) => (
                      <div key={a.id} className="p-3 text-xs space-y-0.5">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-slate-900">
                            {a.complaint?.complaint_id || '—'}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                            {a.risk_level} ({Math.round(a.risk_score)}/100)
                          </span>
                        </div>
                        <p className="text-slate-700">{a.reason}</p>
                      </div>
                    ))
                  )}
                </div>
              </Panel>
            </div>
          )}

          {/* Reject Handoff Modal */}
          {rejectModalTask && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4">
              <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-2xl">
                <h3 className="text-sm font-bold text-slate-900">
                  Reject Handoff &amp; Return Task ({rejectModalTask.department_code})
                </h3>
                <p className="text-xs text-slate-600">{rejectModalTask.title}</p>
                <textarea
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Provide mandatory reason for rejecting/returning this handoff..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500 focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <GButton variant="outline" onClick={() => setRejectModalTask(null)}>
                    Cancel
                  </GButton>
                  <GButton
                    variant="accent"
                    disabled={rejectReason.trim().length < 4 || busyId === rejectModalTask.id}
                    onClick={async () => {
                      const t = rejectModalTask;
                      setRejectModalTask(null);
                      await runTaskAction(t.id, { action: 'REJECT_HANDOFF', reason: rejectReason.trim() });
                    }}
                  >
                    Return w/ Reason
                  </GButton>
                </div>
              </div>
            </div>
          )}
        </div>
      </AccessGate>
    </AdminShell>
  );
}
