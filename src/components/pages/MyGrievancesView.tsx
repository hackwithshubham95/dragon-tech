'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FilePlus2, Inbox, RefreshCw, Search } from 'lucide-react';
import { apiGet, type Grievance } from '@/lib/ui-api';
import { useSmartAutoRefresh } from '@/lib/use-smart-auto-refresh';
import { useRealtimeEvents } from '@/lib/use-realtime';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { useI18n } from '@/lib/i18n';
import { Button, Card, EmptyState, ErrorNote, Input, SkeletonRows, Tabs } from '@/components/ui';
import { CaseRow } from '@/components/cases';
import ComplaintRoadmapChart from '@/components/ComplaintRoadmapChart';
import CitizenShell from '@/components/CitizenShell';

type Filter = 'all' | 'active' | 'resolved' | 'closed';

export default function MyGrievancesView() {
  const { t, lang, pick } = useI18n();
  const { user } = useAuth();
  const meta = useMeta();
  const [rows, setRows] = useState<Grievance[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!user?.id) {
      setRows([]);
      setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
      setErr('');
    }
    try {
      const data = await apiGet<Grievance[]>('grievances', {
        citizen_user_id: user.id,
        limit: 200,
      });
      setRows(data);
    } catch (e) {
      if (!silent) {
        setErr(e instanceof Error ? e.message : t('error'));
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [user?.id, t]);

  useEffect(() => {
    void load(false);
  }, [load]);

  useSmartAutoRefresh(() => load(true));

  const { connected: sseConnected } = useRealtimeEvents(
    () => {
      void load(true);
    },
    { enabled: Boolean(user?.id) }
  );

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

  const selectedGrievance = useMemo(
    () => filtered.find((g) => g.id === selectedId) || filtered[0] || null,
    [filtered, selectedId]
  );

  return (
    <CitizenShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-[30px] leading-tight flex flex-wrap items-center gap-2.5">
              {t('navMine')}
              {user && (
                <span
                  className={`text-[10.5px] font-sans font-bold uppercase px-2 py-0.5 rounded-full border ${
                    sseConnected
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {sseConnected ? 'Live' : 'Syncing'}
                </span>
              )}
            </h1>
            <p className="text-sm text-muted mt-1">Every case you have filed, with its live stage and SLA clock.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => load(false)} loading={loading}>
              <RefreshCw className="w-4 h-4" />
            </Button>
            <Link href="/new">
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

        {err && <ErrorNote message={err} onRetry={() => load(false)} retryLabel={t('retry')} />}

        {!user ? (
          <Card className="p-8 text-center space-y-3">
            <Inbox className="w-8 h-8 text-brand mx-auto" />
            <p className="font-display text-xl">
              {lang === 'mr'
                ? 'तुमच्या तक्रारी पाहण्यासाठी साइन इन करा'
                : lang === 'hi'
                  ? 'अपनी शिकायतें देखने के लिए साइन इन करें'
                  : 'Sign in to view your filed grievances'}
            </p>
            <p className="text-sm text-muted max-w-md mx-auto">
              {lang === 'mr'
                ? 'फक्त तुमच्या खात्यातून नोंदवलेल्या तक्रारी डेटाबेसवरून येथे दिसतील.'
                : lang === 'hi'
                  ? 'यहाँ केवल आपके खाते से दर्ज की गई शिकायतें डेटाबेस से दिखेंगी।'
                  : 'Only complaints saved under your logged-in citizen account are shown here from PostgreSQL.'}
            </p>
            <Link href="/login" className="inline-block">
              <Button>{t('login')}</Button>
            </Link>
          </Card>
        ) : loading ? (
          <SkeletonRows n={5} />
        ) : filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Inbox className="w-7 h-7" />}
              title={t('noData')}
              hint="File your first grievance and it will appear here with a tracking token."
              action={
                <Link href="/new">
                  <Button>
                    <FilePlus2 className="w-4 h-4" /> {t('navNew')}
                  </Button>
                </Link>
              }
            />
          </Card>
        ) : (
          <div className="space-y-5">
            {selectedGrievance && (
              <div className="space-y-2.5">
                {filtered.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted mr-1">
                      {lang === 'mr' ? 'प्रगती तक्ता:' : lang === 'hi' ? 'प्रगति चार्ट:' : 'Preview Chart:'}
                    </span>
                    {filtered.slice(0, 6).map((item) => {
                      const isSel = item.id === selectedGrievance.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedId(item.id)}
                          className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold border transition ${
                            isSel
                              ? 'bg-brand text-white border-brand'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-brand-400'
                          }`}
                        >
                          {item.token}
                        </button>
                      );
                    })}
                  </div>
                )}
                <ComplaintRoadmapChart
                  grievanceId={selectedGrievance.id}
                  token={selectedGrievance.token}
                  status={selectedGrievance.status}
                  rawStatus={selectedGrievance.raw_status}
                  stage={selectedGrievance.stage}
                  assignedTo={selectedGrievance.assigned_to}
                  departmentName={meta.deptName(selectedGrievance.department_id, pick)}
                  createdAt={selectedGrievance.created_at}
                  updatedAt={selectedGrievance.updated_at}
                  dueAt={selectedGrievance.due_at}
                  resolvedAt={selectedGrievance.resolved_at}
                  closedAt={selectedGrievance.closed_at}
                  onLiveSync={(updated) =>
                    setRows((prev) => prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)))
                  }
                />
              </div>
            )}

            <div className="space-y-3">
              {filtered.map((g, i) => (
                <CaseRow key={g.id} g={g} to={`/g/${g.id}`} index={i} />
              ))}
            </div>
          </div>
        )}
      </div>
    </CitizenShell>
  );
}
