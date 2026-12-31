'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  Fingerprint,
  FileSearch,
  FileText,
  History,
  Link2,
  Lock,
  Scale,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { apiGet, type Approval, type GEvent, type Grievance, type Inspection } from '@/lib/ui-api';
import { useAuth } from '@/context/AuthContext';
import { useGov } from '@/context/GovContext';
import { useMeta } from '@/context/MetaContext';
import { logAudit, pii, redressalState } from '@/lib/gov';
import { fmtDate, fmtMoney } from '@/lib/ui-helpers';
import {
  Chip,
  GButton,
  GEmpty,
  GError,
  GInput,
  GLoading,
  GSelect,
  Kpi,
  Panel,
  PanelHead,
  PageTitle,
  StateBadge,
  Toggle,
  cx,
} from '@/components/gov-ui';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from './shared';

interface AuditRow {
  id: number;
  entity: string;
  entity_id: string;
  action: string;
  actor_name: string;
  actor_role: string;
  actor_type?: string;
  agent_name?: string | null;
  model_name?: string | null;
  confidence?: number | null;
  reasoning?: string | null;
  complaint_id?: string | null;
  details: string;
  ip_hint: string;
  prev_hash: string;
  hash: string;
  created_at: string;
}

const ACTION_TONE: Record<string, 'green' | 'amber' | 'red' | 'indigo' | 'slate'> = {
  WORK_ORDER_APPROVED: 'green',
  ACCOUNT_PROVISIONED: 'green',
  KB_INDEXED: 'green',
  SLA_EXTENSION: 'amber',
  RETURNED_FOR_CORRECTION: 'amber',
  LEAVE_HANDOVER: 'amber',
  HOLIDAY_ADDED: 'amber',
  WORK_ORDER_REJECTED: 'red',
  ESCALATION: 'red',
  CHARTER_AMENDED: 'indigo',
  AI_POLICY_CHANGE: 'indigo',
  INCIDENT_CLUSTER: 'indigo',
  BULK_REASSIGN: 'indigo',
  CSV_EXPORT: 'slate',
};

