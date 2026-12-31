'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CalendarClock,
  ChevronDown,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Filter,
  GitMerge,
  Layers,
  MoreHorizontal,
  Search,
  Table2,
  Upload,
  UserCog,
  X,
} from 'lucide-react';
import { apiGet, apiSend, type Grievance } from '@/lib/ui-api';
import { useSmartAutoRefresh } from '@/lib/use-smart-auto-refresh';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { useGov } from '@/context/GovContext';
import { useI18n } from '@/lib/i18n';
import { downloadCsv, isEmergency, logAudit, pii, redressalState, REDRESSAL_STATES, toCsv } from '@/lib/gov';
import { fmtDate, slaInfo } from '@/lib/ui-helpers';
import {
  Chip,
  Drawer,
  GButton,
  GEmpty,
  GError,
  GField,
  GInput,
  GLoading,
  GModal,
  GSelect,
  GTextarea,
  Meter,
  Panel,
  PageTitle,
  StateBadge,
  cx,
} from '@/components/gov-ui';
import SanctionDrawer from '@/components/SanctionDrawer';
import WorkProgressDrawer from '@/components/WorkProgressDrawer';
import WorkUpdateModal from '@/components/WorkUpdateModal';
import AdminShell from '@/components/AdminShell';
import ExcelImportModal from './ExcelImportModal';
import { AccessGate } from './shared';
import { canRoleAction } from '@/lib/roles';

type SlaFilter = 'all' | 'ok' | 'risk' | 'breached';

