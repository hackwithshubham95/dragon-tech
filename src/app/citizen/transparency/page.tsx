'use client';

import { useEffect, useMemo, useState } from 'react';
import { Award, BarChart3, Building2, CheckCircle2, Gauge, Landmark, Timer } from 'lucide-react';
import CitizenShell from '@/components/CitizenShell';
import { useI18n } from '@/lib/i18n-ui';
import { Card, Progress, SkeletonRows, Stat, Tabs, cx } from '@/components/ui';
import { CaseRow } from '@/components/cases';
import { fetchGovDashboard, type GovDashboardPayload } from '@/lib/gov-client';

type Tab = 'wards' | 'departments' | 'live';

export default function TransparencyPage() {
  const { t, tCategory } = useI18n();
  const [data, setData] = useState<GovDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('wards');

  useEffect(() => {
    let active = true;
    fetchGovDashboard()
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => undefined)
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const a = data?.analytics;
  const cases = data?.grievances || [];
  const wardsSorted = useMemo(() => [...(a?.byWard || [])].sort((x, y) => y.rate - x.rate), [a]);
  const cats = useMemo(() => {
    const entries = Object.entries(a?.byCategory || {}).sort((x, y) => y[1] - x[1]);
    const max = entries[0]?.[1] || 1;
    return entries.map(([k, v]) => ({ k, v, pct: (v / max) * 100 }));
  }, [a]);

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
                  <div key={w.ward_id} className="animate-rise">
                    <div className="flex items-center justify-between text-sm mb-1.5">
                      <span className="font-semibold">
                        <span
                          className={cx(
                            'inline-grid place-items-center w-6 h-6 rounded-lg text-[11px] font-bold mr-2',
                            i < 2 ? 'bg-accent text-[#2B1B03]' : 'bg-paper text-muted'
                          )}
                        >
                          {i + 1}
                        </span>
                        {w.name_en}
                      </span>
                      <span className="font-bold text-brand tabular-nums">{w.rate}%</span>
                    </div>
                    <Progress pct={w.rate} tone={w.rate >= 70 ? 'bg-ok' : w.rate >= 45 ? 'bg-accent' : 'bg-danger'} />
                    <p className="text-[11px] text-muted mt-1">
                      {w.resolved}/{w.total} resolved · {w.breached} breached
                    </p>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="font-display text-xl mb-4">Top Reported Categories</h2>
              <div className="space-y-3.5">
                {cats.slice(0, 8).map((c) => (
                  <div key={c.k}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-semibold">{tCategory(c.k)}</span>
                      <span className="font-bold tabular-nums">{c.v}</span>
                    </div>
                    <Progress pct={c.pct} />
                  </div>
                ))}
              </div>
            </Card>
          </div>
        ) : tab === 'departments' ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(a?.byDept || []).map((d) => (
              <Card key={d.department_id} className="p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-mono font-bold text-brand bg-brand-50 px-2 py-0.5 rounded">{d.code}</span>
                    <h3 className="font-display text-lg mt-2 leading-tight">{d.name_en}</h3>
                  </div>
                  <Building2 className="w-5 h-5 text-muted" />
                </div>
                <div className="grid grid-cols-3 gap-2 mt-4 pt-4 border-t border-line text-center">
                  <div>
                    <p className="font-display text-xl">{d.total}</p>
                    <p className="text-[11px] text-muted">Total</p>
                  </div>
                  <div>
                    <p className="font-display text-xl text-ok">{d.resolved}</p>
                    <p className="text-[11px] text-muted">Resolved</p>
                  </div>
                  <div>
                    <p className="font-display text-xl text-danger">{d.breached}</p>
                    <p className="text-[11px] text-muted">Breached</p>
                  </div>
                </div>
                <div className="mt-4">
                  <div className="flex justify-between text-[11px] font-semibold mb-1">
                    <span className="text-muted">SLA promise: {d.sla_hours}h</span>
                    <span className="text-brand">{d.rate}%</span>
                  </div>
                  <Progress pct={d.rate} tone={d.rate >= 70 ? 'bg-ok' : 'bg-accent'} />
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {cases.slice(0, 20).map((g, i) => (
              <CaseRow key={g.id} g={g} to={`/citizen/complaints/${g.token}`} index={i} />
            ))}
          </div>
        )}
      </div>
    </CitizenShell>
  );
}
