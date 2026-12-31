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
  ShieldCheck,
  UserCog,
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
  cc?: string | null;
  recipient_role: string | null;
  notification_type: string;
  subject: string;
  provider: string;
  provider_message_id: string | null;
  status: 'SENT' | 'FAILED' | 'PENDING' | 'SIMULATED' | 'SKIPPED_NO_OFFICER' | 'SKIPPED_NO_RECIPIENT';
  attempt_count: number;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
}

interface DeptContactRow {
  id: string;
  code: string;
  name: string;
  officer_name: string;
  officer_email: string;
  has_staff_account?: boolean;
  verified_at: string | null;
  token_expires_at: string | null;
  verification_status: 'NOT_CONFIGURED' | 'UNVERIFIED' | 'VERIFIED';
  updated_at: string;
}

interface OfficerContactRow {
  id: string;
  name: string;
  designation: string;
  department_id: string;
  department_code: string;
  department_name: string;
  configured_email: string;
  has_staff_account?: boolean;
  verified_at: string | null;
  verification_status: 'NOT_CONFIGURED' | 'UNVERIFIED' | 'VERIFIED';
}

interface NeedsOfficerRow {
  id: string;
  complaint_id: string;
  category: string;
  priority: string;
  status: string;
  department_name: string;
  department_code: string;
  assigned_officer_name: string | null;
  can_send_now: boolean;
  updated_at: string;
}

function VerificationPill({
  status,
  accountError,
  emailFailed,
  t,
}: {
  status: 'NOT_CONFIGURED' | 'UNVERIFIED' | 'VERIFIED';
  accountError?: string;
  emailFailed?: string;
  t: (k: string) => string;
}) {
  if (accountError) {
    return (
      <span
        title={accountError}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-red-50 text-red-700 border border-red-200"
      >
        <AlertTriangle className="w-3 h-3" /> Account creation failed
      </span>
    );
  }
  if (emailFailed) {
    return (
      <span
        title={emailFailed}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-red-50 text-red-700 border border-red-200"
      >
        <AlertTriangle className="w-3 h-3" /> Email delivery failed
      </span>
    );
  }
  if (status === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
        <CheckCircle2 className="w-3 h-3" /> {t('statusVerified')}
      </span>
    );
  }
  if (status === 'UNVERIFIED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
        <Clock className="w-3 h-3" /> Pending verification
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
      {t('statusNotConfigured')}
    </span>
  );
}

