'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertOctagon,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  MinusCircle,
  PlayCircle,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';

interface StageHistoryItem {
  id: string;
  from_status: string | null;
  to_status: string;
  actor_name: string | null;
  actor_role: string | null;
  remark: string | null;
  reason: string | null;
  created_at: string;
}

interface StageItem {
  id: string;
  stage_number: number;
  stage_key: string;
  name: string;
  cycle_number: number;
  status: string;
  responsible_name: string | null;
  started_at: string | null;
  completed_at: string | null;
  remarks: string | null;
  approval_amount: number | null;
  approval_reference: string | null;
  approver_name: string | null;
  approval_decision: string | null;
  not_required_reason: string | null;
  is_historical_untracked: boolean;
  version: number;
  updated_at: string;
  history: StageHistoryItem[];
}

interface WorkProgressPayload {
  complaint: {
    id: string;
    token: string;
    title: string;
    category: string;
    status: string;
    priority?: string;
    urgency?: string;
    site_inspection_required?: boolean;
    department: { id: string; code: string; name: string } | null;
    ward: { id: string; zone_code: string; name: string } | null;
    location: string;
    assigned_officer_name: string | null;
    assignment_diagnostic?: {
      needs_officer: boolean;
      status: string;
      department_email_configured: boolean;
      department_email_verified: boolean;
      requires_email_verification: boolean;
      human_review_reason: string | null;
      blocking_reason: string;
    } | null;
    reopen_count: number;
    updated_at: string;
    is_cancelled: boolean;
    feedback: { rating: number; comment: string; reopened: boolean; created_at: string } | null;
  };
  summary: {
    completed_count: number;
    total_applicable: number;
    pending_count: number;
    current_stage_number: number;
    current_stage_name: string;
    active_cycle_number: number;
  };
  stages: StageItem[];
  cycles: Array<{
    cycle_number: number;
    is_active: boolean;
    started_at: string;
    closed_at: string | null;
    reopen_reason: string | null;
    stages: StageItem[];
  }>;
}

