'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BellRing,
  Clock3,
  FileEdit,
  RefreshCw,
  Save,
  Settings2,
  ShieldAlert,
} from 'lucide-react';
import { Panel, PanelHead, GButton, cx } from '@/components/gov-ui';

interface Ext05Stats {
  unfinishedDrafts: number;
  awaitingCitizenResponses: number;
  reminderSentCases: number;
  humanAttentionCases: number;
  urgentCasesRequiringAttention: number;
  totalRemindersSent: number;
  repeatedMissingResponses: number;
  policy: {
    first_reminder_hours: number;
    second_reminder_hours: number;
    human_attention_hours: number;
    urgent_first_reminder_hours: number;
    urgent_human_attention_hours: number;
  };
}

interface Ext05Row {
  id: string;
  complaint_id: string;
  complaint_token: string;
  department_code: string | null;
  complaint_priority: string;
  status: string;
  reminder_count: number;
  hours_waiting: number;
  is_urgent: boolean;
  alert_banner: string | null;
  requested_info: string;
}

export default function AdminExt05Panel() {
  const [stats, setStats] = useState<Ext05Stats | null>(null);
  const [rows, setRows] = useState<Ext05Row[]>([]);
  const [filter, setFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [sweepBusy, setSweepBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [showPolicy, setShowPolicy] = useState(false);
  const [policyDraft, setPolicyDraft] = useState({
    first_reminder_hours: 24,
    second_reminder_hours: 48,
    human_attention_hours: 72,
    urgent_first_reminder_hours: 6,
    urgent_human_attention_hours: 24,
  });
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/ext05/monitoring?filter=${encodeURIComponent(filter)}`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        setStats(data.stats);
        setRows(Array.isArray(data.requests) ? data.requests : []);
        if (data.stats?.policy) {
          setPolicyDraft(data.stats.policy);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const runSweep = async () => {
    setSweepBusy(true);
    setNotice('');
    try {
      const res = await fetch('/api/ext05/reminders/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        setNotice(
          `Sweep complete: ${data.checked} checked · ${data.remindersSent} reminder(s) sent · ${data.flaggedHumanAttention} flagged for human attention · ${data.urgentEscalations} urgent alert(s).`
        );
        await load();
      } else {
        setNotice(data?.error || 'Reminder sweep failed.');
      }
    } finally {
      setSweepBusy(false);
    }
  };

  const savePolicy = async () => {
    setSaveBusy(true);
    setNotice('');
    try {
      const res = await fetch('/api/ext05/monitoring', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(policyDraft),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        setNotice('Reminder schedule policy saved.');
        setShowPolicy(false);
        await load();
      } else {
        setNotice(data?.error || 'Only Administrators can update reminder timings.');
      }
    } finally {
      setSaveBusy(false);
    }
  };

  return (
    <Panel>
      <PanelHead
        title="Extension 05 · Silent Citizens & Connectivity Monitoring"
        sub="Live database metrics for unfinished drafts, unanswered response requests, configurable reminders, and urgent escalations."
        icon={<BellRing className="w-4 h-4" />}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <GButton variant="outline" onClick={() => setShowPolicy((s) => !s)}>
              <Settings2 className="w-3.5 h-3.5" /> Schedule
            </GButton>
            <GButton variant="outline" onClick={() => void runSweep()} loading={sweepBusy}>
              <RefreshCw className="w-3.5 h-3.5" /> Run Reminders
            </GButton>
          </div>
        }
      />

      <div className="p-4 space-y-4">
        {notice && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-900">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {[
            { label: 'Unfinished Drafts', value: stats?.unfinishedDrafts ?? '—', icon: FileEdit, tone: 'text-sky-700 bg-sky-50 border-sky-200' },
            { label: 'Awaiting Response', value: stats?.awaitingCitizenResponses ?? '—', icon: Clock3, tone: 'text-amber-700 bg-amber-50 border-amber-200' },
            { label: 'Urgent Attention', value: stats?.urgentCasesRequiringAttention ?? '—', icon: ShieldAlert, tone: 'text-rose-700 bg-rose-50 border-rose-200' },
            { label: 'Human Attention', value: stats?.humanAttentionCases ?? '—', icon: AlertTriangle, tone: 'text-orange-700 bg-orange-50 border-orange-200' },
            { label: 'Reminders Sent', value: stats?.totalRemindersSent ?? '—', icon: BellRing, tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
            { label: 'Repeated Missing (2+)', value: stats?.repeatedMissingResponses ?? '—', icon: RefreshCw, tone: 'text-slate-700 bg-slate-50 border-slate-200' },
          ].map((k) => {
            const Icon = k.icon;
            return (
              <div key={k.label} className={cx('rounded-xl border p-3', k.tone)}>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider opacity-85">{k.label}</span>
                  <Icon className="w-3.5 h-3.5 opacity-75 shrink-0" />
                </div>
                <p className="text-[22px] font-bold tabular-nums mt-1">{k.value}</p>
              </div>
            );
          })}
        </div>

        <p className="text-[11.5px] text-slate-500">
          Note: Browser-queued offline submissions are stored locally on each citizen&apos;s device until connectivity returns and are flushed automatically with idempotent submission keys. Active reminder timings:{' '}
          <strong>
            {stats?.policy.first_reminder_hours ?? 24}h / {stats?.policy.second_reminder_hours ?? 48}h / {stats?.policy.human_attention_hours ?? 72}h
          </strong>{' '}
          (urgent: {stats?.policy.urgent_first_reminder_hours ?? 6}h / {stats?.policy.urgent_human_attention_hours ?? 24}h).
        </p>

        {showPolicy && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
            <p className="text-[12px] font-bold text-slate-800">Configurable Reminder Schedule (Hours)</p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-[11.5px]">
              {[
                { key: 'first_reminder_hours', label: '1st Reminder (h)' },
                { key: 'second_reminder_hours', label: '2nd Reminder (h)' },
                { key: 'human_attention_hours', label: 'Human Flag (h)' },
                { key: 'urgent_first_reminder_hours', label: 'Urgent 1st (h)' },
                { key: 'urgent_human_attention_hours', label: 'Urgent Flag (h)' },
              ].map((f) => (
                <label key={f.key} className="space-y-1 block">
                  <span className="font-semibold text-slate-600">{f.label}</span>
                  <input
                    type="number"
                    min={1}
                    value={(policyDraft as any)[f.key]}
                    onChange={(e) =>
                      setPolicyDraft((prev) => ({
                        ...prev,
                        [f.key]: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[12px]"
                  />
                </label>
              ))}
            </div>
            <GButton onClick={() => void savePolicy()} loading={saveBusy}>
              <Save className="w-3.5 h-3.5" /> Save Timings
            </GButton>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {['ALL', 'RESPONSE_PENDING', 'REMINDER_SENT', 'HUMAN_ATTENTION_REQUIRED', 'URGENT'].map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cx(
                'px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer',
                filter === f ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              )}
            >
              {f === 'ALL' ? 'All Cases' : f.replace(/_/g, ' ')}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="text-[12px] text-slate-500">Loading real-time monitoring rows...</p>
        ) : rows.length === 0 ? (
          <p className="text-[12px] text-slate-500 rounded-lg border border-dashed border-slate-200 px-3 py-2.5">
            No pending or escalated citizen response requests in this filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-bold">Grievance</th>
                  <th className="px-3 py-2 font-bold">Dept</th>
                  <th className="px-3 py-2 font-bold">Priority</th>
                  <th className="px-3 py-2 font-bold">Status</th>
                  <th className="px-3 py-2 font-bold">Waiting</th>
                  <th className="px-3 py-2 font-bold">Reminders</th>
                  <th className="px-3 py-2 font-bold">Requested Info</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.slice(0, 20).map((r) => (
                  <tr key={r.id} className={r.alert_banner ? 'bg-rose-50/50' : 'hover:bg-slate-50'}>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                      <Link href={`/admin/case/${encodeURIComponent(r.complaint_id)}`} className="hover:underline">
                        #{r.complaint_token}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{r.department_code || '—'}</td>
                    <td className="px-3 py-2 font-semibold">{r.complaint_priority}</td>
                    <td className="px-3 py-2">
                      <span className={cx('px-2 py-0.5 rounded-full text-[10.5px] font-bold border', r.alert_banner ? 'bg-rose-100 text-rose-800 border-rose-200' : 'bg-slate-100 text-slate-700 border-slate-200')}>
                        {r.alert_banner ? 'URGENT PENDING' : r.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-3 py-2 tabular-nums">{r.hours_waiting}h</td>
                    <td className="px-3 py-2 tabular-nums">{r.reminder_count}</td>
                    <td className="px-3 py-2 max-w-[260px] truncate text-slate-600">{r.requested_info}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Panel>
  );
}
