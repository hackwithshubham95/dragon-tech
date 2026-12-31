'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, BarChart3, Building2, CheckCircle2, Gauge, Landmark, Smile, Timer } from 'lucide-react';
import { apiGet, type Grievance } from '@/lib/ui-api';
import { useSmartAutoRefresh } from '@/lib/use-smart-auto-refresh';
import { useI18n } from '@/lib/i18n';
import { Card, Progress, SkeletonRows, Stat, Tabs, cx } from '@/components/ui';
import { CaseRow } from '@/components/cases';
import CitizenShell from '@/components/CitizenShell';

interface WardRow {
  ward_id: string;
  code: string;
  name_en: string;
  name_mr: string;
  name_hi: string;
  total: number;
  resolved: number;
  breached: number;
  rate: number;
}
interface DeptRow extends Omit<WardRow, 'ward_id'> {
  department_id: string;
  sla_hours: number;
  open: number;
}
interface Analytics {
  total: number;
  resolved: number;
  closed: number;
  slaCompliance: number;
  satisfaction: number;
  avgResolutionHours: number;
  byWard: WardRow[];
  byDept: DeptRow[];
  byCategory: Record<string, number>;
}

type Tab = 'wards' | 'departments' | 'live';

export default function TransparencyView() {
  const { t, lang, tCategory } = useI18n();
  const [a, setA] = useState<Analytics | null>(null);
  const [cases, setCases] = useState<Grievance[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('wards');

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }
    try {
      const [an, g] = await Promise.all([
        apiGet<Analytics>('analytics'),
        apiGet<Grievance[]>('grievances', { is_public: 'true', limit: 40 }),
      ]);
      setA(an);
      setCases(g);
    } catch {
      // Keep existing snapshot visible on transient error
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

  const wardsSorted = useMemo(() => [...(a?.byWard || [])].sort((x, y) => y.rate - x.rate), [a]);
  const cats = useMemo(() => {
    const entries = Object.entries(a?.byCategory || {}).sort((x, y) => y[1] - x[1]);
    const max = entries[0]?.[1] || 1;
    return entries.map(([k, v]) => ({ k, v, pct: (v / max) * 100 }));
  }, [a]);

  const name = (r: { name_en: string; name_mr: string; name_hi: string }) =>
    lang === 'mr' ? r.name_mr : lang === 'hi' ? r.name_hi : r.name_en;

  return (
    <CitizenShell>
      <div className="space-y-6">
        <div className="rounded-2xl bg-night-grad p-6 sm:p-9 relative overflow-hidden">
          <div className="absolute -right-10 -bottom-16 w-64 h-64 rounded-full chakra-ring opacity-[0.07]" />
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-accent bg-accent/12 border border-accent/25 px-3 py-1 rounded-full">
            <Landmark className="w-3.5 h-3.5" /> Open data
          </span>
          <h1 className="font-display text-[28px] sm:text-[38px] text-white leading-tight mt-3">{t('transparencyTitle')}</h1>
          <p className="text-white/60 mt-2 max-w-2xl text-[15px]">{t('transparencySub')}</p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Stat label={t('kpiTotal')} value={a?.total ?? '—'} icon={<BarChart3 className="w-5 h-5" />} />
          <Stat
            label={t('resolvedRate')}
            value={a ? `${Math.round((((a.resolved || 0) + (a.closed || 0)) / Math.max(a.total, 1)) * 100)}%` : '—'}
            icon={<CheckCircle2 className="w-5 h-5" />}
            tone="bg-ok-50 text-ok"
          />
          <Stat label={t('kpiSla')} value={a ? `${a.slaCompliance}%` : '—'} icon={<Gauge className="w-5 h-5" />} tone="bg-accent-50 text-accent-600" />
          <Stat
            label={t('kpiAvg')}
            value={a ? `${Math.round(a.avgResolutionHours / 24)}d` : '—'}
            sub={a ? `${a.avgResolutionHours}h` : ''}
            icon={<Timer className="w-5 h-5" />}
            tone="bg-[#E7EEF8] text-[#1D4E89]"
          />
        </div>

        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          items={[
            { id: 'wards', label: t('wardLeaderboard') },
            { id: 'departments', label: t('deptPerformance') },
            { id: 'live', label: t('navTransparency'), count: cases.length },
          ]}
        />

        {loading ? (
          <SkeletonRows n={5} />
        ) : tab === 'wards' ? (
          <div className="grid md:grid-cols-2 gap-4">
            <Card className="p-5">
              <h2 className="font-display text-xl mb-4 flex items-center gap-2">
                <Award className="w-5 h-5 text-accent" /> {t('wardLeaderboard')}
              </h2>
              <div className="space-y-4">
                {wardsSorted.map((w, i) => (
                  <div key={w.ward_id}>
                    <div className="flex items-center justify-between text-[13px] mb-1.5">
                      <span className="font-semibold flex items-center gap-2">
                        <span
                          className={cx(
                            'w-5 h-5 rounded-md grid place-items-center text-[10px] font-bold',
                            i === 0 ? 'bg-accent text-[#2B1B03]' : i < 3 ? 'bg-brand text-white' : 'bg-paper text-muted'
                          )}
                        >
                          {i + 1}
                        </span>
                        {w.code} · {name(w)}
                      </span>
                      <span className="text-muted tabular-nums">
                        {w.resolved}/{w.total} · <span className="font-bold text-ink">{w.rate}%</span>
                      </span>
                    </div>
                    <Progress pct={w.rate} tone={w.rate >= 70 ? 'bg-ok' : w.rate >= 45 ? 'bg-accent' : 'bg-danger'} />
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="font-display text-xl mb-4">{t('byCategory')}</h2>
              <div className="space-y-3.5">
                {cats.map((c) => (
                  <div key={c.k}>
                    <div className="flex items-center justify-between text-[13px] mb-1.5">
                      <span className="font-semibold">{tCategory(c.k)}</span>
                      <span className="text-muted tabular-nums font-bold">{c.v}</span>
                    </div>
                    <Progress pct={c.pct} tone="bg-brand-400" />
                  </div>
                ))}
              </div>
            </Card>
          </div>
        ) : tab === 'departments' ? (
          <Card className="p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-paper border-b border-line">
                  <tr className="text-[11px] uppercase tracking-wider text-muted">
                    <th className="px-4 py-3 font-bold">{t('department')}</th>
                    <th className="px-4 py-3 font-bold">SLA</th>
                    <th className="px-4 py-3 font-bold text-right">{t('kpiTotal')}</th>
                    <th className="px-4 py-3 font-bold text-right">{t('myResolved')}</th>
                    <th className="px-4 py-3 font-bold text-right">{t('kpiBreached')}</th>
                    <th className="px-4 py-3 font-bold w-48">{t('resolvedRate')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE9DD]">
                  {(a?.byDept || []).map((d) => (
                    <tr key={d.department_id} className="hover:bg-brand-50/40 transition">
                      <td className="px-4 py-3 font-semibold flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-brand shrink-0" /> {name(d)}
                      </td>
                      <td className="px-4 py-3 text-muted">{d.sla_hours}h</td>
                      <td className="px-4 py-3 text-right tabular-nums">{d.total}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-ok font-semibold">{d.resolved}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-danger font-semibold">{d.breached}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Progress pct={d.rate} tone={d.rate >= 70 ? 'bg-ok' : d.rate >= 45 ? 'bg-accent' : 'bg-danger'} />
                          <span className="text-[12px] font-bold tabular-nums w-9 text-right">{d.rate}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : (
          <div className="space-y-3">
            {cases.map((g, i) => (
              <CaseRow key={g.id} g={g} to={`/g/${g.id}`} index={i} />
            ))}
          </div>
        )}

        <Card className="p-5 flex items-center gap-4">
          <Smile className="w-8 h-8 text-accent shrink-0" />
          <p className="text-[13.5px] text-muted">
            Citizen satisfaction across all closed cases is{' '}
            <span className="font-bold text-ink">{a ? `${a.satisfaction} / 5` : '—'}</span>. Ratings are collected only after the
            complainant confirms the work, and a 1-star rating automatically reopens the case for the supervisor.
          </p>
        </Card>
      </div>
    </CitizenShell>
  );
}
