'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarDays,
  Gavel,
  Plus,
  ScrollText,
  Trash2,
} from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import { useGov } from '@/context/GovContext';
import {
  GButton,
  GField,
  GInput,
  GModal,
  GSelect,
  Panel,
  PanelHead,
  PageTitle,
  StateBadge,
  Toggle,
} from '@/components/gov-ui';

const TIER_ICON = [BellRing, AlertTriangle, Gavel];
const TIER_TONE = ['amber', 'red', 'indigo'] as const;

export default function CitizenCharterPage() {
  const { slaRules, updateSlaRule, tiers, updateTier, holidays, addHoliday, removeHoliday } = useGov();
  const [toast, setToast] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [hName, setHName] = useState('');
  const [hDate, setHDate] = useState('');
  const [hKind, setHKind] = useState('public');

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 2500);
  };

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageTitle
          title="SLA Citizen Charter · नागरी सनद"
          sub="Statutory resolution promises per complaint category, three-tier escalation ladder and holiday SLA pauses."
          icon={<ScrollText className="w-5 h-5" />}
          badge={<StateBadge tone="indigo">{slaRules.length} Notified Categories</StateBadge>}
        />

        {toast && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-4 py-2.5 text-[12.5px] font-semibold">
            {toast}
          </div>
        )}

        {/* 3-Tier Escalation Ladder */}
        <Panel>
          <PanelHead
            title="3-Tier Escalation Ladder"
            sub="Automatic alerts fire as each case burns through its charter clock."
            icon={<AlertTriangle className="w-4 h-4" />}
          />
          <div className="p-5 grid md:grid-cols-3 gap-4">
            {tiers.map((tier, idx) => {
              const Icon = TIER_ICON[idx] || BellRing;
              const tone = TIER_TONE[idx] || 'amber';
              return (
                <div key={tier.id} className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/40">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">TIER {tier.tier}</span>
                      <p className="text-[13.5px] font-bold text-slate-900 mt-0.5">{tier.title}</p>
                    </div>
                    <StateBadge tone={tone} dot={false}>
                      <Icon className="w-3.5 h-3.5" />
                    </StateBadge>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-[26px] font-bold text-slate-900 tabular-nums">{tier.threshold_pct}</span>
                    <span className="text-[12px] text-slate-500">{tier.tier === 3 ? 'h after breach' : '% of SLA elapsed'}</span>
                  </div>
                  <p className="text-[11.5px] text-slate-500">
                    Notifies <span className="font-bold text-slate-800">{tier.notify_role}</span> via {tier.channel}
                  </p>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                    <GInput
                      type="number"
                      className="w-20 h-8 text-xs"
                      value={tier.threshold_pct}
                      onChange={(e) => {
                        updateTier(tier.id, { threshold_pct: Number(e.target.value) || 0 });
                        flash(`Tier ${tier.tier} threshold updated`);
                      }}
                    />
                    <div className="flex items-center gap-2">
                      <Toggle
                        checked={tier.active}
                        onChange={(v) => {
                          updateTier(tier.id, { active: v });
                          flash(`Tier ${tier.tier} ${v ? 'activated' : 'paused'}`);
                        }}
                      />
                      <span className="text-[11.5px] font-semibold text-slate-700">{tier.active ? 'Active' : 'Paused'}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <div className="grid xl:grid-cols-[1.55fr_1fr] gap-4">
          {/* Baseline resolution hours */}
          <Panel>
            <PanelHead
              title="Baseline resolution hours"
              sub="Edit the notified promise per category. Emergency categories never pause on holidays."
              icon={<ScrollText className="w-4 h-4" />}
            />
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-bold">Category</th>
                    <th className="px-4 py-2.5 font-bold">Charter Hours</th>
                    <th className="px-4 py-2.5 font-bold">Owner Role</th>
                    <th className="px-4 py-2.5 font-bold">Emergency</th>
                    <th className="px-4 py-2.5 font-bold text-right">Pause Holiday</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {slaRules.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-semibold text-slate-800">{r.label_en}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <GInput
                            type="number"
                            className="w-20 h-8 text-xs"
                            value={r.hours}
                            onChange={(e) => {
                              updateSlaRule(r.id, { hours: Number(e.target.value) || 24 });
                              flash(`${r.category} charter updated`);
                            }}
                          />
                          <span className="text-slate-400 text-xs">h</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <GSelect
                          className="h-8 text-xs py-1"
                          value={r.owner_role}
                          onChange={(e) => updateSlaRule(r.id, { owner_role: e.target.value })}
                        >
                          <option value="Field JE">Field JE</option>
                          <option value="Supervisor">Supervisor</option>
                          <option value="Senior Officer">Senior Officer</option>
                        </GSelect>
                      </td>
                      <td className="px-4 py-2.5">
                        {r.emergency ? <StateBadge tone="red">YES</StateBadge> : <span className="text-slate-400">—</span>}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Toggle
                          checked={r.pause_on_holiday}
                          onChange={(v) => updateSlaRule(r.id, { pause_on_holiday: v })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          {/* Government Holiday Calendar */}
          <Panel>
            <PanelHead
              title="Government holiday calendar"
              sub="Non-emergency SLA counters freeze on these days."
              icon={<CalendarDays className="w-4 h-4" />}
              right={
                <GButton size="xs" variant="accent" onClick={() => setAddOpen(true)}>
                  <Plus className="w-3.5 h-3.5" /> Add
                </GButton>
              }
            />
            <div className="p-4 space-y-2.5">
              {holidays.map((h) => (
                <div key={h.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 bg-slate-50/50">
                  <div>
                    <p className="text-[13px] font-bold text-slate-900">{h.name_en}</p>
                    <p className="text-[11px] text-slate-500">
                      {h.holiday_date} · <span className="uppercase">{h.kind_label}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeHoliday(h.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </Panel>
        </div>

        <GModal
          open={addOpen}
          onClose={() => setAddOpen(false)}
          title="Add SLA Holiday Pause"
          footer={
            <>
              <GButton variant="outline" onClick={() => setAddOpen(false)}>Cancel</GButton>
              <GButton
                variant="accent"
                onClick={() => {
                  if (!hName.trim() || !hDate) return;
                  addHoliday(hName.trim(), hDate, hKind);
                  setHName('');
                  setHDate('');
                  setAddOpen(false);
                  flash('Holiday added to SLA calendar');
                }}
              >
                Save Holiday
              </GButton>
            </>
          }
        >
          <div className="space-y-3">
            <GField label="Holiday Name" required>
              <GInput value={hName} onChange={(e) => setHName(e.target.value)} placeholder="e.g. Diwali Public Holiday" />
            </GField>
            <GField label="Date" required>
              <GInput type="date" value={hDate} onChange={(e) => setHDate(e.target.value)} />
            </GField>
            <GField label="Type">
              <GSelect value={hKind} onChange={(e) => setHKind(e.target.value)}>
                <option value="public">Public Holiday</option>
                <option value="election">Election / Poll Day</option>
                <option value="emergency">Natural Calamity Pause</option>
              </GSelect>
            </GField>
          </div>
        </GModal>
      </div>
    </AdminShell>
  );
}
