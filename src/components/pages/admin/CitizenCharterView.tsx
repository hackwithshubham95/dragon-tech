'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BellRing,
  CalendarDays,
  Check,
  Gavel,
  Plus,
  ScrollText,
  Siren,
  Trash2,
  UserCog,
} from 'lucide-react';
import { apiSend } from '@/lib/ui-api';
import { useAuth } from '@/context/AuthContext';
import { useGov, type SlaRule } from '@/context/GovContext';
import { useI18n } from '@/lib/i18n';
import { logAudit } from '@/lib/gov';
import { canonicalRole, isReadOnly } from '@/lib/roles';
import {
  GButton,
  GError,
  GField,
  GInput,
  GLoading,
  GModal,
  GSelect,
  Panel,
  PanelHead,
  PageTitle,
  StateBadge,
  Toggle,
  cx,
} from '@/components/gov-ui';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from './shared';

const TIER_ICON = [BellRing, AlertTriangle, Gavel];
const TIER_TONE = ['amber', 'red', 'indigo'] as const;

export default function CitizenCharterView() {
  const { lang } = useI18n();
  const { profile, designation } = useAuth();
  const { slaRules, tiers, holidays, loading, reloadCharter } = useGov();
  const readOnly = isReadOnly(designation);

  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [addHoliday, setAddHoliday] = useState(false);
  const [hName, setHName] = useState('');
  const [hDate, setHDate] = useState('');
  const [hKind, setHKind] = useState('public');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(Object.fromEntries(slaRules.map((r) => [r.id, String(r.hours)])));
  }, [slaRules]);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 2600);
  };

  const saveRule = async (rule: SlaRule, patch: Partial<SlaRule>) => {
    setSaving(rule.id);
    setErr('');
    try {
      await apiSend('sla-rules', 'PUT', { id: rule.id, ...patch });
      await logAudit({
        entity: 'sla_rule',
        entity_id: rule.category,
        action: 'CHARTER_AMENDED',
        actor_name: profile?.full_name || 'Administrator',
        actor_role: designation,
        details: `Charter for ${rule.label_en} updated: ${JSON.stringify(patch)}`,
      });
      await reloadCharter();
      flash(`${rule.label_en} charter updated`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save the charter row');
    } finally {
      setSaving(null);
    }
  };

  const saveTier = async (id: number, patch: Record<string, unknown>) => {
    try {
      await apiSend('sla-rules', 'PUT', { kind: 'tier', id, ...patch });
      await reloadCharter();
      flash('Escalation ladder updated');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not update the ladder');
    }
  };

  const createHoliday = async () => {
    if (!hName.trim() || !hDate) return setErr('Holiday name and date are required.');
    setBusy(true);
    setErr('');
    try {
      await apiSend('sla-rules', 'POST', { kind: 'holiday', name_en: hName.trim(), holiday_date: hDate, kind_label: hKind });
      await logAudit({
        entity: 'holiday',
        entity_id: hDate,
        action: 'HOLIDAY_ADDED',
        actor_name: profile?.full_name || 'Administrator',
        actor_role: designation,
        details: `${hName} declared a non-emergency SLA pause day.`,
      });
      await reloadCharter();
      setAddHoliday(false);
      setHName('');
      setHDate('');
      flash('Holiday added to the SLA calendar');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not add the holiday');
    } finally {
      setBusy(false);
    }
  };

  const removeHoliday = async (id: number) => {
    await apiSend('sla-rules', 'DELETE', { kind: 'holiday', id });
    await reloadCharter();
    flash('Holiday removed');
  };

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={6} />
      ) : (
        <AccessGate module="charter">
          <PageTitle
            title="SLA Citizen Charter · नागरी सनद"
            sub="Statutory resolution promises per complaint category, the three-tier escalation ladder and the holiday calendar that pauses non-emergency counters."
            icon={<ScrollText className="w-5 h-5" />}
            right={<StateBadge tone="indigo">{slaRules.length} notified categories</StateBadge>}
          />

          {err && <GError message={err} />}
          {toast && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 px-4 py-2.5 text-[12.5px] font-semibold">
              {toast}
            </div>
          )}

          <Panel className="mb-4">
            <PanelHead
              title="3-Tier Escalation Ladder"
              sub="Automatic alerts fire as each case burns through its charter clock."
              icon={<AlertTriangle className="w-4 h-4" />}
            />
            <div className="px-4 pt-4">
              <div className="relative flex items-center justify-between">
                <span className="absolute left-[6%] right-[6%] top-1/2 -translate-y-1/2 h-[3px] bg-gradient-to-r from-amber-400 via-red-500 to-indigo-500 rounded-full" />
                {tiers.map((t, i) => {
                  const Icon = TIER_ICON[i] || BellRing;
                  const tone = TIER_TONE[i] || 'indigo';
                  return (
                    <div key={`step-${t.id}`} className="relative z-10 flex flex-col items-center text-center flex-1">
                      <span
                        className={cx(
                          'w-10 h-10 rounded-full grid place-items-center ring-4 ring-white shadow',
                          tone === 'amber' ? 'bg-amber-500' : tone === 'red' ? 'bg-red-500' : 'bg-indigo-500',
                          !t.active && 'opacity-40'
                        )}
                      >
                        <Icon className="w-4 h-4 text-white" />
                      </span>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 mt-1.5">Tier {t.tier}</p>
                      <p className="text-[11.5px] font-bold text-slate-800 leading-tight max-w-[150px]">
                        {t.tier === 3 ? `Breached + ${t.threshold_pct}h` : `${t.threshold_pct}% elapsed`}
                      </p>
                      <p className="text-[10.5px] text-slate-500 max-w-[160px] leading-snug">{canonicalRole(t.notify_role).label}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-4 grid md:grid-cols-3 gap-3">
              {tiers.map((t, i) => {
                const Icon = TIER_ICON[i] || BellRing;
                const tone = TIER_TONE[i] || 'indigo';
                return (
                  <div key={t.id} className={cx('rounded-xl border p-4 relative overflow-hidden', t.active ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-70')}>
                    <span className={cx('absolute left-0 top-0 bottom-0 w-1', tone === 'amber' ? 'bg-amber-500' : tone === 'red' ? 'bg-red-500' : 'bg-indigo-500')} />
                    <div className="flex items-start justify-between gap-2 pl-1.5">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">Tier {t.tier}</p>
                        <p className="text-[14px] font-bold text-slate-900 mt-0.5 leading-tight">{t.action_label}</p>
                      </div>
                      <span className={cx('w-8 h-8 rounded-lg grid place-items-center shrink-0', tone === 'amber' ? 'bg-amber-50 text-amber-600' : tone === 'red' ? 'bg-red-50 text-red-600' : 'bg-indigo-50 text-indigo-600')}>
                        <Icon className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="mt-3 pl-1.5">
                      <div className="flex items-end gap-2">
                        <span className="text-[30px] font-bold tabular-nums leading-none text-slate-900">{t.threshold_pct}</span>
                        <span className="text-[12px] font-semibold text-slate-500 mb-1">
                          {t.tier === 3 ? 'h after breach' : '% of SLA elapsed'}
                        </span>
                      </div>
                      <p className="text-[12px] text-slate-600 mt-2 flex items-center gap-1.5">
                        <UserCog className="w-3.5 h-3.5 text-slate-400" /> Notifies{' '}
                        <span className="font-semibold">{canonicalRole(t.notify_role).label}</span> via {t.channel}
                      </p>
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <input
                          type="number"
                          value={t.threshold_pct}
                          disabled={readOnly}
                          onChange={(e) => saveTier(t.id, { threshold_pct: Number(e.target.value) })}
                          className="w-20 rounded-md border border-slate-300 px-2 py-1 text-[12px] font-semibold tabular-nums disabled:bg-slate-100"
                        />
                        <Toggle checked={t.active} onChange={(v) => !readOnly && saveTier(t.id, { active: v })} label={t.active ? 'Active' : 'Paused'} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>

          <div className="grid xl:grid-cols-[1.5fr_1fr] gap-4">
            <Panel className="overflow-hidden">
              <PanelHead
                title="Baseline resolution hours"
                sub="Edit the notified promise per category. Emergency categories never pause on holidays."
                icon={<BadgeCheck className="w-4 h-4" />}
              />
              <div className="overflow-x-auto">
                <table className="w-full text-left min-w-[620px]">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr className="text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-2.5 font-bold">Category</th>
                      <th className="px-4 py-2.5 font-bold w-32">Charter hours</th>
                      <th className="px-4 py-2.5 font-bold">Owner role</th>
                      <th className="px-4 py-2.5 font-bold text-center">Emergency</th>
                      <th className="px-4 py-2.5 font-bold text-center">Pauses on holiday</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {slaRules.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50 transition">
                        <td className="px-4 py-2.5">
                          <p className="text-[13px] font-semibold text-slate-800 leading-tight">
                            {lang === 'mr' ? r.label_mr : lang === 'hi' ? r.label_hi : r.label_en}
                          </p>
                          <p className="text-[10.5px] text-slate-400 font-mono">{r.category}</p>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={1}
                              disabled={readOnly}
                              value={draft[r.id] ?? r.hours}
                              onChange={(e) => setDraft((d) => ({ ...d, [r.id]: e.target.value }))}
                              className="w-16 rounded-md border border-slate-300 px-2 py-1 text-[12.5px] font-bold tabular-nums disabled:bg-slate-100"
                            />
                            <span className="text-[11px] text-slate-400 font-semibold">h</span>
                            {!readOnly && Number(draft[r.id]) !== r.hours && (
                              <GButton size="xs" variant="accent" loading={saving === r.id} onClick={() => saveRule(r, { hours: Number(draft[r.id]) })}>
                                <Check className="w-3 h-3" />
                              </GButton>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <GSelect
                            value={r.owner_role}
                            disabled={readOnly}
                            onChange={(e) => saveRule(r, { owner_role: e.target.value })}
                            className="py-1 text-[12px] w-36"
                          >
                            <option value="field_je">Field JE</option>
                            <option value="supervisor">Supervisor</option>
                            <option value="desk_operator">Desk Operator</option>
                            <option value="senior_officer">Senior Officer</option>
                          </GSelect>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {r.is_emergency ? (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                              <Siren className="w-3 h-3" /> Yes
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400 font-semibold">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex justify-center">
                            <Toggle
                              checked={r.pause_on_holiday && !r.is_emergency}
                              onChange={(v) => !readOnly && !r.is_emergency && saveRule(r, { pause_on_holiday: v })}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>

            <Panel>
              <PanelHead
                title="Government holiday calendar"
                sub="Non-emergency SLA counters freeze on these days."
                icon={<CalendarDays className="w-4 h-4" />}
                right={
                  !readOnly && (
                    <GButton size="xs" variant="accent" onClick={() => setAddHoliday(true)}>
                      <Plus className="w-3.5 h-3.5" /> Add
                    </GButton>
                  )
                }
              />
              {(() => {
                const base = new Date();
                const y = base.getFullYear();
                const m = base.getMonth();
                const first = new Date(y, m, 1).getDay();
                const days = new Date(y, m + 1, 0).getDate();
                const marked = new Map(
                  holidays
                    .filter((h) => {
                      const d = new Date(h.holiday_date);
                      return d.getFullYear() === y && d.getMonth() === m;
                    })
                    .map((h) => [new Date(h.holiday_date).getDate(), h])
                );
                return (
                  <div className="px-3 pt-3">
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <p className="text-[11.5px] font-bold text-slate-800 text-center mb-2">
                        {base.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
                      </p>
                      <div className="grid grid-cols-7 gap-1 text-center">
                        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                          <span key={i} className="text-[9.5px] font-bold uppercase text-slate-400 py-0.5">
                            {d}
                          </span>
                        ))}
                        {Array.from({ length: first }).map((_, i) => (
                          <span key={`pad-${i}`} />
                        ))}
                        {Array.from({ length: days }).map((_, i) => {
                          const day = i + 1;
                          const h = marked.get(day);
                          const today = day === base.getDate();
                          const sunday = new Date(y, m, day).getDay() === 0;
                          return (
                            <span
                              key={day}
                              title={h ? h.name_en : sunday ? 'Weekly off' : ''}
                              className={cx(
                                'text-[10.5px] font-semibold py-1 rounded tabular-nums',
                                h ? 'bg-amber-500 text-white' : today ? 'bg-[#0F172A] text-white' : sunday ? 'text-slate-400 bg-slate-50' : 'text-slate-700'
                              )}
                            >
                              {day}
                            </span>
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-center gap-3 mt-2.5 pt-2 border-t border-slate-100 text-[9.5px] font-semibold text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-sm bg-amber-500" /> SLA paused
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-sm bg-[#0F172A]" /> Today
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="p-3 space-y-2 max-h-[420px] overflow-y-auto">
                {holidays.map((h) => {
                  const past = new Date(h.holiday_date).getTime() < Date.now();
                  return (
                    <div
                      key={h.id}
                      className={cx(
                        'flex items-center gap-3 rounded-lg border px-3 py-2',
                        past ? 'border-slate-200 bg-slate-50 opacity-70' : 'border-slate-200 bg-white'
                      )}
                    >
                      <div className="w-11 shrink-0 text-center rounded-md bg-[#0F172A] text-white py-1">
                        <p className="text-[14px] font-bold leading-none">{new Date(h.holiday_date).getDate()}</p>
                        <p className="text-[9px] uppercase tracking-wider text-slate-300 mt-0.5">
                          {new Date(h.holiday_date).toLocaleDateString('en-IN', { month: 'short' })}
                        </p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-semibold text-slate-800 truncate">{lang === 'mr' ? h.name_mr : h.name_en}</p>
                        <p className="text-[10.5px] text-slate-500 capitalize">
                          {h.kind} · {h.pauses_sla ? 'SLA paused' : 'SLA runs'}
                        </p>
                      </div>
                      {!readOnly && (
                        <button onClick={() => removeHoliday(h.id)} className="text-slate-400 hover:text-red-600 shrink-0">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
                {holidays.length === 0 && <p className="text-[12.5px] text-slate-500 px-1 py-6 text-center">No holidays notified yet.</p>}
              </div>
            </Panel>
          </div>

          <GModal
            open={addHoliday}
            onClose={() => setAddHoliday(false)}
            title="Notify a government holiday"
            sub="Non-emergency SLA counters will pause for the full day"
            width="max-w-md"
            footer={
              <>
                <GButton variant="outline" onClick={() => setAddHoliday(false)}>
                  Cancel
                </GButton>
                <GButton variant="accent" loading={busy} onClick={createHoliday}>
                  Add to calendar
                </GButton>
              </>
            }
          >
            <GField label="Holiday name" required>
              <GInput value={hName} onChange={(e) => setHName(e.target.value)} placeholder="Chhatrapati Shivaji Maharaj Jayanti" />
            </GField>
            <GField label="Date" required>
              <GInput type="date" value={hDate} onChange={(e) => setHDate(e.target.value)} />
            </GField>
            <GField label="Category">
              <GSelect value={hKind} onChange={(e) => setHKind(e.target.value)}>
                <option value="public">Public holiday</option>
                <option value="state">State holiday</option>
                <option value="local">Local Nagarpalika holiday</option>
                <option value="election">Election / poll day</option>
              </GSelect>
            </GField>
          </GModal>
        </AccessGate>
      )}
    </AdminShell>
  );
}
