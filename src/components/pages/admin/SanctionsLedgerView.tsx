'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BadgeIndianRupee,
  Ban,
  CheckSquare,
  ClipboardList,
  FileStack,
  Landmark,
  PackageCheck,
  ReceiptText,
  Scale,
  Stamp,
  TrendingDown,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import { apiGet, apiSend, type Approval, type Grievance, type Inspection } from '@/lib/ui-api';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { useI18n } from '@/lib/i18n';
import { logAudit } from '@/lib/gov';
import { isReadOnly } from '@/lib/roles';
import { fmtDate, fmtMoney } from '@/lib/ui-helpers';
import {
  Chip,
  Drawer,
  GButton,
  GEmpty,
  GError,
  GField,
  GInput,
  GLoading,
  GSelect,
  GTextarea,
  Kpi,
  Meter,
  Panel,
  PanelHead,
  PageTitle,
  StateBadge,
  cx,
} from '@/components/gov-ui';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from './shared';

interface Quote {
  id: number;
  grievance_id: string;
  vendor: string;
  amount: number;
  gst_pct: number;
  validity_days: number;
  remarks: string;
  shortlisted: boolean;
}
interface Spend {
  id: number;
  grievance_id: string;
  approved_amount: number;
  actual_amount: number;
  bill_no: string;
  vendor: string;
  paid_on: string;
}

const THRESHOLD = 25000;
type Tab = 'queue' | 'variance' | 'register';

