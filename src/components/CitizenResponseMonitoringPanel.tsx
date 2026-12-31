'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BellRing,
  Clock,
  MessageSquarePlus,
  RefreshCw,
} from 'lucide-react';
import { Button, Card, Textarea, cx } from '@/components/ui';

interface MonitoringRequest {
  id: string;
  complaint_id: string;
  complaint_token: string;
  complaint_status: string;
  complaint_priority: string;
  complaint_description: string;
  department_name: string | null;
  department_code: string | null;
  citizen_label: string;
  requested_info: string;
  status: 'RESPONSE_PENDING' | 'REMINDER_SENT' | 'CITIZEN_RESPONDED' | 'HUMAN_ATTENTION_REQUIRED';
  last_reminder_at: string | null;
  reminder_count: number;
  hours_waiting: number;
  is_urgent: boolean;
  alert_banner: string | null;
  human_attention_reason: string | null;
}

type FilterKey = 'ALL' | 'RESPONSE_PENDING' | 'REMINDER_SENT' | 'HUMAN_ATTENTION_REQUIRED' | 'URGENT';

function fmtTime(ts?: string | null) {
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

export default function CitizenResponseMonitoringPanel({
  defaultComplaintId,
  defaultComplaintToken,
  compact = false,
}: {
  defaultComplaintId?: string;
  defaultComplaintToken?: string;
  compact?: boolean;
}) {
  const [filter, setFilter] = useState<FilterKey>('ALL');
  const [items, setItems] = useState<MonitoringRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busySweep, setBusySweep] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [compId, setCompId] = useState(defaultComplaintToken || defaultComplaintId || '');
  const [reqInfo, setReqInfo] = useState('');
  const [reqType, setReqType] = useState<'ADDITIONAL_INFO' | 'CONFIRMATION'>('ADDITIONAL_INFO');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (defaultComplaintToken || defaultComplaintId) {
      setCompId(defaultComplaintToken || defaultComplaintId || '');
    }
  }, [defaultComplaintId, defaultComplaintToken]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/ext05/response-requests?filter=${encodeURIComponent(filter)}`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data?.requests)) {
        const list = defaultComplaintId
          ? data.requests.filter((r: MonitoringRequest) => r.complaint_id === defaultComplaintId)
          : data.requests;
        setItems(list);
      }
    } finally {
      setLoading(false);
    }
  }, [filter, defaultComplaintId]);

  useEffect(() => {
    void load();
  }, [load]);

  const createReq = async () => {
    if (!compId.trim() || reqInfo.trim().length < 5) {
      setErr('Enter a Grievance ID/Token and describe the requested information.');
      return;
    }
    setErr('');
    setMsg('');
    try {
      const res = await fetch('/api/ext05/response-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          complaintId: compId.trim(),
          requestedInfo: reqInfo.trim(),
          requestType: reqType,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErr(data?.error || 'Could not create response request.');
        return;
      }
      setMsg(`Tracked response request created for #${data.request.complaint_token}.`);
      setReqInfo('');
      setShowForm(false);
      await load();
    } catch {
      setErr('Network error while creating response request.');
    }
  };

  const runReminderSweep = async (complaintId?: string) => {
    setBusySweep(true);
    setMsg('');
    setErr('');
    try {
      const res = await fetch('/api/ext05/reminders/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(complaintId ? { complaintId } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErr(data?.error || 'Reminder check failed.');
        return;
      }
      setMsg(
        `Checked ${data.checked} request(s): ${data.remindersSent} reminder(s) sent, ${data.flaggedHumanAttention} flagged for human attention.`
      );
      await load();
    } catch {
      setErr('Network error while checking reminders.');
    } finally {
      setBusySweep(false);
    }
  };

  const filters: Array<{ key: FilterKey; label: string }> = [
    { key: 'ALL', label: 'All' },
    { key: 'RESPONSE_PENDING', label: 'Response Pending' },
    { key: 'REMINDER_SENT', label: 'Reminder Sent' },
    { key: 'HUMAN_ATTENTION_REQUIRED', label: 'Human Attention Required' },
    { key: 'URGENT', label: 'Urgent Grievances' },
  ];

  return (
    <Card className={cx('space-y-4 border border-slate-200 bg-white', compact ? 'p-4' : 'p-5')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg text-slate-900 flex items-center gap-2">
            <BellRing className="w-5 h-5 text-brand" /> Citizen Response Monitoring
          </h2>
          <p className="text-[12px] text-muted mt-0.5">
            Tracks missing citizen replies without exposing unnecessary personal info. Silence never closes a complaint.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setShowForm((s) => !s)}>
            <MessageSquarePlus className="w-3.5 h-3.5" /> Request Info
          </Button>
          <Button size="sm" variant="outline" loading={busySweep} onClick={() => void runReminderSweep(defaultComplaintId)}>
            <RefreshCw className="w-3.5 h-3.5" /> Check Due Reminders
          </Button>
        </div>
      </div>

      {showForm && (
        <div className="rounded-xl border border-brand/25 bg-brand-50/40 p-3.5 space-y-2.5">
          <div className="grid sm:grid-cols-2 gap-2.5">
            <input
              value={compId}
              onChange={(e) => setCompId(e.target.value)}
              placeholder="Grievance ID / Token (e.g. MH-MC-2026-00118)"
              className="rounded-lg border border-line bg-white px-3 py-2 text-[12.5px]"
              disabled={Boolean(defaultComplaintId)}
            />
            <select
              value={reqType}
              onChange={(e) => setReqType(e.target.value as 'ADDITIONAL_INFO' | 'CONFIRMATION')}
              className="rounded-lg border border-line bg-white px-3 py-2 text-[12.5px]"
            >
              <option value="ADDITIONAL_INFO">Additional Information Required</option>
              <option value="CONFIRMATION">Resolution Confirmation (Non-Closing)</option>
            </select>
          </div>
          <Textarea
            value={reqInfo}
            onChange={(e) => setReqInfo(e.target.value)}
            placeholder="Describe what details or photo confirmation the citizen should provide..."
            className="min-h-[60px] bg-white text-[12.5px]"
          />
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => void createReq()}>
              Send Request &amp; Start Tracking
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-900">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-800">
          {err}
        </div>
      )}

      {!compact && (
        <div className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cx(
                'px-2.5 py-1 rounded-full text-[11.5px] font-semibold border transition cursor-pointer',
                filter === f.key
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <p className="text-[12.5px] text-muted py-3">Loading response monitoring records...</p>
      ) : items.length === 0 ? (
        <p className="text-[12.5px] text-muted rounded-lg border border-dashed border-slate-200 px-3.5 py-3">
          No citizen response requests match this filter.
        </p>
      ) : (
        <div className="space-y-2.5">
          {items.map((r) => (
            <div
              key={r.id}
              className={cx(
                'rounded-xl border p-3.5 space-y-2',
                r.alert_banner
                  ? 'border-rose-300 bg-rose-50/60'
                  : r.status === 'HUMAN_ATTENTION_REQUIRED'
                    ? 'border-amber-300 bg-amber-50/50'
                    : 'border-slate-200 bg-slate-50/40'
              )}
            >
              {r.alert_banner && (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 text-white px-2.5 py-0.5 text-[10.5px] font-bold tracking-wide">
                  <AlertTriangle className="w-3 h-3" /> {r.alert_banner}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/admin/case/${encodeURIComponent(r.complaint_id)}`}
                    className="font-mono text-[12px] font-bold text-slate-900 hover:underline"
                  >
                    #{r.complaint_token}
                  </Link>
                  <span className="text-[10.5px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                    {r.complaint_priority}
                  </span>
                  <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                    {r.status.replace(/_/g, ' ')}
                  </span>
                  <span className="text-[11px] text-muted">
                    {r.department_code || ''} · {r.complaint_status}
                  </span>
                </div>
                <span className="text-[11px] text-muted flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {r.hours_waiting}h waiting · {r.reminder_count} reminder(s)
                </span>
              </div>
              <p className="text-[12.5px] text-slate-800">
                <strong>Requested:</strong> {r.requested_info}
              </p>
              <p className="text-[11.5px] text-muted">
                Citizen: {r.citizen_label} · Last reminder: {fmtTime(r.last_reminder_at)}
              </p>
              {r.human_attention_reason && (
                <p className="text-[11.5px] font-medium text-rose-800">{r.human_attention_reason}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
