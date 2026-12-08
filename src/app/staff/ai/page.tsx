'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BrainCircuit,
  Database,
  Gauge,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  UploadCloud,
  UserRoundCheck,
  Zap,
} from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import { useGov } from '@/context/GovContext';
import { fetchGovDashboard, type GovDashboardPayload } from '@/lib/gov-client';
import { aiConfidence, redressalState } from '@/lib/gov-ui-helpers';
import {
  GButton,
  GField,
  GInput,
  GLoading,
  GModal,
  GSelect,
  Kpi,
  Meter,
  Panel,
  PanelHead,
  PageTitle,
  StateBadge,
  Toggle,
} from '@/components/gov-ui';

export default function AIGovernancePage() {
  const { ai, updateAi, docs, addDoc, keywords, addKeyword, removeKeyword } = useGov();
  const [data, setData] = useState<GovDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [threshold, setThreshold] = useState(ai.confidence_threshold);
  const [toast, setToast] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState('bylaw');
  const [kw, setKw] = useState('');
  const [kwCat, setKwCat] = useState('vigilance');

  useEffect(() => {
    fetchGovDashboard()
      .then(setData)
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 2500);
  };

  const cases = data?.grievances || [];
  const scored = useMemo(
    () =>
      cases
        .filter((c) => !['closed', 'rejected'].includes(c.status))
        .map((c) => ({ c, score: c.confidence_score ?? aiConfidence(`${c.token}:${c.category}`) }))
        .sort((a, b) => a.score - b.score),
    [cases]
  );

  const queue = scored.filter((s) => s.score < threshold);
  const autoCleared = scored.length - queue.length;
  const guardrailBlocks = cases.filter((c) => c.sensitive_flag).length;

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={6} />
      ) : (
        <div className="space-y-5">
          <PageTitle
            title="AI & RAG Governance"
            sub="Confidence routing, municipal knowledge-base indexing and statutory guardrails that stop the assistant closing sensitive grievances."
            icon={<BrainCircuit className="w-5 h-5" />}
            right={
              <Link href="/agents">
                <GButton variant="accent">
                  <Sparkles className="w-3.5 h-3.5" /> Open Live Agent 2 &amp; 3 Studio
                </GButton>
              </Link>
            }
          />

          {toast && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-4 py-2.5 text-[12.5px] font-semibold">
              {toast}
            </div>
          )}

          {/* 4 KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Confidence Floor" value={threshold.toFixed(2)} delta="auto-action threshold" tone="indigo" icon={<Gauge className="w-4 h-4" />} />
            <Kpi label="Human Review Queue" value={queue.length} delta="cases below the floor" tone="amber" icon={<UserRoundCheck className="w-4 h-4" />} />
            <Kpi label="Auto-Cleared" value={autoCleared} delta="AI confident enough to act" tone="green" icon={<Zap className="w-4 h-4" />} />
            <Kpi label="Guardrail Blocks" value={guardrailBlocks} delta="auto-closure disabled" tone="red" icon={<ShieldAlert className="w-4 h-4" />} />
          </div>

          <div className="grid xl:grid-cols-[1fr_1.45fr] gap-4">
            {/* Left column: Threshold & Guardrails */}
            <div className="space-y-4">
              <Panel className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-bold text-slate-900">AI confidence threshold</h3>
                    <p className="text-[12px] text-slate-500">Cases scoring below this route to the Human Review Queue.</p>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[32px] font-bold text-slate-900 tabular-nums leading-none">{threshold.toFixed(2)}</p>
                    <p className="text-[11px] text-slate-400 mt-1">Default notified value 0.85</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Routing Split</p>
                    <p className="text-[12.5px] font-bold mt-0.5">
                      <span className="text-orange-600">{queue.length} review</span> ·{' '}
                      <span className="text-emerald-600">{autoCleared} auto</span>
                    </p>
                  </div>
                </div>

                <input
                  type="range"
                  min={0.5}
                  max={0.99}
                  step={0.01}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  className="w-full accent-orange-600 cursor-pointer"
                />

                <div className="space-y-3 pt-2 border-t border-slate-100 text-[12.5px]">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-800">Auto-triage lodged grievances</p>
                      <p className="text-[11px] text-slate-500">Classify category, ward and department without a clerk.</p>
                    </div>
                    <Toggle checked={ai.auto_triage} onChange={(v) => updateAi({ auto_triage: v })} />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-800">Allow AI auto-closure</p>
                      <p className="text-[11px] text-slate-500">Never applies to guardrail-flagged or emergency cases.</p>
                    </div>
                    <Toggle checked={ai.allow_auto_close} onChange={(v) => updateAi({ allow_auto_close: v })} />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-800">Require RAG citations</p>
                      <p className="text-[11px] text-slate-500">Every AI reply must cite an indexed by-law clause.</p>
                    </div>
                    <Toggle checked={ai.require_rag_citation} onChange={(v) => updateAi({ require_rag_citation: v })} />
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <GSelect value={ai.fallback_route} onChange={(e) => updateAi({ fallback_route: e.target.value })}>
                    <option>Fallback to Desk Operator</option>
                    <option>Fallback to Dept Supervisor</option>
                    <option>Fallback to Senior Officer</option>
                  </GSelect>
                  <GButton
                    variant="accent"
                    onClick={() => {
                      updateAi({ confidence_threshold: threshold });
                      flash(`Confidence floor saved at ${threshold.toFixed(2)}`);
                    }}
                  >
                    Save threshold
                  </GButton>
                </div>
              </Panel>

              {/* Guardrail cards */}
              <Panel className="p-4 space-y-2.5">
                {[
                  {
                    title: 'Mandatory Vigilance Review',
                    sub: 'Flagged files need an officer sign-off with a cited clause.',
                    checked: ai.mandatory_vigilance_review,
                    key: 'mandatory_vigilance_review' as const,
                  },
                  {
                    title: 'Block Auto-Closure on Sensitive Cases',
                    sub: 'Guardrail matches can never be closed by the assistant.',
                    checked: ai.block_sensitive_auto_close,
                    key: 'block_sensitive_auto_close' as const,
                  },
                  {
                    title: 'Anti-Corruption Watchlist',
                    sub: `${keywords.length} terms under active watch.`,
                    checked: ai.anti_corruption_watchlist,
                    key: 'anti_corruption_watchlist' as const,
                  },
                ].map((g) => (
                  <div key={g.key} className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[12.5px] font-bold text-slate-900">{g.title}</p>
                      <p className="text-[11px] text-slate-500">{g.sub}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <Toggle checked={g.checked} onChange={(v) => updateAi({ [g.key]: v })} />
                      <span className="text-[9.5px] font-bold uppercase text-emerald-700">{g.checked ? 'ENFORCED' : 'OFF'}</span>
                    </div>
                  </div>
                ))}

                <div className="pt-2 border-t border-slate-100">
                  <div className="flex gap-1.5 mb-2">
                    <GInput value={kw} onChange={(e) => setKw(e.target.value)} placeholder="Add watchlist term..." className="h-8 text-xs" />
                    <GButton
                      size="xs"
                      onClick={() => {
                        if (!kw.trim()) return;
                        addKeyword(kw, kwCat);
                        setKw('');
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </GButton>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {keywords.map((k) => (
                      <span key={k.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-semibold">
                        {k.keyword}
                        <button type="button" onClick={() => removeKeyword(k.id)} className="text-slate-400 hover:text-red-600">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </Panel>
            </div>

            {/* Right column: Human Review Queue + RAG Knowledge Base */}
            <div className="space-y-4">
              <Panel>
                <PanelHead
                  title="Human Review Queue"
                  sub={`Confidence below ${threshold.toFixed(2)} — a desk operator must decide.`}
                  icon={<UserRoundCheck className="w-4 h-4" />}
                  right={<StateBadge tone="amber">{queue.length}</StateBadge>}
                />
                <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                  {queue.slice(0, 10).map(({ c, score }) => {
                    const st = redressalState(c);
                    return (
                      <Link
                        key={c.id}
                        href={`/citizen/complaints/${c.token}`}
                        className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 transition"
                      >
                        <div className="w-14 shrink-0">
                          <span className="text-[13px] font-bold text-red-600 tabular-nums">{score.toFixed(2)}</span>
                          <Meter pct={score * 100} tone="red" height="h-1" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-slate-900 truncate">{c.title}</p>
                          <p className="text-[11px] font-mono text-slate-400">{c.token}</p>
                        </div>
                        <StateBadge tone={st.tone} dot={false}>
                          {st.label}
                        </StateBadge>
                      </Link>
                    );
                  })}
                  {queue.length === 0 && (
                    <div className="p-6 text-center text-xs text-slate-500">All open grievances meet or exceed the {threshold.toFixed(2)} confidence floor.</div>
                  )}
                </div>
              </Panel>

              <Panel>
                <PanelHead
                  title="RAG Knowledge Base"
                  sub="Municipal by-laws, citizen charters and GRs available to the assistant."
                  icon={<Database className="w-4 h-4" />}
                  right={
                    <GButton size="xs" variant="accent" onClick={() => setUploadOpen(true)}>
                      <UploadCloud className="w-3.5 h-3.5" /> Upload
                    </GButton>
                  }
                />
                <div className="p-4 space-y-3">
                  <div className="rounded-xl border-2 border-dashed border-slate-200 p-6 text-center hover:border-orange-400 transition cursor-pointer" onClick={() => setUploadOpen(true)}>
                    <UploadCloud className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                    <p className="text-[13px] font-bold text-slate-800">Drag &amp; drop by-laws or citizen charters</p>
                    <p className="text-[11.5px] text-slate-400 mt-0.5">PDF, DOCX or TXT · click to index into RAG</p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {docs.map((d) => (
                      <span
                        key={d.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11.5px] font-semibold"
                      >
                        <span>{d.title}</span>
                        <span className="text-emerald-600 font-mono">{d.pages}p</span>
                      </span>
                    ))}
                  </div>
                </div>
              </Panel>
            </div>
          </div>

          <GModal
            open={uploadOpen}
            onClose={() => setUploadOpen(false)}
            title="Index Municipal Policy Document"
            footer={
              <>
                <GButton variant="outline" onClick={() => setUploadOpen(false)}>Cancel</GButton>
                <GButton
                  variant="accent"
                  onClick={() => {
                    if (!docTitle.trim()) return;
                    addDoc({ title: docTitle.trim(), doc_type: docType, version: 'v1.0', pages: 48, uploaded_by: 'Admin' });
                    setDocTitle('');
                    setUploadOpen(false);
                    flash('Document indexed into RAG Knowledge Base');
                  }}
                >
                  Index Document
                </GButton>
              </>
            }
          >
            <div className="space-y-3">
              <GField label="Document Title" required>
                <GInput value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="e.g. Stormwater Drainage SOP 2026" />
              </GField>
              <GField label="Document Type">
                <GSelect value={docType} onChange={(e) => setDocType(e.target.value)}>
                  <option value="bylaw">By-Law / Rate Card</option>
                  <option value="charter">Citizen Charter</option>
                  <option value="gr">Government Resolution (GR)</option>
                  <option value="sop">Department SOP</option>
                </GSelect>
              </GField>
            </div>
          </GModal>
        </div>
      )}
    </AdminShell>
  );
}