export default function SanctionsLedgerView() {
  const { lang } = useI18n();
  const { profile, designation } = useAuth();
  const meta = useMeta();
  const readOnly = isReadOnly(designation);

  const [cases, setCases] = useState<Grievance[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [spend, setSpend] = useState<Spend[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [tab, setTab] = useState<Tab>('queue');

  const [open, setOpen] = useState<Grievance | null>(null);
  const [amount, setAmount] = useState('');
  const [remarks, setRemarks] = useState('');
  const [checked, setChecked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [g, a, i, l] = await Promise.all([
        apiGet<Grievance[]>('grievances', { limit: 400 }),
        apiGet<Approval[]>('approvals'),
        apiGet<Inspection[]>('inspections'),
        apiGet<{ quotes: Quote[]; expenditures: Spend[] }>('ledger'),
      ]);
      setCases(g);
      setApprovals(a);
      setInspections(i);
      setQuotes(l.quotes);
      setSpend(l.expenditures);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load the financial ledger');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 2800);
  };

  const queue = useMemo(
    () =>
      cases
        .filter((c) => c.approval_status === 'pending_sanction')
        .sort((a, b) => Number(b.estimated_cost || 0) - Number(a.estimated_cost || 0)),
    [cases]
  );
  const highValue = queue.filter((c) => Number(c.estimated_cost || 0) > THRESHOLD);
  const sanctioned = approvals.filter((a) => a.decision === 'sanctioned');
  const totalSanctioned = sanctioned.reduce((s, a) => s + Number(a.amount || 0), 0);
  const totalActual = spend.reduce((s, x) => s + Number(x.actual_amount || 0), 0);
  const totalApproved = spend.reduce((s, x) => s + Number(x.approved_amount || 0), 0);
  const variancePct = totalApproved ? Math.round(((totalActual - totalApproved) / totalApproved) * 1000) / 10 : 0;

  const caseInspection = (id: string) => inspections.find((i) => String(i.grievance_id) === String(id));
  const caseQuotes = (id: string) => quotes.filter((q) => String(q.grievance_id) === String(id));
  const recommendation = (id: string) => approvals.find((a) => String(a.grievance_id) === String(id) && a.decision === 'recommended');

  const materials = (id: string) =>
    (caseInspection(id)?.materials || '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);

  const openDrawer = (g: Grievance) => {
    setOpen(g);
    setAmount(String(recommendation(g.id)?.amount ?? g.estimated_cost ?? 0));
    setRemarks('');
    setChecked([]);
  };

  const decide = async (decision: 'sanctioned' | 'revise' | 'rejected') => {
    if (!open) return;
    if (remarks.trim().length < 5) {
      setErr('A written order note is mandatory for every financial decision.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const rec = recommendation(open.id);
      await apiSend('approvals', 'POST', {
        grievance_id: open.id,
        inspection_id: caseInspection(open.id)?.id || null,
        amount: decision === 'sanctioned' ? Number(amount) : Number(rec?.amount || open.estimated_cost || 0),
        decision,
        approver_name: profile?.full_name || 'Senior Officer',
        approver_role: designation,
        remarks: remarks.trim(),
      });
      if (decision === 'sanctioned') {
        await apiSend('ledger', 'POST', {
          grievance_id: open.id,
          approved_amount: Number(amount),
          actual_amount: 0,
          bill_no: '',
          vendor: caseQuotes(open.id).find((q) => q.shortlisted)?.vendor || '',
        });
      }
      await logAudit({
        entity: 'work_order',
        entity_id: open.token,
        action:
          decision === 'sanctioned' ? 'WORK_ORDER_APPROVED' : decision === 'revise' ? 'RETURNED_FOR_CORRECTION' : 'WORK_ORDER_REJECTED',
        actor_name: profile?.full_name || 'Senior Officer',
        actor_role: designation,
        details: `${decision.toUpperCase()} ${decision === 'sanctioned' ? fmtMoney(Number(amount)) : ''} — ${remarks.trim()}`,
      });
      setOpen(null);
      flash(
        decision === 'sanctioned'
          ? `Work order approved for ${fmtMoney(Number(amount))}`
          : decision === 'revise'
            ? 'Returned to the field engineer for correction'
            : 'Proposal rejected with reasons recorded'
      );
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Decision could not be recorded');
    } finally {
      setBusy(false);
    }
  };

  const saveActual = async (row: Spend, value: string) => {
    await apiSend('ledger', 'PUT', { id: row.id, actual_amount: Number(value) || 0, bill_no: row.bill_no });
    load();
  };

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={6} />
      ) : (
        <AccessGate module="ledger">
          <PageTitle
            title="Sanctions & Financial Ledger"
            sub={`Work orders above ₹${THRESHOLD.toLocaleString('en-IN')} require a senior officer sanction with inspection photographs, contractor quotes and a material checklist.`}
            icon={<Landmark className="w-5 h-5" />}
            right={
              <div className="flex gap-1.5">
                {(
                  [
                    ['queue', 'Sanction queue'],
                    ['variance', 'Variance tracker'],
                    ['register', 'Sanction register'],
                  ] as [Tab, string][]
                ).map(([id, label]) => (
                  <Chip key={id} active={tab === id} onClick={() => setTab(id)}>
                    {label}
                  </Chip>
                ))}
              </div>
            }
          />

          {err && <GError message={err} onRetry={load} />}
          {toast && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 px-4 py-2.5 text-[12.5px] font-semibold">
              {toast}
            </div>
          )}

          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
            <Kpi label="Awaiting sanction > ₹25k" value={highValue.length} delta={`${queue.length} total in queue`} tone="indigo" icon={<Stamp className="w-4 h-4" />} />
            <Kpi
              label="Value in queue"
              value={fmtMoney(queue.reduce((s, c) => s + Number(c.estimated_cost || 0), 0))}
              delta="blocked pending approval"
              tone="amber"
              icon={<BadgeIndianRupee className="w-4 h-4" />}
            />
            <Kpi label="Sanctioned this year" value={fmtMoney(totalSanctioned)} delta={`${sanctioned.length} work orders`} tone="green" icon={<PackageCheck className="w-4 h-4" />} />
            <Kpi
              label="Expenditure variance"
              value={`${variancePct > 0 ? '+' : ''}${variancePct}%`}
              delta={`${fmtMoney(totalActual)} actual vs ${fmtMoney(totalApproved)} approved`}
              tone={variancePct > 5 ? 'red' : variancePct < -5 ? 'indigo' : 'green'}
              icon={variancePct > 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
            />
          </div>

          {tab === 'queue' && (
            <div className="grid md:grid-cols-2 gap-3">
              {queue.map((g) => {
                const rec = recommendation(g.id);
                const insp = caseInspection(g.id);
                const big = Number(g.estimated_cost || 0) > THRESHOLD;
                return (
                  <Panel key={g.id} className="flex flex-col">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[10.5px] font-bold text-slate-500">{g.token}</span>
                      {big && <StateBadge tone="red">Above ₹25k</StateBadge>}
                      <StateBadge tone="indigo">Approval pending</StateBadge>
                      <span className="ml-auto text-[16px] font-bold tabular-nums text-slate-900">{fmtMoney(g.estimated_cost)}</span>
                    </div>
                    <div className="p-4 flex-1">
                      <p className="text-[13.5px] font-semibold text-slate-800 leading-snug">{g.title}</p>
                      <p className="text-[11.5px] text-slate-500 mt-1">
                        {meta.wards.find((w) => String(w.id) === String(g.ward_id))?.code} ·{' '}
                        {lang === 'mr'
                          ? meta.departments.find((d) => String(d.id) === String(g.department_id))?.name_mr
                          : meta.departments.find((d) => String(d.id) === String(g.department_id))?.name_en}
                      </p>
                      {insp && (
                        <p className="text-[12px] text-slate-600 mt-2.5 line-clamp-2">
                          <span className="font-semibold text-slate-800">JE finding:</span> {insp.findings}
                        </p>
                      )}
                      <div className="flex items-center gap-3 mt-3 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <ClipboardList className="w-3.5 h-3.5" /> {materials(g.id).length} materials
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <ReceiptText className="w-3.5 h-3.5" /> {caseQuotes(g.id).length} quotes
                        </span>
                        {insp?.photo_url && (
                          <span className="inline-flex items-center gap-1">
                            <FileStack className="w-3.5 h-3.5" /> site photo
                          </span>
                        )}
                      </div>
                      {rec && <p className="text-[11.5px] text-slate-500 mt-2 italic">Recommended by {rec.approver_name}</p>}
                    </div>
                    <div className="px-4 py-3 border-t border-slate-100 flex gap-2">
                      <GButton variant="primary" onClick={() => openDrawer(g)} disabled={readOnly}>
                        <Scale className="w-3.5 h-3.5" /> Review file
                      </GButton>
                      <Link href={`/admin/case/${g.id}`} className="ml-auto">
                        <GButton variant="ghost">Case history</GButton>
                      </Link>
                    </div>
                  </Panel>
                );
              })}
              {queue.length === 0 && (
                <Panel className="md:col-span-2">
                  <GEmpty icon={<Stamp className="w-5 h-5" />} title="No proposals awaiting sanction" hint="Recommendations from the senior engineer appear here." />
                </Panel>
              )}
            </div>
          )}

          {tab === 'variance' && (
            <Panel className="overflow-hidden">
              <PanelHead title="Estimated vs actual expenditure" sub="Record final bill values to track cost overruns per work order." icon={<Scale className="w-4 h-4" />} />
              <div className="overflow-x-auto">
                <table className="w-full text-left min-w-[760px]">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr className="text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-2.5 font-bold">Work order</th>
                      <th className="px-4 py-2.5 font-bold text-right">Approved</th>
                      <th className="px-4 py-2.5 font-bold text-right w-36">Actual</th>
                      <th className="px-4 py-2.5 font-bold w-40">Variance</th>
                      <th className="px-4 py-2.5 font-bold">Vendor / bill</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {spend.map((s) => {
                      const g = cases.find((c) => String(c.id) === String(s.grievance_id));
                      const v = s.approved_amount ? ((s.actual_amount - s.approved_amount) / s.approved_amount) * 100 : 0;
                      const tone = s.actual_amount === 0 ? 'slate' : v > 5 ? 'red' : v < -5 ? 'indigo' : 'green';
                      return (
                        <tr key={s.id} className="hover:bg-slate-50 transition">
                          <td className="px-4 py-2.5">
                            <p className="font-mono text-[10.5px] font-bold text-slate-500">{g?.token || `#${s.grievance_id}`}</p>
                            <p className="text-[12.5px] font-semibold text-slate-800 truncate max-w-[260px]">{g?.title || '—'}</p>
                          </td>
                          <td className="px-4 py-2.5 text-right text-[12.5px] font-semibold tabular-nums">{fmtMoney(s.approved_amount)}</td>
                          <td className="px-4 py-2.5 text-right">
                            <input
                              type="number"
                              defaultValue={s.actual_amount || ''}
                              disabled={readOnly}
                              onBlur={(e) => e.target.value !== String(s.actual_amount) && saveActual(s, e.target.value)}
                              placeholder="0"
                              className="w-28 rounded-md border border-slate-300 px-2 py-1 text-[12.5px] text-right tabular-nums disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <Meter pct={Math.min(100, Math.abs(v) * 4 + 6)} tone={tone} />
                              <span
                                className={cx(
                                  'text-[11.5px] font-bold tabular-nums w-14 text-right',
                                  tone === 'red' ? 'text-red-600' : tone === 'green' ? 'text-emerald-600' : 'text-slate-500'
                                )}
                              >
                                {s.actual_amount ? `${v > 0 ? '+' : ''}${v.toFixed(1)}%` : 'pending'}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-[12px] text-slate-600">
                            <p className="truncate max-w-[150px]">{s.vendor || '—'}</p>
                            <p className="text-[10.5px] text-slate-400">{s.bill_no || 'bill awaited'}</p>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {spend.length === 0 && <GEmpty icon={<Scale className="w-5 h-5" />} title="No sanctioned works booked yet" />}
              </div>
            </Panel>
          )}

          {tab === 'register' && (
            <Panel className="overflow-hidden">
              <PanelHead title="Sanction register" sub="Every financial decision taken on the console." icon={<FileStack className="w-4 h-4" />} />
              <div className="overflow-x-auto">
                <table className="w-full text-left min-w-[720px]">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr className="text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-2.5 font-bold">Case</th>
                      <th className="px-4 py-2.5 font-bold">Decision</th>
                      <th className="px-4 py-2.5 font-bold text-right">Amount</th>
                      <th className="px-4 py-2.5 font-bold">Approver</th>
                      <th className="px-4 py-2.5 font-bold">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {approvals.map((a) => {
                      const g = cases.find((c) => String(c.id) === String(a.grievance_id));
                      const tone = a.decision === 'sanctioned' ? 'green' : a.decision === 'rejected' ? 'red' : a.decision === 'revise' ? 'amber' : 'indigo';
                      return (
                        <tr key={a.id} className="hover:bg-slate-50 transition">
                          <td className="px-4 py-2.5">
                            <Link href={`/admin/case/${a.grievance_id}`} className="font-mono text-[10.5px] font-bold text-slate-500 hover:text-orange-600">
                              {g?.token || `#${a.grievance_id}`}
                            </Link>
                            <p className="text-[12.5px] text-slate-700 truncate max-w-[250px]">{g?.title}</p>
                          </td>
                          <td className="px-4 py-2.5">
                            <StateBadge tone={tone}>{a.decision}</StateBadge>
                          </td>
                          <td className="px-4 py-2.5 text-right text-[12.5px] font-semibold tabular-nums">{fmtMoney(a.amount)}</td>
                          <td className="px-4 py-2.5 text-[12px] text-slate-600">{a.approver_name}</td>
                          <td className="px-4 py-2.5 text-[12px] text-slate-500">{fmtDate(a.created_at)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          <Drawer
            open={!!open}
            onClose={() => setOpen(null)}
            title={open ? `Work order review · ${open.token}` : ''}
            sub={open ? `${fmtMoney(open.estimated_cost)} proposal` : ''}
            width="max-w-2xl"
            footer={
              open && (
                <>
                  <GButton variant="success" loading={busy} onClick={() => decide('sanctioned')} disabled={readOnly}>
                    <CheckSquare className="w-3.5 h-3.5" /> Approve Work Order
                  </GButton>
                  <GButton variant="outline" loading={busy} onClick={() => decide('revise')} disabled={readOnly}>
                    <Undo2 className="w-3.5 h-3.5" /> Return for Correction
                  </GButton>
                  <GButton variant="danger" loading={busy} onClick={() => decide('rejected')} disabled={readOnly}>
                    <Ban className="w-3.5 h-3.5" /> Reject with Reason
                  </GButton>
                </>
              )
            }
          >
            {open && (
              <>
                <div className="rounded-lg bg-white border border-slate-200 p-3.5">
                  <p className="text-[14px] font-bold text-slate-900 leading-snug">{open.title}</p>
                  <p className="text-[12.5px] text-slate-600 mt-1.5">{open.description}</p>
                  <p className="text-[11.5px] text-slate-500 mt-2">
                    {open.location_text} · {meta.wards.find((w) => String(w.id) === String(open.ward_id))?.name_en} · lodged {fmtDate(open.created_at)}
                  </p>
                </div>

                {caseInspection(open.id) && (
                  <div className="rounded-lg bg-white border border-slate-200 p-3.5">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">Junior Engineer site inspection</p>
                    <div className="flex gap-3">
                      {caseInspection(open.id)?.photo_url ? (
                        <img
                          src={caseInspection(open.id)?.photo_url || ''}
                          alt="site"
                          className="w-28 h-24 object-cover rounded-lg border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-28 h-24 rounded-lg border border-dashed border-slate-300 grid place-items-center text-[10.5px] text-slate-400 shrink-0 text-center px-2">
                          No site photo on file
                        </div>
                      )}
                      <div className="min-w-0 text-[12.5px] text-slate-700 space-y-1">
                        <p>
                          <span className="font-semibold">Severity:</span>{' '}
                          <span className="uppercase">{caseInspection(open.id)?.severity}</span>
                        </p>
                        <p>{caseInspection(open.id)?.findings}</p>
                        <p className="text-[11.5px] text-slate-500">Inspected by {caseInspection(open.id)?.engineer_name}</p>
                      </div>
                    </div>
                  </div>
                )}

                <div className="rounded-lg bg-white border border-slate-200 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">Material checklist</p>
                  {materials(open.id).length === 0 ? (
                    <p className="text-[12.5px] text-slate-500">No bill of materials attached to the inspection.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {materials(open.id).map((m) => (
                        <label key={m} className="flex items-center gap-2.5 text-[12.5px] text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            className="w-3.5 h-3.5 accent-orange-600"
                            checked={checked.includes(m)}
                            onChange={(e) => setChecked((p) => (e.target.checked ? [...p, m] : p.filter((x) => x !== m)))}
                          />
                          <span className={cx(checked.includes(m) && 'line-through text-slate-400')}>{m}</span>
                        </label>
                      ))}
                      <p className="text-[11px] text-slate-400 pt-1">
                        {checked.length}/{materials(open.id).length} verified against the DSR rate card
                      </p>
                    </div>
                  )}
                </div>

                <div className="rounded-lg bg-white border border-slate-200 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">Contractor quotations</p>
                  {caseQuotes(open.id).length === 0 ? (
                    <p className="text-[12.5px] text-slate-500">No quotations uploaded — sanction will be executed departmentally.</p>
                  ) : (
                    <div className="space-y-2">
                      {caseQuotes(open.id)
                        .sort((a, b) => a.amount - b.amount)
                        .map((qt) => (
                          <div
                            key={qt.id}
                            className={cx(
                              'rounded-lg border px-3 py-2 flex items-center gap-3',
                              qt.shortlisted ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200'
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-[12.5px] font-semibold text-slate-800 truncate">{qt.vendor}</p>
                              <p className="text-[11px] text-slate-500">
                                GST {qt.gst_pct}% · valid {qt.validity_days} days · {qt.remarks}
                              </p>
                            </div>
                            <span className="text-[13px] font-bold tabular-nums text-slate-900 shrink-0">{fmtMoney(qt.amount)}</span>
                            {qt.shortlisted && <StateBadge tone="green">L1</StateBadge>}
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <GField label="Sanction amount (₹)" required>
                    <GInput type="number" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={readOnly} />
                  </GField>
                  <GField label="Budget head">
                    <GSelect defaultValue="4217-RD-07" disabled={readOnly}>
                      <option value="4217-RD-07">4217-RD-07 · Roads capital</option>
                      <option value="2215-WS-03">2215-WS-03 · Water supply</option>
                      <option value="2217-UD-11">2217-UD-11 · Urban development</option>
                      <option value="2211-PH-05">2211-PH-05 · Public health</option>
                    </GSelect>
                  </GField>
                </div>

                <GField label="Order note" hint="recorded verbatim in the audit ledger" required>
                  <GTextarea
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Rates verified against DSR 2026. L1 contractor engaged. Work to commence within 7 days."
                    disabled={readOnly}
                  />
                </GField>
              </>
            )}
          </Drawer>
        </AccessGate>
      )}
    </AdminShell>
  );
}
