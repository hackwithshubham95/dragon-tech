'use client';

import { useCallback, useEffect, useState } from 'react';
import { BellRing, ShieldAlert, UserCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { canonicalRole } from '@/lib/roles';
import { fmtDate } from '@/lib/ui-helpers';
import { Button, Card, cx } from '@/components/ui';

interface ReviewItem {
  id: string;
  review_reason: string;
  recommendation: string | null;
  findings: string | null;
  status: string;
  reviewer_id: string | null;
  reviewer?: { id: string; name: string; email: string; role: string } | null;
  created_at: string;
}

interface FeedbackFollowupCardProps {
  complaintId: string;
  complaintToken: string;
  rawStatus?: string;
  sensitive?: boolean;
  readOnly?: boolean;
  onUpdated?: () => void;
}

export default function FeedbackFollowupCard({
  complaintId,
  complaintToken,
  rawStatus,
  sensitive = false,
  readOnly = false,
  onUpdated,
}: FeedbackFollowupCardProps) {
  const { designation } = useAuth();
  const meta = useMeta();
  const roleId = canonicalRole(designation).id;
  const canAssignReviewer = roleId === 'senior_officer' || roleId === 'admin';

  const [isSensitive, setIsSensitive] = useState(sensitive);
  const [reminderCount, setReminderCount] = useState(0);
  const [lastReminderAt, setLastReminderAt] = useState<string | null>(null);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [selectedReviewer, setSelectedReviewer] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [assignBusyId, setAssignBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const awaitingFeedback = ['CITIZEN_NOTIFIED', 'RESOLUTION_REPORTED', 'WAITING_FOR_CITIZEN_INFORMATION'].includes(
    String(rawStatus || '').toUpperCase()
  );

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(complaintId)}/feedback-followup`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.ok) {
        setIsSensitive(Boolean(data.sensitive));
        setReminderCount(Number(data.reminder_count || 0));
        setLastReminderAt(data.last_reminder_at || null);
        setReviews(Array.isArray(data.reviews) ? data.reviews : []);
      }
    } catch {
      // non-fatal
    }
  }, [complaintId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!awaitingFeedback && reviews.length === 0) return null;

  const triggerFollowup = async () => {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(complaintId)}/feedback-followup`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErr(data?.error || 'Could not process feedback follow-up.');
        return;
      }
      const item = data.item;
      if (item?.sensitive) {
        setMsg(
          `Sensitive case routed to Senior Officer for Human Review (email: ${item.emailStatus || 'logged'}). Automated reminder skipped.`
        );
      } else {
        setMsg(
          `Feedback reminder #${item?.reminderCount || 1} sent to citizen (email: ${item?.emailStatus || 'logged'}). Silence never closes the case.`
        );
      }
      await load();
      onUpdated?.();
    } catch {
      setErr('Network error while triggering follow-up.');
    } finally {
      setBusy(false);
    }
  };

  const assignReviewer = async (reviewId: string) => {
    const reviewerId = selectedReviewer[reviewId] || '';
    if (!reviewerId) {
      setErr('Please choose a staff member to assign for resolution verification.');
      return;
    }
    setAssignBusyId(reviewId);
    setMsg('');
    setErr('');
    try {
      const res = await fetch(`/api/human-review/${encodeURIComponent(reviewId)}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reviewer_id: reviewerId,
          note: notes[reviewId] || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErr(data?.error || 'Could not assign reviewer.');
        return;
      }
      setMsg(
        `Assigned ${data.review?.reviewer?.name || 'reviewer'} to verify whether #${complaintToken} is genuinely resolved.`
      );
      await load();
      onUpdated?.();
    } catch {
      setErr('Network error while assigning reviewer.');
    } finally {
      setAssignBusyId(null);
    }
  };

  return (
    <Card
      className={cx(
        'p-5 space-y-3.5 border-2',
        isSensitive ? 'border-rose-300 bg-rose-50/40' : 'border-amber-300 bg-amber-50/40'
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {isSensitive ? (
              <ShieldAlert className="w-4 h-4 text-rose-700" />
            ) : (
              <BellRing className="w-4 h-4 text-amber-700" />
            )}
            <h3 className="text-[15px] font-bold text-slate-900">
              {isSensitive
                ? 'Unanswered Feedback · Sensitive Case Human Review'
                : 'Unanswered Feedback · Citizen Reminder'}
            </h3>
            <span
              className={cx(
                'px-2 py-0.5 rounded-full text-[10.5px] font-bold border',
                isSensitive
                  ? 'bg-rose-100 text-rose-800 border-rose-300'
                  : 'bg-amber-100 text-amber-800 border-amber-300'
              )}
            >
              {isSensitive ? 'Sensitive · Human Check Required' : `Non-Sensitive · Reminders: ${reminderCount}`}
            </span>
          </div>
          <p className="text-[12.5px] text-slate-700">
            {isSensitive
              ? 'Because this complaint is sensitive, automated reminders are paused. The Senior Officer must assign a staff member (Human Review) to check whether the issue is resolved.'
              : 'If the citizen has not responded to the completion feedback email, send a reminder email. Silence never closes the complaint.'}
            {!isSensitive && lastReminderAt ? ` Last reminder: ${fmtDate(lastReminderAt)}.` : ''}
          </p>
        </div>

        {awaitingFeedback && !readOnly && (
          <Button
            size="sm"
            variant={isSensitive ? 'outline' : 'accent'}
            loading={busy}
            onClick={() => void triggerFollowup()}
            className={cx(
              isSensitive && 'border-rose-300 text-rose-800 hover:bg-rose-100'
            )}
          >
            {isSensitive ? 'Request Senior Officer Review' : 'Send Reminder Email'}
          </Button>
        )}
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] font-semibold text-emerald-900">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-800">
          {err}
        </div>
      )}

      {reviews.length > 0 && (
        <div className="space-y-2.5 pt-1">
          {reviews.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-rose-700" />
                  Pending Human Verification
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                  {r.reviewer ? `Assigned: ${r.reviewer.name}` : 'Unassigned'}
                </span>
              </div>
              <p className="text-[12px] text-slate-600">{r.review_reason}</p>
              {r.findings && (
                <p className="text-[11.5px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                  {r.findings}
                </p>
              )}

              {canAssignReviewer && !readOnly && (
                <div className="grid sm:grid-cols-[1.2fr_1.4fr_auto] gap-2 pt-1">
                  <select
                    value={selectedReviewer[r.id] ?? r.reviewer_id ?? ''}
                    onChange={(e) =>
                      setSelectedReviewer((prev) => ({ ...prev, [r.id]: e.target.value }))
                    }
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-[12px] text-slate-800"
                  >
                    <option value="">Select staff verifier…</option>
                    {meta.staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name_en} · {s.designation.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                  <input
                    value={notes[r.id] || ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    placeholder="Instructions for verifying resolution…"
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-[12px] text-slate-800"
                  />
                  <Button
                    size="sm"
                    loading={assignBusyId === r.id}
                    onClick={() => void assignReviewer(r.id)}
                  >
                    Assign Reviewer
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
