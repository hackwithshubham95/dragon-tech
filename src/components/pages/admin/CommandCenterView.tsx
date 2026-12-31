'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Clock3,
  Crosshair,
  HardHat,
  IndianRupee,
  MapPin,
  Radio,
  RefreshCw,
  RotateCcw,
  Siren,
  Trophy,
} from 'lucide-react';
import { apiGet, type Grievance } from '@/lib/ui-api';
import { useSmartAutoRefresh } from '@/lib/use-smart-auto-refresh';
import { useMeta } from '@/context/MetaContext';
import { useGov } from '@/context/GovContext';
import { useI18n } from '@/lib/i18n';
import { isEmergency, redressalState, TONE_DOT, WARD_GEO, type Tone } from '@/lib/gov';
import { fmtMoney, slaInfo } from '@/lib/ui-helpers';
import {
  Chip,
  GButton,
  GEmpty,
  GError,
  GLoading,
  Kpi,
  Meter,
  Panel,
  PanelHead,
  PageTitle,
  StateBadge,
  TrendBadge,
  cx,
} from '@/components/gov-ui';
import AdminShell from '@/components/AdminShell';
import AdminExt05Panel from '@/components/AdminExt05Panel';
import { AccessGate } from './shared';

interface DeptRow {
  department_id: string;
  code: string;
  name_en: string;
  name_mr: string;
  sla_hours: number;
  total: number;
  resolved: number;
  breached: number;
  open: number;
  rate: number;
}
interface WardRow {
  ward_id: string;
  code: string;
  name_en: string;
  name_mr: string;
  total: number;
  resolved: number;
  breached: number;
  rate: number;
}
interface Analytics {
  total: number;
  open: number;
  inProgress: number;
  pendingSanction: number;
  breached: number;
  atRisk: number;
  slaCompliance: number;
  avgResolutionHours: number;
  satisfaction: number;
  sanctionedBudget: number;
  pendingSanctionAbove25k: number;
  pendingSanctionAbove25kValue: number;
  reopenedCount: number;
  reopenedPct: number;
  activeWorks: number;
  emergency: number;
  deltas: { lodged: number; closed: number; lodgedThisWeek: number; lodgedLastWeek: number };
  byWard: WardRow[];
  byDept: DeptRow[];
}

