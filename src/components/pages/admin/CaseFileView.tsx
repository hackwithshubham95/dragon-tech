'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarClock,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  ImagePlus,
  IndianRupee,
  Mail,
  MapPin,
  MessageSquarePlus,
  Phone,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';
import { fileToBase64, validateClientImageFile } from '@/components/SmartEvidenceUpload';
import {
  apiGet,
  apiSend,
  type Approval,
  type Feedback,
  type GEvent,
  type Grievance,
  type Inspection,
  type WorkUpdateRecord,
} from '@/lib/ui-api';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { useGov } from '@/context/GovContext';
import { pii, redressalState } from '@/lib/gov';
import { StateBadge } from '@/components/gov-ui';
import { Badge, Button, Card, ErrorNote, Spinner, Textarea, cx } from '@/components/ui';
import { PriorityBadge, SlaBar, StageTrack, StatusBadge, TimelineList } from '@/components/cases';
import { fmtDate, fmtMoney } from '@/lib/ui-helpers';
import AdminShell from '@/components/AdminShell';
import ExplainabilityPanel from '@/components/ExplainabilityPanel';
import WorkUpdateModal from '@/components/WorkUpdateModal';
import WorkUpdatesCard from '@/components/WorkUpdatesCard';
import FeedbackFollowupCard from '@/components/FeedbackFollowupCard';
import CitizenResponseMonitoringPanel from '@/components/CitizenResponseMonitoringPanel';
import TaskDependenciesCard from '@/components/TaskDependenciesCard';
import { AccessGate } from './shared';
import { canRoleAction, defaultDashboardForDesignation, isReadOnly } from '@/lib/roles';
import { useSmartAutoRefresh } from '@/lib/use-smart-auto-refresh';