export default function MasterGridView() {
  const { lang, t } = useI18n();
  const { profile, designation } = useAuth();
  const meta = useMeta();
  const { maskPII } = useGov();
  const canExcelAdmin = canRoleAction(designation, 'excel_admin');
  const canExportCsv = canRoleAction(designation, 'export_csv');
  const canReassign = canRoleAction(designation, 'reassign_officer');
  const canExtendSla = canRoleAction(designation, 'extend_sla');
  const canCluster = canRoleAction(designation, 'cluster_duplicates');
  const canSanction = canRoleAction(designation, 'sanction');
  const canUpdateProgress = canRoleAction(designation, 'update_progress');
  const effectiveMaskPII = canRoleAction(designation, 'unmask_pii') ? maskPII : true;

  const [rows, setRows] = useState<Grievance[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const [q, setQ] = useState('');
  const [states, setStates] = useState<string[]>([]);
  const [dept, setDept] = useState('');
  const [ward, setWard] = useState('');
  const [urgency, setUrgency] = useState('');
  const [sla, setSla] = useState<SlaFilter>('all');
  const [showStates, setShowStates] = useState(false);

  const [sel, setSel] = useState<string[]>([]);
  const [menu, setMenu] = useState<string | null>(null);
  const [reassign, setReassign] = useState(false);
  const [extend, setExtend] = useState(false);
  const [cluster, setCluster] = useState(false);
  const [detail, setDetail] = useState<Grievance | null>(null);
  const [sanction, setSanction] = useState<Grievance | null>(null);
  const [progressTarget, setProgressTarget] = useState<{ id: string; trigger: HTMLElement | null } | null>(null);
  const [workUpdateTarget, setWorkUpdateTarget] = useState<Grievance | null>(null);

  const [officer, setOfficer] = useState('');
  const [addHours, setAddHours] = useState('24');
  const [note, setNote] = useState('');
  const [parentId, setParentId] = useState('');
  const [broadcast, setBroadcast] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [excelOpen, setExcelOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [viewMode, setViewMode] = useState<'groups' | 'table'>('groups');
  const [overrideTarget, setOverrideTarget] = useState<Grievance | null>(null);
  const [overrideSeverity, setOverrideSeverity] = useState<'CRITICAL' | 'MEDIUM' | 'LOW'>('MEDIUM');
  const [overrideReason, setOverrideReason] = useState('');
  const [loopOnly, setLoopOnly] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setErr('');
    }
    try {
      setRows(await apiGet<Grievance[]>('grievances', { limit: 400 }));
    } catch (e) {
      if (!silent) {
        setErr(e instanceof Error ? e.message : 'Failed to load the grievance register');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  useSmartAutoRefresh(() => load(true), {
    paused: busy || exportBusy || reassign || extend || cluster || excelOpen || Boolean(sanction) || Boolean(progressTarget) || Boolean(workUpdateTarget),
  });

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter((g) => {
      const st = redressalState(g);
      if (states.length && !states.includes(st.id)) return false;
      if (dept && String(g.department_id) !== String(dept)) return false;
      if (ward && String(g.ward_id) !== String(ward)) return false;
      if (urgency === 'EMERGENCY' ? !isEmergency(g) : urgency && g.priority !== urgency) return false;
      if (sla !== 'all') {
        const s = slaInfo(g);
        if (sla === 'breached' && !(s.breached && !s.done)) return false;
        if (sla === 'risk' && !(!s.done && !s.breached && s.hoursLeft < 24)) return false;
        if (sla === 'ok' && (s.breached || s.hoursLeft < 24) && !s.done) return false;
      }
      if (loopOnly && !(g.task_summary && (g.task_summary.loop_frozen > 0 || g.task_summary.warning_issued > 0))) {
        return false;
      }
      if (term) {
        const hay = `${g.token} ${g.title} ${g.location_text} ${g.assigned_to || ''} ${g.citizen_name}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [rows, q, states, dept, ward, urgency, sla, loopOnly]);

  const loopAlertCount = useMemo(
    () => rows.filter((g) => g.task_summary && (g.task_summary.loop_frozen > 0 || g.task_summary.warning_issued > 0)).length,
    [rows]
  );

  const stateCounts = useMemo(() => {
    const m: Record<string, number> = {};
    rows.forEach((g) => {
      const id = redressalState(g).id;
      m[id] = (m[id] || 0) + 1;
    });
    return m;
  }, [rows]);

  const engineers = meta.staff.filter((s) => ['field_engineer', 'field_je', 'supervisor'].includes(s.designation));
  const selectedRows = rows.filter((r) => sel.includes(r.id));
  const activeFilters = [states.length > 0, !!dept, !!ward, !!urgency, sla !== 'all', loopOnly, !!q].filter(Boolean).length;

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 2600);
  };

  const resolveSeverityBucket = (g: Grievance): 'CRITICAL' | 'MEDIUM' | 'LOW' => {
    const raw = String(g.smart_severity?.severity || g.priority || 'MEDIUM').toUpperCase();
    if (raw === 'CRITICAL' || raw === 'EMERGENCY' || raw === 'HIGH') return 'CRITICAL';
    if (raw === 'LOW') return 'LOW';
    return 'MEDIUM';
  };

  const canOverrideSeverity = ['admin', 'senior_officer', 'supervisor'].includes(designation);

  const groupedBySeverity = useMemo(() => {
    const critical: Grievance[] = [];
    const medium: Grievance[] = [];
    const low: Grievance[] = [];
    for (const g of filtered) {
      const bucket = resolveSeverityBucket(g);
      if (bucket === 'CRITICAL') critical.push(g);
      else if (bucket === 'LOW') low.push(g);
      else medium.push(g);
    }
    return { CRITICAL: critical, MEDIUM: medium, LOW: low };
  }, [filtered]);

  const openOverride = (g: Grievance) => {
    setOverrideTarget(g);
    setOverrideSeverity(resolveSeverityBucket(g));
    setOverrideReason('');
  };

  const submitSeverityOverride = async () => {
    if (!overrideTarget || overrideReason.trim().length < 4) return;
    setBusy(true);
    setErr('');
    try {
      await apiSend('grievances', 'PUT', {
        id: overrideTarget.id,
        severity_override: {
          severity: overrideSeverity,
          reason: overrideReason.trim(),
        },
      });
      flash(`Severity overridden to ${overrideSeverity} for ${overrideTarget.token} (audit logged)`);
      setOverrideTarget(null);
      setOverrideReason('');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to override severity');
    } finally {
      setBusy(false);
    }
  };

  const clearFilters = () => {
    setQ('');
    setStates([]);
    setDept('');
    setLoopOnly(false);
    setWard('');
    setUrgency('');
    setSla('all');
  };

  const doReassign = async () => {
    if (!officer) return;
    setBusy(true);
    try {
      for (const g of selectedRows) {
        await apiSend('grievances', 'PUT', {
          id: g.id,
          assigned_to: officer,
          assigned_role: 'field_je',
          event: {
            action: 'assigned',
            actor_name: profile?.full_name || 'Administrator',
            actor_role: designation,
            remarks: `Bulk reassignment to ward officer ${officer}. ${note}`,
            remarks_mr: `${officer} यांच्याकडे सामूहिक नेमणूक.`,
          },
        });
      }
      await logAudit({
        entity: 'grievance',
        entity_id: selectedRows.map((r) => r.token).join(','),
        action: 'BULK_REASSIGN',
        actor_name: profile?.full_name || 'Administrator',
        actor_role: designation,
        details: `Reassigned ${selectedRows.length} case(s) to ${officer}. ${note}`,
      });
      setReassign(false);
      setSel([]);
      setNote('');
      flash(`${selectedRows.length} case(s) reassigned to ${officer}`);
      load();
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Failed to reassign officer');
    } finally {
      setBusy(false);
    }
  };

  const doExtend = async () => {
    const h = Number(addHours);
    if (!h || h <= 0) return;
    setBusy(true);
    try {
      for (const g of selectedRows) {
        const base = g.due_at ? new Date(g.due_at).getTime() : Date.now();
        await apiSend('grievances', 'PUT', {
          id: g.id,
          due_at: new Date(base + h * 3600000).toISOString(),
          sla_hours: (g.sla_hours || 48) + h,
          event: {
            action: 'note',
            actor_name: profile?.full_name || 'Administrator',
            actor_role: designation,
            remarks: `SLA deadline extended by ${h} hours. Reason: ${note || 'administrative extension'}`,
            remarks_mr: `SLA मुदत ${h} तासांनी वाढवली.`,
          },
        });
      }
      await logAudit({
        entity: 'grievance',
        entity_id: selectedRows.map((r) => r.token).join(','),
        action: 'SLA_EXTENSION',
        actor_name: profile?.full_name || 'Administrator',
        actor_role: designation,
        details: `Extended SLA by ${h}h on ${selectedRows.length} case(s). Reason: ${note || 'not stated'}`,
      });
      setExtend(false);
      setSel([]);
      setNote('');
      flash(`SLA extended by ${h}h on ${selectedRows.length} case(s)`);
      load();
    } finally {
      setBusy(false);
    }
  };

  const doExport = () => {
    const source = selectedRows.length ? selectedRows : filtered;
    const redactText = (s: string) =>
      String(s || '')
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
        .replace(/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, '[REDACTED_PHONE]')
        .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[REDACTED_ID]')
        .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[REDACTED_PAN]');
    const csv = toCsv(
      source.map((g) => {
        const isIdentity = Boolean((g as any).identity_protection_flag || (g as any).identity_masked);
        const isMasked = Boolean(g.sensitive_flag || isIdentity || (g as any).sensitive_redacted);
        const tok = isIdentity ? '[REDACTED - IDENTITY PROTECTED]' : '[REDACTED - SENSITIVE]';
        return {
          token: g.token,
          title: isMasked ? tok : redactText(g.title),
          state: redressalState(g).label,
          urgency: g.priority,
          ward: isMasked ? tok : meta.wards.find((w) => String(w.id) === String(g.ward_id))?.code || '',
          department: isMasked ? tok : meta.departments.find((d) => String(d.id) === String(g.department_id))?.name_en || '',
          officer: isMasked ? tok : g.assigned_to || 'Unassigned',
          citizen: '[REDACTED]',
          phone: '[REDACTED]',
          lodged: fmtDate(g.created_at),
          due: fmtDate(g.due_at),
          sla: slaInfo(g).breached && !slaInfo(g).done ? 'BREACHED' : 'WITHIN',
          estimate: isMasked ? 0 : g.estimated_cost || 0,
        };
      }),
      [
        { key: 'token', label: 'Token' },
        { key: 'title', label: 'Grievance' },
        { key: 'state', label: 'Redressal State' },
        { key: 'urgency', label: 'Urgency' },
        { key: 'ward', label: 'Ward' },
        { key: 'department', label: 'Department' },
        { key: 'officer', label: 'Officer' },
        { key: 'citizen', label: 'Citizen' },
        { key: 'phone', label: 'Phone' },
        { key: 'lodged', label: 'Lodged On' },
        { key: 'due', label: 'SLA Due' },
        { key: 'sla', label: 'SLA Status' },
        { key: 'estimate', label: 'Estimate (INR)' },
      ]
    );
    downloadCsv(`jansahayak-register-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    logAudit({
      entity: 'register',
      entity_id: 'export',
      action: 'CSV_EXPORT',
      actor_name: profile?.full_name || 'Administrator',
      actor_role: designation,
      details: `Exported ${source.length} rows with protected data and citizen PII masked.`,
    });
    flash(`${source.length} rows exported to CSV`);
  };

  const doLiveExcelExport = async () => {
    setExportBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/admin/excel/export', { method: 'GET', cache: 'no-store' });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload?.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const fnMatch = /filename="([^"]+)"/.exec(cd);
      const fileName = fnMatch?.[1] || 'JanSahayak_AI_Live_Snapshot.xlsx';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const countHeader = res.headers.get('X-Export-Complaints');
      flash(
        countHeader
          ? `Live Excel snapshot downloaded (${countHeader} complaints)`
          : 'Live Excel snapshot downloaded'
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to export live Excel snapshot');
    } finally {
      setExportBusy(false);
    }
  };

  const doCluster = async () => {
    const parent = rows.find((r) => String(r.id) === String(parentId));
    if (!parent) return;
    const children = selectedRows.filter((r) => String(r.id) !== String(parent.id));
    setBusy(true);
    try {
      for (const c of children) {
        await apiSend('grievances', 'PUT', {
          id: c.id,
          event: {
            action: 'note',
            actor_name: profile?.full_name || 'Administrator',
            actor_role: designation,
            remarks: `Merged into root incident ${parent.token}. Batch update: ${broadcast || 'single work order will cover this complaint.'}`,
            remarks_mr: `मूळ घटना ${parent.token} मध्ये विलीन केले.`,
          },
        });
      }
      await apiSend('grievances', 'PUT', {
        id: parent.id,
        upvotes: (parent.upvotes || 0) + children.length,
        event: {
          action: 'note',
          actor_name: profile?.full_name || 'Administrator',
          actor_role: designation,
          remarks: `Root incident for ${children.length} duplicate complaint(s): ${children.map((c) => c.token).join(', ')}.`,
          remarks_mr: `${children.length} दुबार तक्रारींची मूळ घटना.`,
        },
      });
      await logAudit({
        entity: 'grievance',
        entity_id: parent.token,
        action: 'INCIDENT_CLUSTER',
        actor_name: profile?.full_name || 'Administrator',
        actor_role: designation,
        details: `Clustered ${children.length} duplicates into ${parent.token}. Broadcast: ${broadcast || 'none'}`,
      });
      setCluster(false);
      setSel([]);
      setBroadcast('');
      setParentId('');
      flash(`${children.length} duplicate(s) merged into ${parent.token}`);
      load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell>
      <AccessGate module="grid">
        <PageTitle
          title="Grievance Master Grid"
          sub="Every lodged grievance across the 19 statutory redressal states with live SLA countdowns and bulk governance actions."
          icon={<Table2 className="w-5 h-5" />}
          right={
            <>
              {canExportCsv && (
                <GButton variant="outline" onClick={doExport}>
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </GButton>
              )}
              {canExcelAdmin && (
                <>
                  <a href="/api/admin/excel/template" download="JanSahayak_AI_Master_Template.xlsx">
                    <GButton variant="outline" type="button">
                      <FileSpreadsheet className="w-3.5 h-3.5" /> Excel Template
                    </GButton>
                  </a>
                  <GButton variant="outline" type="button" loading={exportBusy} onClick={doLiveExcelExport}>
                    <Download className="w-3.5 h-3.5" /> Export Live Excel
                  </GButton>
                  <GButton variant="outline" onClick={() => setExcelOpen(true)}>
                    <Upload className="w-3.5 h-3.5" /> Import Excel
                  </GButton>
                </>
              )}
              {canCluster && (
                <GButton
                  variant="accent"
                  onClick={() => {
                    setCluster(true);
                    setParentId(String(sel[0] || ''));
                  }}
                  disabled={sel.length < 2}
                >
                  <GitMerge className="w-3.5 h-3.5" /> Cluster duplicates
                </GButton>
              )}
            </>
          }
        />

        <Panel className="mb-4">
          <div className="p-3.5 space-y-3">
            <div className="flex flex-col lg:flex-row gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <GInput
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search token, grievance text, locality or officer…"
                  className="pl-9"
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 lg:w-auto">
                <GSelect value={dept} onChange={(e) => setDept(e.target.value)} className="lg:w-40">
                  <option value="">All departments</option>
                  {meta.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {lang === 'mr' ? d.name_mr : d.name_en}
                    </option>
                  ))}
                </GSelect>
                <GSelect value={ward} onChange={(e) => setWard(e.target.value)} className="lg:w-36">
                  <option value="">All wards</option>
                  {meta.wards.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {lang === 'mr' ? w.name_mr : w.name_en}
                    </option>
                  ))}
                </GSelect>
                <GSelect value={urgency} onChange={(e) => setUrgency(e.target.value)} className="lg:w-32">
                  <option value="">All urgency</option>
                  <option value="EMERGENCY">Emergency</option>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </GSelect>
                <GSelect value={sla} onChange={(e) => setSla(e.target.value as SlaFilter)} className="lg:w-36">
                  <option value="all">Any SLA status</option>
                  <option value="ok">Within SLA</option>
                  <option value="risk">Due in 24 h</option>
                  <option value="breached">Breached</option>
                </GSelect>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('groups')}
                  className={cx(
                    'px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer',
                    viewMode === 'groups' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  Priority Groups (C / M / L)
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={cx(
                    'px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer',
                    viewMode === 'table' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  Master Table
                </button>
              </div>
              <button
                onClick={() => setShowStates((s) => !s)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 bg-white text-[11.5px] font-bold text-slate-700 hover:border-slate-400"
              >
                <Filter className="w-3.5 h-3.5" /> Redressal states
                {states.length > 0 && <span className="px-1.5 rounded bg-orange-600 text-white">{states.length}</span>}
                <ChevronDown className={cx('w-3.5 h-3.5 transition-transform', showStates && 'rotate-180')} />
              </button>
              <button
                type="button"
                onClick={() => setLoopOnly((v) => !v)}
                className={cx(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11.5px] font-bold transition cursor-pointer',
                  loopOnly
                    ? 'bg-rose-600 text-white border-rose-600'
                    : loopAlertCount > 0
                      ? 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100'
                      : 'bg-white text-slate-600 border-slate-300 hover:border-slate-400'
                )}
              >
                Loop / Warning
                {loopAlertCount > 0 && (
                  <span
                    className={cx(
                      'px-1.5 rounded-full text-[10px]',
                      loopOnly ? 'bg-white/25 text-white' : 'bg-rose-600 text-white'
                    )}
                  >
                    {loopAlertCount}
                  </span>
                )}
              </button>
              <span className="text-[11.5px] text-slate-500 font-medium">
                {filtered.length} of {rows.length} grievances
                {activeFilters > 0 && ` · ${activeFilters} filter(s) applied`}
              </span>
              {activeFilters > 0 && (
                <button onClick={clearFilters} className="text-[11.5px] font-bold text-orange-600 hover:underline inline-flex items-center gap-1">
                  <X className="w-3 h-3" /> Clear
                </button>
              )}
            </div>

            {showStates && (
              <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                {REDRESSAL_STATES.map((s) => (
                  <Chip
                    key={s.id}
                    active={states.includes(s.id)}
                    tone={states.includes(s.id) ? undefined : s.tone}
                    onClick={() => setStates((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id]))}
                  >
                    {s.label} {stateCounts[s.id] ? `· ${stateCounts[s.id]}` : ''}
                  </Chip>
                ))}
              </div>
            )}
          </div>
        </Panel>

        {sel.length > 0 && (
          <div className="sticky top-16 z-20 mb-3 rounded-xl bg-[#0F172A] text-white px-4 py-2.5 flex flex-wrap items-center gap-2.5 shadow-lg">
            <span className="text-[12.5px] font-bold">{sel.length} selected</span>
            <span className="h-4 w-px bg-white/20" />
            {canReassign && (
              <GButton size="xs" variant="accent" onClick={() => setReassign(true)}>
                <UserCog className="w-3.5 h-3.5" /> Reassign ward officer
              </GButton>
            )}
            {canExtendSla && (
              <GButton size="xs" variant="outline" className="bg-white/10 border-white/20 text-white hover:bg-white/20" onClick={() => setExtend(true)}>
                <CalendarClock className="w-3.5 h-3.5" /> Extend SLA
              </GButton>
            )}
            {canExportCsv && (
              <GButton size="xs" variant="outline" className="bg-white/10 border-white/20 text-white hover:bg-white/20" onClick={doExport}>
                <Download className="w-3.5 h-3.5" /> Export selection
              </GButton>
            )}
            {canCluster && (
              <GButton
                size="xs"
                variant="outline"
                className="bg-white/10 border-white/20 text-white hover:bg-white/20"
                onClick={() => {
                  setCluster(true);
                  setParentId(String(sel[0]));
                }}
                disabled={sel.length < 2}
              >
                <GitMerge className="w-3.5 h-3.5" /> Merge duplicates
              </GButton>
            )}
            <button onClick={() => setSel([])} className="ml-auto text-[11.5px] font-semibold text-slate-300 hover:text-white">
              Clear selection
            </button>
          </div>
        )}

        {toast && (
          <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 px-4 py-2.5 text-[12.5px] font-semibold">
            {toast}
          </div>
        )}
        {err && <GError message={err} onRetry={load} />}

        {loading ? (
          <GLoading rows={8} />
        ) : filtered.length === 0 ? (
          <Panel>
            <GEmpty
              icon={<Layers className="w-5 h-5" />}
              title="No grievances match these filters"
              hint="Relax the state, ward or SLA filters to widen the register."
              action={<GButton variant="outline" onClick={clearFilters}>Clear filters</GButton>}
            />
          </Panel>
        ) : viewMode === 'groups' ? (
          <div className="space-y-4">
            {(['CRITICAL', 'MEDIUM', 'LOW'] as const).map((bucket) => {
              const items = groupedBySeverity[bucket];
              const headerCls =
                bucket === 'CRITICAL'
                  ? 'bg-red-50 border-red-300 text-red-900'
                  : bucket === 'MEDIUM'
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900';
              const badgeCls =
                bucket === 'CRITICAL'
                  ? 'bg-red-600 text-white'
                  : bucket === 'MEDIUM'
                    ? 'bg-amber-500 text-white'
                    : 'bg-emerald-600 text-white';
              const label =
                bucket === 'CRITICAL'
                  ? '1. CRITICAL — Immediate Safety / Infrastructure Failure'
                  : bucket === 'MEDIUM'
                    ? '2. MEDIUM — Service Disruptions & Moderate Damage'
                    : '3. LOW — Minor Cleanliness & Routine Maintenance';
              return (
                <Panel key={bucket} className="overflow-hidden">
                  <div className={cx('px-4 py-2.5 border-b flex items-center justify-between gap-2', headerCls)}>
                    <span className="text-[12.5px] font-bold tracking-tight">{label}</span>
                    <span className={cx('px-2 py-0.5 rounded-full text-[11px] font-bold', badgeCls)}>
                      {items.length}
                    </span>
                  </div>
                  {items.length === 0 ? (
                    <p className="p-4 text-[12px] text-slate-500">No complaints in {bucket} group matching current filters.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {items.map((g) => {
                        const sev = g.smart_severity;
                        const ev = g.evidence_verification;
                        const st = redressalState(g);
                        const deptName =
                          sev?.recommendedDepartmentName ||
                          meta.departments.find((d) => String(d.id) === String(g.department_id))?.name_en ||
                          '—';
                        return (
                          <div key={g.id} className="p-3.5 hover:bg-slate-50/80 transition flex flex-col md:flex-row gap-3">
                            {/* Evidence thumbnail */}
                            <div className="shrink-0">
                              {g.photo_url ? (
                                <img
                                  src={g.photo_url}
                                  alt={`Evidence for ${g.token}`}
                                  className="w-24 h-20 rounded-lg border border-slate-200 object-cover"
                                />
                              ) : (
                                <div className="w-24 h-20 rounded-lg border border-dashed border-slate-300 bg-slate-50 grid place-items-center text-[10px] text-slate-400 font-semibold text-center px-1">
                                  No Image
                                </div>
                              )}
                            </div>

                            {/* Details & AI reasoning */}
                            <div className="flex-1 min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] font-bold text-slate-600">{g.token}</span>
                                <span className={cx('px-2 py-0.5 rounded-full text-[10px] font-bold', badgeCls)}>
                                  {bucket}
                                </span>
                                <StateBadge tone={st.tone} dot={false}>
                                  {st.label}
                                </StateBadge>
                                {ev?.status ? (
                                  <span
                                    className={cx(
                                      'px-2 py-0.5 rounded-full border text-[10px] font-bold',
                                      ev.status === 'VERIFIED'
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : ev.status === 'FAILED'
                                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                                          : 'bg-amber-50 text-amber-800 border-amber-200'
                                    )}
                                  >
                                    Image: {ev.status}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full border bg-slate-50 text-slate-500 border-slate-200 text-[10px] font-semibold">
                                    {sev?.manualVerificationBypass ? 'Manual Emergency Verification' : 'No Verification'}
                                  </span>
                                )}
                                {sev?.adminOverride && (
                                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                                    Overridden by {sev.adminOverride.by}
                                  </span>
                                )}
                                {g.task_summary && g.task_summary.loop_frozen > 0 && (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold uppercase">
                                    LOOP FROZEN ({g.task_summary.loop_frozen})
                                  </span>
                                )}
                                {g.task_summary && g.task_summary.warning_issued > 0 && (
                                  <span className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-900 border border-orange-300 text-[10px] font-bold">
                                    WARN #1 ({g.task_summary.warning_issued})
                                  </span>
                                )}
                                {g.task_summary && g.task_summary.total > 0 && (
                                  <span
                                    className={cx(
                                      'px-2 py-0.5 rounded-full border text-[10px] font-bold',
                                      g.task_summary.can_close
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : 'bg-amber-50 text-amber-900 border-amber-200'
                                    )}
                                  >
                                    Tasks {g.task_summary.completed}/{g.task_summary.total}
                                  </span>
                                )}
                              </div>
                              <Link
                                href={`/admin/case/${g.id}`}
                                className="block text-[13.5px] font-bold text-slate-900 hover:text-orange-600 truncate"
                              >
                                {g.title}
                              </Link>
                              <p className="text-[11.5px] text-slate-600 line-clamp-2">
                                <strong>AI Reason:</strong>{' '}
                                {sev?.reason || g.policy_gate_reason || 'Legacy case — no AI severity analysis recorded.'}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                <strong>Dept:</strong> {deptName}
                                {typeof sev?.confidence === 'number' && ` · Confidence: ${Math.round(sev.confidence * 100)}%`}
                                {ev?.reason && ` · Verification: ${ev.reason}`}
                              </p>
                            </div>

                            {/* Actions */}
                            <div className="flex md:flex-col items-end justify-between gap-1.5 shrink-0">
                              <Link
                                href={`/admin/case/${g.id}`}
                                className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-800 whitespace-nowrap"
                              >
                                Open Case File
                              </Link>
                              {canOverrideSeverity && (
                                <button
                                  type="button"
                                  onClick={() => openOverride(g)}
                                  className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer"
                                >
                                  Override Severity
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Panel>
              );
            })}
          </div>
        ) : (
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[1040px]">
                <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                  <tr className="text-[10px] uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5 w-9">
                      <input
                        type="checkbox"
                        className="w-3.5 h-3.5 accent-orange-600"
                        checked={sel.length > 0 && sel.length === filtered.length}
                        onChange={(e) => setSel(e.target.checked ? filtered.map((f) => f.id) : [])}
                      />
                    </th>
                    <th className="px-3 py-2.5 font-bold">Token / Grievance</th>
                    <th className="px-3 py-2.5 font-bold">Redressal State</th>
                    <th className="px-3 py-2.5 font-bold">Ward / Dept</th>
                    <th className="px-3 py-2.5 font-bold">Officer</th>
                    <th className="px-3 py-2.5 font-bold">Work Progress</th>
                    <th className="px-3 py-2.5 font-bold w-44">SLA Countdown</th>
                    <th className="px-3 py-2.5 font-bold w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((g) => {
                    const st = redressalState(g);
                    const s = slaInfo(g);
                    const tone = s.done ? 'green' : s.breached ? 'red' : s.pct > 75 ? 'amber' : 'indigo';
                    return (
                      <tr key={g.id} className={cx('hover:bg-slate-50 transition', sel.includes(g.id) && 'bg-orange-50/50')}>
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="checkbox"
                            className="w-3.5 h-3.5 accent-orange-600 mt-1"
                            checked={sel.includes(g.id)}
                            onChange={(e) => setSel((p) => (e.target.checked ? [...p, g.id] : p.filter((x) => x !== g.id)))}
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top max-w-[320px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-[10.5px] font-bold text-slate-500">{g.token}</span>
                            {g.priority_score_breakdown && (
                              <span
                                title={`${g.priority_score_breakdown.formula} (${g.priority_score_breakdown.excluded_factors_note})`}
                                className="text-[9.5px] font-mono font-bold bg-slate-900 text-white px-1.5 rounded"
                              >
                                P:{g.priority_score_breakdown.score}
                              </span>
                            )}
                            {g.duplicate_group && (
                              <span className="text-[9.5px] font-bold bg-purple-50 text-purple-700 border border-purple-200 px-1.5 rounded">
                                #{g.duplicate_group.incident_code}
                              </span>
                            )}
                            {Array.isArray(g.sla_alerts) && g.sla_alerts.length > 0 && (
                              <span className="text-[9.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200 px-1.5 rounded">
                                SLA:{g.sla_alerts[0].risk_level}
                              </span>
                            )}
                            {g.task_summary && g.task_summary.loop_frozen > 0 && (
                              <span className="text-[9.5px] font-bold uppercase bg-rose-600 text-white px-1.5 rounded">
                                LOOP FROZEN
                              </span>
                            )}
                            {g.task_summary && g.task_summary.warning_issued > 0 && (
                              <span className="text-[9.5px] font-bold uppercase bg-orange-100 text-orange-900 border border-orange-300 px-1.5 rounded">
                                WARN #1
                              </span>
                            )}
                            {g.task_summary && g.task_summary.total > 0 && (
                              <span
                                className={cx(
                                  'text-[9.5px] font-bold border px-1.5 rounded',
                                  g.task_summary.can_close
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-amber-50 text-amber-900 border-amber-200'
                                )}
                              >
                                Tasks {g.task_summary.completed}/{g.task_summary.total}
                              </span>
                            )}
                            {isEmergency(g) && (
                              <span className="text-[9.5px] font-bold uppercase tracking-wide bg-red-600 text-white px-1.5 rounded">
                                Emergency
                              </span>
                            )}
                            {g.escalation_level > 0 && (
                              <span className="text-[9.5px] font-bold uppercase bg-red-50 text-red-700 border border-red-200 px-1.5 rounded">
                                L{g.escalation_level}
                              </span>
                            )}
                          </div>
                          <button
                            onClick={() => setDetail(g)}
                            className="block text-left text-[13px] font-semibold text-slate-800 hover:text-orange-600 leading-snug truncate max-w-[310px]"
                          >
                            {g.title}
                          </button>
                          <p className="text-[11px] text-slate-500 truncate max-w-[310px]">
                            {pii(g.citizen_name, effectiveMaskPII)} · {pii(g.citizen_phone, effectiveMaskPII, 'phone')}
                          </p>
                          {(g.policy_gate_reason || g.ai_sentiment) && (
                            <p className="text-[10px] text-slate-500 truncate max-w-[310px] mt-0.5">
                              {g.ai_sentiment ? `${g.ai_sentiment} · ` : ''}
                              {typeof g.confidence_score === 'number' ? `${Math.round(g.confidence_score * 100)}% · ` : ''}
                              {g.policy_gate_reason} ({t('aiUnverifiedLabel')})
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          {st.id === 'APPROVAL_PENDING' && canSanction ? (
                            <button onClick={() => setSanction(g)} title="Open sanction sheet" className="block text-left">
                              <StateBadge tone={st.tone}>{st.label}</StateBadge>
                            </button>
                          ) : (
                            <StateBadge tone={st.tone}>{st.label}</StateBadge>
                          )}
                          <p className="text-[10.5px] text-slate-400 mt-1 capitalize">{g.priority} urgency</p>
                          {st.id === 'APPROVAL_PENDING' && canSanction && Number(g.estimated_cost || 0) > 25000 && (
                            <button onClick={() => setSanction(g)} className="mt-1 text-[10.5px] font-bold text-orange-600 hover:underline">
                              Review ₹{Number(g.estimated_cost).toLocaleString('en-IN')} sanction →
                            </button>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top text-[12px] text-slate-700">
                          <p className="font-semibold">{meta.wards.find((w) => String(w.id) === String(g.ward_id))?.code || '—'}</p>
                          <p className="text-[11px] text-slate-500 truncate max-w-[140px]">
                            {meta.departments.find((d) => String(d.id) === String(g.department_id))?.code || '—'}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 align-top text-[12px] text-slate-700">
                          {g.assigned_to || <span className="text-slate-400 italic">Unassigned</span>}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <div className="flex flex-col gap-1.5 items-start">
                            <button
                              type="button"
                              onClick={(e) => setProgressTarget({ id: g.id, trigger: e.currentTarget })}
                              className="inline-flex items-center justify-center px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-[11px] font-bold transition focus:outline-none focus:ring-2 focus:ring-slate-400 whitespace-nowrap cursor-pointer"
                            >
                              Work Progress
                            </button>
                            {canUpdateProgress && (
                              <button
                                type="button"
                                onClick={() => setWorkUpdateTarget(g)}
                                className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-md bg-green-600 hover:bg-green-700 text-white text-[11px] font-bold shadow-xs transition focus:outline-none focus:ring-2 focus:ring-green-400 whitespace-nowrap cursor-pointer"
                              >
                                <ClipboardCheck className="w-3 h-3" /> Update Work
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <div className="flex items-center justify-between text-[10.5px] font-bold mb-1">
                            <span className="text-slate-500">{g.sla_hours}h charter</span>
                            <span className={cx(s.breached && !s.done ? 'text-red-600' : s.done ? 'text-emerald-600' : 'text-slate-600')}>
                              {s.done ? 'met' : s.breached ? `+${s.label} over` : `${s.label} left`}
                            </span>
                          </div>
                          <Meter pct={s.pct} tone={tone} />
                          <p className="text-[10px] text-slate-400 mt-1">Due {fmtDate(g.due_at)}</p>
                        </td>
                        <td className="px-3 py-2.5 align-top relative">
                          <button
                            onClick={() => setMenu(menu === g.id ? null : g.id)}
                            className="w-7 h-7 grid place-items-center rounded-md hover:bg-slate-200 text-slate-500"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                          {menu === g.id && (
                            <>
                              <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />
                              <div className="absolute right-2 top-9 z-20 w-48 bg-white border border-slate-200 rounded-lg shadow-xl py-1">
                                <button
                                  onClick={() => {
                                    setDetail(g);
                                    setMenu(null);
                                  }}
                                  className="w-full text-left px-3 py-1.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Quick view
                                </button>
                                <Link href={`/admin/case/${g.id}`} className="block px-3 py-1.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50">
                                  Open full case file
                                </Link>
                                {canUpdateProgress && (
                                  <button
                                    onClick={() => {
                                      setWorkUpdateTarget(g);
                                      setMenu(null);
                                    }}
                                    className="w-full text-left px-3 py-1.5 text-[12px] font-bold text-green-700 hover:bg-green-50"
                                  >
                                    Update Work (Ext 01)
                                  </button>
                                )}
                                {canReassign && (
                                  <button
                                    onClick={() => {
                                      setSel([g.id]);
                                      setReassign(true);
                                      setMenu(null);
                                    }}
                                    className="w-full text-left px-3 py-1.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    Reassign officer
                                  </button>
                                )}
                                {canExtendSla && (
                                  <button
                                    onClick={() => {
                                      setSel([g.id]);
                                      setExtend(true);
                                      setMenu(null);
                                    }}
                                    className="w-full text-left px-3 py-1.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    Extend SLA deadline
                                  </button>
                                )}
                                {st.id === 'APPROVAL_PENDING' && canSanction && (
                                  <button
                                    onClick={() => {
                                      setSanction(g);
                                      setMenu(null);
                                    }}
                                    className="w-full text-left px-3 py-1.5 text-[12px] font-bold text-orange-600 hover:bg-orange-50"
                                  >
                                    Open sanction sheet
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        )}

        <GModal
          open={reassign}
          onClose={() => setReassign(false)}
          title="Reassign ward officer"
          sub={`${selectedRows.length} case(s) selected`}
          width="max-w-lg"
          footer={
            <>
              <GButton variant="outline" onClick={() => setReassign(false)}>
                Cancel
              </GButton>
              <GButton variant="accent" loading={busy} onClick={doReassign} disabled={!officer}>
                Confirm reassignment
              </GButton>
            </>
          }
        >
          <GField label="Relieving / receiving officer" required>
            <GSelect value={officer} onChange={(e) => setOfficer(e.target.value)}>
              <option value="">Select officer</option>
              {engineers.map((s) => (
                <option key={s.id} value={s.name_en}>
                  {s.name_en} · {s.designation.replace(/_/g, ' ')} · {s.active_cases} active
                </option>
              ))}
            </GSelect>
          </GField>
          <GField label="Order remarks" hint="recorded in the audit trail">
            <GTextarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason for reassignment" />
          </GField>
          <div className="rounded-lg bg-slate-100 p-3 text-[11.5px] text-slate-600 max-h-32 overflow-y-auto">
            {selectedRows.map((r) => (
              <p key={r.id} className="truncate">
                <span className="font-mono font-bold">{r.token}</span> · {r.title}
              </p>
            ))}
          </div>
        </GModal>

        <GModal
          open={extend}
          onClose={() => setExtend(false)}
          title="Extend SLA deadline"
          sub={`${selectedRows.length} case(s) selected`}
          width="max-w-lg"
          footer={
            <>
              <GButton variant="outline" onClick={() => setExtend(false)}>
                Cancel
              </GButton>
              <GButton variant="accent" loading={busy} onClick={doExtend}>
                Apply extension
              </GButton>
            </>
          }
        >
          <GField label="Additional hours" required>
            <GSelect value={addHours} onChange={(e) => setAddHours(e.target.value)}>
              <option value="6">6 hours</option>
              <option value="12">12 hours</option>
              <option value="24">24 hours (1 working day)</option>
              <option value="48">48 hours</option>
              <option value="72">72 hours</option>
            </GSelect>
          </GField>
          <GField label="Justification" hint="mandatory for commissioner review" required>
            <GTextarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Material shortage, monsoon, land dispute…" />
          </GField>
          <p className="text-[11.5px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Extensions are hash-chained into the audit ledger and surface in the RTI dossier for the affected cases.
          </p>
        </GModal>

        <GModal
          open={cluster}
          onClose={() => setCluster(false)}
          title="Root incident clustering"
          sub="Merge duplicate complaints and broadcast a single batch update"
          footer={
            <>
              <GButton variant="outline" onClick={() => setCluster(false)}>
                Cancel
              </GButton>
              <GButton variant="accent" loading={busy} onClick={doCluster} disabled={!parentId || sel.length < 2}>
                <GitMerge className="w-3.5 h-3.5" /> Merge {Math.max(0, sel.length - 1)} duplicate(s)
              </GButton>
            </>
          }
        >
          <GField label="Root incident (parent case)" required>
            <GSelect value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">Select the parent grievance</option>
              {selectedRows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.token} · {r.title.slice(0, 60)}
                </option>
              ))}
            </GSelect>
          </GField>
          <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
            {selectedRows.map((r) => (
              <div key={r.id} className="px-3 py-2 flex items-center gap-2.5">
                <span
                  className={cx(
                    'text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded',
                    String(r.id) === parentId ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                  )}
                >
                  {String(r.id) === parentId ? 'Root' : 'Duplicate'}
                </span>
                <span className="font-mono text-[10.5px] font-bold text-slate-500">{r.token}</span>
                <span className="text-[12px] text-slate-700 truncate flex-1">{r.title}</span>
              </div>
            ))}
          </div>
          <GField label="Batch update broadcast to all merged complainants">
            <GTextarea
              value={broadcast}
              onChange={(e) => setBroadcast(e.target.value)}
              placeholder="A single work order has been sanctioned for this stretch; all merged complaints will be closed together."
            />
          </GField>
        </GModal>

        <Drawer
          open={!!detail}
          onClose={() => setDetail(null)}
          title={detail?.token || ''}
          sub={detail ? redressalState(detail).label : ''}
          footer={
            detail && (
              <>
                <Link href={`/admin/case/${detail.id}`} className="flex-1">
                  <GButton variant="primary" className="w-full">
                    Open full case file
                  </GButton>
                </Link>
                {canReassign && (
                  <GButton
                    variant="outline"
                    onClick={() => {
                      setSel([detail.id]);
                      setReassign(true);
                      setDetail(null);
                    }}
                  >
                    Reassign
                  </GButton>
                )}
              </>
            )
          }
        >
          {detail && (
            <>
              <h4 className="text-[15px] font-bold text-slate-900 leading-snug">{detail.title}</h4>
              <p className="text-[13px] text-slate-600 leading-relaxed">{detail.description}</p>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  ['Citizen', pii(detail.citizen_name, effectiveMaskPII)],
                  ['Contact', pii(detail.citizen_phone, effectiveMaskPII, 'phone')],
                  ['Ward', meta.wards.find((w) => String(w.id) === String(detail.ward_id))?.name_en || '—'],
                  ['Department', meta.departments.find((d) => String(d.id) === String(detail.department_id))?.name_en || '—'],
                  ['Officer', detail.assigned_to || 'Unassigned'],
                  ['Channel', detail.channel.replace(/_/g, ' ')],
                  ['Lodged', fmtDate(detail.created_at)],
                  ['SLA due', fmtDate(detail.due_at)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{k}</p>
                    <p className="text-[12.5px] font-semibold text-slate-800 mt-0.5 break-words">{v}</p>
                  </div>
                ))}
              </div>
              {detail.photo_url && (
                <img src={detail.photo_url} alt="evidence" className="w-full rounded-lg border border-slate-200 object-cover max-h-52" />
              )}
              {redressalState(detail).id === 'APPROVAL_PENDING' && canSanction && (
                <GButton
                  variant="accent"
                  className="w-full"
                  onClick={() => {
                    setSanction(detail);
                    setDetail(null);
                  }}
                >
                  Open sanction sheet
                </GButton>
              )}
            </>
          )}
        </Drawer>

        <GModal
          open={Boolean(overrideTarget)}
          onClose={() => setOverrideTarget(null)}
          title={`Override AI Severity · ${overrideTarget?.token || ''}`}
          sub="Creates an immutable ADMIN_SEVERITY_OVERRIDE audit record in PostgreSQL."
          width="max-w-md"
          footer={
            <>
              <GButton variant="outline" onClick={() => setOverrideTarget(null)}>
                Cancel
              </GButton>
              <GButton
                variant="accent"
                loading={busy}
                disabled={overrideReason.trim().length < 4}
                onClick={submitSeverityOverride}
              >
                Save Override
              </GButton>
            </>
          }
        >
          <div className="space-y-3">
            <GField label="New Severity Level" required>
              <GSelect
                value={overrideSeverity}
                onChange={(e) => setOverrideSeverity(e.target.value as 'CRITICAL' | 'MEDIUM' | 'LOW')}
              >
                <option value="CRITICAL">CRITICAL (Immediate safety risk / photo required)</option>
                <option value="MEDIUM">MEDIUM (Service disruption / photo optional)</option>
                <option value="LOW">LOW (Minor / routine maintenance)</option>
              </GSelect>
            </GField>
            <GField label="Audit Reason" required>
              <GTextarea
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Explain why AI severity classification is being overridden..."
              />
            </GField>
          </div>
        </GModal>

        <SanctionDrawer
          grievance={sanction}
          onClose={() => setSanction(null)}
          onDecided={(m) => {
            flash(m);
            load();
          }}
        />
        <WorkProgressDrawer
          complaintId={progressTarget?.id || null}
          open={Boolean(progressTarget)}
          onClose={() => setProgressTarget(null)}
          canUpdate={canUpdateProgress}
          onUpdated={() => {
            flash('Work progress updated');
            load(true);
          }}
          returnFocusTo={progressTarget?.trigger || null}
        />
        <WorkUpdateModal
          grievance={workUpdateTarget}
          open={Boolean(workUpdateTarget)}
          onClose={() => setWorkUpdateTarget(null)}
          onUpdated={(u, mail) => {
            const mailNote = mail
              ? ` · Emails — User: ${mail.citizen || '—'}, Admin: ${mail.admin || '—'}`
              : '';
            flash(`Work update saved for ${u.complaint_token} — shown in citizen's Scheme box${mailNote}`);
            load(true);
          }}
        />
        {canExcelAdmin && (
          <ExcelImportModal
            open={excelOpen}
            onClose={() => setExcelOpen(false)}
            onImported={(m) => {
              flash(m);
              load();
            }}
          />
        )}
      </AccessGate>
    </AdminShell>
  );
}
