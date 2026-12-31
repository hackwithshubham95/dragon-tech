'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  CloudOff,
  FileEdit,
  Loader2,
  MessageSquareReply,
  RefreshCw,
  Send,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Button, Card, Textarea, cx } from '@/components/ui';
import {
  PENDING_QUEUE_CHANGED_EVENT,
  clearCompletedSubmissions,
  flushDuePendingSubmissions,
  loadPendingSubmissions,
  removePendingSubmission,
  retrySingleSubmission,
  type PendingSubmissionItem,
} from '@/lib/offline-submissions';

interface DbDraft {
  id: string;
  draft_code: string;
  source: 'CHATBOT' | 'FORM';
  status: string;
  description: string;
  category: string | null;
  department_name: string | null;
  location: string | null;
  ward: string | null;
  updated_at: string;
}

interface ReminderLog {
  id: string;
  reminder_number: number;
  channel: string;
  message: string;
  delivery_status: string;
  sent_at: string;
}

interface CitizenResponseItem {
  id: string;
  complaint_id: string;
  complaint_token: string;
  complaint_status: string;
  request_type: 'ADDITIONAL_INFO' | 'CONFIRMATION';
  requested_info: string;
  status: 'RESPONSE_PENDING' | 'REMINDER_SENT' | 'CITIZEN_RESPONDED' | 'HUMAN_ATTENTION_REQUIRED';
  requested_at: string;
  last_reminder_at: string | null;
  reminder_count: number;
  responded_at: string | null;
  citizen_response: string | null;
  is_urgent: boolean;
  reminders: ReminderLog[];
}

function fmtShort(ts?: string | null) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return ts;
  }
}