export default function CaseFileView({ id }: { id: string }) {
  const { t, pick, tCategory, tDesignation } = useI18n();
  const { profile, designation } = useAuth();
  const meta = useMeta();
  const { maskPII } = useGov();
  const canEmailAdmin = canRoleAction(designation, 'email_admin');
  const effectiveMaskPII = canRoleAction(designation, 'unmask_pii') ? maskPII : true;
  const homeHref = defaultDashboardForDesignation(designation);

  const [g, setG] = useState<Grievance | null>(null);
  const [events, setEvents] = useState<GEvent[]>([]);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [fb, setFb] = useState<Feedback[]>([]);
  const [tracePkg, setTracePkg] = useState<any>(null);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [emailBusyId, setEmailBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyErr, setVerifyErr] = useState('');
  const [completionFile, setCompletionFile] = useState<File | null>(null);
  const [completionPreview, setCompletionPreview] = useState('');
  const [completionNote, setCompletionNote] = useState('');
  const [completionBusy, setCompletionBusy] = useState(false);
  const [completionErr, setCompletionErr] = useState('');
  const [completionMsg, setCompletionMsg] = useState('');
  const [workUpdates, setWorkUpdates] = useState<WorkUpdateRecord[]>([]);
  const [workUpdateOpen, setWorkUpdateOpen] = useState(false);
  const [updateToast, setUpdateToast] = useState('');
  const canUpdateWork = canRoleAction(designation, 'update_progress');
  const [overrideSev, setOverrideSev] = useState<'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'>('MEDIUM');
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideMsg, setOverrideMsg] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setErr('');
    }
    try {
      const [rows, ev, ins, ap, f, traceRes, emailsRes, updatesRes] = await Promise.all([
        apiGet<Grievance[]>('grievances', { id }),
        apiGet<GEvent[]>('events', { grievance_id: id }).catch(() => (silent ? null : [])),
        apiGet<Inspection[]>('inspections', { grievance_id: id }).catch(() => (silent ? null : [])),
        apiGet<Approval[]>('approvals', { grievance_id: id }).catch(() => (silent ? null : [])),
        apiGet<Feedback[]>('feedback', { grievance_id: id }).catch(() => (silent ? null : [])),
        fetch(`/api/complaints/${encodeURIComponent(id)}/trace?view=OFFICER`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        canEmailAdmin
          ? fetch(`/api/admin/emails?complaint_id=${encodeURIComponent(id)}`, { cache: 'no-store' })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
        fetch(`/api/complaints/${encodeURIComponent(id)}/work-update`, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      if (rows[0] || !silent) setG(rows[0] || null);
      if (ev !== null) setEvents(ev);
      if (ins !== null) setInspections(ins);
      if (ap !== null) setApprovals(ap);
      if (f !== null) setFb(f);
      if (traceRes?.audit || !silent) setTracePkg(traceRes?.audit || null);
      if (emailsRes?.logs || !silent) setEmailLogs(emailsRes?.logs || []);
      if (Array.isArray(updatesRes?.updates)) setWorkUpdates(updatesRes.updates);
    } catch (e) {
      if (!silent) {
        setErr(e instanceof Error ? e.message : t('error'));
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [id, t, canEmailAdmin]);

  useEffect(() => {
    load(false);
  }, [load]);

  useSmartAutoRefresh(() => load(true), {
    enabled: Boolean(id),
    paused: busy || Boolean(emailBusyId) || verifyBusy || completionBusy || workUpdateOpen,
  });

  useEffect(() => {
    return () => {
      if (completionPreview && completionPreview.startsWith('blob:')) {
        URL.revokeObjectURL(completionPreview);
      }
    };
  }, [completionPreview]);

  const clearCompletionSelection = () => {
    if (completionPreview && completionPreview.startsWith('blob:')) {
      URL.revokeObjectURL(completionPreview);
    }
    setCompletionFile(null);
    setCompletionPreview('');
    setCompletionErr('');
  };

  const handleCompletionFileSelect = (file: File | null) => {
    setCompletionErr('');
    setCompletionMsg('');
    if (!file) {
      clearCompletionSelection();
      return;
    }
    const validationError = validateClientImageFile(file);
    if (validationError) {
      setCompletionErr(validationError);
      return;
    }
    if (completionPreview && completionPreview.startsWith('blob:')) {
      URL.revokeObjectURL(completionPreview);
    }
    setCompletionFile(file);
    setCompletionPreview(URL.createObjectURL(file));
  };

  const uploadCompletionPhoto = async () => {
    if (!g || !completionFile) return;
    setCompletionBusy(true);
    setCompletionErr('');
    setCompletionMsg('');
    try {
      const fileBase64 = await fileToBase64(completionFile);
      const res = await fetch(`/api/complaints/${encodeURIComponent(g.id)}/completion-photo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64,
          fileName: completionFile.name,
          contentType: completionFile.type || 'image/jpeg',
          note: completionNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setCompletionErr(data?.error || 'Could not upload or verify completion photo.');
        return;
      }
      const verdict = data?.verification?.verdict || 'UNCERTAIN';
      const summary = data?.verification?.summary || 'Completion photo uploaded and analyzed.';
      setCompletionMsg(`Verification verdict: ${verdict}. ${summary}`);
      clearCompletionSelection();
      setCompletionNote('');
      await load(true);
    } catch (e) {
      setCompletionErr(e instanceof Error ? e.message : 'Completion photo upload failed.');
    } finally {
      setCompletionBusy(false);
    }
  };

  const runAiPhotoVerification = async () => {
    if (!g) return;
    setVerifyBusy(true);
    setVerifyErr('');
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(g.id)}/verify-evidence`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setVerifyErr(data?.error || 'Could not run AI photo verification.');
        return;
      }
      await load(true);
    } catch (e) {
      setVerifyErr(e instanceof Error ? e.message : 'Verification request failed.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const addNote = async () => {
    if (!g || note.trim().length < 3) return;
    setBusy(true);
    try {
      await apiSend('events', 'POST', {
        grievance_id: g.id,
        stage: g.stage,
        action: 'note',
        actor_name: profile?.full_name || 'Official',
        actor_role: designation,
        remarks: note.trim(),
      });
      setNote('');
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  const canOverrideSeverity = ['admin', 'senior_officer', 'supervisor'].includes(designation);

  const submitOverride = async () => {
    if (!g || overrideReason.trim().length < 4) return;
    setBusy(true);
    setOverrideMsg('');
    setErr('');
    try {
      await apiSend('grievances', 'PUT', {
        id: g.id,
        severity_override: {
          severity: overrideSev,
          reason: overrideReason.trim(),
        },
      });
      setOverrideReason('');
      setOverrideMsg(`Severity updated to ${overrideSev} and logged in AuditLog.`);
      await load(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Override failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <AdminShell>
        <Spinner label={t('loading')} />
      </AdminShell>
    );
  }

  if (!g) {
    return (
      <AdminShell>
        <Card className="p-10 text-center">
          <p className="font-display text-lg">{t('noData')}</p>
          <Link href={homeHref} className="inline-block mt-4">
            <Button variant="outline">{t('navOverview')}</Button>
          </Link>
        </Card>
      </AdminShell>
    );
  }

  const readOnly = isReadOnly(designation);
  const restricted = Boolean(g.sensitive_redacted);

  return (
    <AdminShell>
      <AccessGate module="grid">
      <div className="max-w-6xl mx-auto space-y-5">
        <Link href={homeHref} className="inline-flex items-center gap-1.5 text-[13px] font-bold text-muted hover:text-brand">
          <ArrowLeft className="w-4 h-4" /> Back to workspace
        </Link>

        {err && <ErrorNote message={err} onRetry={() => load(false)} />}
        {updateToast && (
          <div className="rounded-xl border border-green-300 bg-green-50 text-green-800 px-4 py-2.5 text-[13px] font-semibold">
            {updateToast}
          </div>
        )}

        {restricted ? (
          <Card className="p-5 sm:p-7 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[12px] font-bold text-brand bg-brand-50 px-2.5 py-1 rounded-lg">{g.token}</span>
              <StatusBadge status={g.status} />
              <PriorityBadge priority={g.priority} />
              <StateBadge tone={redressalState(g).tone}>{redressalState(g).label}</StateBadge>
            </div>
            <h1 className="font-display text-[22px] sm:text-[26px] leading-tight">Restricted sensitive case</h1>
            <p className="text-[13.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3.5">
              Detailed grievance text, citizen identity, evidence, timeline notes, and trace details are restricted to Department Supervisor, Senior Officer, or Admin roles.
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-line p-3">
                <p className="text-[10.5px] uppercase tracking-wider text-muted font-bold flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5" /> {t('slaPromise')}
                </p>
                <p className="text-[13px] font-semibold mt-1">{fmtDate(g.due_at)}</p>
              </div>
              <div className="rounded-xl border border-line p-3">
                <p className="text-[10.5px] uppercase tracking-wider text-muted font-bold">Policy status</p>
                <p className="text-[13px] font-semibold mt-1">Restricted oversight</p>
              </div>
            </div>
            <SlaBar g={g} />
          </Card>
        ) : (
        <>

        <Card className="p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="font-mono text-[12px] font-bold text-brand bg-brand-50 px-2.5 py-1 rounded-lg">{g.token}</span>
            <StatusBadge status={g.status} />
            <PriorityBadge priority={g.priority} />
            {g.needs_officer && (
              <Badge tone="bg-amber-50 text-amber-800 border-amber-300">{t('needsOfficerFlag')}</Badge>
            )}
            {(g as any).identity_masked && (
              <Badge tone="bg-slate-100 text-slate-700 border-slate-300">Identity masked</Badge>
            )}
            {g.escalation_level > 0 && <Badge tone="bg-[#F6E4F1] text-[#7A2D63] border-[#E6C2DA]">Escalation L{g.escalation_level}</Badge>}
            <Badge tone="bg-paper text-muted border-line">{g.channel.replace(/_/g, ' ')}</Badge>
            <StateBadge tone={redressalState(g).tone}>{redressalState(g).label}</StateBadge>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {!readOnly && canUpdateWork && (
                <button
                  type="button"
                  onClick={() => setWorkUpdateOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white px-3.5 py-1.5 text-[12.5px] font-bold shadow-xs transition cursor-pointer"
                >
                  <ClipboardCheck className="w-4 h-4" /> Update Work
                </button>
              )}
              <span className="text-[12px] text-muted">{tCategory(g.category)}</span>
            </div>
          </div>

          <h1 className="font-display text-[26px] sm:text-[32px] leading-tight">{g.title}</h1>
          <p className="text-[14.5px] text-muted mt-2.5 leading-relaxed whitespace-pre-line">{g.description}</p>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-6">
            {[
              { Icon: UserRound, label: t('citizenName'), value: (g as any).identity_masked || g.sensitive_flag ? 'Protected identity' : pii(g.citizen_name, effectiveMaskPII) },
              { Icon: Phone, label: t('phone'), value: (g as any).identity_masked || g.sensitive_flag ? '—' : pii(g.citizen_phone, effectiveMaskPII, 'phone') },
              { Icon: MapPin, label: t('ward'), value: `${meta.wardName(g.ward_id, pick)} · ${g.location_text}` },
              { Icon: Building2, label: t('department'), value: meta.deptName(g.department_id, pick) },
              { Icon: UserRound, label: t('assignedTo'), value: g.assigned_to || t('unassigned') },
              { Icon: FileText, label: 'Next desk', value: tDesignation(g.assigned_role || 'grievance_desk') },
              { Icon: CalendarClock, label: t('slaPromise'), value: fmtDate(g.due_at) },
              { Icon: IndianRupee, label: t('estimatedCost'), value: g.estimated_cost ? fmtMoney(g.estimated_cost) : '—' },
            ].map(({ Icon, label, value }) => (
              <div key={label} className="rounded-xl border border-line p-3">
                <p className="text-[10.5px] uppercase tracking-wider text-muted font-bold flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5" /> {label}
                </p>
                <p className="text-[13px] font-semibold mt-1 break-words">{value}</p>
              </div>
            ))}
          </div>

          <div className="mt-6">
            <SlaBar g={g} />
          </div>

          {/* T9 Officer Queue Scoring & AI Signal Strip */}
          {g.priority_score_breakdown && (
            <div className="mt-5 rounded-xl border border-line bg-paper p-4 space-y-2 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-ink">
                  {t('priorityScoreLabel')}: <span className="font-mono text-brand">{g.priority_score_breakdown.score}/100</span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10.5px] font-semibold">
                    {t('aiUnverifiedLabel')}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10.5px] font-mono">
                    {g.priority_score_breakdown.inputs_display}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-muted">
                {g.priority_score_breakdown.formula} · {t('duplicatesNoBoostNote')}
              </p>
              <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                {g.ai_sentiment && (
                  <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold">
                    {t('sentimentLabel')}: {g.ai_sentiment} ({g.ai_sentiment_source === 'LIVE_AI_MODEL' ? t('sentimentLiveLabel') : t('sentimentDeterministicLabel')})
                  </span>
                )}
                {g.duplicate_group && (
                  <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200 font-semibold">
                    {t('duplicateGroupLabel')}: #{g.duplicate_group.incident_code} ({g.duplicate_group.report_count})
                  </span>
                )}
                {Array.isArray(g.sla_alerts) && g.sla_alerts.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-semibold">
                    {t('slaAlertLabel')}: {g.sla_alerts[0].risk_level} ({Math.round(g.sla_alerts[0].risk_score)}/100)
                  </span>
                )}
              </div>
              {g.ai_summary && (
                <p className="text-[11.5px] text-muted">
                  <strong className="text-ink">{t('aiSummaryLabel')}:</strong> {g.ai_summary}
                </p>
              )}
              {g.policy_gate_reason && (
                <p className="text-[11.5px] text-muted">
                  <strong className="text-ink">{t('policyGateLabel')}:</strong> {g.policy_gate_reason}
                </p>
              )}
            </div>
          )}

          {/* Smart Severity Detection & Evidence Verification Card */}
          <div className="mt-5 rounded-xl border border-line bg-surface p-4 space-y-3 text-[12px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-ink">Smart Severity &amp; Evidence Verification</strong>
                <span
                  className={cx(
                    'px-2 py-0.5 rounded-full text-[10.5px] font-bold uppercase',
                    (g.smart_severity?.severity || g.priority.toUpperCase()) === 'CRITICAL'
                      ? 'bg-red-600 text-white'
                      : (g.smart_severity?.severity || g.priority.toUpperCase()) === 'LOW'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-500 text-white'
                  )}
                >
                  {g.smart_severity?.severity || g.priority.toUpperCase()}
                </span>
                {g.evidence_verification?.status && (
                  <span
                    className={cx(
                      'px-2 py-0.5 rounded-full border text-[10.5px] font-bold',
                      g.evidence_verification.status === 'VERIFIED'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : g.evidence_verification.status === 'FAILED'
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                    )}
                  >
                    Evidence: {g.evidence_verification.status}
                  </span>
                )}
              </div>
              {g.smart_severity?.recommendedDepartmentName && (
                <span className="text-[11px] font-semibold text-muted">
                  Recommended Dept: <strong className="text-ink">{g.smart_severity.recommendedDepartmentName}</strong>
                </span>
              )}
            </div>
            {g.smart_severity?.reason && (
              <p className="text-muted">
                <strong className="text-ink">AI Reasoning:</strong> {g.smart_severity.reason}
                {typeof g.smart_severity.confidence === 'number' && (
                  <span> ({Math.round(g.smart_severity.confidence * 100)}% confidence · {g.smart_severity.provider || 'AI'})</span>
                )}
              </p>
            )}
            {g.smart_severity?.manualVerificationBypass && (
              <p className="text-[11.5px] bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 text-amber-900">
                <strong>Emergency Manual Verification Requested:</strong>{' '}
                {g.smart_severity.manualBypassReason || 'Citizen indicated photo could not be uploaded safely.'}
              </p>
            )}
            {g.evidence_verification?.reason && (
              <p className="text-[11.5px] text-muted">
                <strong className="text-ink">Image Check:</strong> {g.evidence_verification.reason}
              </p>
            )}
            {g.smart_severity?.adminOverride && (
              <p className="text-[11.5px] bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-1.5 text-indigo-900">
                <strong>Last Admin Override:</strong> {g.smart_severity.adminOverride.fromSeverity} → {g.smart_severity.adminOverride.toSeverity} by{' '}
                {g.smart_severity.adminOverride.by} ({g.smart_severity.adminOverride.role}) — {g.smart_severity.adminOverride.reason}
              </p>
            )}
            {g.photo_url && (
              <div className="pt-1">
                <img
                  src={g.photo_url}
                  alt="Complaint evidence"
                  className="max-h-52 rounded-xl border border-line object-cover"
                />
              </div>
            )}
            {canOverrideSeverity && (
              <div className="pt-2 border-t border-line flex flex-wrap items-center gap-2">
                <select
                  value={overrideSev}
                  onChange={(e) => setOverrideSev(e.target.value as 'CRITICAL' | 'MEDIUM' | 'LOW')}
                  className="px-2.5 py-1.5 rounded-lg border border-line bg-white text-[12px] font-semibold"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
                <input
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Reason for overriding AI severity (logged in audit trail)..."
                  className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-line bg-white text-[12px]"
                />
                <Button size="sm" loading={busy} disabled={overrideReason.trim().length < 4} onClick={submitOverride}>
                  Override Severity
                </Button>
                {overrideMsg && <span className="text-[11px] font-semibold text-emerald-700">{overrideMsg}</span>}
              </div>
            )}
          </div>

          <div className="mt-6 pt-5 border-t border-line">
            <StageTrack stage={g.stage} priority={g.priority} />
          </div>
        </Card>

        {workUpdates.length > 0 && (
          <WorkUpdatesCard
            updates={workUpdates}
            title="Work Updates · Extension 01"
            subtitle="Date updates, department changes, and officer clearance reports shared directly with this citizen."
            compact
          />
        )}

        <FeedbackFollowupCard
          complaintId={g.id}
          complaintToken={g.token}
          rawStatus={g.raw_status}
          sensitive={Boolean(g.sensitive_flag)}
          readOnly={readOnly}
          onUpdated={() => void load(true)}
        />

        {!readOnly && (
          <CitizenResponseMonitoringPanel
            defaultComplaintId={g.id}
            defaultComplaintToken={g.token}
            compact
          />
        )}

        {tracePkg?.explainability && (
          <div className="space-y-2">
            <ExplainabilityPanel
              explainability={tracePkg.explainability}
              viewMode={tracePkg.view_mode || 'OFFICER'}
              variant="light"
            />
            <div className="flex justify-end">
              <Link
                href={`/citizen/complaints/${encodeURIComponent(g.token || g.id)}/trace`}
                className="text-xs font-bold text-brand hover:underline"
              >
                {t('viewFullTraceLabel')} &rarr;
              </Link>
            </div>
          </div>
        )}

        <TaskDependenciesCard
          complaintId={g.id}
          readOnly={readOnly}
          onChanged={() => load(true)}
        />

        <div className="grid lg:grid-cols-[1.35fr_1fr] gap-5">
          <Card className="p-5 sm:p-6 bg-paper-2">
            <h2 className="font-display text-xl mb-5">{t('timeline')}</h2>
            {events.length === 0 ? <p className="text-sm text-muted">{t('noData')}</p> : <TimelineList events={events} />}

            {!readOnly && (
              <div className="mt-6 pt-5 border-t border-line">
                <p className="text-[13px] font-bold mb-2 flex items-center gap-1.5">
                  <MessageSquarePlus className="w-4 h-4 text-brand" /> {t('addNote')}
                </p>
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('remarks')} className="min-h-[72px]" />
                <Button className="mt-3" size="sm" loading={busy} onClick={addNote} disabled={note.trim().length < 3}>
                  {t('post')}
                </Button>
              </div>
            )}
          </Card>

          <div className="space-y-5">
            {(g.before_photo_url || g.after_photo_url || g.photo_url || !readOnly) && (
              <Card className="p-5">
                <h2 className="font-display text-xl mb-3">
                  {g.after_photo_url ? 'Before & After Evidence' : t('evidence')}
                </h2>
                {(g.before_photo_url || g.after_photo_url || g.photo_url) && (
                <div className={cx('grid gap-3', g.after_photo_url ? 'sm:grid-cols-2' : 'grid-cols-1')}>
                  {(g.before_photo_url || g.photo_url) && (
                    <a
                      href={g.before_photo_url || g.photo_url || '#'}
                      target="_blank"
                      rel="noreferrer"
                      className="block group"
                    >
                      <div className="rounded-xl border border-line overflow-hidden bg-paper">
                        <div className="flex items-center justify-between px-3 py-1.5 bg-amber-50 border-b border-amber-200 text-[11px] font-bold text-amber-900">
                          <span>BEFORE · Citizen</span>
                        </div>
                        <img
                          src={g.before_photo_url || g.photo_url || ''}
                          alt={g.before_photo_caption || 'Citizen complaint evidence'}
                          className="w-full object-cover h-48 group-hover:opacity-95 transition"
                        />
                        {g.before_photo_caption && (
                          <p className="px-3 py-1.5 text-[11.5px] text-muted border-t border-line">
                            {g.before_photo_caption}
                          </p>
                        )}
                      </div>
                    </a>
                  )}
                  {g.after_photo_url && (
                    <a
                      href={g.after_photo_url}
                      target="_blank"
                      rel="noreferrer"
                      className="block group"
                    >
                      <div className="rounded-xl border border-emerald-200 overflow-hidden bg-emerald-50/30">
                        <div className="flex items-center justify-between px-3 py-1.5 bg-emerald-50 border-b border-emerald-200 text-[11px] font-bold text-emerald-900">
                          <span>AFTER · Officer Resolution</span>
                        </div>
                        <img
                          src={g.after_photo_url}
                          alt={g.after_photo_caption || 'Officer resolution evidence'}
                          className="w-full object-cover h-48 group-hover:opacity-95 transition"
                        />
                        {g.after_photo_caption && (
                          <p className="px-3 py-1.5 text-[11.5px] text-muted border-t border-emerald-200">
                            {g.after_photo_caption}
                          </p>
                        )}
                      </div>
                    </a>
                  )}
                </div>
                )}

                {!readOnly && (
                  <div className={cx('rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3', (g.before_photo_url || g.after_photo_url || g.photo_url) && 'mt-4')}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[13px] font-bold text-emerald-950 flex items-center gap-1.5">
                        <Camera className="w-4 h-4 text-emerald-700" />
                        Upload Work Completion Photo (AFTER)
                      </p>
                      <span className="text-[10.5px] font-semibold text-emerald-800 bg-white/80 border border-emerald-200 px-2 py-0.5 rounded-full">
                        Auto AI &amp; Metadata Check
                      </span>
                    </div>
                    <p className="text-[11.5px] text-emerald-900/80 leading-snug">
                      Upload a photo of the completed work (JPG, PNG, or WEBP, max 5 MB). Our verifier extracts EXIF GPS, capture time, duplicate hash, and checks background surroundings &amp; fresh repair marks against the citizen&apos;s BEFORE photo.
                    </p>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 px-3 py-2 text-[12px] font-bold text-emerald-900 transition">
                        <ImagePlus className="w-4 h-4 text-emerald-700" />
                        {completionFile ? 'Change photo' : g.after_photo_url ? 'Upload new AFTER photo' : 'Choose completion photo'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          capture="environment"
                          className="sr-only"
                          disabled={completionBusy}
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            e.target.value = '';
                            handleCompletionFileSelect(f);
                          }}
                        />
                      </label>
                      {completionFile && (
                        <button
                          type="button"
                          onClick={clearCompletionSelection}
                          disabled={completionBusy}
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-white hover:bg-rose-50 hover:text-rose-700 px-2.5 py-2 text-[11.5px] font-semibold text-muted transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </button>
                      )}
                    </div>

                    {completionPreview && (
                      <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-white p-2.5">
                        <img
                          src={completionPreview}
                          alt="Selected completion photo preview"
                          className="w-24 h-20 object-cover rounded-md border border-line shrink-0"
                        />
                        <div className="min-w-0 flex-1 text-[11.5px]">
                          <p className="font-bold text-ink truncate">{completionFile?.name}</p>
                          <p className="text-muted mt-0.5">
                            {completionFile ? `${(completionFile.size / 1024).toFixed(0)} KB · ${completionFile.type || 'image/jpeg'}` : ''}
                          </p>
                          <p className="text-emerald-800 mt-1 text-[11px]">
                            Ready to upload and compare against citizen BEFORE photo.
                          </p>
                        </div>
                      </div>
                    )}

                    <Textarea
                      value={completionNote}
                      onChange={(e) => setCompletionNote(e.target.value)}
                      placeholder="Optional work completion note (e.g., Pothole filled with hot-mix asphalt at reported location)"
                      className="min-h-[58px] bg-white text-[12px]"
                      disabled={completionBusy}
                    />

                    {completionErr && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-800">
                        {completionErr}
                      </div>
                    )}
                    {completionMsg && (
                      <div
                        className={cx(
                          'rounded-lg border px-3 py-2 text-[12px] font-medium',
                          completionMsg.includes('MATCHED')
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            : completionMsg.includes('SUSPICIOUS')
                              ? 'border-rose-300 bg-rose-50 text-rose-900'
                              : 'border-amber-300 bg-amber-50 text-amber-900'
                        )}
                      >
                        {completionMsg}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button
                        size="sm"
                        loading={completionBusy}
                        disabled={!completionFile || completionBusy}
                        onClick={uploadCompletionPhoto}
                        className="bg-emerald-700 hover:bg-emerald-800 text-white border-emerald-700"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Upload &amp; Verify Completion Photo
                      </Button>
                      <span className="text-[10.5px] text-muted italic">
                        Missing metadata requests clearer proof rather than blaming the officer.
                      </span>
                    </div>
                  </div>
                )}

                {(g.before_photo_url || g.photo_url) && g.after_photo_url && (
                  <div className="mt-4 pt-4 border-t border-line space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-brand" />
                        <span className="text-[13px] font-bold text-ink">AI Photo & Metadata Verification</span>
                        {g.evidence_verification?.verdict && (
                          <span
                            className={cx(
                              'px-2 py-0.5 rounded-full text-[10.5px] font-bold border',
                              g.evidence_verification.verdict === 'MATCHED'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : g.evidence_verification.verdict === 'SUSPICIOUS'
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                            )}
                          >
                            {g.evidence_verification.verdict}
                          </span>
                        )}
                      </div>
                      {!readOnly && (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={verifyBusy}
                          onClick={runAiPhotoVerification}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {g.evidence_verification?.aiVision?.analyzed ? 'Re-run AI Check' : 'Run AI Photo Check'}
                        </Button>
                      )}
                    </div>

                    {verifyErr && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-800">
                        {verifyErr}
                      </div>
                    )}

                    {g.evidence_verification ? (
                      <div className="rounded-xl border border-line bg-paper p-3.5 space-y-3 text-[12px]">
                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded-lg bg-white border border-line px-2.5 py-2">
                            <p className="text-[10px] uppercase tracking-wider font-bold text-muted">Issue Match</p>
                            <p className="font-bold mt-0.5 text-ink">
                              {g.evidence_verification.aiVision?.same_issue_type === true
                                ? 'Matched'
                                : g.evidence_verification.aiVision?.same_issue_type === false
                                  ? 'Mismatch!'
                                  : 'Unclear'}
                            </p>
                          </div>
                          <div className="rounded-lg bg-white border border-line px-2.5 py-2">
                            <p className="text-[10px] uppercase tracking-wider font-bold text-muted">Same Place &amp; Background</p>
                            <p className="font-bold mt-0.5 text-ink">
                              {g.evidence_verification.distanceKm != null
                                ? `${g.evidence_verification.distanceKm} km apart`
                                : g.evidence_verification.aiVision?.same_location_likely === true
                                  ? 'Likely same'
                                  : g.evidence_verification.aiVision?.same_location_likely === false
                                    ? 'Different!'
                                    : 'No GPS'}
                            </p>
                          </div>
                          <div className="rounded-lg bg-white border border-line px-2.5 py-2">
                            <p className="text-[10px] uppercase tracking-wider font-bold text-muted">Repair Visible</p>
                            <p className="font-bold mt-0.5 text-ink">
                              {g.evidence_verification.aiVision?.repair_visible === true
                                ? 'Yes (Improved)'
                                : g.evidence_verification.aiVision?.repair_visible === false
                                  ? 'Not Visible'
                                  : 'Pending AI'}
                            </p>
                          </div>
                          <div className="rounded-lg bg-white border border-line px-2.5 py-2">
                            <p className="text-[10px] uppercase tracking-wider font-bold text-muted">Duplicate Check</p>
                            <p className="font-bold mt-0.5 text-ink">
                              {(g.evidence_verification.suspicious || []).some((s) => /reused|copy/i.test(s))
                                ? 'Copy Detected'
                                : 'Unique Photo'}
                            </p>
                          </div>
                        </div>

                        {g.evidence_verification.aiVision?.analyzed && (
                          <div className="rounded-lg bg-white border border-line p-2.5 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-brand text-[11.5px]">
                                Gemini Vision ({g.evidence_verification.aiVision.confidence ?? 0}% confidence)
                              </span>
                              <span className="font-mono text-[10.5px] font-bold text-ink">
                                {g.evidence_verification.aiVision.ai_verdict}
                              </span>
                            </div>
                            {g.evidence_verification.aiVision.before_summary && (
                              <p className="text-[11.5px] text-muted">
                                <strong className="text-ink">Before:</strong> {g.evidence_verification.aiVision.before_summary}
                              </p>
                            )}
                            {g.evidence_verification.aiVision.after_summary && (
                              <p className="text-[11.5px] text-muted">
                                <strong className="text-ink">After:</strong> {g.evidence_verification.aiVision.after_summary}
                              </p>
                            )}
                            <p className="text-[11.5px] text-ink leading-snug">
                              {g.evidence_verification.aiVision.reason}
                            </p>
                          </div>
                        )}

                        {g.evidence_verification.summary && (
                          <p className="text-[11.5px] text-muted leading-snug">{g.evidence_verification.summary}</p>
                        )}

                        {(g.evidence_verification.suspicious || []).length > 0 && (
                          <div className="space-y-1">
                            {g.evidence_verification.suspicious!.map((item, i) => (
                              <p key={i} className="text-[11px] text-rose-800 flex items-start gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{item}</span>
                              </p>
                            ))}
                          </div>
                        )}

                        {(g.evidence_verification.matched || []).length > 0 && (
                          <div className="space-y-1">
                            {g.evidence_verification.matched!.map((item, i) => (
                              <p key={i} className="text-[11px] text-emerald-800 flex items-start gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{item}</span>
                              </p>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 border-t border-line text-[10.5px] text-muted font-mono">
                          {g.evidence_verification.sha256 && (
                            <span>SHA256: {g.evidence_verification.sha256.slice(0, 12)}…</span>
                          )}
                          {g.evidence_verification.afterCapturedAt && (
                            <span>Captured: {fmtDate(g.evidence_verification.afterCapturedAt)}</span>
                          )}
                        </div>
                        <p className="text-[10.5px] text-muted italic">
                          AI flags evidence for human supervisor review — missing metadata never auto-accuses misconduct.
                        </p>
                      </div>
                    ) : (
                      <p className="text-[12px] text-muted">
                        Click <strong>Run AI Photo Check</strong> to compare EXIF metadata, duplicate hash, and Gemini Vision findings between the citizen and officer photos.
                      </p>
                    )}
                  </div>
                )}
              </Card>
            )}

            {inspections.length > 0 && (
              <Card className="p-5">
                <h2 className="font-display text-xl mb-3">{t('findings')}</h2>
                {inspections.map((i) => (
                  <div key={i.id} className="rounded-xl border border-line p-3.5 mb-2 last:mb-0">
                    <div className="flex items-center gap-2 mb-1.5">
                      <Badge tone="bg-accent-50 text-[#8A5A09] border-[#F0D6A8]">{i.severity}</Badge>
                      <span className="text-[11px] text-muted">{fmtDate(i.created_at)}</span>
                      <span className="ml-auto font-bold text-[13px] text-brand">{fmtMoney(i.estimated_cost)}</span>
                    </div>
                    <p className="text-[13px] text-muted">{i.findings}</p>
                    {i.materials && <p className="text-[12px] text-muted mt-1">Materials: {i.materials}</p>}
                    <p className="text-[11px] text-muted/80 mt-1.5">— {i.engineer_name}</p>
                    {i.photo_url && <img src={i.photo_url} alt="site" className="mt-2 h-24 rounded-lg border border-line object-cover" />}
                  </div>
                ))}
              </Card>
            )}

            {approvals.length > 0 && (
              <Card className="p-5">
                <h2 className="font-display text-xl mb-3">Approvals</h2>
                {approvals.map((a) => (
                  <div key={a.id} className="rounded-xl border border-line p-3.5 mb-2 last:mb-0">
                    <div className="flex items-center gap-2 mb-1">
                      <Badge
                        tone={
                          a.decision === 'sanctioned'
                            ? 'bg-ok-50 text-[#1F5E3A] border-[#BCDCC7]'
                            : a.decision === 'rejected'
                              ? 'bg-danger-50 text-[#8C2718] border-[#EFC6BE]'
                              : 'bg-[#E7EEF8] text-[#1D4E89] border-[#C2D5EE]'
                        }
                      >
                        {a.decision}
                      </Badge>
                      <span className="ml-auto font-bold text-[13px]">{fmtMoney(a.amount)}</span>
                    </div>
                    <p className="text-[13px] text-muted">{a.remarks}</p>
                    <p className="text-[11px] text-muted/80 mt-1">
                      — {a.approver_name}, {tDesignation(a.approver_role)} · {fmtDate(a.created_at)}
                    </p>
                  </div>
                ))}
              </Card>
            )}

            {fb.length > 0 && (
              <Card className="p-5">
                <h2 className="font-display text-xl mb-3">{t('feedbackTitle')}</h2>
                {fb.map((f) => (
                  <div key={f.id} className="rounded-xl bg-paper border border-line p-3.5 mb-2 last:mb-0">
                    <div className="flex items-center gap-1 mb-1.5">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star key={i} className={cx('w-4 h-4', i < f.rating ? 'fill-accent text-accent' : 'text-[#D9D2C4]')} />
                      ))}
                      <span className="text-[11px] text-muted ml-1.5">
                        {pii(f.citizen_name, effectiveMaskPII)} · {fmtDate(f.created_at)}
                      </span>
                    </div>
                    <p className="text-[13px] text-muted">{f.comment || '—'}</p>
                  </div>
                ))}
              </Card>
            )}

            {canEmailAdmin && (
              <Card className="p-5">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="font-display text-xl flex items-center gap-2">
                    <Mail className="w-5 h-5 text-brand" /> {t('caseEmailStatusTitle')}
                  </h2>
                  {g.needs_officer && (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={emailBusyId === 'SEND_NOW'}
                      onClick={async () => {
                        setEmailBusyId('SEND_NOW');
                        try {
                          await fetch('/api/admin/emails', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'SEND_NOW', complaintId: g.id }),
                          });
                          await load();
                        } finally {
                          setEmailBusyId(null);
                        }
                      }}
                    >
                      <Send className="w-3.5 h-3.5" /> {t('sendNowLabel')}
                    </Button>
                  )}
                </div>
                {emailLogs.length === 0 ? (
                  <p className="text-[12.5px] text-muted">
                    No email notification rows recorded for this grievance yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {emailLogs.map((el) => (
                      <div key={el.id} className="rounded-xl border border-line bg-paper p-3 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-bold text-ink">{el.notification_type}</span>
                          <span className="px-2 py-0.5 rounded-full font-bold text-[10.5px] bg-white border border-line">
                            {el.status} · {el.provider === 'simulated' || el.status === 'SIMULATED' ? 'Simulated' : 'Real'}
                          </span>
                        </div>
                        <p className="text-muted">
                          To: <strong className="text-ink">{el.recipient_email}</strong>
                          {el.cc ? ` · ${t('ccLabel')}: ${el.cc}` : ''}
                        </p>
                        <p className="text-[11px] text-muted">
                          Attempts: {el.attempt_count} · {fmtDate(el.sent_at || el.created_at)}
                        </p>
                        {el.error_message && <p className="text-[11px] text-danger">{el.error_message}</p>}
                        {el.status === 'FAILED' && (
                          <Button
                            size="sm"
                            variant="outline"
                            loading={emailBusyId === el.id}
                            onClick={async () => {
                              setEmailBusyId(el.id);
                              try {
                                await fetch('/api/admin/emails', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ action: 'RETRY', logId: el.id }),
                                });
                                await load();
                              } finally {
                                setEmailBusyId(null);
                              }
                            }}
                          >
                            {t('retryEmailLabel')}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )}

            <Card className="p-5">
              <h2 className="font-display text-xl mb-2">Audit summary</h2>
              <p className="text-[13px] text-muted leading-relaxed">
                Registered on {fmtDate(g.created_at)} through the {g.channel.replace(/_/g, ' ')} channel in {meta.wardName(g.ward_id, pick)}.{' '}
                {events.length} recorded actions, {inspections.length} site inspections and {approvals.length} financial decisions are attached to this file.
              </p>
            </Card>
          </div>
        </div>
        </>
        )}
      </div>
      <WorkUpdateModal
        grievance={g}
        open={workUpdateOpen}
        onClose={() => setWorkUpdateOpen(false)}
        onUpdated={(u, mail) => {
          const mailNote = mail
            ? ` · Emails — User: ${mail.citizen || '—'}, Admin: ${mail.admin || '—'}`
            : '';
          setUpdateToast(`Work update saved for ${u.complaint_token} — shown in citizen's Scheme box${mailNote}.`);
          setTimeout(() => setUpdateToast(''), 5500);
          load(true);
        }}
      />
      </AccessGate>
    </AdminShell>
  );
}
