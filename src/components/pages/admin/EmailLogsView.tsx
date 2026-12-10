'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Mail,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
} from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from './shared';
import { GButton, GEmpty, GError, GInput, GLoading, GSelect, Kpi, PageTitle, Panel } from '@/components/gov-ui';
import { useI18n } from '@/lib/i18n';
import { fmtDate } from '@/lib/ui-helpers';

interface EmailLogRow {
  id: string;
  complaint_id: string | null;
  complaint_token: string | null;
  recipient_email: string;
  recipient_role: string | null;
  notification_type: string;
  subject: string;
  provider: string;
  provider_message_id: string | null;
  status: 'SENT' | 'FAILED' | 'PENDING' | 'SIMULATED';
  attempt_count: number;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
}

export default function EmailLogsView() {
  const { t } = useI18n();
  const [logs, setLogs] = useState<EmailLogRow[]>([]);
  const [counts, setCounts] = useState({ SENT: 0, FAILED: 0, PENDING: 0, SIMULATED: 0, TOTAL: 0 });
  const [providerStatus, setProviderStatus] = useState<any>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [testEmail, setTestEmail] = useState('');
  const [testNotice, setTestNotice] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (typeFilter !== 'ALL') qs.set('type', typeFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await fetch(`/api/admin/emails?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load email logs');
      setLogs(data.logs || []);
      setCounts(data.counts || { SENT: 0, FAILED: 0, PENDING: 0, SIMULATED: 0, TOTAL: 0 });
      setProviderStatus(data.providerStatus || null);
    } catch (e: any) {
      setErr(e?.message || 'Failed to load email logs');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRetry = async (logId: string) => {
    setRetryingId(logId);
    setErr('');
    try {
      const res = await fetch('/api/admin/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RETRY', logId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Retry failed');
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Retry failed');
    } finally {
      setRetryingId(null);
    }
  };

  const handleTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testEmail.trim()) return;
    setSendingTest(true);
    setTestNotice('');
    setErr('');
    try {
      const res = await fetch('/api/admin/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'TEST_SEND', recipientEmail: testEmail.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Test email failed');
      const st = data.result?.status || 'UNKNOWN';
      setTestNotice(
        `Result: ${st} via ${data.result?.provider || 'provider'}${
          data.result?.providerMessageId ? ` (ID: ${data.result.providerMessageId})` : ''
        }${data.result?.error ? ` — ${data.result.error}` : ''}`
      );
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Test send failed');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <AdminShell>
      <AccessGate module="emails">
        <PageTitle
          title={t('emailLogsTitle')}
          sub={t('emailLogsSub')}
          right={
            <GButton variant="outline" onClick={load}>
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </GButton>
          }
        />

        {providerStatus && (
          <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <Mail className="w-4 h-4 text-orange-600" />
              <span className="font-bold text-slate-900">
                Active Provider: <span className="font-mono uppercase">{providerStatus.provider}</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-bold text-[10.5px] border ${
                  providerStatus.configured
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {providerStatus.configured ? 'LIVE DELIVERY ACTIVE' : 'SIMULATED MODE'}
              </span>
              {providerStatus.reason && <span className="text-slate-500">{providerStatus.reason}</span>}
            </div>

            <form onSubmit={handleTestSend} className="flex items-center gap-2">
              <input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="Verify recipient email..."
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-56"
              />
              <GButton type="submit" disabled={sendingTest || !testEmail.trim()}>
                <Send className="w-3.5 h-3.5" /> {sendingTest ? 'Sending...' : 'Send Test'}
              </GButton>
            </form>
          </div>
        )}

        {testNotice && (
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-800">
            {testNotice}
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <Kpi label="Sent (Confirmed)" value={counts.SENT} icon={<CheckCircle2 className="w-4 h-4" />} tone="green" />
          <Kpi label="Simulated" value={counts.SIMULATED} icon={<Clock className="w-4 h-4" />} tone="amber" />
          <Kpi label="Failed" value={counts.FAILED} icon={<AlertTriangle className="w-4 h-4" />} tone="red" />
          <Kpi label="Total Logged" value={counts.TOTAL} icon={<Mail className="w-4 h-4" />} />
        </div>

        <Panel className="p-4 mb-5">
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <GInput
                className="pl-9"
                placeholder="Search recipient, token, subject..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <GSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">All Delivery Statuses</option>
              <option value="SENT">SENT</option>
              <option value="FAILED">FAILED</option>
              <option value="PENDING">PENDING</option>
              <option value="SIMULATED">SIMULATED</option>
            </GSelect>
            <GSelect value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="ALL">All Notification Types</option>
              <option value="REGISTRATION_CONFIRMATION">Registration Confirmation</option>
              <option value="STATUS_UPDATE">Status Update</option>
              <option value="OFFICER_ASSIGNMENT">Officer Assignment</option>
              <option value="RESOLUTION_NOTIFICATION">Resolution Notification</option>
            </GSelect>
          </div>
        </Panel>

        {err && <GError message={err} onRetry={load} />}

        {loading ? (
          <GLoading rows={6} />
        ) : logs.length === 0 ? (
          <Panel>
            <GEmpty
              icon={<Mail className="w-5 h-5" />}
              title="No email logs found"
              hint="Register, assign, update, or resolve a grievance to generate tracked email logs."
            />
          </Panel>
        ) : (
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[920px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2.5">Recipient</th>
                    <th className="px-3.5 py-2.5">Notification Type</th>
                    <th className="px-3.5 py-2.5">Complaint</th>
                    <th className="px-3.5 py-2.5">Status</th>
                    <th className="px-3.5 py-2.5">Timestamp</th>
                    <th className="px-3.5 py-2.5">Failure / Details</th>
                    <th className="px-3.5 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-slate-900">{row.recipient_email}</div>
                        <div className="text-[10.5px] text-slate-500">{row.recipient_role || 'USER'}</div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="font-mono font-semibold text-slate-800">{row.notification_type}</span>
                        <div className="text-[10.5px] text-slate-500 truncate max-w-[230px]">{row.subject}</div>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono">
                        {row.complaint_id ? (
                          <Link href={`/admin/case/${row.complaint_id}`} className="text-orange-700 hover:underline font-bold">
                            {row.complaint_token || row.complaint_id}
                          </Link>
                        ) : (
                          <span className="text-slate-400">{row.complaint_token || '—'}</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold text-[10.5px] border ${
                            row.status === 'SENT'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : row.status === 'FAILED'
                              ? 'bg-rose-50 text-rose-800 border-rose-200'
                              : row.status === 'PENDING'
                              ? 'bg-blue-50 text-blue-800 border-blue-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {row.status}
                        </span>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {row.provider} · attempts: {row.attempt_count}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-600">{fmtDate(row.sent_at || row.created_at)}</td>
                      <td className="px-3.5 py-2.5 max-w-[240px]">
                        {row.error_message ? (
                          <span className="text-rose-700 flex items-start gap-1 text-[11px]">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span className="break-words">{row.error_message}</span>
                          </span>
                        ) : row.provider_message_id ? (
                          <span className="font-mono text-[10.5px] text-slate-500">ID: {row.provider_message_id}</span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        {row.status === 'FAILED' && (
                          <GButton
                            variant="outline"
                            disabled={retryingId === row.id}
                            onClick={() => handleRetry(row.id)}
                          >
                            {retryingId === row.id ? '...' : t('retryEmailLabel')}
                          </GButton>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </AccessGate>
    </AdminShell>
  );
}
