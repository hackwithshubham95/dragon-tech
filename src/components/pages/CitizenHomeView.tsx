'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from '@/lib/motion';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  FilePlus2,
  Gauge,
  Megaphone,
  Search,
  Siren,
  Smile,
  Timer,
} from 'lucide-react';
import {
  apiGet,
  GRIEVANCE_LIVE_CHANNEL,
  GRIEVANCE_LIVE_EVENT,
  type Grievance,
  type WorkUpdateRecord,
} from '@/lib/ui-api';
import { useSmartAutoRefresh } from '@/lib/use-smart-auto-refresh';
import WorkUpdatesCard from '@/components/WorkUpdatesCard';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { useI18n } from '@/lib/i18n';
import { Button, Card, SkeletonRows, Stat, cx } from '@/components/ui';
import { CaseRow } from '@/components/cases';
import { timeAgo } from '@/lib/ui-helpers';
import CitizenShell from '@/components/CitizenShell';

interface Analytics {
  total: number;
  resolved: number;
  closed: number;
  slaCompliance: number;
  satisfaction: number;
  avgResolutionHours: number;
}

export default function CitizenHomeView() {
  const { t, pick, lang } = useI18n();
  const { user, profile } = useAuth();
  const meta = useMeta();
  const [mine, setMine] = useState<Grievance[]>([]);
  const [workUpdates, setWorkUpdates] = useState<WorkUpdateRecord[]>([]);
  const [stats, setStats] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const reqs: Promise<any>[] = [
        user?.id
          ? apiGet<Grievance[]>('grievances', { citizen_user_id: user.id, limit: 60 })
          : apiGet<Grievance[]>('grievances', { limit: 10 }),
        apiGet<Analytics>('analytics'),
        user?.id
          ? fetch('/api/complaints/my-updates', { cache: 'no-store' })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
      ];
      const [g, a, upd] = await Promise.all(reqs);
      if (Array.isArray(g)) setMine(g);
      if (a) setStats(a);
      if (user?.id) {
        if (Array.isArray(upd?.updates)) setWorkUpdates(upd.updates);
      } else {
        setWorkUpdates([]);
      }
    } catch {
      // ignore transient network errors on background refresh
    } finally {
      if (!silent) setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  useSmartAutoRefresh(() => loadData(true), {
    enabled: Boolean(user?.id),
  });

  useEffect(() => {
    if (!user?.id || typeof window === 'undefined') return;
    const onLive = () => {
      void loadData(true);
    };
    window.addEventListener(GRIEVANCE_LIVE_EVENT, onLive);
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(GRIEVANCE_LIVE_CHANNEL);
        bc.onmessage = onLive;
      } catch {
        bc = null;
      }
    }
    return () => {
      window.removeEventListener(GRIEVANCE_LIVE_EVENT, onLive);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, [user?.id, loadData]);

  const open = mine.filter((g) => !['resolved', 'closed', 'rejected'].includes(g.status)).length;
  const done = mine.filter((g) => ['resolved', 'closed'].includes(g.status)).length;

  const schemeNotes = (() => {
    const schemeRegex = /scheme|yojana|welfare|subsidy|policy|circular|benefit/i;
    const prioritized = meta.announcements.filter((a) => {
      const text = `${a.category} ${a.title_en} ${a.title_mr} ${a.title_hi}`;
      return schemeRegex.test(text);
    });
    return (prioritized.length > 0 ? prioritized : meta.announcements).slice(0, 3);
  })();

  const quick = [
    { to: '/new', Icon: FilePlus2, label: t('navNew'), tone: 'bg-brand text-white' },
    { to: '/my', Icon: Timer, label: t('navMine'), tone: 'bg-accent text-[#2B1B03]' },
    { to: '/track', Icon: Search, label: t('navTrack'), tone: 'bg-night text-white' },
    { to: '/transparency', Icon: BarChart3, label: t('navTransparency'), tone: 'bg-white text-brand border border-line' },
  ];

  return (
    <CitizenShell>
      <div className="space-y-8">
        <Card className="relative overflow-hidden p-0 border-0">
          <div className="bg-night-grad p-6 sm:p-10 relative">
            <div className="absolute -right-16 -top-16 w-72 h-72 rounded-full chakra-ring opacity-[0.08]" />
            <div className="relative max-w-2xl">
              <motion.span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-accent bg-accent/12 border border-accent/25 px-3 py-1 rounded-full">
                <Siren className="w-3.5 h-3.5" /> {t('citizenPortal')}
              </motion.span>
              <motion.h1 className="font-display text-[30px] sm:text-[42px] leading-[1.08] text-white mt-4">
                {profile?.full_name ? `${t('heroTitle')}, ${profile.full_name.split(' ')[0]}` : t('heroTitle')}
              </motion.h1>
              <motion.p className="text-white/65 mt-3 text-[15px] leading-relaxed">{t('heroSub')}</motion.p>
              <motion.div className="flex flex-wrap gap-3 mt-6">
                <Link href="/new">
                  <Button variant="accent" size="lg">
                    <FilePlus2 className="w-4 h-4" /> {t('navNew')}
                  </Button>
                </Link>
                <Link href="/track">
                  <Button variant="outline" size="lg" className="bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white">
                    <Search className="w-4 h-4" /> {t('navTrack')}
                  </Button>
                </Link>
              </motion.div>
            </div>
          </div>

          {meta.announcements.length > 0 && (
            <div className="bg-accent-50 border-t border-[#F0D6A8] overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#8A5A09] shrink-0">
                  <Megaphone className="w-3.5 h-3.5" /> {t('recentNotices')}
                </span>
                <div className="relative flex-1 overflow-hidden">
                  <div className="flex gap-10 whitespace-nowrap animate-marquee w-max">
                    {[...meta.announcements, ...meta.announcements].map((a, i) => (
                      <span key={`${a.id}-${i}`} className="text-[13px] text-[#6E4A0B] font-medium">
                        • {pick(a as unknown as Record<string, unknown>, 'title')}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </Card>

        <Card className="p-5 sm:p-6 border border-[#C6E0D9] bg-gradient-to-br from-brand-50/70 via-white to-accent-50/40 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-brand text-white grid place-items-center shrink-0">
                <ClipboardList className="w-5 h-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-xl leading-tight text-slate-900">
                    {t('schemeUpdatesTitle')}
                  </h2>
                  {user?.id && workUpdates.length > 0 && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-green-600 text-white">
                      {workUpdates.length} Complaint Update{workUpdates.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <p className="text-[13px] text-muted mt-0.5">{t('schemeUpdatesSub')}</p>
              </div>
            </div>
            <Link
              href="/notices"
              className="inline-flex items-center gap-1 text-[13px] font-bold text-brand hover:underline shrink-0"
            >
              {t('viewAll')} <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {user?.id && workUpdates.length > 0 ? (
            <WorkUpdatesCard
              updates={workUpdates}
              title="Complaint Work Update Reports"
              subtitle="Complaint ID, original submitted date, updated date, changed department, and officer clearance report."
              showComplaintLink
              embedded
            />
          ) : (
            <div className="rounded-xl border border-dashed border-green-300 bg-green-50/50 px-4 py-3.5 text-[12.5px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="font-bold text-green-900">
                  Complaint Work Update Reports (Date · Department · Officer Clearance)
                </p>
                <p className="text-slate-600">
                  {user?.id
                    ? 'No work updates posted for complaints filed by this account yet. When an officer clicks Update Work, the Complaint ID, updated date, department change, and officer review report will appear right here.'
                    : 'Sign in with your citizen account to view work date updates, department changes, and officer clearance reports for your complaints.'}
                </p>
              </div>
              {!user?.id && (
                <Link href="/login" className="text-[12px] font-bold text-green-700 hover:underline shrink-0">
                  Sign in →
                </Link>
              )}
            </div>
          )}

          {schemeNotes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#C6E0D9] bg-white/80 px-4 py-4 text-[13px] text-muted">
              {t('schemeUpdatesEmpty')}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {schemeNotes.map((a) => (
                <Link
                  key={a.id}
                  href="/notices"
                  className="group rounded-xl border border-[#DCE8E4] bg-white p-4 transition-all duration-150 hover:border-brand/40 hover:shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-brand bg-brand-50 border border-[#C6E0D9] px-2 py-0.5 rounded">
                      {a.category}
                    </span>
                    <span className="text-[11px] text-muted">{timeAgo(a.created_at, lang)}</span>
                  </div>
                  <p className="font-semibold text-[13.5px] leading-snug text-slate-900 group-hover:text-brand">
                    {pick(a as unknown as Record<string, unknown>, 'title')}
                  </p>
                  <p className="text-[12.5px] text-muted mt-1 line-clamp-2 leading-relaxed">
                    {pick(a as unknown as Record<string, unknown>, 'body')}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Stat label={t('myOpen')} value={loading ? '—' : open} icon={<Timer className="w-5 h-5" />} tone="bg-accent-50 text-accent-600" />
          <Stat label={t('myResolved')} value={loading ? '—' : done} icon={<CheckCircle2 className="w-5 h-5" />} tone="bg-ok-50 text-ok" />
          <Stat label={t('kpiSla')} value={stats ? `${stats.slaCompliance}%` : '—'} sub={t('cityPulse')} icon={<Gauge className="w-5 h-5" />} />
          <Stat
            label={t('kpiSatisfaction')}
            value={stats ? `${stats.satisfaction}/5` : '—'}
            sub={t('cityPulse')}
            icon={<Smile className="w-5 h-5" />}
            tone="bg-[#E7EEF8] text-[#1D4E89]"
          />
        </div>

        <div>
          <h2 className="font-display text-xl mb-3">{t('quickActions')}</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {quick.map(({ to, Icon, label, tone }) => (
              <Link key={to} href={to}>
                <div
                  className={cx(
                    'rounded-2xl p-4 h-full flex flex-col justify-between gap-6 transition-all duration-200 hover:-translate-y-1 hover:shadow-xl',
                    tone
                  )}
                >
                  <Icon className="w-6 h-6" />
                  <span className="text-[14px] font-bold leading-tight flex items-center justify-between gap-2">
                    {label} <ArrowRight className="w-4 h-4 opacity-60" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>

        <div className="grid lg:grid-cols-[1.6fr_1fr] gap-6">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-xl">{t('yourCases')}</h2>
              <Link href="/my" className="text-[13px] font-bold text-brand hover:underline">
                {t('viewAll')}
              </Link>
            </div>
            {loading ? (
              <SkeletonRows n={3} />
            ) : mine.length === 0 ? (
              <Card className="p-8 text-center">
                <p className="font-display text-lg">{t('noData')}</p>
                <p className="text-sm text-muted mt-1.5">{t('heroSub')}</p>
                <Link href="/new" className="inline-block mt-4">
                  <Button>
                    <FilePlus2 className="w-4 h-4" /> {t('navNew')}
                  </Button>
                </Link>
              </Card>
            ) : (
              <div className="space-y-3">
                {mine.slice(0, 4).map((g, i) => (
                  <CaseRow key={g.id} g={g} to={`/g/${g.id}`} index={i} />
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-xl">{t('recentNotices')}</h2>
              <Link href="/notices" className="text-[13px] font-bold text-brand hover:underline">
                {t('viewAll')}
              </Link>
            </div>
            <div className="space-y-3">
              {meta.announcements.slice(0, 4).map((a) => (
                <Card key={a.id} className="p-4">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-brand bg-brand-50 px-2 py-0.5 rounded">{a.category}</span>
                    <span className="text-[11px] text-muted">{timeAgo(a.created_at, lang)}</span>
                  </div>
                  <p className="font-semibold text-[14px] leading-snug">{pick(a as unknown as Record<string, unknown>, 'title')}</p>
                  <p className="text-[13px] text-muted mt-1 line-clamp-2">{pick(a as unknown as Record<string, unknown>, 'body')}</p>
                </Card>
              ))}
            </div>
          </div>
        </div>
      </div>
    </CitizenShell>
  );
}
