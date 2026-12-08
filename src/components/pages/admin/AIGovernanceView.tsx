'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BookOpenCheck,
  BrainCircuit,
  CircleSlash,
  Database,
  FileUp,
  Gauge,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  UploadCloud,
  UserRoundCheck,
  Zap,
} from 'lucide-react';
import { apiGet, apiSend, type Grievance } from '@/lib/ui-api';
import { useAuth } from '@/context/AuthContext';
import { useGov } from '@/context/GovContext';
import { aiConfidence, logAudit, redressalState } from '@/lib/gov';
import { isReadOnly } from '@/lib/roles';
import { timeAgo } from '@/lib/ui-helpers';
import {
  GButton,
  GError,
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
  cx,
} from '@/components/gov-ui';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from './shared';

const DOC_TONE: Record<string, string> = {
  indexed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  uploaded: 'bg-amber-50 text-amber-700 border-amber-200',
  failed: 'bg-red-50 text-red-700 border-red-200',
};

export default function AIGovernanceView() {
  const { profile, designation } = useAuth();
  const { ai, docs, keywords, loading, reloadGovernance } = useGov();
  const readOnly = isReadOnly(designation);

  const [threshold, setThreshold] = useState(0.85);
  const [cases, setCases] = useState<Grievance[]>([]);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState(false);
  const [kw, setKw] = useState('');
  const [kwCat, setKwCat] = useState('vigilance');
  const [dragging, setDragging] = useState(false);
  const [docForm, setDocForm] = useState({ title: '', doc_type: 'bylaw', version: 'v1.0', pages: '24' });

  useEffect(() => {
    if (ai) setThreshold(Number(ai.confidence_threshold));
  }, [ai]);

  useEffect(() => {
    apiGet<Grievance[]>('grievances', { limit: 400 })
      .then(setCases)
      .catch(() => undefined);
  }, []);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 2600);
  };

  const scored = useMemo(
    () =>
      cases
        .filter((c) => !['closed', 'rejected'].includes(c.status))
        .map((c) => ({ c, score: aiConfidence(c) }))
        .sort((a, b) => a.score - b.score),
    [cases]
  );

  const queue = scored.filter((s) => s.score < threshold);
  const autoCleared = scored.length - queue.length;

  const blocked = useMemo(() => {
    const words = keywords.filter((k) => k.blocks_auto_close).map((k) => k.keyword);
    if (!words.length) return [];
    return cases.filter((c) => {
      const hay = `${c.title} ${c.description}`.toLowerCase();
      return words.some((w) => hay.includes(w));
    });
  }, [cases, keywords]);

  const saveAi = async (patch: Record<string, unknown>, label: string) => {
    if (!ai) return;
    setBusy(true);
    setErr('');
    try {
      await apiSend('governance', 'PUT', { id: ai.id, ...patch, updated_by: profile?.full_name || 'Administrator' });
      await logAudit({
        entity: 'ai_policy',
        entity_id: String(ai.id),
        action: 'AI_POLICY_CHANGE',
        actor_name: profile?.full_name || 'Administrator',
        actor_role: designation,
        details: `${label}: ${JSON.stringify(patch)}`,
      });
      await reloadGovernance();
      flash(label);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save the policy');
    } finally {
      setBusy(false);
    }
  };

  const ingestFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || readOnly) return;
    setBusy(true);
    setErr('');
    try {
      for (const f of Array.from(files)) {
        const title = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        const type = /charter/i.test(title) ? 'charter' : /gr|resolution/i.test(title) ? 'gr' : /sop/i.test(title) ? 'sop' : 'bylaw';
        await apiSend('governance', 'POST', {
          title,
          doc_type: type,
          version: 'v1.0',
          pages: Math.max(1, Math.round(f.size / 42000)),
          uploaded_by: profile?.full_name || 'Administrator',
        });
      }
      await reloadGovernance();
      flash(`${files.length} document(s) added to the indexing queue`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const addDoc = async () => {
    if (docForm.title.trim().length < 4) return setErr('Document title is required.');
    setBusy(true);
    setErr('');
    try {
      await apiSend('governance', 'POST', {
        ...docForm,
        pages: Number(docForm.pages) || 0,
        uploaded_by: profile?.full_name || 'Administrator',
      });
      await reloadGovernance();
      setUpload(false);
      setDocForm({ title: '', doc_type: 'bylaw', version: 'v1.0', pages: '24' });
      flash('Document queued for indexing');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const indexDoc = async (id: number, pages: number, title: string) => {
    await apiSend('governance', 'PUT', { kind: 'document', id, status: 'indexed', chunks: Math.max(8, pages * 4) });
    await logAudit({
      entity: 'rag_document',
      entity_id: String(id),
      action: 'KB_INDEXED',
      actor_name: profile?.full_name || 'Administrator',
      actor_role: designation,
      details: `${title} vectorised into the retrieval index.`,
    });
    await reloadGovernance();
    flash('Document indexed into the retrieval corpus');
  };

  const addKeyword = async () => {
    if (!kw.trim()) return;
    await apiSend('governance', 'POST', { kind: 'keyword', keyword: kw.trim(), category: kwCat });
    await reloadGovernance();
    setKw('');
    flash('Guardrail keyword added');
  };

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={6} />
      ) : (
        <AccessGate module="ai">
          <PageTitle
            title="AI & RAG Governance"
            sub="Confidence routing, municipal knowledge-base indexing and statutory guardrails that stop the assistant closing sensitive grievances."
            icon={<BrainCircuit className="w-5 h-5" />}
            right={ai && <StateBadge tone="indigo">Policy updated {timeAgo(ai.updated_at, 'en')} by {ai.updated_by}</StateBadge>}
          />

          {err && <GError message={err} />}
          {toast && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 px-4 py-2.5 text-[12.5px] font-semibold">
              {toast}
            </div>
          )}

          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
            <Kpi label="Confidence floor" value={threshold.toFixed(2)} delta="auto-action threshold" tone="indigo" icon={<Gauge className="w-4 h-4" />} />
            <Kpi label="Human Review Queue" value={queue.length} delta="cases below the floor" tone="amber" icon={<UserRoundCheck className="w-4 h-4" />} />
            <Kpi label="Auto-cleared" value={autoCleared} delta="AI confident enough to act" tone="green" icon={<Zap className="w-4 h-4" />} />
            <Kpi label="Guardrail blocks" value={blocked.length} delta="auto-closure disabled" tone="red" icon={<ShieldAlert className="w-4 h-4" />} />
          </div>

          <div className="grid xl:grid-cols-[1fr_1.15fr] gap-4">
            <div className="space-y-4">
              <Panel>
                <PanelHead title="AI confidence threshold" sub="Cases scoring below this route to the Human Review Queue." icon={<Sparkles className="w-4 h-4" />} />
                <div className="p-5">
                  <div className="flex items-end justify-between gap-4 mb-3">
                    <div>
                      <p className="text-[42px] font-bold tabular-nums leading-none text-slate-900">{threshold.toFixed(2)}</p>
                      <p className="text-[11.5px] text-slate-500 mt-1 font-semibold">Default notified value 0.85</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Routing split</p>
                      <p className="text-[13px] font-semibold text-slate-700 mt-0.5">
                        <span className="text-amber-600">{queue.length} review</span> · <span className="text-emerald-600">{autoCleared} auto</span>
                      </p>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={0.99}
                    step={0.01}
                    value={threshold}
                    disabled={readOnly}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    className="w-full accent-orange-600 cursor-pointer"
                  />
                  <div className="flex justify-between text-[10.5px] font-semibold text-slate-400 mt-1">
                    <span>0.50 · permissive</span>
                    <span>0.85 · notified</span>
                    <span>0.99 · strict</span>
                  </div>

                  <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[12.5px] font-semibold text-slate-800">Auto-triage lodged grievances</p>
                        <p className="text-[11px] text-slate-500">Classify category, ward and department without a clerk.</p>
                      </div>
                      <Toggle checked={!!ai?.auto_triage_enabled} onChange={(v) => !readOnly && saveAi({ auto_triage_enabled: v }, 'Auto-triage updated')} />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[12.5px] font-semibold text-slate-800">Allow AI auto-closure</p>
                        <p className="text-[11px] text-slate-500">Never applies to guardrail-flagged or emergency cases.</p>
                      </div>
                      <Toggle checked={!!ai?.auto_close_enabled} onChange={(v) => !readOnly && saveAi({ auto_close_enabled: v }, 'Auto-closure policy updated')} />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[12.5px] font-semibold text-slate-800">Require RAG citations</p>
                        <p className="text-[11px] text-slate-500">Every AI reply must cite an indexed by-law clause.</p>
                      </div>
                      <Toggle checked={!!ai?.rag_citations_required} onChange={(v) => !readOnly && saveAi({ rag_citations_required: v }, 'Citation policy updated')} />
                    </div>
                  </div>

                  <div className="mt-4 flex items-center gap-2">
                    <GSelect
                      value={ai?.fallback_role || 'desk_operator'}
                      disabled={readOnly}
                      onChange={(e) => saveAi({ fallback_role: e.target.value }, 'Fallback desk updated')}
                      className="flex-1"
                    >
                      <option value="desk_operator">Fallback to Desk Operator</option>
                      <option value="supervisor">Fallback to Supervisor</option>
                      <option value="senior_officer">Fallback to Senior Officer</option>
                    </GSelect>
                    <GButton
                      variant="accent"
                      loading={busy}
                      disabled={readOnly || threshold === Number(ai?.confidence_threshold)}
                      onClick={() => saveAi({ confidence_threshold: threshold }, `Confidence floor set to ${threshold.toFixed(2)}`)}
                    >
                      Save threshold
                    </GButton>
                  </div>
                </div>
              </Panel>

              <div className="grid gap-2.5">
                {[
                  {
                    key: 'rag_citations_required' as const,
                    title: 'Mandatory Vigilance Review',
                    desc: 'Flagged files need an officer sign-off with a cited clause.',
                    on: !!ai?.rag_citations_required,
                  },
                  {
                    key: 'auto_close_enabled' as const,
                    title: 'Block Auto-Closure on Sensitive Cases',
                    desc: 'Guardrail matches can never be closed by the assistant.',
                    on: !ai?.auto_close_enabled,
                  },
                  {
                    key: 'watchlist' as const,
                    title: 'Anti-Corruption Watchlist',
                    desc: `${keywords.filter((k) => k.category === 'anti_corruption' || k.category === 'vigilance').length} terms under active watch.`,
                    on: keywords.some((k) => k.blocks_auto_close),
                    locked: true,
                  },
                ].map((c) => (
                  <div
                    key={c.key}
                    className={cx(
                      'rounded-xl border px-3.5 py-3 flex items-center gap-3 transition',
                      c.on ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white'
                    )}
                  >
                    <span className={cx('w-1.5 h-9 rounded-full shrink-0', c.on ? 'bg-emerald-500' : 'bg-slate-300')} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-bold text-slate-800 leading-snug">{c.title}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{c.desc}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Toggle
                        checked={c.on}
                        onChange={(v) => {
                          if (readOnly || c.locked) return;
                          if (c.key === 'rag_citations_required') saveAi({ rag_citations_required: v }, 'Vigilance review policy updated');
                          if (c.key === 'auto_close_enabled') saveAi({ auto_close_enabled: !v }, 'Auto-closure policy updated');
                        }}
                      />
                      <span className={cx('text-[9.5px] font-bold uppercase tracking-wide', c.on ? 'text-emerald-600' : 'text-slate-400')}>
                        {c.on ? 'Enforced' : 'Off'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <Panel>
                <PanelHead
                  title="Sensitive keyword guardrails"
                  sub="Matching grievances can never be auto-closed by the assistant."
                  icon={<ShieldAlert className="w-4 h-4" />}
                />
                <div className="p-4">
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {keywords.map((k) => (
                      <span
                        key={k.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-50 border border-red-200 text-red-700 text-[11.5px] font-bold"
                      >
                        <CircleSlash className="w-3 h-3" />
                        {k.keyword}
                        {!readOnly && (
                          <button
                            onClick={async () => {
                              await apiSend('governance', 'DELETE', { kind: 'keyword', id: k.id });
                              await reloadGovernance();
                            }}
                            className="hover:text-red-900"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    ))}
                    {keywords.length === 0 && <p className="text-[12px] text-slate-500">No guardrails configured.</p>}
                  </div>
                  {!readOnly && (
                    <div className="flex gap-2">
                      <GInput value={kw} onChange={(e) => setKw(e.target.value)} placeholder="Add keyword e.g. bribe" className="flex-1" />
                      <GSelect value={kwCat} onChange={(e) => setKwCat(e.target.value)} className="w-36">
                        <option value="vigilance">Vigilance</option>
                        <option value="whistleblower">Whistleblower</option>
                        <option value="anti_corruption">Anti-corruption</option>
                        <option value="legal">Legal / court</option>
                      </GSelect>
                      <GButton variant="primary" onClick={addKeyword}>
                        <Plus className="w-3.5 h-3.5" />
                      </GButton>
                    </div>
                  )}
                  {blocked.length > 0 && (
                    <div className="mt-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2">
                      <p className="text-[11.5px] font-bold text-red-700 mb-1">{blocked.length} live grievance(s) locked from auto-closure</p>
                      {blocked.slice(0, 3).map((b) => (
                        <Link key={b.id} href={`/admin/case/${b.id}`} className="block text-[11.5px] text-red-700 hover:underline truncate">
                          {b.token} · {b.title}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </Panel>
            </div>

            <div className="space-y-4">
              <Panel className="overflow-hidden">
                <PanelHead
                  title="Human Review Queue"
                  sub={`Confidence below ${threshold.toFixed(2)} — a ${(ai?.fallback_role || 'desk_operator').replace(/_/g, ' ')} must decide.`}
                  icon={<UserRoundCheck className="w-4 h-4" />}
                  right={<StateBadge tone="amber">{queue.length}</StateBadge>}
                />
                <div className="max-h-[320px] overflow-y-auto divide-y divide-slate-100">
                  {queue.slice(0, 25).map(({ c, score }) => {
                    const st = redressalState(c);
                    return (
                      <div key={c.id} className="px-4 py-2.5 flex items-center gap-3 hover:bg-slate-50 transition">
                        <div className="w-12 shrink-0">
                          <p
                            className={cx(
                              'text-[13px] font-bold tabular-nums leading-none',
                              score < 0.65 ? 'text-red-600' : score < 0.78 ? 'text-amber-600' : 'text-indigo-600'
                            )}
                          >
                            {score.toFixed(2)}
                          </p>
                          <div className="mt-1">
                            <Meter pct={score * 100} tone={score < 0.65 ? 'red' : score < 0.78 ? 'amber' : 'indigo'} height="h-1" />
                          </div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <Link href={`/admin/case/${c.id}`} className="text-[12.5px] font-semibold text-slate-800 hover:text-orange-600 truncate block">
                            {c.title}
                          </Link>
                          <p className="text-[10.5px] text-slate-500 font-mono">{c.token}</p>
                        </div>
                        <StateBadge tone={st.tone} dot={false}>
                          {st.label}
                        </StateBadge>
                      </div>
                    );
                  })}
                  {queue.length === 0 && (
                    <p className="px-4 py-8 text-center text-[12.5px] text-slate-500">
                      Every live case clears the current confidence floor.
                    </p>
                  )}
                </div>
              </Panel>

              <Panel className="overflow-hidden">
                <PanelHead
                  title="RAG Knowledge Base"
                  sub="Municipal by-laws, citizen charters and GRs available to the assistant."
                  icon={<Database className="w-4 h-4" />}
                  right={
                    !readOnly && (
                      <GButton size="xs" variant="accent" onClick={() => setUpload(true)}>
                        <FileUp className="w-3.5 h-3.5" /> Upload
                      </GButton>
                    )
                  }
                />
                {!readOnly && (
                  <div className="p-3 border-b border-slate-100">
                    <label
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragging(true);
                      }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragging(false);
                        ingestFiles(e.dataTransfer.files);
                      }}
                      className={cx(
                        'flex flex-col items-center justify-center gap-1.5 border-2 border-dashed rounded-xl py-6 px-4 cursor-pointer transition text-center',
                        dragging ? 'border-orange-500 bg-orange-50' : 'border-slate-300 hover:border-orange-400 hover:bg-slate-50'
                      )}
                    >
                      <UploadCloud className={cx('w-6 h-6', dragging ? 'text-orange-600' : 'text-slate-400')} />
                      <span className="text-[12.5px] font-bold text-slate-700">
                        {dragging ? 'Release to queue for indexing' : 'Drag & drop by-laws or citizen charters'}
                      </span>
                      <span className="text-[11px] text-slate-500">PDF, DOCX or TXT · or click to browse</span>
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.doc,.docx,.txt"
                        className="hidden"
                        onChange={(e) => ingestFiles(e.target.files)}
                      />
                    </label>
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {docs
                        .filter((d) => d.status === 'indexed')
                        .map((d) => (
                          <span
                            key={d.id}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10.5px] font-bold max-w-[220px]"
                            title={d.title}
                          >
                            <BookOpenCheck className="w-3 h-3 shrink-0" />
                            <span className="truncate">{d.title}</span>
                            <span className="text-emerald-600/70 shrink-0">{d.chunks}</span>
                          </span>
                        ))}
                    </div>
                  </div>
                )}

                <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                  {docs.map((d) => (
                    <div key={d.id} className="px-4 py-3 flex items-center gap-3 hover:bg-slate-50 transition">
                      <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 grid place-items-center shrink-0">
                        <BookOpenCheck className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-semibold text-slate-800 truncate">{d.title}</p>
                        <p className="text-[10.5px] text-slate-500">
                          {d.doc_type.replace(/_/g, ' ')} · {d.version} · {d.pages} pages
                          {d.chunks > 0 && ` · ${d.chunks} vectors`}
                        </p>
                      </div>
                      <span className={cx('text-[10px] font-bold uppercase px-2 py-0.5 rounded border shrink-0', DOC_TONE[d.status] || DOC_TONE.uploaded)}>
                        {d.status}
                      </span>
                      {d.status !== 'indexed' && !readOnly && (
                        <GButton size="xs" variant="outline" onClick={() => indexDoc(d.id, d.pages, d.title)}>
                          Index
                        </GButton>
                      )}
                      {!readOnly && (
                        <button
                          onClick={async () => {
                            await apiSend('governance', 'DELETE', { id: d.id });
                            await reloadGovernance();
                          }}
                          className="text-slate-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  {docs.length === 0 && <p className="px-4 py-8 text-center text-[12.5px] text-slate-500">No documents indexed yet.</p>}
                </div>
              </Panel>
            </div>
          </div>

          <GModal
            open={upload}
            onClose={() => setUpload(false)}
            title="Add a knowledge-base document"
            sub="Indexed chunks are cited by the assistant in every reply"
            width="max-w-md"
            footer={
              <>
                <GButton variant="outline" onClick={() => setUpload(false)}>
                  Cancel
                </GButton>
                <GButton variant="accent" loading={busy} onClick={addDoc}>
                  Queue for indexing
                </GButton>
              </>
            }
          >
            <GField label="Document title" required>
              <GInput
                value={docForm.title}
                onChange={(e) => setDocForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Maharashtra Municipal Councils Act — Chapter XI"
              />
            </GField>
            <div className="grid grid-cols-2 gap-3">
              <GField label="Type">
                <GSelect value={docForm.doc_type} onChange={(e) => setDocForm((f) => ({ ...f, doc_type: e.target.value }))}>
                  <option value="bylaw">Municipal by-law</option>
                  <option value="charter">Citizen charter</option>
                  <option value="gr">Government resolution</option>
                  <option value="sop">Department SOP</option>
                  <option value="rate_card">DSR rate card</option>
                </GSelect>
              </GField>
              <GField label="Version">
                <GInput value={docForm.version} onChange={(e) => setDocForm((f) => ({ ...f, version: e.target.value }))} />
              </GField>
            </div>
            <GField label="Pages">
              <GInput type="number" value={docForm.pages} onChange={(e) => setDocForm((f) => ({ ...f, pages: e.target.value }))} />
            </GField>
          </GModal>
        </AccessGate>
      )}
    </AdminShell>
  );
}
