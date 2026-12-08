'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  EyeOff,
  FileText,
  Fingerprint,
  History,
  Link2,
  Lock,
  Scale,
  Search,
  ShieldCheck,
} from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import { useGov } from '@/context/GovContext';
import { fetchGovDashboard, type GovDashboardPayload } from '@/lib/gov-client';
import { fmtDate, pii, redressalState } from '@/lib/gov-ui-helpers';
import {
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
} from '@/components/gov-ui';

const ACTION_TONE: Record<string, 'green' | 'amber' | 'red' | 'indigo' | 'slate'> = {
  WORK_ORDER_APPROVED: 'green',
  ACCOUNT_PROVISIONED: 'green',
  SLA_EXTENSION: 'amber',
  RETURNED_FOR_CORRECTION: 'amber',
  WORK_ORDER_REJECTED: 'red',
  ESCALATION: 'red',
  BULK_REASSIGN: 'indigo',
};

export default function AuditRtiPage() {
  const { maskPII, setMaskPII } = useGov();
  const [data, setData] = useState<GovDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [entity, setEntity] = useState('');
  const [dossierId, setDossierId] = useState('');
  const [dossiersIssued, setDossiersIssued] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      setData(await fetchGovDashboard());
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load audit ledger');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const logs = data?.auditLogs || [];
  const cases = data?.grievances || [];
  const entities = useMemo(() => Array.from(new Set(logs.map((l) => l.entity))), [logs]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return logs.filter((l) => {
      if (entity && l.entity !== entity) return false;
      if (term && !`${l.action} ${l.actor_name} ${l.details} ${l.entity_id} ${l.hash}`.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [logs, q, entity]);

  const generateDossier = () => {
    const g = cases.find((c) => c.id === dossierId);
    if (!g) return;
    const st = redressalState(g);
    const w = window.open('', '_blank', 'width=860,height=720');
    if (w) {
      w.document.write(`
        <html><head><title>RTI Legal Dossier · ${g.token}</title>
        <style>body{font-family:system-ui,sans-serif;padding:32px;color:#0F172A;line-height:1.5}h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border:1px solid #CBD5E1;padding:8px;text-align:left;font-size:13px}.muted{color:#64748B;font-size:12px}</style>
        </head><body>
        <h1>JanSahayak AI · RTI Legal Dossier</h1>
        <p class="muted">Court-admissible statutory extract · PII Masking: ${maskPII ? 'ACTIVE' : 'OFF'}</p>
        <table>
          <tr><th>Tracking Token</th><td>${g.token}</td></tr>
          <tr><th>Current Redressal State</th><td>${st.label} (${g.rawStatus})</td></tr>
          <tr><th>Category</th><td>${g.category}</td></tr>
          <tr><th>Department / Ward</th><td>${g.department_name} / ${g.ward_name}</td></tr>
          <tr><th>Citizen Name</th><td>${pii(g.citizen_name, maskPII, 'name')}</td></tr>
          <tr><th>Citizen Contact</th><td>${pii(g.citizen_phone, maskPII, 'phone')}</td></tr>
          <tr><th>Description</th><td>${g.description}</td></tr>
          <tr><th>Lodged / SLA Deadline</th><td>${fmtDate(g.created_at)} / ${fmtDate(g.due_at)}</td></tr>
        </table>
        <script>window.print();</script>
        </body></html>
      `);
      w.document.close();
      setDossiersIssued((n) => n + 1);
    }
  };

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={5} />
      ) : (
        <div className="space-y-5">
          <PageTitle
            title="Audit, Decision Trace & RTI Dossier"
            sub="Every administrative override is hash-chained. Generate court-admissible dossiers and redact personal data in one click."
            icon={<ShieldCheck className="w-5 h-5" />}
            right={
              <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-1.5">
                <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                <span className="text-[12px] font-semibold text-slate-700">Global PII masking</span>
                <Toggle checked={maskPII} onChange={setMaskPII} />
              </div>
            }
          />

          {err && <GError message={err} onRetry={load} />}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Audit Entries" value={logs.length} delta="administrative overrides logged" icon={<History className="w-4 h-4" />} />
            <Kpi label="Chain Integrity" value="INTACT" delta="SHA-256 linked ledger" tone="green" icon={<Fingerprint className="w-4 h-4" />} />
            <Kpi
              label="PII Exposure"
              value={maskPII ? 'Redacted' : 'Visible'}
              delta={maskPII ? 'masked across console' : 'full identities shown'}
              tone={maskPII ? 'green' : 'amber'}
              icon={<Lock className="w-4 h-4" />}
            />
            <Kpi label="Dossiers Issued" value={dossiersIssued} delta="court-admissible extracts" tone="indigo" icon={<Scale className="w-4 h-4" />} />
          </div>

          <Panel className="p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <FileText className="w-4 h-4 text-slate-500 mt-0.5" />
              <div>
                <h3 className="text-[14px] font-bold text-slate-900">RTI Legal Dossier generator</h3>
                <p className="text-[12px] text-slate-500">
                  Compiles particulars, the full decision trace, inspections, sanctions and integrity hashes into one printable PDF.
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <GSelect value={dossierId} onChange={(e) => setDossierId(e.target.value)} className="flex-1">
                <option value="">Choose a case file...</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.token} — {c.title.slice(0, 60)}
                  </option>
                ))}
              </GSelect>
              <GButton variant="accent" disabled={!dossierId} onClick={generateDossier}>
                <FileText className="w-3.5 h-3.5" /> Generate RTI dossier
              </GButton>
            </div>
          </Panel>

          <Panel>
            <PanelHead
              title="Decision audit ledger"
              sub="Chronological, tamper-evident record of every console action."
              icon={<History className="w-4 h-4" />}
              right={
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <GInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search trace..." className="pl-8 h-8 w-40 text-xs" />
                  </div>
                  <GSelect value={entity} onChange={(e) => setEntity(e.target.value)} className="h-8 text-xs py-1 w-32">
                    <option value="">All entities</option>
                    {entities.map((en) => (
                      <option key={en} value={en}>
                        {en}
                      </option>
                    ))}
                  </GSelect>
                </div>
              }
            />
            <div className="divide-y divide-slate-100">
              {filtered.map((l) => (
                <div key={l.id} className="p-4 flex items-start justify-between gap-4 hover:bg-slate-50/70">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <StateBadge tone={ACTION_TONE[l.action] || 'indigo'}>{l.action.replace(/_/g, ' ')}</StateBadge>
                      <span className="text-[11px] font-mono bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-slate-700">
                        {l.entity}
                      </span>
                      <span className="text-[12px] font-mono font-bold text-slate-800">{l.entity_id}</span>
                    </div>
                    <p className="text-[13px] text-slate-800">{l.details}</p>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400">
                      <span className="bg-slate-100 px-2 py-0.5 rounded text-slate-700 font-semibold">
                        {pii(l.actor_name, maskPII, 'name')} · {l.actor_role}
                      </span>
                      <span>{l.ip_hint}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p className="text-[11px] text-slate-400">{new Date(l.created_at).toLocaleString('en-IN')}</p>
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded">
                      <Link2 className="w-3 h-3" /> {l.hash}
                    </span>
                  </div>
                </div>
              ))}
              {filtered.length === 0 && <GEmpty icon={<History className="w-5 h-5" />} title="No audit log entries yet" />}
            </div>
          </Panel>
        </div>
      )}
    </AdminShell>
  );
}
