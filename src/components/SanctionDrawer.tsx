'use client';

import { useState } from 'react';
import { Ban, CheckSquare, ImageOff, IndianRupee, PackageSearch, Undo2, UserRoundCog } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { isReadOnly } from '@/lib/gov-roles';
import { fmtMoney, type UiGrievance } from '@/lib/gov-ui-helpers';
import { Drawer, GButton, GError, GField, GTextarea, Panel, StateBadge, cx } from './gov-ui';

export default function SanctionDrawer({
  grievance,
  onClose,
  onDecided,
}: {
  grievance: UiGrievance | null;
  onClose: () => void;
  onDecided?: (msg: string) => void;
}) {
  const { user } = useAuth();
  const readOnly = isReadOnly(user?.role || 'ADMIN');

  const [checked, setChecked] = useState<string[]>([]);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const materials = ['DI / PVC pipe replacement', 'Cement concrete & aggregate', 'Valves & safety barricades'];
  const quotes = [
    { id: 1, vendor: 'Shree Samarth Infra Works', amount: Math.round((grievance?.estimated_cost || 185000) * 0.96), gst: 18, days: 30, note: 'L1 contractor · DSR 2026 verified', l1: true },
    { id: 2, vendor: 'Panchganga Pipelines Pvt Ltd', amount: Math.round((grievance?.estimated_cost || 185000) * 1.07), gst: 18, days: 21, note: 'Includes road restoration', l1: false },
    { id: 3, vendor: 'Deshmukh Constructions', amount: Math.round((grievance?.estimated_cost || 185000) * 1.14), gst: 18, days: 15, note: 'Excludes traffic diversion', l1: false },
  ];

  const amount = grievance?.estimated_cost || 185000;

  const decide = async (decision: 'APPROVED' | 'RETURNED_FOR_CORRECTION' | 'REJECTED') => {
    if (!grievance) return;
    if (remarks.trim().length < 5) {
      setErr('A written order note is mandatory for every financial decision.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const res = await fetch(`/api/complaints/${grievance.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          approver_id: user?.id || 'senior-officer-demo',
          decision,
          comments: remarks.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not record sanction decision');

      onDecided?.(
        decision === 'APPROVED'
          ? `Work order issued for ${fmtMoney(amount)}`
          : decision === 'RETURNED_FOR_CORRECTION'
            ? 'Returned to the field engineer for scope revision'
            : 'Sanction rejected with reasons recorded'
      );
      setRemarks('');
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
            <GButton variant="success" loading={busy} disabled={readOnly} onClick={() => decide('APPROVED')}>
              <CheckSquare className="w-3.5 h-3.5" /> Approve &amp; Issue Work Order
            </GButton>
            <GButton
              variant="outline"
              loading={busy}
              disabled={readOnly}
              className="border-amber-300 text-amber-700 hover:bg-amber-50"
              onClick={() => decide('RETURNED_FOR_CORRECTION')}
            >
              <Undo2 className="w-3.5 h-3.5" /> Return for Scope Revision
            </GButton>
            <GButton variant="danger" loading={busy} disabled={readOnly} onClick={() => decide('REJECTED')}>
              <Ban className="w-3.5 h-3.5" /> Reject Sanction
            </GButton>
          </>
        )
      }
    >
      {grievance && (
        <div className="space-y-4">
          <div className="rounded-xl bg-[#0F172A] text-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Sanction sought</p>
              <p className="text-[15px] font-bold mt-0.5">{grievance.title}</p>
            </div>
            <div className="text-right">
              <p className="text-[24px] font-bold text-orange-400 tabular-nums leading-none">{fmtMoney(amount)}</p>
              <p className="text-[11px] text-slate-400 mt-1">above ₹25,000 threshold</p>
            </div>
          </div>

          <Panel className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Field inspection — before repair</p>
            <div className="grid sm:grid-cols-[120px_1fr] gap-3 items-start">
              <div className="h-24 rounded-lg border border-dashed border-slate-200 grid place-items-center text-slate-300">
                <ImageOff className="w-5 h-5" />
              </div>
              <div className="space-y-1.5 text-[12.5px]">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-700">Damage severity:</span>
                  <StateBadge tone={grievance.priority === 'critical' ? 'red' : 'amber'}>
                    {grievance.priority.toUpperCase()}
                  </StateBadge>
                </div>
                <p className="text-slate-600 leading-relaxed">{grievance.description}</p>
                <p className="text-[11.5px] text-slate-400 inline-flex items-center gap-1">
                  <UserRoundCog className="w-3.5 h-3.5" /> Junior Engineer: {grievance.assigned_to || 'Ward Engineer'}
                </p>
              </div>
            </div>
          </Panel>

          <Panel className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <PackageSearch className="w-3.5 h-3.5" /> Itemised materials breakdown
            </p>
            <div className="space-y-1.5">
              {materials.map((m) => (
                <label key={m} className="flex items-center gap-2 text-[12.5px] text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checked.includes(m)}
                    onChange={(e) => setChecked((c) => (e.target.checked ? [...c, m] : c.filter((x) => x !== m)))}
                    className="rounded border-slate-300"
                  />
                  <span>{m}</span>
                </label>
              ))}
            </div>
            <p className="text-[11px] text-slate-400 mt-2">
              {checked.length}/{materials.length} verified against the DSR rate card
            </p>
          </Panel>

          <Panel className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <IndianRupee className="w-3.5 h-3.5" /> Contractor quotations
            </p>
            <div className="space-y-2">
              {quotes.map((q) => (
                <div
                  key={q.id}
                  className={cx(
                    'flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-[12.5px]',
                    q.l1 ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-200'
                  )}
                >
                  <div>
                    <p className="font-semibold text-slate-900">{q.vendor}</p>
                    <p className="text-[11px] text-slate-500">
                      GST {q.gst}% · valid {q.days} days · {q.note}
                    </p>
                  </div>
                  <div className="text-right shrink-0 flex items-center gap-2">
                    <span className="font-bold text-slate-900 tabular-nums">{fmtMoney(q.amount)}</span>
                    {q.l1 && <StateBadge tone="green">L1</StateBadge>}
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <GField label="Order note" hint="recorded verbatim in the audit ledger" required>
            <GTextarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Rates verified against DSR 2026. L1 contractor engaged. Work to commence within 7 days."
            />
          </GField>

          {err && <GError message={err} />}
        </div>
      )}
    </Drawer>
  );
}