function pendingStatusMeta(status: PendingSubmissionItem['status']) {
  switch (status) {
    case 'WAITING_FOR_CONNECTION':
      return { label: 'Waiting for Connection', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'RETRYING':
      return { label: 'Retrying', cls: 'bg-sky-50 text-sky-800 border-sky-200' };
    case 'SUCCESSFULLY_SUBMITTED':
      return { label: 'Successfully Submitted', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
    case 'FAILED_RETRY_AVAILABLE':
      return { label: 'Submission Failed – Retry Available', cls: 'bg-rose-50 text-rose-800 border-rose-200' };
    default:
      return { label: 'Submission Pending', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
}

function responseStatusMeta(status: CitizenResponseItem['status']) {
  switch (status) {
    case 'CITIZEN_RESPONDED':
      return { label: 'Citizen Responded', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
    case 'REMINDER_SENT':
      return { label: 'Reminder Sent', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'HUMAN_ATTENTION_REQUIRED':
      return { label: 'Human Attention Required', cls: 'bg-rose-50 text-rose-800 border-rose-200' };
    default:
      return { label: 'Response Pending', cls: 'bg-sky-50 text-sky-800 border-sky-200' };
  }
}

export default function CitizenConnectivityPanel() {
  const { user } = useAuth();
  const [online, setOnline] = useState(true);
  const [drafts, setDrafts] = useState<DbDraft[]>([]);
  const [requests, setRequests] = useState<CitizenResponseItem[]>([]);
  const [pending, setPending] = useState<PendingSubmissionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [retryingKey, setRetryingKey] = useState<string | null>(null);
  const [activeReplyId, setActiveReplyId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const syncQueue = useCallback(() => {
    setPending(loadPendingSubmissions(user?.id));
  }, [user?.id]);

  const loadRemote = useCallback(async () => {
    if (!user?.id) {
      setDrafts([]);
      setRequests([]);
      return;
    }
    setLoading(true);
    try {
      const [dRes, rRes] = await Promise.all([
        fetch('/api/ext05/drafts', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/ext05/response-requests?scope=mine', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      if (Array.isArray(dRes?.drafts)) setDrafts(dRes.drafts);
      if (Array.isArray(rRes?.requests)) setRequests(rRes.requests);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setOnline(navigator.onLine);
    syncQueue();
    void loadRemote();

    const handleOnline = () => {
      setOnline(true);
      void flushDuePendingSubmissions(user?.id).then((items) => {
        setPending(items);
        void loadRemote();
      });
    };
    const handleOffline = () => setOnline(false);
    const handleQueueChange = () => syncQueue();

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(PENDING_QUEUE_CHANGED_EVENT, handleQueueChange);

    // Controlled periodic check for exponential-backoff retries when online
    const timer = window.setInterval(() => {
      if (!navigator.onLine || !user?.id) return;
      const cur = loadPendingSubmissions(user.id);
      if (cur.some((i) => i.status !== 'SUCCESSFULLY_SUBMITTED' && (!i.nextRetryAt || i.nextRetryAt <= Date.now()))) {
        void flushDuePendingSubmissions(user.id).then((items) => {
          setPending(items);
          void loadRemote();
        });
      }
    }, 8000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(PENDING_QUEUE_CHANGED_EVENT, handleQueueChange);
      window.clearInterval(timer);
    };
  }, [user?.id, syncQueue, loadRemote]);

  if (!user?.id) return null;

  const deleteDraft = async (draft: DbDraft) => {
    if (typeof window !== 'undefined') {
      const ok = window.confirm(`Delete saved draft ${draft.draft_code}? This will not affect any submitted complaints.`);
      if (!ok) return;
    }
    setDeletingId(draft.id);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/ext05/drafts/${encodeURIComponent(draft.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || 'Could not delete draft.');
        return;
      }
      setDrafts((prev) => prev.filter((d) => d.id !== draft.id));
      setFeedbackMsg(`Draft ${draft.draft_code} deleted.`);
    } catch {
      setErrorMsg('Network error while deleting draft.');
    } finally {
      setDeletingId(null);
    }
  };

  const retryItem = async (submissionKey: string) => {
    setRetryingKey(submissionKey);
    setErrorMsg('');
    setFeedbackMsg('');
    const res = await retrySingleSubmission(user.id, submissionKey);
    syncQueue();
    if (res.ok && res.item?.officialToken) {
      setFeedbackMsg(`Complaint submitted successfully! Official token: ${res.item.officialToken}`);
      void loadRemote();
    } else if (res.error) {
      setErrorMsg(res.error);
    }
    setRetryingKey(null);
  };

  const submitReply = async (reqId: string) => {
    if (replyText.trim().length < 2) return;
    setReplyBusy(true);
    setErrorMsg('');
    setFeedbackMsg('');
    try {
      const res = await fetch(`/api/ext05/response-requests/${encodeURIComponent(reqId)}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: replyText.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || 'Could not submit response.');
        return;
      }
      setActiveReplyId(null);
      setReplyText('');
      setFeedbackMsg('Thank you! Your response has been saved and reminders are stopped.');
      await loadRemote();
    } catch {
      setErrorMsg('Network error while sending response. Please retry once connected.');
    } finally {
      setReplyBusy(false);
    }
  };

  const activePendingCount = pending.filter((p) => p.status !== 'SUCCESSFULLY_SUBMITTED').length;
  const openRequestsCount = requests.filter((r) => r.status !== 'CITIZEN_RESPONDED').length;

  return (
    <div className="space-y-5">
      {!online && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-[13px] text-amber-900 flex items-start gap-2.5">
          <WifiOff className="w-4 h-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-bold">You are currently offline</p>
            <p className="text-[12px] mt-0.5">
              Your internet connection was interrupted. Your complaint has been saved and will be submitted automatically when the connection is restored.
            </p>
          </div>
        </div>
      )}

      {feedbackMsg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-[12.5px] font-semibold text-emerald-900 flex items-center justify-between gap-2">
          <span>{feedbackMsg}</span>
          <button type="button" onClick={() => setFeedbackMsg('')} className="text-emerald-700 hover:underline text-xs">
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[12.5px] text-rose-800 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} className="text-rose-700 hover:underline text-xs">
            Dismiss
          </button>
        </div>
      )}

      {/* A. MY SAVED COMPLAINTS */}
      <Card className="p-5 space-y-3 border border-sky-200 bg-gradient-to-br from-sky-50/50 to-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileEdit className="w-5 h-5 text-sky-700" />
            <div>
              <h2 className="font-display text-lg leading-tight text-slate-900">
                My Saved Complaints
                {drafts.length > 0 && (
                  <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-sans font-bold bg-sky-700 text-white">
                    {drafts.length}
                  </span>
                )}
              </h2>
              <p className="text-[12px] text-muted">
                Unfinished drafts synced to your account across devices (not submitted until you confirm).
              </p>
            </div>
          </div>
          <Button size="sm" variant="outline" onClick={() => void loadRemote()} loading={loading}>
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </Button>
        </div>

        {drafts.length === 0 ? (
          <p className="text-[12.5px] text-muted rounded-lg border border-dashed border-sky-200 bg-white/80 px-3.5 py-3">
            No unfinished complaint drafts saved right now. Whenever you start filing a complaint via the chatbot or form, it is auto-saved here.
          </p>
        ) : (
          <div className="space-y-2.5">
            {drafts.map((d) => {
              const resumeHref =
                d.source === 'FORM'
                  ? `/new?draft=${encodeURIComponent(d.id)}`
                  : `/citizen/chat?draft=${encodeURIComponent(d.id)}`;
              return (
                <div
                  key={d.id}
                  className="rounded-xl border border-sky-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900">
                        {d.draft_code}
                      </span>
                      <span className="text-[10.5px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
                        {d.status}
                      </span>
                      <span className="text-[10.5px] font-semibold text-muted">
                        {d.source === 'FORM' ? 'Form Draft' : 'Chatbot Draft'}
                      </span>
                      {d.department_name && (
                        <span className="text-[11px] font-medium text-brand">{d.department_name}</span>
                      )}
                    </div>
                    <p className="text-[13px] font-medium text-ink truncate">
                      {d.description || d.category || 'Partial complaint details saved'}
                    </p>
                    <p className="text-[11px] text-muted">
                      Last saved: {fmtShort(d.updated_at)}
                      {d.location ? ` · ${d.location}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link href={resumeHref}>
                      <Button size="sm" className="bg-sky-700 hover:bg-sky-800 text-white border-sky-700">
                        Resume
                      </Button>
                    </Link>
                    <Button
                      size="sm"
                      variant="outline"
                      loading={deletingId === d.id}
                      onClick={() => void deleteDraft(d)}
                      className="text-rose-700 border-rose-200 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* B. PENDING SUBMISSIONS (Offline / Poor Connectivity Queue) */}
      {(pending.length > 0 || !online) && (
        <Card className="p-5 space-y-3 border border-amber-200 bg-gradient-to-br from-amber-50/50 to-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {online ? (
                <Wifi className="w-5 h-5 text-emerald-700" />
              ) : (
                <CloudOff className="w-5 h-5 text-amber-700" />
              )}
              <div>
                <h2 className="font-display text-lg leading-tight text-slate-900">
                  Pending Submissions
                  {activePendingCount > 0 && (
                    <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-sans font-bold bg-amber-600 text-white">
                      {activePendingCount}
                    </span>
                  )}
                </h2>
                <p className="text-[12px] text-muted">
                  Protected by idempotent submission keys — retries never create duplicate complaints.
                </p>
              </div>
            </div>
            {pending.some((p) => p.status === 'SUCCESSFULLY_SUBMITTED') && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPending(clearCompletedSubmissions(user.id))}
              >
                Clear Submitted
              </Button>
            )}
          </div>

          <div className="space-y-2.5">
            {pending.map((item) => {
              const meta = pendingStatusMeta(item.status);
              return (
                <div
                  key={item.submissionKey}
                  className="rounded-xl border border-line bg-white p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cx('text-[10.5px] font-bold px-2 py-0.5 rounded-full border', meta.cls)}>
                        {meta.label}
                      </span>
                      <span className="font-mono text-[10.5px] text-muted">
                        Key: {item.submissionKey.slice(0, 8)}…
                      </span>
                      {item.officialToken && (
                        <Link
                          href={`/g/${encodeURIComponent(item.officialComplaintId || item.officialToken)}`}
                          className="font-mono text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded hover:underline"
                        >
                          {item.officialToken}
                        </Link>
                      )}
                    </div>
                    <p className="text-[13px] font-medium text-ink truncate">{item.summaryLabel}</p>
                    <p className="text-[11px] text-muted">
                      Retries: {item.retryCount} · Updated: {fmtShort(item.updatedAt)}
                      {item.lastError ? ` · ${item.lastError}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.status !== 'SUCCESSFULLY_SUBMITTED' && (
                      <Button
                        size="sm"
                        loading={retryingKey === item.submissionKey || item.status === 'RETRYING'}
                        onClick={() => void retryItem(item.submissionKey)}
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Retry Submission
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPending(removePendingSubmission(user.id, item.submissionKey))}
                      className="text-[11.5px] text-muted hover:text-rose-700 px-2 py-1"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* C. RESPONSE REQUESTS (Missing Citizen Info / Reminders) */}
      <Card className="p-5 space-y-3 border border-[#C6E0D9] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-brand" />
            <div>
              <h2 className="font-display text-lg leading-tight text-slate-900">
                Response Requests
                {openRequestsCount > 0 && (
                  <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-sans font-bold bg-brand text-white">
                    {openRequestsCount} pending
                  </span>
                )}
              </h2>
              <p className="text-[12px] text-muted">
                Additional details requested by officers. Silence is never treated as confirmation or resolution.
              </p>
            </div>
          </div>
        </div>

        {requests.length === 0 ? (
          <p className="text-[12.5px] text-muted rounded-lg border border-dashed border-line px-3.5 py-3">
            No pending information requests on your complaints right now.
          </p>
        ) : (
          <div className="space-y-3">
            {requests.map((r) => {
              const meta = responseStatusMeta(r.status);
              const isOpen = r.status !== 'CITIZEN_RESPONDED';
              return (
                <div
                  key={r.id}
                  className={cx(
                    'rounded-xl border p-4 space-y-2.5',
                    r.is_urgent && isOpen ? 'border-rose-300 bg-rose-50/40' : 'border-line bg-paper/40'
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/g/${encodeURIComponent(r.complaint_id)}`}
                        className="font-mono text-[12px] font-bold text-brand hover:underline"
                      >
                        #{r.complaint_token}
                      </Link>
                      <span className={cx('text-[10.5px] font-bold px-2 py-0.5 rounded-full border', meta.cls)}>
                        {meta.label}
                      </span>
                      {r.is_urgent && isOpen && (
                        <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> URGENT
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-muted flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Requested {fmtShort(r.requested_at)}
                    </span>
                  </div>

                  <p className="text-[13px] font-medium text-ink">{r.requested_info}</p>

                  {r.citizen_response && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-900">
                      <CheckCircle2 className="w-3.5 h-3.5 inline mr-1.5" />
                      <strong>Your response:</strong> {r.citizen_response}
                    </div>
                  )}

                  {r.reminders.length > 0 && (
                    <div className="rounded-lg border border-line bg-white p-2.5 space-y-1">
                      <p className="text-[10.5px] uppercase tracking-wider font-bold text-muted">
                        Reminder History ({r.reminders.length})
                      </p>
                      {r.reminders.slice(0, 4).map((l) => (
                        <p key={l.id} className="text-[11.5px] text-slate-700">
                          <span className="font-semibold">#{l.reminder_number} ({l.channel})</span> · {fmtShort(l.sent_at)} ·{' '}
                          <span className="text-muted">{l.delivery_status}</span>
                        </p>
                      ))}
                    </div>
                  )}

                  {isOpen && (
                    <div>
                      {activeReplyId === r.id ? (
                        <div className="space-y-2 pt-1">
                          <Textarea
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder="Provide the requested information here..."
                            className="min-h-[68px] bg-white text-[12.5px]"
                          />
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              loading={replyBusy}
                              disabled={replyText.trim().length < 2}
                              onClick={() => void submitReply(r.id)}
                            >
                              {replyBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                              Submit Response
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setActiveReplyId(null);
                                setReplyText('');
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => {
                            setActiveReplyId(r.id);
                            setReplyText('');
                          }}
                        >
                          <MessageSquareReply className="w-3.5 h-3.5" /> Respond
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