function fmtDateTime(iso: string | null) {
  if (!iso) return 'Not updated yet';
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStageVisual(
  stage: StageItem,
  currentStageNumber: number,
  hasOfficer: boolean,
  isCancelled: boolean
) {
  if (stage.status === 'COMPLETED') {
    return {
      tone: 'green' as const,
      label: 'Completed',
      badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      dot: 'bg-emerald-600 text-white border-emerald-600',
      Icon: CheckCircle2,
    };
  }
  if (stage.status === 'NOT_REQUIRED') {
    return {
      tone: 'grey' as const,
      label: 'Not required',
      badge: 'bg-slate-100 text-slate-600 border-slate-200',
      dot: 'bg-slate-400 text-white border-slate-400',
      Icon: MinusCircle,
    };
  }
  if (stage.status === 'REJECTED' || stage.status === 'BLOCKED') {
    return {
      tone: 'red' as const,
      label: stage.status === 'REJECTED' ? 'Rejected' : 'Blocked',
      badge: 'bg-red-50 text-red-700 border-red-200',
      dot: 'bg-red-600 text-white border-red-600',
      Icon: XCircle,
    };
  }
  if (stage.status === 'RETURNED') {
    return {
      tone: 'red' as const,
      label: 'Returned for revision',
      badge: 'bg-red-50 text-red-700 border-red-200',
      dot: 'bg-red-600 text-white border-red-600',
      Icon: AlertOctagon,
    };
  }
  if (stage.stage_number === 2 && !hasOfficer) {
    return {
      tone: 'grey' as const,
      label: 'Pending Assignment',
      badge: 'bg-slate-100 text-slate-600 border-slate-200',
      dot: 'bg-slate-400 text-white border-slate-400',
      Icon: Clock,
    };
  }
  const isCurrent = stage.stage_number === currentStageNumber && !isCancelled;
  if (stage.status === 'IN_PROGRESS' || (isCurrent && (stage.stage_number > 2 || hasOfficer))) {
    const label =
      stage.stage_number === 8
        ? 'Feedback awaited'
        : stage.stage_number === 4 && stage.status === 'IN_PROGRESS'
        ? 'Under review'
        : stage.status === 'IN_PROGRESS'
        ? 'In progress'
        : 'Pending';
    return {
      tone: 'blue' as const,
      label,
      badge: 'bg-blue-50 text-[#1D4E89] border-blue-200',
      dot: 'bg-[#1D4E89] text-white border-[#1D4E89]',
      Icon: PlayCircle,
    };
  }
  return {
    tone: 'grey' as const,
    label: stage.stage_number === 6 ? 'Not started' : 'Pending',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
    dot: 'bg-slate-200 text-slate-600 border-slate-300',
    Icon: Clock,
  };
}

export default function WorkProgressDrawer({
  complaintId,
  open,
  onClose,
  canUpdate = false,
  onUpdated,
  returnFocusTo,
}: {
  complaintId: string | null;
  open: boolean;
  onClose: () => void;
  canUpdate?: boolean;
  onUpdated?: () => void;
  returnFocusTo?: HTMLElement | null;
}) {
  const [data, setData] = useState<WorkProgressPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedCycle, setSelectedCycle] = useState<number | null>(null);
  const [expandedHistory, setExpandedHistory] = useState<Record<number, boolean>>({});
  const [editingStage, setEditingStage] = useState<number | null>(null);
  const [nextStatus, setNextStatus] = useState('IN_PROGRESS');
  const [remark, setRemark] = useState('');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const [feedbackNotice, setFeedbackNotice] = useState('');
  const [sendingFeedbackEmail, setSendingFeedbackEmail] = useState(false);

  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const fetchProgress = useCallback(async () => {
    if (!complaintId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(complaintId)}/work-progress`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load work progress');
      setData(json);
      setSelectedCycle(json.summary?.active_cycle_number || 1);
    } catch (e: any) {
      setError(e?.message || 'Unable to load work progress');
    } finally {
      setLoading(false);
    }
  }, [complaintId]);

  useEffect(() => {
    if (open && complaintId) {
      setEditingStage(null);
      setSaveErr('');
      fetchProgress();
      setTimeout(() => closeBtnRef.current?.focus(), 50);
    }
  }, [open, complaintId, fetchProgress]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        if (returnFocusTo) setTimeout(() => returnFocusTo.focus(), 20);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, returnFocusTo]);

  if (!open) return null;

  const activeCycle =
    data?.cycles.find((c) => c.cycle_number === selectedCycle) || data?.cycles[0] || null;
  const stagesToShow = activeCycle?.stages || data?.stages || [];
  const isViewingActiveCycle = Boolean(activeCycle?.is_active);

  const handleStageSubmit = async (stage: StageItem) => {
    if (!complaintId) return;
    setSaving(true);
    setSaveErr('');
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(complaintId)}/work-progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stageNumber: stage.stage_number,
          newStatus: nextStatus,
          expectedVersion: stage.version,
          remark: remark.trim() || undefined,
          reason: reason.trim() || undefined,
          approvalAmount: amount.trim() ? Number(amount) : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Update failed');
      setEditingStage(null);
      setRemark('');
      setReason('');
      setAmount('');
      if (json.feedbackEmailTriggered) {
        setFeedbackNotice('Feedback request email sent to the citizen with rating link.');
      }
      await fetchProgress();
      onUpdated?.();
    } catch (e: any) {
      setSaveErr(e?.message || 'Failed to update stage');
    } finally {
      setSaving(false);
    }
  };

  const handleSendFeedbackEmail = async () => {
    if (!complaintId) return;
    setSendingFeedbackEmail(true);
    setSaveErr('');
    setFeedbackNotice('');
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(complaintId)}/work-progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SEND_FEEDBACK_EMAIL' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Could not send feedback email.');
      }
      if (json.status === 'SKIPPED_NO_RECIPIENT') {
        setFeedbackNotice('Citizen uses a demo email (@jansahayak.gov.in) — real emails send to registered Gmail/real addresses.');
      } else if (json.deduplicated) {
        setFeedbackNotice('Feedback request email was already sent for this cycle.');
      } else {
        setFeedbackNotice('Feedback request email sent to the citizen with rating link.');
      }
    } catch (e: any) {
      setSaveErr(e?.message || 'Failed to send feedback email.');
    } finally {
      setSendingFeedbackEmail(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Grievance Work Progress"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
          if (returnFocusTo) setTimeout(() => returnFocusTo.focus(), 20);
        }
      }}
    >
      <div className="w-full sm:max-w-2xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-blue-50/50 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#1D4E89] text-white">
                {data?.complaint.token || '...'}
              </span>
              {data?.complaint.department && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                  {data.complaint.department.code} · {data.complaint.department.name}
                </span>
              )}
              {data && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                  {data.summary.completed_count} of {data.summary.total_applicable} completed
                </span>
              )}
              {data?.complaint.priority && (
                <span
                  className={`text-[10.5px] font-bold px-2 py-0.5 rounded border uppercase ${
                    data.complaint.site_inspection_required
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {data.complaint.priority}
                  {data.complaint.site_inspection_required === false ? ' · Inspection skipped' : ''}
                </span>
              )}
            </div>
            <h2 className="text-base font-bold text-slate-900 mt-1.5 truncate">
              {data?.complaint.title || 'Work Progress Timeline'}
            </h2>
            {data && (
              <div className="text-[11.5px] text-slate-600 mt-1 space-y-0.5">
                <p>
                  <span className="font-semibold">Ward / Location:</span>{' '}
                  {data.complaint.ward ? `${data.complaint.ward.zone_code} · ${data.complaint.ward.name}, ` : ''}
                  {data.complaint.location}
                </p>
                <p>
                  <span className="font-semibold">Assigned Officer:</span>{' '}
                  {data.complaint.assigned_officer_name || 'Pending Assignment'} ·{' '}
                  <span className="font-semibold">Current Stage:</span> {data.summary.current_stage_name} ·{' '}
                  <span className="font-semibold">Updated:</span> {fmtDateTime(data.complaint.updated_at)}
                </p>
              </div>
            )}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={() => {
              onClose();
              if (returnFocusTo) setTimeout(() => returnFocusTo.focus(), 20);
            }}
            aria-label="Close work progress"
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading && (
            <div className="py-12 text-center text-sm text-slate-500">
              Loading work progress...
            </div>
          )}

          {!loading && error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1 flex-1 min-w-[200px]">
                <p className="font-bold">{error}</p>
                {/not found/i.test(error) && (
                  <p className="text-[11px] text-red-600/90">
                    This row may be from an older cached list or a different database snapshot. Refresh the list to load current complaints.
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {/not found/i.test(error) && (
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="px-2.5 py-1 rounded bg-red-600 text-white font-bold hover:bg-red-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    Refresh List
                  </button>
                )}
                <button
                  type="button"
                  onClick={fetchProgress}
                  className="px-2.5 py-1 rounded bg-white border border-red-200 font-bold hover:bg-red-100 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Retry
                </button>
              </div>
            </div>
          )}

          {!loading && !error && data && (
            <>
              {data.complaint.is_cancelled && (
                <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-800 font-semibold flex items-center gap-2">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>
                    This grievance was cancelled / rejected. Further stage updates are blocked.
                  </span>
                </div>
              )}

              {feedbackNotice && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 flex items-center justify-between gap-2">
                  <span>{feedbackNotice}</span>
                  <button
                    type="button"
                    onClick={() => setFeedbackNotice('')}
                    className="font-bold underline cursor-pointer shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {data.cycles.length > 1 && (
                <div className="flex items-center gap-2 flex-wrap bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs">
                  <span className="font-bold text-slate-700">Work Cycle:</span>
                  {data.cycles.map((c) => (
                    <button
                      key={c.cycle_number}
                      type="button"
                      onClick={() => setSelectedCycle(c.cycle_number)}
                      className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${
                        selectedCycle === c.cycle_number
                          ? 'bg-[#1D4E89] text-white border-[#1D4E89]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Cycle {c.cycle_number} {c.is_active ? '(Active)' : '(Read-only)'}
                    </button>
                  ))}
                </div>
              )}

              <div className="relative space-y-3">
                {stagesToShow.map((stage, stageIdx) => {
                  const displayNumber = stageIdx + 1;
                  const stage2Completed = stagesToShow.some(
                    (s) => s.stage_number === 2 && s.status === 'COMPLETED'
                  );
                  const hasAssignedOfficer = Boolean(
                    data.complaint.assigned_officer_name || stage2Completed
                  );
                  const vis = getStageVisual(
                    stage,
                    data.summary.current_stage_number,
                    hasAssignedOfficer,
                    data.complaint.is_cancelled
                  );
                  const Icon = vis.Icon;
                  const histOpen = Boolean(expandedHistory[stage.stage_number]);
                  const canEditThisStage =
                    canUpdate &&
                    isViewingActiveCycle &&
                    !data.complaint.is_cancelled &&
                    hasAssignedOfficer &&
                    stage.stage_number >= 3 &&
                    stage.stage_number <= 8 &&
                    stage.status !== 'COMPLETED' &&
                    stage.status !== 'NOT_REQUIRED';

                  return (
                    <div
                      key={stage.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`w-7 h-7 rounded-full border grid place-items-center text-xs font-bold shrink-0 ${vis.dot}`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <div>
                            <p className="text-xs font-bold text-slate-900">
                              {displayNumber}. {stage.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {stage.completed_at
                                ? `Completed: ${fmtDateTime(stage.completed_at)}`
                                : stage.started_at
                                ? `Started: ${fmtDateTime(stage.started_at)}`
                                : stage.is_historical_untracked
                                ? 'Historical record — Not updated yet'
                                : 'Not updated yet'}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${vis.badge}`}
                        >
                          <Icon className="w-3 h-3" /> {vis.label}
                        </span>
                      </div>

                      <div className="pl-9 text-[11.5px] text-slate-700 space-y-1">
                        {stage.responsible_name && (
                          <p>
                            <span className="font-semibold text-slate-500">Responsible:</span>{' '}
                            {stage.responsible_name}
                          </p>
                        )}
                        {stage.remarks && (
                          <p>
                            <span className="font-semibold text-slate-500">Remarks:</span>{' '}
                            {stage.remarks}
                          </p>
                        )}
                        {stage.not_required_reason && (
                          <p>
                            <span className="font-semibold text-slate-500">Not required reason:</span>{' '}
                            {stage.not_required_reason}
                            {stage.approver_name ? ` (by ${stage.approver_name})` : ''}
                          </p>
                        )}
                        {(stage.approval_amount !== null || stage.approver_name) && (
                          <p>
                            <span className="font-semibold text-slate-500">Approval:</span>{' '}
                            {stage.approval_decision || 'Pending'}
                            {stage.approval_amount !== null
                              ? ` · ₹${Number(stage.approval_amount).toLocaleString('en-IN')}`
                              : ''}
                            {stage.approver_name ? ` · ${stage.approver_name}` : ''}
                          </p>
                        )}
                        {stage.stage_number === 8 && data.complaint.feedback && (
                          <p className="text-emerald-800 font-medium">
                            Citizen Feedback: {data.complaint.feedback.rating}/5 —{' '}
                            {data.complaint.feedback.comment}
                          </p>
                        )}
                        {stage.stage_number === 8 &&
                          stage.status !== 'COMPLETED' &&
                          canUpdate &&
                          isViewingActiveCycle &&
                          !data.complaint.is_cancelled &&
                          stagesToShow.some((s) => s.stage_number === 7 && s.status === 'COMPLETED') && (
                            <div className="pt-1">
                              <button
                                type="button"
                                disabled={sendingFeedbackEmail}
                                onClick={() => void handleSendFeedbackEmail()}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {sendingFeedbackEmail ? 'Sending email...' : 'Send Feedback Email to Citizen'}
                              </button>
                            </div>
                          )}

                        {stage.stage_number === 2 &&
                          !hasAssignedOfficer &&
                          canUpdate &&
                          isViewingActiveCycle &&
                          !data.complaint.is_cancelled &&
                          data.complaint.assignment_diagnostic && (
                            <div className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 space-y-2">
                              <p className="leading-relaxed">
                                <span className="font-bold">Why Pending Assignment:</span>{' '}
                                {data.complaint.assignment_diagnostic.blocking_reason}
                              </p>
                              <div className="flex items-center gap-2 flex-wrap">
                                <Link
                                  href={`/admin/case/${data.complaint.id}`}
                                  className="px-2.5 py-1 rounded-md bg-[#1D4E89] text-white font-semibold hover:bg-blue-900"
                                >
                                  Open Case File to Assign
                                </Link>
                                {(data.complaint.assignment_diagnostic.requires_email_verification ||
                                  data.complaint.assignment_diagnostic.needs_officer) && (
                                  <Link
                                    href="/admin/emails"
                                    className="px-2.5 py-1 rounded-md bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100"
                                  >
                                    Email & Officer Setup
                                  </Link>
                                )}
                              </div>
                            </div>
                          )}

                        <div className="pt-1 flex items-center gap-3 flex-wrap">
                          {stage.history.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedHistory((p) => ({
                                  ...p,
                                  [stage.stage_number]: !p[stage.stage_number],
                                }))
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4E89] hover:underline cursor-pointer"
                            >
                              <History className="w-3 h-3" />
                              <span>History ({stage.history.length})</span>
                              {histOpen ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>
                          )}
                          {canEditThisStage && editingStage !== stage.stage_number && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStage(stage.stage_number);
                                setNextStatus('COMPLETED');
                                setSaveErr('');
                              }}
                              className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                            >
                              Update Stage
                            </button>
                          )}
                          {!hasAssignedOfficer &&
                            canUpdate &&
                            isViewingActiveCycle &&
                            !data.complaint.is_cancelled &&
                            stage.stage_number >= 3 &&
                            stage.stage_number <= 8 &&
                            stage.status !== 'COMPLETED' &&
                            stage.status !== 'NOT_REQUIRED' && (
                              <span className="text-[10.5px] text-slate-400 italic">
                                Assign officer in Stage 2 first
                              </span>
                            )}
                        </div>

                        {histOpen && stage.history.length > 0 && (
                          <div className="mt-2 rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-1.5">
                            {stage.history.map((h) => (
                              <div key={h.id} className="text-[10.5px] text-slate-600 border-b border-slate-100 last:border-0 pb-1 last:pb-0">
                                <span className="font-bold text-slate-800">
                                  {h.from_status ? `${h.from_status} → ` : ''}
                                  {h.to_status}
                                </span>{' '}
                                · {h.actor_name || h.actor_role || 'System'} · {fmtDateTime(h.created_at)}
                                {(h.remark || h.reason) && (
                                  <p className="text-slate-600 mt-0.5">{h.reason || h.remark}</p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {editingStage === stage.stage_number && (
                          <div className="mt-2 rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[10.5px] font-bold text-slate-700 mb-1">
                                  New Stage Status
                                </label>
                                <select
                                  value={nextStatus}
                                  onChange={(e) => setNextStatus(e.target.value)}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                                >
                                  <option value="IN_PROGRESS">In Progress</option>
                                  <option value="COMPLETED">Completed</option>
                                  {stage.stage_number === 4 && (
                                    <option value="RETURNED">Returned for Revision</option>
                                  )}
                                  {stage.stage_number === 5 && (
                                    <option value="REJECTED">Rejected</option>
                                  )}
                                  {stage.stage_number === 6 && (
                                    <option value="BLOCKED">Blocked</option>
                                  )}
                                  {(stage.stage_number === 4 || stage.stage_number === 5) && (
                                    <option value="NOT_REQUIRED">Not Required</option>
                                  )}
                                </select>
                              </div>
                              {(stage.stage_number === 4 || stage.stage_number === 5) && (
                                <div>
                                  <label className="block text-[10.5px] font-bold text-slate-700 mb-1">
                                    Estimate Amount (₹, optional)
                                  </label>
                                  <input
                                    type="number"
                                    value={amount}
                                    onChange={(e) => setAmount(e.target.value)}
                                    placeholder="e.g. 15000"
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                                  />
                                </div>
                              )}
                            </div>

                            <div>
                              <label className="block text-[10.5px] font-bold text-slate-700 mb-1">
                                {['NOT_REQUIRED', 'REJECTED', 'BLOCKED', 'RETURNED'].includes(nextStatus)
                                  ? 'Reason (required)'
                                  : 'Remarks'}
                              </label>
                              <textarea
                                rows={2}
                                value={
                                  ['NOT_REQUIRED', 'REJECTED', 'BLOCKED', 'RETURNED'].includes(nextStatus)
                                    ? reason
                                    : remark
                                }
                                onChange={(e) =>
                                  ['NOT_REQUIRED', 'REJECTED', 'BLOCKED', 'RETURNED'].includes(nextStatus)
                                    ? setReason(e.target.value)
                                    : setRemark(e.target.value)
                                }
                                placeholder="Enter remarks or reason..."
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                              />
                            </div>

                            {saveErr && <p className="text-[11px] text-red-700 font-semibold">{saveErr}</p>}

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleStageSubmit(stage)}
                                className="px-3 py-1.5 rounded-lg bg-[#1D4E89] hover:bg-blue-900 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                              >
                                {saving ? 'Saving...' : 'Save Stage Update'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStage(null);
                                  setSaveErr('');
                                }}
                                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