export default function EmailLogsView() {
  const { t } = useI18n();
  const [logs, setLogs] = useState<EmailLogRow[]>([]);
  const [counts, setCounts] = useState({
    SENT: 0,
    FAILED: 0,
    PENDING: 0,
    SIMULATED: 0,
    SKIPPED_NO_OFFICER: 0,
    TOTAL: 0,
  });
  const [providerStatus, setProviderStatus] = useState<any>(null);
  const [capUsage, setCapUsage] = useState<any>(null);
  const [departments, setDepartments] = useState<DeptContactRow[]>([]);
  const [officers, setOfficers] = useState<OfficerContactRow[]>([]);
  const [flaggedComplaints, setFlaggedComplaints] = useState<NeedsOfficerRow[]>([]);
  const [deptEdits, setDeptEdits] = useState<Record<string, { officer_name: string; officer_email: string }>>({});
  const [deptAccountErrors, setDeptAccountErrors] = useState<Record<string, string>>({});
  const [deptEmailErrors, setDeptEmailErrors] = useState<Record<string, string>>({});
  const [officerEdits, setOfficerEdits] = useState<Record<string, string>>({});

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [sendingNowId, setSendingNowId] = useState<string | null>(null);
  const [sendingTest, setSendingTest] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (typeFilter !== 'ALL') qs.set('type', typeFilter);
      if (search.trim()) qs.set('q', search.trim());

      const [logsRes, contactsRes] = await Promise.all([
        fetch(`/api/admin/emails?${qs.toString()}`, { cache: 'no-store' }),
        fetch('/api/admin/officer-contacts', { cache: 'no-store' }),
      ]);

      const logsData = await logsRes.json();
      if (!logsRes.ok) throw new Error(logsData.error || 'Failed to load email logs');
      setLogs(logsData.logs || []);
      setCounts(
        logsData.counts || { SENT: 0, FAILED: 0, PENDING: 0, SIMULATED: 0, SKIPPED_NO_OFFICER: 0, TOTAL: 0 }
      );
      setProviderStatus(logsData.providerStatus || null);
      setCapUsage(logsData.capUsage || null);

      if (contactsRes.ok) {
        const cData = await contactsRes.json();
        const depts: DeptContactRow[] = cData.departments || [];
        const offs: OfficerContactRow[] = cData.officers || [];
        setDepartments(depts);
        setOfficers(offs);
        setFlaggedComplaints(cData.needsOfficerComplaints || []);

        const dMap: Record<string, { officer_name: string; officer_email: string }> = {};
        for (const d of depts) {
          dMap[d.id] = { officer_name: d.officer_name || '', officer_email: d.officer_email || '' };
        }
        setDeptEdits(dMap);

        const oMap: Record<string, string> = {};
        for (const o of offs) {
          oMap[o.id] = o.configured_email || '';
        }
        setOfficerEdits(oMap);
      }
    } catch (e: any) {
      setErr(e?.message || 'Failed to load email console');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveDepartment = async (deptId: string) => {
    const draft = deptEdits[deptId];
    if (!draft) return;
    setSavingId(deptId);
    setErr('');
    setNotice('');
    setDeptAccountErrors((prev) => {
      const next = { ...prev };
      delete next[deptId];
      return next;
    });
    setDeptEmailErrors((prev) => {
      const next = { ...prev };
      delete next[deptId];
      return next;
    });
    try {
      const res = await fetch('/api/admin/officer-contacts', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType: 'department',
          departmentId: deptId,
          officerName: draft.officer_name,
          officerEmail: draft.officer_email,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.accountCreationFailed || res.status === 409) {
          setDeptAccountErrors((prev) => ({
            ...prev,
            [deptId]: data.error || 'Account creation failed',
          }));
        }
        throw new Error(data.error || 'Failed to save department contact');
      }

      if (data.emailResult?.status === 'FAILED') {
        setDeptEmailErrors((prev) => ({
          ...prev,
          [deptId]: data.emailResult?.error || 'Email delivery failed',
        }));
        setNotice(
          `Department assignment saved for ${data.department?.code}, but verification email delivery failed (${data.emailResult?.error || 'SMTP error'}). Use Resend Link after checking SMTP.`
        );
      } else if (data.account_action === 'CREATED') {
        setNotice(
          'Officer account created successfully. Department assignment saved and verification email sent.'
        );
      } else if (data.account_action === 'LINKED') {
        setNotice(
          data.emailResult
            ? 'Existing staff account linked to department. Assignment saved and verification email sent.'
            : 'Existing staff account linked to department and assignment saved.'
        );
      } else {
        setNotice(
          data.emailResult
            ? `Saved ${data.department?.code}. Verification email: ${data.emailResult.status} (${data.emailResult.provider}).`
            : `Saved ${data.department?.code} contact.`
        );
      }
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Save failed');
    } finally {
      setSavingId(null);
    }
  };

  const handleClearDepartment = async (deptId: string, deptCode: string) => {
    const dept = departments.find((d) => d.id === deptId);
    const hasSaved = Boolean(dept?.officer_email || dept?.officer_name);
    if (
      hasSaved &&
      typeof window !== 'undefined' &&
      !window.confirm(`Clear the assigned officer for ${deptCode}?`)
    ) {
      return;
    }
    setSavingId(deptId);
    setErr('');
    setNotice('');
    setDeptAccountErrors((prev) => {
      const next = { ...prev };
      delete next[deptId];
      return next;
    });
    setDeptEmailErrors((prev) => {
      const next = { ...prev };
      delete next[deptId];
      return next;
    });
    try {
      const res = await fetch('/api/admin/officer-contacts', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType: 'department',
          departmentId: deptId,
          officerName: '',
          officerEmail: '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to clear department officer');
      setNotice(`Cleared primary officer assignment for ${deptCode}.`);
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Clear failed');
    } finally {
      setSavingId(null);
    }
  };

  const handleResendVerify = async (targetType: 'department' | 'officer', targetId: string) => {
    setSavingId(targetId);
    setErr('');
    setNotice('');
    try {
      const payload =
        targetType === 'department'
          ? { targetType, departmentId: targetId, action: 'RESEND_VERIFY' }
          : { targetType, officerId: targetId, action: 'RESEND_VERIFY' };
      const res = await fetch('/api/admin/officer-contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to resend verification email');
      setNotice(
        `Verification link queued (${data.emailResult?.status || 'SIMULATED'} via ${data.emailResult?.provider || 'provider'}).`
      );
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Resend failed');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveOfficer = async (officerId: string) => {
    setSavingId(officerId);
    setErr('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/officer-contacts', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType: 'officer',
          officerId,
          configuredEmail: officerEdits[officerId] || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save officer email');
      setNotice(
        data.emailResult
          ? `Officer email updated. Verification link: ${data.emailResult.status} (${data.emailResult.provider}).`
          : 'Officer contact updated.'
      );
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Save failed');
    } finally {
      setSavingId(null);
    }
  };

  const handleRetry = async (logId: string) => {
    setRetryingId(logId);
    setErr('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RETRY', logId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Retry failed');
      setNotice(
        data.result?.deduplicated
          ? `Already handled (${data.result.status}); no duplicate sent.`
          : `Retry outcome: ${data.result?.status || 'DONE'}`
      );
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Retry failed');
    } finally {
      setRetryingId(null);
    }
  };

  const handleSendNow = async (complaintId: string) => {
    setSendingNowId(complaintId);
    setErr('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SEND_NOW', complaintId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Send now failed');
      setNotice(`Send now outcome: ${data.result?.status} (${data.result?.provider}).`);
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Send now failed');
    } finally {
      setSendingNowId(null);
    }
  };

  const handleTestSend = async () => {
    setSendingTest(true);
    setErr('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'TEST_SEND' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Test email failed');
      const st = data.result?.status || 'UNKNOWN';
      setNotice(
        `Admin Test Result: ${st} (${data.result?.provider || 'provider'})${
          data.result?.error ? ` — ${data.result.error}` : ''
        }`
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
            <div className="flex flex-wrap items-center gap-2.5">
              <Mail className="w-4 h-4 text-orange-600" />
              <span className="font-bold text-slate-900">
                Mode: <span className="font-mono uppercase">{providerStatus.mode}</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-bold text-[10.5px] border ${
                  providerStatus.mode === 'real' && providerStatus.configured
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {providerStatus.mode === 'real' && providerStatus.configured
                  ? t('emailModeReal')
                  : t('emailModeSimulated')}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                ADMIN_NOTIFICATION_EMAIL: {providerStatus.adminEmailConfigured ? 'SET' : 'NOT SET'}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                SMTP: {providerStatus.smtpConfigured ? 'CONFIGURED' : 'NOT SET'}
              </span>
              {capUsage && (
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px]">
                  Caps ({capUsage.capsApply ? 'real' : 'sim-uncapped'}): Daily {capUsage.counts.dailySent}/{capUsage.limits.dailyMax} · Citizen/day {capUsage.counts.citizenDailySent}/{capUsage.limits.citizenDailyMax} · Citizen/hr {capUsage.counts.citizenHourlySent}/{capUsage.limits.citizenHourlyMax} · Signup/hr {capUsage.counts.registrationHourlySent}/{capUsage.limits.registrationHourlyMax}
                </span>
              )}
              {providerStatus.reason && <span className="text-slate-500">{providerStatus.reason}</span>}
            </div>

            <GButton
              type="button"
              onClick={handleTestSend}
              disabled={sendingTest || !providerStatus.adminEmailConfigured}
            >
              <Send className="w-3.5 h-3.5" /> {sendingTest ? 'Sending...' : 'Test Admin Email'}
            </GButton>
          </div>
        )}

        {notice && (
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-800">
            {notice}
          </div>
        )}
        {err && <GError message={err} onRetry={load} />}

        {/* FEATURE 2: Department & Officer Contact Settings */}
        <Panel className="p-5 mb-5 border-slate-200 bg-white">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <UserCog className="w-4 h-4 text-[#1D4E89]" /> {t('officerSettingsTitle')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{t('officerSettingsSub')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="px-2.5 py-1 rounded-full bg-blue-50 text-[#1D4E89] border border-blue-200">
                {departments.length} Departments
              </span>
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                {departments.filter((d) => d.verification_status === 'VERIFIED').length} Verified
              </span>
              <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                {departments.filter((d) => d.verification_status === 'UNVERIFIED').length} Unverified
              </span>
            </div>
          </div>

          {/* Desktop Table View */}
          <div className="hidden lg:block overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-blue-50/70 border-b border-slate-200 text-[10.5px] uppercase tracking-wider text-[#1D4E89]">
                <tr>
                  <th className="px-3.5 py-2.5">Department</th>
                  <th className="px-3.5 py-2.5">Primary Officer Name</th>
                  <th className="px-3.5 py-2.5">Official Email Address</th>
                  <th className="px-3.5 py-2.5">Verification</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {departments.map((d) => {
                  const draft = deptEdits[d.id] || { officer_name: '', officer_email: '' };
                  const isDirty =
                    draft.officer_name.trim() !== (d.officer_name || '').trim() ||
                    draft.officer_email.trim().toLowerCase() !== (d.officer_email || '').trim().toLowerCase();
                  return (
                    <tr key={d.id} className="hover:bg-blue-50/20 transition-colors">
                      <td className="px-3.5 py-3 align-top">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10.5px] font-bold bg-blue-50 text-[#1D4E89] border border-blue-200 px-2 py-0.5 rounded">
                            {d.code}
                          </span>
                          <span className="font-semibold text-slate-900">{d.name}</span>
                        </div>
                        {d.officer_email && (
                          <p className="text-[10.5px] text-slate-500 mt-1">
                            Current: <span className="font-medium text-slate-700">{d.officer_name || 'Duty Officer'}</span>
                          </p>
                        )}
                      </td>
                      <td className="px-3.5 py-3 align-top w-48">
                        <input
                          type="text"
                          value={draft.officer_name}
                          onChange={(e) =>
                            setDeptEdits((prev) => ({
                              ...prev,
                              [d.id]: { ...draft, officer_name: e.target.value },
                            }))
                          }
                          placeholder="Primary officer name"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-[#1D4E89]"
                        />
                      </td>
                      <td className="px-3.5 py-3 align-top">
                        <input
                          type="email"
                          value={draft.officer_email}
                          onChange={(e) =>
                            setDeptEdits((prev) => ({
                              ...prev,
                              [d.id]: { ...draft, officer_email: e.target.value },
                            }))
                          }
                          placeholder="officer@municipality.gov.in"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-[#1D4E89]"
                        />
                        {d.officer_email.trim() !== '' && d.has_staff_account === true && (
                          <p className="text-[10.5px] text-emerald-700 mt-1 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>Staff login account linked</span>
                          </p>
                        )}
                        {d.officer_email.trim() !== '' && d.has_staff_account === false && (
                          <p className="text-[10.5px] text-amber-700 mt-1 flex items-start gap-1">
                            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{t('officerNeedsStaffLoginNote')}</span>
                          </p>
                        )}
                      </td>
                      <td className="px-3.5 py-3 align-top whitespace-nowrap">
                        <VerificationPill
                          status={d.verification_status}
                          accountError={deptAccountErrors[d.id]}
                          emailFailed={deptEmailErrors[d.id]}
                          t={t}
                        />
                        {deptAccountErrors[d.id] && (
                          <p className="text-[10px] text-red-700 mt-1 max-w-[180px] whitespace-normal">
                            {deptAccountErrors[d.id]}
                          </p>
                        )}
                        {deptEmailErrors[d.id] && (
                          <p className="text-[10px] text-red-700 mt-1 max-w-[180px] whitespace-normal">
                            {deptEmailErrors[d.id]}
                          </p>
                        )}
                        {d.verified_at && (
                          <p className="text-[10px] text-slate-500 mt-1">
                            Verified {new Date(d.verified_at).toLocaleDateString()}
                          </p>
                        )}
                        {isDirty && (
                          <p className="text-[10px] text-[#1D4E89] font-semibold mt-1">
                            Unsaved changes
                          </p>
                        )}
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <GButton
                            variant="primary"
                            disabled={savingId === d.id}
                            onClick={() => handleSaveDepartment(d.id)}
                          >
                            {savingId === d.id ? '...' : t('saveAndVerifyLabel')}
                          </GButton>
                          <GButton
                            variant="outline"
                            disabled={savingId === d.id || !d.officer_email?.trim()}
                            onClick={() => handleResendVerify('department', d.id)}
                          >
                            {t('resendVerifyLabel')}
                          </GButton>
                          <GButton
                            variant="outline"
                            disabled={
                              savingId === d.id ||
                              (!d.officer_email &&
                                !d.officer_name &&
                                !draft.officer_email &&
                                !draft.officer_name)
                            }
                            onClick={() => handleClearDepartment(d.id, d.code)}
                          >
                            Clear
                          </GButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Card View */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
            {departments.map((d) => {
              const draft = deptEdits[d.id] || { officer_name: '', officer_email: '' };
              return (
                <div
                  key={d.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/40 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[10px] font-bold bg-blue-50 text-[#1D4E89] border border-blue-200 px-1.5 py-0.5 rounded">
                        {d.code}
                      </span>
                      <p className="text-xs font-bold text-slate-900 mt-1">{d.name}</p>
                    </div>
                    <VerificationPill
                      status={d.verification_status}
                      accountError={deptAccountErrors[d.id]}
                      emailFailed={deptEmailErrors[d.id]}
                      t={t}
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                      Primary Officer Name
                    </label>
                    <input
                      type="text"
                      value={draft.officer_name}
                      onChange={(e) =>
                        setDeptEdits((prev) => ({
                          ...prev,
                          [d.id]: { ...draft, officer_name: e.target.value },
                        }))
                      }
                      placeholder="Primary officer name"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                      Official Email Address
                    </label>
                    <input
                      type="email"
                      value={draft.officer_email}
                      onChange={(e) =>
                        setDeptEdits((prev) => ({
                          ...prev,
                          [d.id]: { ...draft, officer_email: e.target.value },
                        }))
                      }
                      placeholder="officer@municipality.gov.in"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                    />
                    {d.officer_email.trim() !== '' && d.has_staff_account === false && (
                      <p className="text-[10.5px] text-amber-700 mt-1 flex items-start gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                        <span>{t('officerNeedsStaffLoginNote')}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <GButton
                      variant="primary"
                      disabled={savingId === d.id}
                      onClick={() => handleSaveDepartment(d.id)}
                    >
                      {savingId === d.id ? '...' : t('saveAndVerifyLabel')}
                    </GButton>
                    <GButton
                      variant="outline"
                      disabled={savingId === d.id || !d.officer_email?.trim()}
                      onClick={() => handleResendVerify('department', d.id)}
                    >
                      {t('resendVerifyLabel')}
                    </GButton>
                    <GButton
                      variant="outline"
                      disabled={
                        savingId === d.id ||
                        (!d.officer_email &&
                          !d.officer_name &&
                          !draft.officer_email &&
                          !draft.officer_name)
                      }
                      onClick={() => handleClearDepartment(d.id, d.code)}
                    >
                      Clear
                    </GButton>
                  </div>
                </div>
              );
            })}
          </div>

          {officers.length > 0 && (
            <div className="mt-4 pt-4 border-t border-slate-100">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                Individual Assigned Officers (Direct Assignment Emails)
              </p>
              <div className="grid md:grid-cols-2 gap-2.5">
                {officers.map((o) => (
                  <div
                    key={o.id}
                    className="rounded-xl border border-slate-200 p-2.5 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {o.name} <span className="font-mono text-[10.5px] text-slate-500">({o.department_code})</span>
                      </p>
                      <p className="text-[11px] text-slate-500">{o.designation}</p>
                    </div>
                    <div className="flex items-center gap-1.5 flex-1 justify-end min-w-[240px]">
                      <VerificationPill status={o.verification_status} t={t} />
                      <input
                        type="email"
                        value={officerEdits[o.id] ?? ''}
                        onChange={(e) => setOfficerEdits((prev) => ({ ...prev, [o.id]: e.target.value }))}
                        placeholder="officer@domain.com"
                        className="px-2 py-1 rounded border border-slate-200 text-xs font-mono w-44 bg-white"
                      />
                      <GButton
                        variant="outline"
                        disabled={savingId === o.id}
                        onClick={() => handleSaveOfficer(o.id)}
                      >
                        {t('save')}
                      </GButton>
                    </div>
                    {o.configured_email.trim() !== '' && o.has_staff_account === false && (
                      <p className="w-full text-[10.5px] text-amber-700 flex items-start gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                        <span>{t('officerNeedsStaffLoginNote')}</span>
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>

        {/* FEATURE 3: Flagged "Needs officer" Complaints + Manual Send Now */}
        {flaggedComplaints.length > 0 && (
          <Panel className="p-4 mb-5 border-amber-300 bg-amber-50/40">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-bold text-amber-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" /> {t('needsOfficerFlag')} ({flaggedComplaints.length})
              </h2>
            </div>
            <div className="space-y-2">
              {flaggedComplaints.map((fc) => (
                <div
                  key={fc.id}
                  className="rounded-xl bg-white border border-amber-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <Link
                      href={`/admin/case/${fc.id}`}
                      className="font-mono font-bold text-orange-700 hover:underline mr-2"
                    >
                      {fc.complaint_id}
                    </Link>
                    <span className="font-semibold text-slate-900">{fc.category}</span>
                    <span className="text-slate-500 ml-2">
                      · {fc.department_name} {fc.assigned_officer_name ? `(${fc.assigned_officer_name})` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {!fc.can_send_now && (
                      <span className="text-[11px] text-amber-700 font-semibold">
                        Verify officer/department email above first
                      </span>
                    )}
                    <GButton
                      disabled={!fc.can_send_now || sendingNowId === fc.id}
                      onClick={() => handleSendNow(fc.id)}
                    >
                      <Send className="w-3 h-3" /> {sendingNowId === fc.id ? '...' : t('sendNowLabel')}
                    </GButton>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
          <Kpi label="Sent (Real)" value={counts.SENT} icon={<CheckCircle2 className="w-4 h-4" />} tone="green" />
          <Kpi label="Simulated" value={counts.SIMULATED} icon={<Clock className="w-4 h-4" />} tone="amber" />
          <Kpi label="Failed" value={counts.FAILED} icon={<AlertTriangle className="w-4 h-4" />} tone="red" />
          <Kpi
            label={t('skippedNoOfficerLabel')}
            value={counts.SKIPPED_NO_OFFICER}
            icon={<ShieldCheck className="w-4 h-4" />}
          />
          <Kpi label="Total Logged" value={counts.TOTAL} icon={<Mail className="w-4 h-4" />} />
        </div>

        <Panel className="p-4 mb-5">
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <GInput
                className="pl-9"
                placeholder="Search recipient, CC, token, subject..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <GSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">All Delivery Statuses</option>
              <option value="SENT">SENT</option>
              <option value="SIMULATED">SIMULATED</option>
              <option value="FAILED">FAILED</option>
              <option value="SKIPPED_NO_OFFICER">SKIPPED_NO_OFFICER</option>
              <option value="SKIPPED_NO_RECIPIENT">{t('skippedNoRecipientLabel')}</option>
              <option value="PENDING">PENDING</option>
            </GSelect>
            <GSelect value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="ALL">All Event Types</option>
              <option value="NEW_COMPLAINT">NEW_COMPLAINT</option>
              <option value="NEW_COMPLAINT_OFFICER">{t('emailTypeNewComplaintOfficer')}</option>
              <option value="ASSIGN_DEPARTMENT">ASSIGN_DEPARTMENT</option>
              <option value="ASSIGN_OFFICER">ASSIGN_OFFICER</option>
              <option value="OFFICER_VERIFY">OFFICER_VERIFY</option>
              <option value="OFFICER_BACKLOG_SUMMARY">{t('emailTypeOfficerBacklog')}</option>
              <option value="COMPLAINT_RECEIVED_CITIZEN">{t('emailTypeCitizenReceived')}</option>
              <option value="COMPLAINT_STATUS_CITIZEN">{t('emailTypeCitizenStatus')}</option>
              <option value="REGISTRATION_CITIZEN">{t('emailTypeCitizenRegistration')}</option>
            </GSelect>
          </div>
        </Panel>

        {loading ? (
          <GLoading rows={6} />
        ) : logs.length === 0 ? (
          <Panel>
            <GEmpty
              icon={<Mail className="w-5 h-5" />}
              title="No email logs found"
              hint="Register or assign a grievance to view email notification logs."
            />
          </Panel>
        ) : (
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[960px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2.5">Recipient / CC</th>
                    <th className="px-3.5 py-2.5">Event Type</th>
                    <th className="px-3.5 py-2.5">Complaint</th>
                    <th className="px-3.5 py-2.5">Status & Mode</th>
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
                        {row.cc && (
                          <div className="text-[10.5px] text-slate-500">
                            {t('ccLabel')}: {row.cc}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="font-mono font-semibold text-slate-800">{row.notification_type}</span>
                        <div className="text-[10.5px] text-slate-500 truncate max-w-[230px]">{row.subject}</div>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono">
                        {row.complaint_id ? (
                          <Link
                            href={`/admin/case/${row.complaint_id}`}
                            className="text-orange-700 hover:underline font-bold"
                          >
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
                                : row.status === 'SKIPPED_NO_OFFICER'
                                  ? 'bg-orange-50 text-orange-800 border-orange-200'
                                  : row.status === 'SKIPPED_NO_RECIPIENT'
                                    ? 'bg-slate-100 text-slate-700 border-slate-300'
                                    : row.status === 'PENDING'
                                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {row.status}
                        </span>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          <span className="font-bold">
                            {row.provider === 'simulated' || row.status === 'SIMULATED' ? 'Simulated' : 'Real'}
                          </span>{' '}
                          ({row.provider}) · attempts: {row.attempt_count}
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
