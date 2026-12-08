'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  CalendarRange,
  CheckCircle2,
  Mail,
  MapPinned,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiGet, apiSend, type Staff } from '@/lib/ui-api';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { useI18n } from '@/lib/i18n';
import { logAudit } from '@/lib/gov';
import { allowedModules, canonicalRole, isReadOnly, MODULES, ROLES } from '@/lib/roles';
import AdminAccountForm from '@/components/AdminAccountForm';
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
  Panel,
  PanelHead,
  PageTitle,
  StateBadge,
  Toggle,
  cx,
} from '@/components/gov-ui';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from './shared';

interface Beat {
  id: number;
  staff_id: string;
  staff_name: string;
  ward_id: string;
  beat_note: string;
}
interface Handover {
  id: number;
  staff_id: string;
  staff_name: string;
  delegate_id: string;
  delegate_name: string;
  from_date: string;
  to_date: string;
  reason: string;
  pending_count: number;
  active: boolean;
}

export default function StaffRBACView() {
  const { lang } = useI18n();
  const { profile, designation } = useAuth();
  const meta = useMeta();
  const readOnly = isReadOnly(designation);

  const [beats, setBeats] = useState<Beat[]>([]);
  const [handovers, setHandovers] = useState<Handover[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('all');

  const [create, setCreate] = useState(false);
  const [detail, setDetail] = useState<Staff | null>(null);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [ho, setHo] = useState({ delegate_id: '', from_date: '', to_date: '', reason: '' });
  const [beatWard, setBeatWard] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiGet<{ beats: Beat[]; handovers: Handover[] }>('workforce');
      setBeats(d.beats);
      setHandovers(d.handovers);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load the workforce register');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 3000);
  };

  const staff = meta.staff;
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return staff.filter((s) => {
      if (role !== 'all' && canonicalRole(s.designation).id !== role) return false;
      if (term && !`${s.name_en} ${s.email} ${s.designation}`.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [staff, role, q]);

  const activeHandover = (id: string) => handovers.find((h) => String(h.staff_id) === String(id) && h.active);
  const staffBeats = (id: string) => beats.filter((b) => String(b.staff_id) === String(id));

  const saveHandover = async () => {
    if (!detail || !ho.delegate_id || !ho.from_date || !ho.to_date) return;
    const delegate = staff.find((s) => String(s.id) === String(ho.delegate_id));
    setBusy(true);
    try {
      await apiSend('workforce', 'POST', {
        kind: 'handover',
        staff_id: detail.id,
        staff_name: detail.name_en,
        delegate_id: ho.delegate_id,
        delegate_name: delegate?.name_en || '',
        from_date: ho.from_date,
        to_date: ho.to_date,
        reason: ho.reason,
        pending_count: detail.active_cases,
      });
      await logAudit({
        entity: 'handover',
        entity_id: String(detail.id),
        action: 'LEAVE_HANDOVER',
        actor_name: profile?.full_name || 'Administrator',
        actor_role: designation,
        details: `${detail.name_en} queue (${detail.active_cases} cases) delegated to ${delegate?.name_en} from ${ho.from_date} to ${ho.to_date}.`,
      });
      setHandoverOpen(false);
      setHo({ delegate_id: '', from_date: '', to_date: '', reason: '' });
      load();
      flash(`${detail.active_cases} pending case(s) delegated to ${delegate?.name_en}`);
    } finally {
      setBusy(false);
    }
  };

  const endHandover = async (id: number) => {
    await apiSend('workforce', 'PUT', { id, active: false });
    load();
    flash('Handover ended — queue restored to the officer');
  };

  const addBeat = async () => {
    if (!detail || !beatWard) return;
    await apiSend('workforce', 'POST', {
      staff_id: detail.id,
      staff_name: detail.name_en,
      ward_id: beatWard,
      beat_note: 'Primary beat',
    });
    setBeatWard('');
    load();
    flash('Ward beat mapped');
  };

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={6} />
      ) : (
        <AccessGate module="staff">
          <PageTitle
            title="Staff Directory & 7-Role RBAC"
            sub="Municipal workforce across seven statutory posts with ward beat mapping, leave handover and console account provisioning."
            icon={<Users className="w-5 h-5" />}
            right={
              !readOnly && (
                <GButton variant="accent" onClick={() => setCreate(true)}>
                  <UserPlus className="w-3.5 h-3.5" /> Create account
                </GButton>
              )
            }
          />

          {err && <GError message={err} onRetry={load} />}
          {toast && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 px-4 py-2.5 text-[12.5px] font-semibold">
              {toast}
            </div>
          )}

          {(() => {
            const live = handovers.filter((h) => h.active);
            return (
              <div
                className={cx(
                  'rounded-xl border px-4 py-3.5 mb-4 flex flex-col lg:flex-row lg:items-center gap-3',
                  live.length ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'
                )}
              >
                <span
                  className={cx(
                    'w-10 h-10 rounded-xl grid place-items-center shrink-0',
                    live.length ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-500'
                  )}
                >
                  <CalendarRange className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-bold text-slate-900">Temporary Charge Handover Mode</p>
                  <p className="text-[12px] text-slate-600 mt-0.5 leading-snug">
                    {live.length
                      ? live.map((h) => `${h.staff_name} → ${h.delegate_name} (${h.pending_count} files, till ${h.to_date})`).join(' · ')
                      : 'No officer is on leave. Pending file queues and sanction powers rest with their substantive holders.'}
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <StateBadge tone={live.length ? 'amber' : 'green'}>{live.length ? `${live.length} active` : 'All on duty'}</StateBadge>
                  {!readOnly && live.length > 0 && (
                    <GButton size="sm" variant="outline" onClick={() => endHandover(live[0].id)}>
                      End handover
                    </GButton>
                  )}
                  {!readOnly && (
                    <Toggle
                      checked={live.length > 0}
                      onChange={(v) => {
                        if (v) {
                          setDetail(staff[0] || null);
                          setHandoverOpen(true);
                        } else if (live.length) {
                          endHandover(live[0].id);
                        }
                      }}
                      label="Redirect queue"
                    />
                  )}
                </div>
              </div>
            );
          })()}

          <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5 mb-4">
            {ROLES.map((r) => {
              const count = staff.filter((s) => canonicalRole(s.designation).id === r.id).length;
              return (
                <button
                  key={r.id}
                  onClick={() => setRole(role === r.id ? 'all' : r.id)}
                  className={cx(
                    'text-left rounded-xl border px-3 py-2.5 transition',
                    role === r.id ? 'bg-[#0F172A] border-[#0F172A] text-white' : 'bg-white border-slate-200 hover:border-slate-400'
                  )}
                >
                  <p className={cx('text-[9.5px] font-bold uppercase tracking-wider', role === r.id ? 'text-orange-400' : 'text-slate-400')}>
                    Tier {r.rank}
                  </p>
                  <p className="text-[12.5px] font-bold leading-tight mt-0.5 truncate">{lang === 'mr' ? r.label_mr : r.label}</p>
                  <p className={cx('text-[11px] mt-0.5', role === r.id ? 'text-slate-300' : 'text-slate-500')}>{count} on roll</p>
                </button>
              );
            })}
          </div>

          <div className="grid xl:grid-cols-[1.5fr_1fr] gap-4">
            <Panel className="overflow-hidden">
              <PanelHead
                title="Officer directory"
                sub="Click an officer to map beats or enable leave handover."
                icon={<BadgeCheck className="w-4 h-4" />}
                right={
                  <div className="relative w-48">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <GInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="pl-8 py-1.5 text-[12px]" />
                  </div>
                }
              />
              <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
                {filtered.map((s) => {
                  const r = canonicalRole(s.designation);
                  const hov = activeHandover(s.id);
                  return (
                    <button
                      key={s.id}
                      onClick={() => setDetail(s)}
                      className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-slate-50 transition"
                    >
                      <span className="w-9 h-9 rounded-lg bg-[#0F172A] text-orange-500 grid place-items-center text-[13px] font-bold shrink-0">
                        {s.name_en.slice(0, 1)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-slate-800 truncate">{lang === 'mr' ? s.name_mr : s.name_en}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {r.label} · {meta.departments.find((d) => String(d.id) === String(s.department_id))?.code || 'GEN'}
                        </p>
                      </div>
                      <div className="hidden sm:block w-52 shrink-0">
                        <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-400">Ward beat</p>
                        {staffBeats(s.id).length ? (
                          <p className="text-[11.5px] font-semibold text-slate-700 truncate">
                            {staffBeats(s.id)
                              .map((bt) => {
                                const w = meta.wards.find((x) => String(x.id) === String(bt.ward_id));
                                return w ? `${w.code} – ${w.name_en}` : '';
                              })
                              .filter(Boolean)
                              .join(', ')}
                          </p>
                        ) : (
                          <p className="text-[11.5px] text-slate-400 italic truncate">
                            {s.ward_id ? meta.wards.find((w) => String(w.id) === String(s.ward_id))?.name_en : 'All wards'}
                          </p>
                        )}
                      </div>
                      {hov && <StateBadge tone="amber">On leave</StateBadge>}
                      <span className="text-[11px] font-bold text-slate-500 tabular-nums shrink-0">{s.active_cases}</span>
                    </button>
                  );
                })}
                {filtered.length === 0 && <GEmpty icon={<Users className="w-5 h-5" />} title="No officers match this filter" />}
              </div>
            </Panel>

            <div className="space-y-4">
              <Panel>
                <PanelHead title="Active leave handovers" sub="Pending queues delegated to relieving officers." icon={<CalendarRange className="w-4 h-4" />} />
                <div className="p-3 space-y-2">
                  {handovers.filter((h) => h.active).map((h) => (
                    <div key={h.id} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
                      <p className="text-[12.5px] font-bold text-slate-800">
                        {h.staff_name} <span className="text-amber-700">→</span> {h.delegate_name}
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        {h.from_date} to {h.to_date} · {h.pending_count} pending case(s) · {h.reason || 'leave'}
                      </p>
                      {!readOnly && (
                        <button onClick={() => endHandover(h.id)} className="mt-1.5 text-[11px] font-bold text-orange-700 hover:underline">
                          End handover
                        </button>
                      )}
                    </div>
                  ))}
                  {handovers.filter((h) => h.active).length === 0 && (
                    <p className="text-[12.5px] text-slate-500 text-center py-6">Every officer is on duty today.</p>
                  )}
                </div>
              </Panel>

              <Panel className="overflow-hidden">
                <PanelHead title="RBAC permission matrix" sub="Console modules unlocked per statutory post." icon={<ShieldCheck className="w-4 h-4" />} />
                <div className="overflow-x-auto">
                  <table className="w-full text-left min-w-[520px]">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr className="text-[9.5px] uppercase tracking-wide text-slate-500">
                        <th className="px-3 py-2 font-bold">Role</th>
                        {MODULES.filter((m) => m.group === 'governance').map((m) => (
                          <th key={m.id} className="px-1.5 py-2 font-bold text-center">
                            {m.label.split(' ')[0]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ROLES.map((r) => {
                        const mods = allowedModules(r.id);
                        return (
                          <tr key={r.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 text-[12px] font-semibold text-slate-800 whitespace-nowrap">{r.label}</td>
                            {MODULES.filter((m) => m.group === 'governance').map((m) => (
                              <td key={m.id} className="px-1.5 py-2 text-center">
                                {mods.includes(m.id) ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 inline" />
                                ) : (
                                  <X className="w-3.5 h-3.5 text-slate-300 inline" />
                                )}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          </div>

          <Drawer
            open={!!detail}
            onClose={() => setDetail(null)}
            title={detail?.name_en || ''}
            sub={detail ? canonicalRole(detail.designation).label : ''}
            footer={
              detail &&
              !readOnly && (
                <GButton variant="accent" className="w-full" onClick={() => setHandoverOpen(true)}>
                  <CalendarRange className="w-3.5 h-3.5" /> Enable leave handover mode
                </GButton>
              )
            }
          >
            {detail && (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    [<Mail key="m" className="w-3.5 h-3.5" />, 'Email', detail.email],
                    [<Phone key="p" className="w-3.5 h-3.5" />, 'Phone', detail.phone],
                    [<BadgeCheck key="d" className="w-3.5 h-3.5" />, 'Department', meta.departments.find((d) => String(d.id) === String(detail.department_id))?.name_en || '—'],
                    [<MapPinned key="w" className="w-3.5 h-3.5" />, 'Home ward', meta.wards.find((w) => String(w.id) === String(detail.ward_id))?.name_en || 'All wards'],
                  ].map(([icon, k, v]) => (
                    <div key={String(k)} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
                        {icon} {k}
                      </p>
                      <p className="text-[12.5px] font-semibold text-slate-800 mt-0.5 break-words">{v}</p>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">Ward beat mapping</p>
                  <div className="flex flex-wrap gap-1.5 mb-2.5">
                    {staffBeats(detail.id).map((b) => (
                      <Chip key={b.id} tone="indigo">
                        {meta.wards.find((w) => String(w.id) === String(b.ward_id))?.code} · {meta.wards.find((w) => String(w.id) === String(b.ward_id))?.name_en}
                      </Chip>
                    ))}
                    {staffBeats(detail.id).length === 0 && <p className="text-[12px] text-slate-500">No beats mapped yet.</p>}
                  </div>
                  {!readOnly && (
                    <div className="flex gap-2">
                      <GSelect value={beatWard} onChange={(e) => setBeatWard(e.target.value)} className="flex-1 py-1.5 text-[12px]">
                        <option value="">Add a ward beat</option>
                        {meta.wards.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code} · {w.name_en}
                          </option>
                        ))}
                      </GSelect>
                      <GButton size="sm" variant="primary" onClick={addBeat} disabled={!beatWard}>
                        <Plus className="w-3.5 h-3.5" />
                      </GButton>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">Console rights</p>
                  <div className="flex flex-wrap gap-1.5">
                    {allowedModules(detail.designation).map((m) => (
                      <Chip key={m}>{MODULES.find((x) => x.id === m)?.label}</Chip>
                    ))}
                  </div>
                </div>

                <p className="text-[12px] text-slate-500">
                  Live workload: <span className="font-bold text-slate-800">{detail.active_cases}</span> open case(s).
                </p>
              </>
            )}
          </Drawer>

          <GModal
            open={handoverOpen}
            onClose={() => setHandoverOpen(false)}
            title="Leave handover mode"
            sub={detail ? `Delegate ${detail.active_cases} pending case(s) from ${detail.name_en}` : ''}
            width="max-w-md"
            footer={
              <>
                <GButton variant="outline" onClick={() => setHandoverOpen(false)}>
                  Cancel
                </GButton>
                <GButton variant="accent" loading={busy} onClick={saveHandover} disabled={!ho.delegate_id || !ho.from_date || !ho.to_date}>
                  Delegate queue
                </GButton>
              </>
            }
          >
            <GField label="Relieving officer" required>
              <GSelect value={ho.delegate_id} onChange={(e) => setHo((h) => ({ ...h, delegate_id: e.target.value }))}>
                <option value="">Select relieving officer</option>
                {staff
                  .filter((s) => String(s.id) !== String(detail?.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name_en} · {canonicalRole(s.designation).label}
                    </option>
                  ))}
              </GSelect>
            </GField>
            <div className="grid grid-cols-2 gap-3">
              <GField label="From" required>
                <GInput type="date" value={ho.from_date} onChange={(e) => setHo((h) => ({ ...h, from_date: e.target.value }))} />
              </GField>
              <GField label="To" required>
                <GInput type="date" value={ho.to_date} onChange={(e) => setHo((h) => ({ ...h, to_date: e.target.value }))} />
              </GField>
            </div>
            <GField label="Reason">
              <GInput value={ho.reason} onChange={(e) => setHo((h) => ({ ...h, reason: e.target.value }))} placeholder="Earned leave / training / medical" />
            </GField>
          </GModal>

          <AdminAccountForm
            open={create}
            onClose={() => setCreate(false)}
            actorName={profile?.full_name || 'Administrator'}
            actorRole={designation}
            onCreated={() => flash('Official account provisioned')}
          />
        </AccessGate>
      )}
    </AdminShell>
  );
}
