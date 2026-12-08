'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CalendarClock,
  ChevronDown,
  Download,
  Filter,
  GitMerge,
  Search,
  Table2,
  UserCog,
  X,
} from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import SanctionDrawer from '@/components/SanctionDrawer';
import { useGov } from '@/context/GovContext';
import { fetchGovDashboard, type GovDashboardPayload } from '@/lib/gov-client';
import {
  downloadCsv,
  fmtDate,
  isEmergency,
  pii,
  redressalState,
  REDRESSAL_STATES,
  slaInfo,
  toCsv,
  type UiGrievance,
} from '@/lib/gov-ui-helpers';
import {
  Chip,
  GButton,
  GEmpty,
  GError,
  GField,
  GInput,
  GLoading,
  GModal,
  GSelect,
  GTextarea,
  Meter,
  Panel,
  PageTitle,
  StateBadge,
  cx,
} from '@/components/gov-ui';

type SlaFilter = 'all' | 'ok' | 'risk' | 'breached';

export default function GrievanceMasterGridPage() {
  const { maskPII } = useGov();
  const [data, setData] = useState<GovDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const [q, setQ] = useState('');
  const [states, setStates] = useState<string[]>([]);
  const [dept, setDept] = useState('');
  const [ward, setWard] = useState('');
  const [urgency, setUrgency] = useState('');
  const [sla, setSla] = useState<SlaFilter>('all');
  const [showStates, setShowStates] = useState(false);

  const [sel, setSel] = useState<string[]>([]);
  const [reassign, setReassign] = useState(false);
  const [extend, setExtend] = useState(false);
  const [sanction, setSanction] = useState<UiGrievance | null>(null);

  const [officerId, setOfficerId] = useState('');
  const [addHours, setAddHours] = useState('24');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      setData(await fetchGovDashboard());
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load grievance register');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const rows = data?.grievances || [];
  const departments = data?.departments || [];
  const wards = data?.wards || [];
  const staff = data?.staff || [];

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter((g) => {
      const st = redressalState(g);
      if (states.length && !states.includes(st.id)) return false;
      if (dept && g.department_id !== dept) return false;
      if (ward && g.ward_id !== ward) return false;
      if (urgency === 'EMERGENCY' ? !isEmergency(g) : urgency && g.priority !== urgency.toLowerCase()) return false;
      if (sla !== 'all') {
        const s = slaInfo(g);
        if (sla === 'breached' && !(s.breached && !s.done)) return false;
        if (sla === 'risk' && !(!s.done && !s.breached && s.hoursLeft < 24)) return false;
        if (sla === 'ok' && (s.breached || s.hoursLeft < 24) && !s.done) return false;
      }
      if (term) {
        const hay = `${g.token} ${g.title} ${g.location_text} ${g.assigned_to || ''} ${g.citizen_name}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [rows, q, states, dept, ward, urgency, sla]);

  const stateCounts = useMemo(() => {
    const m: Record<string, number> = {};
    rows.forEach((g) => {
      const id = redressalState(g).id;
      m[id] = (m[id] || 0) + 1;
    });
    return m;
  }, [rows]);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 2600);
  };

  const clearFilters = () => {
    setQ('');
    setStates([]);
    setDept('');
    setWard('');
    setUrgency('');
    setSla('all');
  };

  const doReassign = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/gov', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'BULK_REASSIGN', ids: sel, officerId: officerId || null, note }),
      });
      if (!res.ok) throw new Error('Reassignment failed');
      flash(`Reassigned ${sel.length} files`);
      setReassign(false);
      setSel([]);
      setNote('');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Reassignment failed');
    } finally {
      setBusy(false);
    }
  };

  const doExtend = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/gov', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'EXTEND_SLA', ids: sel, addHours: Number(addHours) || 24, note }),
      });
      if (!res.ok) throw new Error('SLA extension failed');
      flash(`Extended SLA by +${addHours}h on ${sel.length} files`);
      setExtend(false);
      setSel([]);
      setNote('');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'SLA extension failed');
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const csv = toCsv(
      filtered.map((g) => ({
        token: g.token,
        state: redressalState(g).label,
        title: g.title,
        department: g.department_name,
        ward: g.ward_name,
        citizen: pii(g.citizen_name, maskPII, 'name'),
        phone: pii(g.citizen_phone, maskPII, 'phone'),
        urgency: g.urgency,
        due: fmtDate(g.due_at),
      })),
      [
        { key: 'token', label: 'Token' },
        { key: 'state', label: 'Redressal State' },
        { key: 'title', label: 'Subject' },
        { key: 'department', label: 'Department' },
        { key: 'ward', label: 'Ward' },
        { key: 'citizen', label: 'Citizen' },
        { key: 'phone', label: 'Phone' },
        { key: 'urgency', label: 'Urgency' },
        { key: 'due', label: 'Due Date' },
      ]
    );
    downloadCsv(`grievance-register-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    flash(`Exported ${filtered.length} rows`);
  };

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={7} />
      ) : (
        <div className="space-y-4">
          <PageTitle
            title="Grievance Master Grid"
            sub={`${rows.length} total cases across 19 statutory states · Live SLA tracking & bulk operations`}
            icon={<Table2 className="w-5 h-5" />}
            right={
              <>
                <GButton variant="outline" onClick={exportCsv}>
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </GButton>
                <GButton variant="outline" onClick={() => setShowStates((s) => !s)}>
                  <Filter className="w-3.5 h-3.5" /> 19 States ({states.length || 'All'}) <ChevronDown className="w-3.5 h-3.5" />
                </GButton>
              </>
            }
          />

          {toast && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-4 py-2.5 text-[12.5px] font-semibold">
              {toast}
            </div>
          )}
          {err && <GError message={err} onRetry={load} />}

          {/* Filter Bar */}
          <Panel className="p-3.5 space-y-3">
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="relative lg:col-span-2">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <GInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search token, subject, citizen, ward..." className="pl-8" />
              </div>
              <GSelect value={dept} onChange={(e) => setDept(e.target.value)}>
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} · {d.name}
                  </option>
                ))}
              </GSelect>
              <GSelect value={ward} onChange={(e) => setWard(e.target.value)}>
                <option value="">All Wards</option>
                {wards.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </GSelect>
              <GSelect value={sla} onChange={(e) => setSla(e.target.value as SlaFilter)}>
                <option value="all">SLA: All</option>
                <option value="breached">SLA Breached</option>
                <option value="risk">At Risk (&lt; 24h)</option>
                <option value="ok">On Track</option>
              </GSelect>
            </div>

            {showStates && (
              <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                {REDRESSAL_STATES.map((s) => {
                  const active = states.includes(s.id);
                  return (
                    <Chip
                      key={s.id}
                      active={active}
                      onClick={() => setStates((prev) => (active ? prev.filter((x) => x !== s.id) : [...prev, s.id]))}
                    >
                      {s.label} ({stateCounts[s.id] || 0})
                    </Chip>
                  );
                })}
                {(states.length > 0 || dept || ward || q || sla !== 'all') && (
                  <button type="button" onClick={clearFilters} className="text-[11.5px] font-bold text-orange-600 px-2 hover:underline inline-flex items-center gap-1">
                    <X className="w-3 h-3" /> Reset
                  </button>
                )}
              </div>
            )}

            {sel.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 bg-orange-50/70 -mx-3.5 -mb-3.5 px-4 py-2.5 rounded-b-xl">
                <span className="text-[12.5px] font-bold text-slate-800">{sel.length} file(s) selected</span>
                <div className="flex flex-wrap gap-2">
                  <GButton size="xs" variant="outline" onClick={() => setReassign(true)}>
                    <UserCog className="w-3.5 h-3.5" /> Reassign
                  </GButton>
                  <GButton size="xs" variant="outline" onClick={() => setExtend(true)}>
                    <CalendarClock className="w-3.5 h-3.5" /> Extend SLA
                  </GButton>
                  <GButton size="xs" variant="ghost" onClick={() => setSel([])}>
                    Clear
                  </GButton>
                </div>
              </div>
            )}
          </Panel>

          {/* Table */}
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 w-8">
                      <input
                        type="checkbox"
                        checked={filtered.length > 0 && sel.length === filtered.length}
                        onChange={(e) => setSel(e.target.checked ? filtered.map((r) => r.id) : [])}
                      />
                    </th>
                    <th className="px-3 py-2.5 font-bold">Case &amp; Citizen</th>
                    <th className="px-3 py-2.5 font-bold">Department / Ward</th>
                    <th className="px-3 py-2.5 font-bold">Redressal State</th>
                    <th className="px-3 py-2.5 font-bold">SLA Clock</th>
                    <th className="px-3 py-2.5 font-bold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[12.5px]">
                  {filtered.map((g) => {
                    const st = redressalState(g);
                    const s = slaInfo(g);
                    return (
                      <tr key={g.id} className="hover:bg-slate-50/80 transition">
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={sel.includes(g.id)}
                            onChange={(e) => setSel((prev) => (e.target.checked ? [...prev, g.id] : prev.filter((x) => x !== g.id)))}
                          />
                        </td>
                        <td className="px-3 py-3 max-w-md">
                          <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                            <span className="font-mono text-[11px] font-bold text-slate-700">{g.token}</span>
                            {isEmergency(g) && <StateBadge tone="red">EMERGENCY</StateBadge>}
                            {g.root_incident_code && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                <GitMerge className="w-3 h-3" /> {g.root_incident_code}
                              </span>
                            )}
                          </div>
                          <Link href={`/citizen/complaints/${g.token}`} className="font-semibold text-slate-900 hover:text-orange-600 line-clamp-1">
                            {g.title}
                          </Link>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {pii(g.citizen_name, maskPII, 'name')} · {pii(g.citizen_phone, maskPII, 'phone')}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-semibold text-slate-800">{g.department_name}</p>
                          <p className="text-[11px] text-slate-500">{g.ward_name}</p>
                        </td>
                        <td className="px-3 py-3">
                          <StateBadge tone={st.tone}>{st.label}</StateBadge>
                          <p className="text-[11px] text-slate-400 mt-1">{g.priority.toUpperCase()} urgency</p>
                        </td>
                        <td className="px-3 py-3 w-36">
                          <div className="flex justify-between text-[11px] font-bold mb-1">
                            <span className={s.breached && !s.done ? 'text-red-600' : s.done ? 'text-emerald-600' : 'text-slate-600'}>
                              {s.done ? 'Closed/Done' : s.breached ? `${s.label} over` : `${s.label} left`}
                            </span>
                          </div>
                          <Meter pct={s.pct} tone={s.done ? 'green' : s.breached ? 'red' : s.pct > 75 ? 'amber' : 'indigo'} />
                        </td>
                        <td className="px-3 py-3 text-right">
                          {g.rawStatus === 'APPROVAL_PENDING' ? (
                            <GButton size="xs" variant="accent" onClick={() => setSanction(g)}>
                              Review Sanction
                            </GButton>
                          ) : (
                            <Link href={`/citizen/complaints/${g.token}`}>
                              <GButton size="xs" variant="outline">
                                Open File
                              </GButton>
                            </Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filtered.length === 0 && <GEmpty icon={<Table2 className="w-5 h-5" />} title="No matching grievances" />}
            </div>
          </Panel>

          {/* Bulk Reassign Modal */}
          <GModal
            open={reassign}
            onClose={() => setReassign(false)}
            title={`Bulk Reassign (${sel.length} files)`}
            footer={
              <>
                <GButton variant="outline" onClick={() => setReassign(false)}>Cancel</GButton>
                <GButton variant="accent" loading={busy} onClick={doReassign}>Confirm Reassignment</GButton>
              </>
            }
          >
            <div className="space-y-3">
              <GField label="Assign to Officer">
                <GSelect value={officerId} onChange={(e) => setOfficerId(e.target.value)}>
                  <option value="">Select officer...</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.designation})</option>
                  ))}
                </GSelect>
              </GField>
              <GField label="Audit Note">
                <GTextarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason for reassignment..." />
              </GField>
            </div>
          </GModal>

          {/* Bulk Extend SLA Modal */}
          <GModal
            open={extend}
            onClose={() => setExtend(false)}
            title={`Extend SLA (${sel.length} files)`}
            footer={
              <>
                <GButton variant="outline" onClick={() => setExtend(false)}>Cancel</GButton>
                <GButton variant="accent" loading={busy} onClick={doExtend}>Apply SLA Extension</GButton>
              </>
            }
          >
            <div className="space-y-3">
              <GField label="Additional Hours">
                <GInput type="number" value={addHours} onChange={(e) => setAddHours(e.target.value)} />
              </GField>
              <GField label="Justification">
                <GTextarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason for SLA pause/extension..." />
              </GField>
            </div>
          </GModal>

          <SanctionDrawer
            grievance={sanction}
            onClose={() => setSanction(null)}
            onDecided={(msg) => {
              flash(msg);
              load();
            }}
          />
        </div>
      )}
    </AdminShell>
  );
}
