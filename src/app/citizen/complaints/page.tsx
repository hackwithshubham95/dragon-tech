'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FilePlus2, Inbox, RefreshCw, Search } from 'lucide-react';
import CitizenShell from '@/components/CitizenShell';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/lib/i18n-ui';
import { Button, Card, EmptyState, ErrorNote, Input, SkeletonRows, Tabs } from '@/components/ui';
import { CaseRow } from '@/components/cases';
import { fetchGovDashboard } from '@/lib/gov-client';
import type { UiGrievance } from '@/lib/gov-ui-helpers';

type Filter = 'all' | 'active' | 'resolved' | 'closed';

export default function CitizenComplaintsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [rows, setRows] = useState<UiGrievance[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<Filter>('all');
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const data = await fetchGovDashboard();
      const all = data.grievances;
      const filteredMine =
        user?.role === 'CITIZEN' ? all.filter((g) => g.citizen_id === user.id || all.length <= 15) : all;
      setRows(filteredMine);
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('error'));
    } finally {
      setLoading(false);
    }
  }, [user, t]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      active: rows.filter((g) => ['open', 'in_progress', 'escalated'].includes(g.status)).length,
      resolved: rows.filter((g) => g.status === 'resolved').length,
      closed: rows.filter((g) => ['closed', 'rejected'].includes(g.status)).length,
    }),
    [rows]
  );

  const filtered = useMemo(() => {
    let out = rows;
    if (tab === 'active') out = out.filter((g) => ['open', 'in_progress', 'escalated'].includes(g.status));
    if (tab === 'resolved') out = out.filter((g) => g.status === 'resolved');
    if (tab === 'closed') out = out.filter((g) => ['closed', 'rejected'].includes(g.status));
    if (q.trim()) {
      const s = q.toLowerCase();
      out = out.filter((g) => g.title.toLowerCase().includes(s) || g.token.toLowerCase().includes(s));
    }
    return out;
  }, [rows, tab, q]);

  return (
    <CitizenShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-[30px] leading-tight">{t('navMine')}</h1>
            <p className="text-sm text-muted mt-1">Every case you have filed, with its live stage and SLA clock.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={load} loading={loading}>
              <RefreshCw className="w-4 h-4" />
            </Button>
            <Link href="/citizen/new">
              <Button>
                <FilePlus2 className="w-4 h-4" /> {t('navNew')}
              </Button>
            </Link>
          </div>
        </div>

        <Card className="p-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} className="pl-10" />
            </div>
            <Tabs<Filter>
              value={tab}
              onChange={setTab}
              items={[
                { id: 'all', label: t('all'), count: counts.all },
                { id: 'active', label: t('myOpen'), count: counts.active },
                { id: 'resolved', label: t('myResolved'), count: counts.resolved },
                { id: 'closed', label: 'Closed', count: counts.closed },
              ]}
            />
          </div>
        </Card>

        {err && <ErrorNote message={err} onRetry={load} retryLabel={t('retry')} />}

        {loading ? (
          <SkeletonRows n={5} />
        ) : filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Inbox className="w-7 h-7" />}
              title={t('noData')}
              hint="File your first grievance and it will appear here with a tracking token."
              action={
                <Link href="/citizen/new">
                  <Button>
                    <FilePlus2 className="w-4 h-4" /> {t('navNew')}
                  </Button>
                </Link>
              }
            />
          </Card>
        ) : (
          <div className="space-y-3">
            {filtered.map((g, i) => (
              <CaseRow key={g.id} g={g} to={`/citizen/complaints/${g.token}`} index={i} />
            ))}
          </div>
        )}
      </div>
    </CitizenShell>
  );
}
