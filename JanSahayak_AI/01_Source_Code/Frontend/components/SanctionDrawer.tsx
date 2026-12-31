'use client';

import { useCallback, useEffect, useState } from 'react';
import { Ban, CheckSquare, ImageOff, IndianRupee, PackageSearch, Undo2, UserRoundCog } from 'lucide-react';
import { apiGet, apiSend, type Approval, type Grievance, type Inspection } from '@/lib/ui-api';
import { useAuth } from '@/context/AuthContext';
import { logAudit } from '@/lib/gov';
import { isReadOnly } from '@/lib/roles';
import { fmtMoney } from '@/lib/ui-helpers';
import { Drawer, GButton, GError, GField, GTextarea, Panel, StateBadge, cx } from './gov-ui';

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

export default function SanctionDrawer({
  grievance,
  onClose,
  onDecided,
}: {
  grievance: Grievance | null;
  onClose: () => void;
  onDecided?: (msg: string) => void;
}) {
  const { profile, designation } = useAuth();
  const readOnly = isReadOnly(designation);

  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [rec, setRec] = useState<Approval | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (id: string) => {
    setLoading(true);
    setErr('');
    try {
      const [ins, l, ap] = await Promise.all([
        apiGet<Inspection[]>('inspections', { grievance_id: id }),
        apiGet<{ quotes: Quote[] }>('ledger'),
        apiGet<Approval[]>('approvals', { grievance_id: id }),
      ]);
      setInspection(ins[0] || null);
      setQuotes(l.quotes.filter((q) => String(q.grievance_id) === String(id)));
      setRec(ap.find((x) => x.decision === 'recommended') || null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load the sanction file');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (grievance) {
      setChecked([]);
      setRemarks('');
      load(grievance.id);
    }
  }, [grievance, load]);

  const materials = (inspection?.materials || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);

  const amount = Number(rec?.amount ?? grievance?.estimated_cost ?? 0);

  const decide = async (decision: 'sanctioned' | 'revise' | 'rejected') => {
    if (!grievance) return;
    if (remarks.trim().length < 5) {
      setErr('A written order note is mandatory for every financial decision.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await apiSend('approvals', 'POST', {
        grievance_id: grievance.id,
        inspection_id: inspection?.id || null,
        amount,
        decision,
        approver_name: profile?.full_name || 'Senior Officer',
        approver_role: designation,
        remarks: remarks.trim(),
      });
      if (decision === 'sanctioned') {
        await apiSend('ledger', 'POST', {
          grievance_id: grievance.id,
          approved_amount: amount,
          actual_amount: 0,
          bill_no: '',
          vendor: quotes.find((q) => q.shortlisted)?.vendor || '',
        });
      }
      await logAudit({
        entity: 'work_order',
        entity_id: grievance.token,
        action:
          decision === 'sanctioned'
            ? 'WORK_ORDER_APPROVED'
            : decision === 'revise'
              ? 'RETURNED_FOR_CORRECTION'
              : 'WORK_ORDER_REJECTED',
        actor_name: profile?.full_name || 'Senior Officer',
        actor_role: designation,
        details: `${decision.toUpperCase()} ${decision === 'sanctioned' ? fmtMoney(amount) : ''} — ${remarks.trim()}`,
      });
      onDecided?.(
        decision === 'sanctioned'
          ? `Work order issued for ${fmtMoney(amount)}`
          : decision === 'revise'
            ? 'Returned to the field engineer for scope revision'
            : 'Sanction rejected with reasons recorded'
      );
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Decision could not be recorded');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open={!!grievance}
      onClose={onClose}
      title={grievance ? `Sanction review · ${grievance.token}` : ''}
      sub="Work order above ₹25,000 — senior officer approval required"
      width="max-w-2xl"
      footer={
        grievance && (
          <>
            <GButton variant="success" loading={busy} disabled={readOnly} onClick={() => decide('sanctioned')}>
              <CheckSquare className="w-3.5 h-3.5" /> Approve &amp; Issue Work Order
            </GButton>
            <GButton
              variant="outline"
              loading={busy}
              disabled={readOnly}
              className="border-amber-300 text-amber-700 hover:bg-amber-50"
              onClick={() => decide('revise')}
            >
              <Undo2 className="w-3.5 h-3.5" /> Return for Scope Revision
            </GButton>
            <GButton variant="danger" loading={busy} disabled={readOnly} onClick={() => decide('rejected')}>
              <Ban className="w-3.5 h-3.5" /> Reject Sanction
            </GButton>
          </>
        )
      }
    >
      {grievance && (
        <>
          <div className="rounded-xl bg-[#0F172A] text-white px-4 py-3.5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">Sanction sought</p>
              <p className="text-[15px] font-semibold leading-snug mt-0.5 truncate">{grievance.title}</p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[26px] font-bold tabular-nums leading-none text-orange-500 flex items-center gap-1">
                <IndianRupee className="w-5 h-5" />
                {amount.toLocaleString('en-IN')}
              </p>
              <p className="text-[10.5px] text-slate-400 mt-1">above ₹25,000 threshold</p>
            </div>
          </div>

          {err && <GError message={err} />}
          {loading && <p className="text-[12.5px] text-slate-500">Loading inspection file…</p>}

          <Panel className="p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">Field inspection — before repair</p>
            <div className="flex gap-3">
              {inspection?.photo_url ? (
                <a href={inspection.photo_url} target="_blank" rel="noreferrer" className="shrink-0">
                  <img src={inspection.photo_url} alt="before repair" className="w-32 h-24 object-cover rounded-lg border border-slate-200" />
                </a>
              ) : (
                <div className="w-32 h-24 rounded-lg border border-dashed border-slate-300 grid place-items-center text-slate-400 shrink-0">
                  <ImageOff className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0 text-[12.5px] text-slate-700 space-y-1">
                <p className="flex items-center gap-2">
                  <span className="font-semibold">Damage severity:</span>
                  <StateBadge tone={inspection?.severity === 'hazardous' || inspection?.severity === 'critical' ? 'red' : inspection?.severity === 'major' || inspection?.severity === 'high' ? 'amber' : 'indigo'}>
                    {inspection?.severity || 'not recorded'}
                  </StateBadge>
                </p>
                <p className="leading-relaxed">{inspection?.findings || 'No inspection narrative on file.'}</p>
                <p className="text-[11.5px] text-slate-500 flex items-center gap-1.5">
                  <UserRoundCog className="w-3.5 h-3.5" /> Junior Engineer: {inspection?.engineer_name || '—'}
                </p>
              </div>
            </div>
          </Panel>

          <Panel className="p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2 flex items-center gap-1.5">
              <PackageSearch className="w-3.5 h-3.5" /> Itemised materials breakdown
            </p>
            {materials.length === 0 ? (
              <p className="text-[12.5px] text-slate-500">No bill of materials attached to the inspection.</p>
            ) : (
              <div className="space-y-1.5">
                {materials.map((m) => (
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
                  {checked.length}/{materials.length} verified against the DSR rate card
                </p>
              </div>
            )}
          </Panel>

          <Panel className="p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">Contractor quotations</p>
            {quotes.length === 0 ? (
              <p className="text-[12.5px] text-slate-500">No quotations uploaded — work will be executed departmentally.</p>
            ) : (
              <div className="space-y-2">
                {[...quotes]
                  .sort((x, y) => x.amount - y.amount)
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
          </Panel>

          {rec && (
            <p className="text-[11.5px] text-slate-500 italic">
              Technically recommended by {rec.approver_name}: “{rec.remarks}”
            </p>
          )}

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
  );
}