export default function AuditRTIView() {
  const { profile, designation } = useAuth();
  const { maskPII, setMaskPII } = useGov();
  const meta = useMeta();

  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [cases, setCases] = useState<Grievance[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [entity, setEntity] = useState('');
  const [actorFilter, setActorFilter] = useState<'ALL' | 'AI_SYSTEM' | 'HUMAN'>('ALL');
  const [dossierId, setDossierId] = useState('');
  const [building, setBuilding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [l, c] = await Promise.all([apiGet<AuditRow[]>('audit', { limit: 300 }), apiGet<Grievance[]>('grievances', { limit: 400 })]);
      setLogs(l);
      setCases(c);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load the audit ledger');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const entities = useMemo(() => Array.from(new Set(logs.map((l) => l.entity))), [logs]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return logs.filter((l) => {
      if (actorFilter === 'AI_SYSTEM' && l.actor_type !== 'AI_SYSTEM' && l.actor_name !== 'AI_SYSTEM') return false;
      if (actorFilter === 'HUMAN' && (l.actor_type === 'AI_SYSTEM' || l.actor_name === 'AI_SYSTEM')) return false;
      if (entity && l.entity !== entity) return false;
      if (term && !`${l.action} ${l.actor_name} ${l.agent_name || ''} ${l.model_name || ''} ${l.details} ${l.entity_id} ${l.hash}`.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [logs, q, entity, actorFilter]);

  const chainOk = useMemo(() => {
    const asc = [...logs].sort((a, b) => a.id - b.id);
    return asc.every((l, i) => (i === 0 ? true : l.prev_hash === asc[i - 1].hash));
  }, [logs]);

  const generateDossier = async () => {
    const g = cases.find((c) => String(c.id) === String(dossierId));
    if (!g) return;
    setBuilding(true);
    try {
      const [events, inspections, approvals] = await Promise.all([
        apiGet<GEvent[]>('events', { grievance_id: g.id }),
        apiGet<Inspection[]>('inspections', { grievance_id: g.id }),
        apiGet<Approval[]>('approvals', { grievance_id: g.id }),
      ]);
      const related = logs.filter((l) => l.entity_id.includes(g.token));
      const ward = meta.wards.find((w) => String(w.id) === String(g.ward_id));
      const dept = meta.departments.find((d) => String(d.id) === String(g.department_id));
      const st = redressalState(g);

      const esc = (s: string) => String(s ?? '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c] || c);
      const html = `<!doctype html><html><head><meta charset="utf-8"/><title>RTI Dossier ${esc(g.token)}</title>
<style>
*{box-sizing:border-box}body{font:12px/1.55 "IBM Plex Sans",Arial,sans-serif;color:#0F172A;margin:0;padding:34px 44px;background:#fff}
h1{font-size:19px;margin:0 0 2px}h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#475569;margin:22px 0 8px;border-bottom:1px solid #CBD5E1;padding-bottom:4px}
.head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #0F172A;padding-bottom:12px}
.seal{text-align:right;font-size:10px;color:#64748B}
table{width:100%;border-collapse:collapse;margin-top:6px}td,th{border:1px solid #CBD5E1;padding:6px 8px;text-align:left;vertical-align:top;font-size:11.5px}
th{background:#F1F5F9;font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#475569;width:170px}
.hash{font-family:"IBM Plex Mono",monospace;font-size:9.5px;color:#475569;word-break:break-all}
.note{margin-top:26px;border:1px solid #CBD5E1;background:#F8FAFC;padding:10px;font-size:10.5px;color:#334155}
.badge{display:inline-block;border:1px solid #CBD5E1;border-radius:4px;padding:1px 6px;font-size:10px;text-transform:uppercase;letter-spacing:.05em}
@media print{body{padding:16px}}
</style></head><body>
<div class="head">
  <div><h1>Legal Dossier — Grievance ${esc(g.token)}</h1>
  <div style="font-size:11px;color:#475569">Shivneri Nagarpalika, Maharashtra · JanSahayak AI governance console</div></div>
  <div class="seal">RTI Act 2005, s.4(1)(b)<br/>Generated ${new Date().toLocaleString('en-IN')}<br/>By ${esc(profile?.full_name || 'Administrator')}<br/>PII masking: <b>${maskPII ? 'ENABLED' : 'DISABLED'}</b></div>
</div>

<h2>1. Particulars of the grievance</h2>
<table>
<tr><th>Token</th><td>${esc(g.token)}</td></tr>
<tr><th>Subject</th><td>${esc(g.title)}</td></tr>
<tr><th>Description</th><td>${esc(g.description)}</td></tr>
<tr><th>Complainant</th><td>${esc(pii(g.citizen_name, maskPII))} · ${esc(pii(g.citizen_phone, maskPII, 'phone'))}</td></tr>
<tr><th>Ward / Department</th><td>${esc(ward?.name_en || '—')} (${esc(ward?.code || '')}) · ${esc(dept?.name_en || '—')}</td></tr>
<tr><th>Lodged on / channel</th><td>${esc(fmtDate(g.created_at))} · ${esc(g.channel.replace(/_/g, ' '))}</td></tr>
<tr><th>Charter SLA</th><td>${g.sla_hours} hours · due ${esc(fmtDate(g.due_at))}</td></tr>
<tr><th>Present state</th><td><span class="badge">${esc(st.label)}</span> · escalation level ${g.escalation_level}</td></tr>
<tr><th>Assigned officer</th><td>${esc(g.assigned_to || 'Not assigned')}</td></tr>
</table>

<h2>2. Chronological decision trace (${events.length} entries)</h2>
<table><tr><th>Date</th><th style="width:auto">Action, officer and remarks</th></tr>
${events
  .map(
    (e) =>
      `<tr><td>${esc(new Date(e.created_at).toLocaleString('en-IN'))}</td><td><b>${esc(e.action.replace(/_/g, ' '))}</b> — ${esc(
        e.remarks
      )}<br/><i>${esc(pii(e.actor_name, maskPII))}, ${esc(e.actor_role.replace(/_/g, ' '))}</i></td></tr>`
  )
  .join('')}
</table>

<h2>3. Technical inspections (${inspections.length})</h2>
${
  inspections.length
    ? `<table><tr><th>Date</th><th style="width:auto">Finding</th><th style="width:110px">Estimate</th></tr>${inspections
        .map(
          (i) =>
            `<tr><td>${esc(fmtDate(i.created_at))}</td><td>${esc(i.findings)}<br/><i>Severity ${esc(i.severity)} · ${esc(
              i.engineer_name
            )}</i></td><td>${esc(fmtMoney(i.estimated_cost))}</td></tr>`
        )
        .join('')}</table>`
    : '<p style="font-size:11.5px">No technical inspection was required for this grievance.</p>'
}

<h2>4. Financial decisions (${approvals.length})</h2>
${
  approvals.length
    ? `<table><tr><th>Date</th><th style="width:auto">Decision and reasons</th><th style="width:110px">Amount</th></tr>${approvals
        .map(
          (a) =>
            `<tr><td>${esc(fmtDate(a.created_at))}</td><td><b>${esc(a.decision.toUpperCase())}</b> — ${esc(a.remarks)}<br/><i>${esc(
              a.approver_name
            )}, ${esc(a.approver_role.replace(/_/g, ' '))}</i></td><td>${esc(fmtMoney(a.amount))}</td></tr>`
        )
        .join('')}</table>`
    : '<p style="font-size:11.5px">No financial sanction was involved.</p>'
}

<h2>5. Tamper-evident audit hashes (${related.length})</h2>
${
  related.length
    ? `<table><tr><th>Action</th><th style="width:auto">SHA-256 integrity hash</th></tr>${related
        .map((l) => `<tr><td>${esc(l.action)}<br/><i>${esc(fmtDate(l.created_at))}</i></td><td class="hash">${esc(l.hash)}</td></tr>`)
        .join('')}</table>`
    : '<p style="font-size:11.5px">No console-level administrative overrides were recorded on this file.</p>'
}

<div class="note"><b>Certificate.</b> This dossier is a system-generated extract from the JanSahayak AI grievance register maintained by
Shivneri Nagarpalika. Every entry above is immutably hash-chained; the chain verification status at the time of generation was
<b>${chainOk ? 'INTACT' : 'BROKEN — refer to the IT cell'}</b>. The document is admissible as an electronic record under s.65B of the
Indian Evidence Act, 1872 read with the Information Technology Act, 2000. ${
        maskPII ? 'Personally identifiable information has been redacted under s.8(1)(j) of the RTI Act, 2005.' : ''
      }</div>
<script>window.onload=function(){setTimeout(function(){window.print()},350)}</script>
</body></html>`;

      const w = window.open('', '_blank');
      if (w) {
        w.document.write(html);
        w.document.close();
      }
      await logAudit({
        entity: 'rti_dossier',
        entity_id: g.token,
        action: 'RTI_DOSSIER_GENERATED',
        actor_name: profile?.full_name || 'Administrator',
        actor_role: designation,
        details: `Court-admissible dossier generated for ${g.token} with PII masking ${maskPII ? 'enabled' : 'disabled'}.`,
      });
      load();
    } finally {
      setBuilding(false);
    }
  };

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={6} />
      ) : (
        <AccessGate module="audit">
          <PageTitle
            title="Audit, Decision Trace & RTI Dossier"
            sub="Every administrative override is hash-chained. Generate court-admissible dossiers and redact personal data in one click."
            icon={<ShieldCheck className="w-5 h-5" />}
            right={
              <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5">
                {maskPII ? <EyeOff className="w-3.5 h-3.5 text-orange-600" /> : <Eye className="w-3.5 h-3.5 text-slate-400" />}
                <span className="text-[11.5px] font-bold text-slate-700">Global PII masking</span>
                <Toggle checked={maskPII} onChange={setMaskPII} />
              </div>
            }
          />

          {err && <GError message={err} onRetry={load} />}

          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
            <Kpi label="Audit entries" value={logs.length} delta="administrative overrides logged" icon={<History className="w-4 h-4" />} />
            <Kpi
              label="Chain integrity"
              value={chainOk ? 'INTACT' : 'BROKEN'}
              delta="SHA-256 linked ledger"
              tone={chainOk ? 'green' : 'red'}
              icon={<Fingerprint className="w-4 h-4" />}
            />
            <Kpi
              label="PII exposure"
              value={maskPII ? 'Masked' : 'Visible'}
              delta={maskPII ? 'RTI s.8(1)(j) redaction on' : 'full identities shown'}
              tone={maskPII ? 'green' : 'amber'}
              icon={<Lock className="w-4 h-4" />}
            />
            <Kpi
              label="Dossiers issued"
              value={logs.filter((l) => l.action === 'RTI_DOSSIER_GENERATED').length}
              delta="court-admissible extracts"
              tone="indigo"
              icon={<Scale className="w-4 h-4" />}
            />
          </div>

          <Panel className="mb-4">
            <PanelHead
              title="RTI Legal Dossier generator"
              sub="Compiles particulars, the full decision trace, inspections, sanctions and integrity hashes into one printable PDF."
              icon={<FileText className="w-4 h-4" />}
            />
            <div className="p-4 flex flex-col sm:flex-row gap-2.5 sm:items-end">
              <div className="flex-1">
                <p className="text-[11.5px] font-bold uppercase tracking-wide text-slate-600 mb-1.5">Select the grievance</p>
                <GSelect value={dossierId} onChange={(e) => setDossierId(e.target.value)}>
                  <option value="">Choose a case file…</option>
                  {cases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.token} · {c.title.slice(0, 70)}
                    </option>
                  ))}
                </GSelect>
              </div>
              <GButton variant="accent" size="md" loading={building} onClick={generateDossier} disabled={!dossierId}>
                <FileSearch className="w-4 h-4" /> Generate RTI dossier
              </GButton>
            </div>
            <p className="px-4 pb-4 text-[11.5px] text-slate-500">
              The dossier opens in a print-ready window — choose “Save as PDF”. Generation is itself written to the audit ledger.
            </p>
          </Panel>

          <Panel className="overflow-hidden">
            <PanelHead
              title="Decision audit ledger"
              sub="Chronological, tamper-evident record of every console action."
              icon={<History className="w-4 h-4" />}
              right={
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-44">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <GInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search trail" className="pl-8 py-1.5 text-[12px]" />
                  </div>
                  <GSelect value={actorFilter} onChange={(e) => setActorFilter(e.target.value as 'ALL' | 'AI_SYSTEM' | 'HUMAN')} className="w-36 py-1.5 text-[12px]" aria-label="Filter by actor">
                    <option value="ALL">All actors</option>
                    <option value="AI_SYSTEM">AI_SYSTEM only</option>
                    <option value="HUMAN">Staff / Human</option>
                  </GSelect>
                  <GSelect value={entity} onChange={(e) => setEntity(e.target.value)} className="w-36 py-1.5 text-[12px]">
                    <option value="">All entities</option>
                    {entities.map((e) => (
                      <option key={e} value={e}>
                        {e.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </GSelect>
                </div>
              }
            />
            <div className="max-h-[620px] overflow-y-auto px-4 py-4">
              <ol className="relative pl-8">
                <span className="absolute left-[11px] top-2 bottom-2 w-[2px] bg-slate-200 rounded" />
                {filtered.map((l, i) => {
                  const tone = ACTION_TONE[l.action] || 'slate';
                  const linked = i < filtered.length - 1 && filtered[i + 1].hash === l.prev_hash;
                  const isAgent = l.actor_type === 'AI_SYSTEM' || l.actor_name === 'AI_SYSTEM' || /agent|system|ai/i.test(l.actor_role) || l.entity === 'ai_policy';
                  return (
                    <li key={l.id} className="relative pb-5 last:pb-0">
                      <span
                        className={cx(
                          'absolute -left-8 top-0.5 w-6 h-6 rounded-full grid place-items-center ring-4 ring-white',
                          tone === 'green'
                            ? 'bg-emerald-500'
                            : tone === 'amber'
                              ? 'bg-amber-500'
                              : tone === 'red'
                                ? 'bg-red-500'
                                : tone === 'indigo'
                                  ? 'bg-indigo-500'
                                  : 'bg-slate-400'
                        )}
                      >
                        {linked ? <Lock className="w-3 h-3 text-white" /> : <Fingerprint className="w-3 h-3 text-white" />}
                      </span>

                      <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 hover:border-slate-300 transition">
                        <div className="flex flex-wrap items-center gap-2 mb-1.5">
                          <StateBadge tone={tone}>{l.action.replace(/_/g, ' ')}</StateBadge>
                          <Chip>{l.entity.replace(/_/g, ' ')}</Chip>
                          <span className="font-mono text-[10.5px] font-bold text-slate-500">{l.entity_id || '—'}</span>
                          <span className="ml-auto text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded tabular-nums">
                            {new Date(l.created_at).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <p className="text-[12.5px] text-slate-700 leading-relaxed">{l.details}</p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 pt-2 border-t border-slate-100">
                          <span
                            className={cx(
                              'inline-flex items-center gap-1.5 text-[10.5px] font-bold px-1.5 py-0.5 rounded border',
                              isAgent ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-slate-100 text-slate-600 border-slate-200'
                            )}
                          >
                            {l.actor_type === 'AI_SYSTEM' || l.actor_name === 'AI_SYSTEM'
                              ? `AI_SYSTEM · ${l.agent_name || l.actor_role}${l.model_name ? ` · ${l.model_name}` : ''}${typeof l.confidence === 'number' ? ` · ${Math.round(l.confidence * 100)}% conf` : ''}`
                              : isAgent
                                ? 'AI Policy Agent'
                                : `${pii(l.actor_name, maskPII)} · ${l.actor_role.replace(/_/g, ' ')}`}
                          </span>
                          <span className="text-[10.5px] text-slate-400">{l.ip_hint}</span>
                          <span
                            className={cx(
                              'ml-auto inline-flex items-center gap-1 font-mono text-[9.5px] px-1.5 py-0.5 rounded',
                              linked ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                            )}
                            title={`prev: ${l.prev_hash}`}
                          >
                            <Link2 className="w-3 h-3" /> {l.hash.slice(0, 20)}…
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {filtered.length === 0 && (
                <GEmpty icon={<History className="w-5 h-5" />} title="No audit entries match this filter" hint="Administrative actions are appended here automatically." />
              )}
            </div>
          </Panel>
        </AccessGate>
      )}
    </AdminShell>
  );
}