export default function CommandCenterView() {
  const { lang } = useI18n();
  const meta = useMeta();
  const { maskPII } = useGov();
  const [a, setA] = useState<Analytics | null>(null);
  const [cases, setCases] = useState<Grievance[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [pin, setPin] = useState<string | null>(null);
  const [mapDept, setMapDept] = useState<string>('all');

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setErr('');
    }
    try {
      const [an, g] = await Promise.all([
        apiGet<Analytics>('analytics'),
        apiGet<Grievance[]>('grievances', { limit: 400 }),
      ]);
      setA(an);
      setCases(g);
    } catch (e) {
      if (!silent) {
        setErr(e instanceof Error ? e.message : 'Failed to load command data');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  useSmartAutoRefresh(() => load(true));

  const emergencies = useMemo(() => cases.filter(isEmergency), [cases]);

  const wardPins = useMemo(() => {
    return (a?.byWard || []).map((w) => {
      const rows = cases.filter(
        (c) =>
          String(c.ward_id) === String(w.ward_id) &&
          !['closed', 'rejected'].includes(c.status) &&
          (mapDept === 'all' || String(c.department_id) === String(mapDept))
      );
      const breached = rows.filter((c) => slaInfo(c).breached).length;
      const emerg = rows.filter(isEmergency).length;
      const tone: Tone = emerg > 0 ? 'red' : breached > 0 ? 'amber' : rows.length > 0 ? 'indigo' : 'green';
      return { ...w, active: rows.length, breachedLive: breached, emerg, tone, geo: WARD_GEO[w.code] || { x: 50, y: 50 } };
    });
  }, [a, cases, mapDept]);

  const selected = wardPins.find((w) => String(w.ward_id) === String(pin)) || null;
  const selectedCases = useMemo(
    () =>
      pin
        ? cases
            .filter(
              (c) =>
                String(c.ward_id) === String(pin) &&
                !['closed', 'rejected'].includes(c.status) &&
                (mapDept === 'all' || String(c.department_id) === String(mapDept))
            )
            .slice(0, 6)
        : [],
    [pin, cases, mapDept]
  );

  const league = useMemo(() => {
    return [...(a?.byDept || [])]
      .map((d) => {
        const rows = cases.filter((c) => String(c.department_id) === String(d.department_id));
        const done = rows.filter((c) => c.resolved_at || c.closed_at);
        const speed = done.length
          ? done.reduce(
              (s, c) => s + (new Date(c.resolved_at || c.closed_at || 0).getTime() - new Date(c.created_at).getTime()) / 3600000,
              0
            ) / done.length
          : 0;
        const score = d.rate * 0.6 + (100 - Math.min(100, (speed / (d.sla_hours || 48)) * 50)) * 0.4;
        return { ...d, speed: Math.round(speed), backlog: d.open, score: Math.round(score) };
      })
      .sort((x, y) => y.score - x.score);
  }, [a, cases]);

  return (
    <AdminShell>
      <AccessGate module="command">
      {loading ? (
        <GLoading rows={6} />
      ) : (
        <div className="space-y-5">
          <PageTitle
            title="Executive Command Center"
            sub="Citywide service-delivery posture across wards, municipal departments and the 19-state redressal pipeline."
            icon={<Crosshair className="w-5 h-5" />}
            right={
              <>
                <GButton variant="outline" onClick={() => load(false)}>
                  <RefreshCw className="w-3.5 h-3.5" /> Refresh
                </GButton>
                <Link href="/admin/grid">
                  <GButton variant="accent">
                    Open Master Grid <ArrowUpRight className="w-3.5 h-3.5" />
                  </GButton>
                </Link>
              </>
            }
          />

          {err && <GError message={err} onRetry={() => load(false)} />}

          <div className="rounded-xl border border-red-200 bg-red-50 overflow-hidden">
            <div className="flex items-stretch">
              <div className="bg-red-600 text-white px-3.5 py-2.5 flex items-center gap-2 shrink-0">
                <Siren className="w-4 h-4 animate-pulse" />
                <span className="text-[11px] font-bold uppercase tracking-[0.1em]">Emergency</span>
              </div>
              <div className="flex-1 overflow-hidden relative py-2.5">
                {emergencies.length === 0 ? (
                  <p className="px-4 text-[12.5px] text-red-700 font-semibold">No active emergency incidents in the city right now.</p>
                ) : (
                  <div className="flex gap-10 whitespace-nowrap animate-marquee w-max">
                    {[...emergencies, ...emergencies].map((e, i) => (
                      <span key={`${e.id}-${i}`} className="text-[12.5px] text-red-700 font-semibold">
                        ● {e.token} · {e.title} · {meta.wards.find((w) => String(w.id) === String(e.ward_id))?.code || '—'} ·{' '}
                        {slaInfo(e).breached ? 'SLA BREACHED' : `${slaInfo(e).label} left`}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 xl:grid-cols-5 gap-3">
            <Kpi
              label="Total Lodged"
              value={a?.total ?? 0}
              trend={<TrendBadge pct={a?.deltas?.lodged ?? 0} />}
              delta={`${a?.open ?? 0} awaiting first action`}
              icon={<Activity className="w-4 h-4" />}
            />
            <Kpi
              label="Active Field Works"
              value={a?.activeWorks ?? 0}
              trend={<TrendBadge pct={a?.deltas?.closed ?? 0} label="closures w/w" />}
              delta="sanctioned or under execution"
              tone="amber"
              icon={<HardHat className="w-4 h-4" />}
            />
            <Kpi
              label="Pending Sanctions > ₹25k"
              value={a?.pendingSanctionAbove25k ?? 0}
              trend={
                <TrendBadge
                  pct={a?.pendingSanction ? Math.round(((a.pendingSanctionAbove25k || 0) / a.pendingSanction) * 100) : 0}
                  invert
                  label="of sanction queue"
                />
              }
              delta={`${fmtMoney(a?.pendingSanctionAbove25kValue)} locked in queue`}
              tone="indigo"
              icon={<IndianRupee className="w-4 h-4" />}
            />
            <Kpi
              label="SLA Breached"
              value={a?.breached ?? 0}
              trend={
                <TrendBadge
                  pct={
                    (a?.open ?? 0) + (a?.inProgress ?? 0)
                      ? Math.round(((a?.breached ?? 0) / ((a?.open ?? 0) + (a?.inProgress ?? 0))) * 100)
                      : 0
                  }
                  invert
                  label="of live files"
                />
              }
              delta={`${a?.atRisk ?? 0} due within 24 h`}
              tone="red"
              icon={<AlertTriangle className="w-4 h-4" />}
            />
            <Kpi
              label="Reopened %"
              value={`${a?.reopenedPct ?? 0}%`}
              trend={<TrendBadge pct={a?.reopenedPct ?? 0} invert label="of closed files" />}
              delta={`${a?.reopenedCount ?? 0} citizen rejections`}
              tone={(a?.reopenedPct ?? 0) > 10 ? 'red' : 'green'}
              icon={<RotateCcw className="w-4 h-4" />}
              footer={<Meter pct={Math.min(100, (a?.reopenedPct ?? 0) * 5)} tone={(a?.reopenedPct ?? 0) > 10 ? 'red' : 'green'} />}
            />
          </div>

          <div className="grid xl:grid-cols-[1.45fr_1fr] gap-4">
            <Panel>
              <PanelHead
                title="GIS Incident Map"
                sub="Ward pins sized by live load and coloured by worst active state. Click a pin for the ward queue."
                icon={<MapPin className="w-4 h-4" />}
                right={
                  <div className="hidden sm:flex items-center gap-2.5 text-[10.5px] font-semibold text-slate-500">
                    {(
                      [
                        ['red', 'Emergency'],
                        ['amber', 'Breach'],
                        ['indigo', 'Active'],
                        ['green', 'Clear'],
                      ] as [Tone, string][]
                    ).map(([t, l]) => (
                      <span key={l} className="inline-flex items-center gap-1">
                        <span className={cx('w-2 h-2 rounded-full', TONE_DOT[t])} /> {l}
                      </span>
                    ))}
                  </div>
                }
              />
              <div className="p-4">
                <div
                  className="relative w-full rounded-lg border border-slate-200 overflow-hidden"
                  style={{
                    aspectRatio: '16 / 10',
                    backgroundImage:
                      'linear-gradient(0deg, rgba(15,23,42,.05) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,42,.05) 1px, transparent 1px), linear-gradient(160deg,#F8FAFC 0%,#EEF2F7 60%,#E7EDF4 100%)',
                    backgroundSize: '36px 36px, 36px 36px, 100% 100%',
                  }}
                >
                  <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 62" preserveAspectRatio="none" aria-hidden>
                    <path d="M-2 44 C 18 38, 30 50, 48 44 S 80 32, 102 38" stroke="#BFDBFE" strokeWidth="3.2" fill="none" />
                    <path d="M8 8 L 92 54" stroke="#CBD5E1" strokeWidth="1.1" fill="none" />
                    <path d="M4 52 L 96 14" stroke="#CBD5E1" strokeWidth="1.1" fill="none" />
                    <path d="M50 2 L 50 60" stroke="#CBD5E1" strokeWidth="1.1" fill="none" strokeDasharray="2 2" />
                  </svg>
                  <span className="absolute left-3 top-2.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Shivneri municipal limits
                  </span>

                  <div className="absolute right-2.5 top-2.5 z-10 bg-white/95 backdrop-blur border border-slate-200 rounded-lg shadow-md p-2 max-w-[220px]">
                    <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-500 mb-1.5 px-0.5">Filter pins by department</p>
                    <div className="flex flex-wrap gap-1">
                      <Chip active={mapDept === 'all'} onClick={() => setMapDept('all')}>
                        All
                      </Chip>
                      {meta.departments.slice(0, 6).map((d) => (
                        <Chip key={d.id} active={mapDept === d.id} onClick={() => setMapDept(d.id)}>
                          {d.code}
                        </Chip>
                      ))}
                    </div>
                  </div>

                  {wardPins.map((w) => (
                    <button
                      key={w.ward_id}
                      onClick={() => setPin(pin === w.ward_id ? null : w.ward_id)}
                      style={{ left: `${w.geo.x}%`, top: `${w.geo.y}%` }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 group"
                      title={`${w.code} · ${w.active} active`}
                    >
                      <span
                        className={cx(
                          'relative grid place-items-center rounded-full text-white font-bold border-2 border-white shadow-lg transition-transform group-hover:scale-110',
                          TONE_DOT[w.tone],
                          pin === w.ward_id && 'ring-4 ring-orange-500/40 scale-110'
                        )}
                        style={{
                          width: `${Math.max(26, Math.min(48, 24 + w.active * 3))}px`,
                          height: `${Math.max(26, Math.min(48, 24 + w.active * 3))}px`,
                          fontSize: '11px',
                        }}
                      >
                        {w.active}
                        {w.emerg > 0 && <span className="absolute inset-0 rounded-full animate-ping bg-red-500/40" />}
                      </span>
                      <span className="absolute left-1/2 -translate-x-1/2 mt-1 text-[9.5px] font-bold text-slate-600 whitespace-nowrap">
                        {w.code}
                      </span>
                    </button>
                  ))}
                </div>

                {selected ? (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <p className="text-[13px] font-bold text-slate-900">
                        {selected.code} · {lang === 'mr' ? selected.name_mr : selected.name_en}
                        <span className="ml-2 font-medium text-slate-500 text-[12px]">
                          {selected.active} active · {selected.breachedLive} breached · {selected.rate}% resolution
                        </span>
                      </p>
                      <Link href="/admin/grid" className="text-[11.5px] font-bold text-orange-600 hover:underline shrink-0">
                        Filter grid
                      </Link>
                    </div>
                    <div className="space-y-1.5">
                      {selectedCases.map((c) => {
                        const st = redressalState(c);
                        return (
                          <Link
                            key={c.id}
                            href={`/admin/case/${c.id}`}
                            className="flex items-center gap-2.5 bg-white rounded-md border border-slate-200 px-2.5 py-1.5 hover:border-slate-400 transition"
                          >
                            <span className="font-mono text-[10.5px] font-bold text-slate-500">{c.token}</span>
                            <span className="text-[12px] text-slate-800 truncate flex-1">{c.title}</span>
                            <StateBadge tone={st.tone} dot={false}>
                              {st.label}
                            </StateBadge>
                          </Link>
                        );
                      })}
                      {selectedCases.length === 0 && <p className="text-[12px] text-slate-500">No live cases in this ward.</p>}
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-[11.5px] text-slate-500">
                    {maskPII ? 'PII masking is active — citizen identities are redacted across the console. ' : ''}
                    Select a ward pin to inspect its live queue.
                  </p>
                )}
              </div>
            </Panel>

            <Panel className="flex flex-col">
              <PanelHead
                title="Department League Table"
                sub="Ranked on resolution speed, SLA compliance and open backlog."
                icon={<Trophy className="w-4 h-4" />}
              />
              <div className="flex-1 overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr className="text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="px-3 py-2 font-bold">#</th>
                      <th className="px-3 py-2 font-bold">Department</th>
                      <th className="px-3 py-2 font-bold text-right">Speed</th>
                      <th className="px-3 py-2 font-bold text-right">SLA</th>
                      <th className="px-3 py-2 font-bold text-right">Backlog</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {league.map((d, i) => (
                      <tr key={d.department_id} className="hover:bg-slate-50 transition">
                        <td className="px-3 py-2">
                          <span
                            className={cx(
                              'w-5 h-5 rounded grid place-items-center text-[10px] font-bold',
                              i === 0 ? 'bg-orange-600 text-white' : i < 3 ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                            )}
                          >
                            {i + 1}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <p className="text-[12.5px] font-semibold text-slate-800 leading-tight flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate max-w-[150px]">{lang === 'mr' ? d.name_mr : d.name_en}</span>
                          </p>
                          <div className="mt-1 w-28">
                            <Meter pct={d.rate} tone={d.rate >= 70 ? 'green' : d.rate >= 45 ? 'amber' : 'red'} height="h-1" />
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right text-[12px] tabular-nums text-slate-700">
                          <span className="inline-flex items-center gap-1">
                            <Clock3 className="w-3 h-3 text-slate-400" />
                            {d.speed ? `${d.speed}h` : '—'}
                          </span>
                        </td>
                        <td
                          className={cx(
                            'px-3 py-2 text-right text-[12px] tabular-nums font-bold',
                            d.rate >= 70 ? 'text-emerald-600' : d.rate >= 45 ? 'text-amber-600' : 'text-red-600'
                          )}
                        >
                          {d.rate}%
                        </td>
                        <td className="px-3 py-2 text-right text-[12px] tabular-nums text-slate-700">{d.backlog}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {league.length === 0 && <GEmpty icon={<Radio className="w-5 h-5" />} title="No department data" />}
              </div>
            </Panel>
          </div>

          <AdminExt05Panel />
        </div>
      )}
      </AccessGate>
    </AdminShell>
  );
}
