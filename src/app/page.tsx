'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  Bot,
  CheckCircle2,
  FilePlus2,
  Gauge,
  Megaphone,
  Search,
  Siren,
  Smile,
  Timer,
} from 'lucide-react';
import CitizenShell from '@/components/CitizenShell';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/lib/i18n-ui';
import { Button, Card, SkeletonRows, Stat, cx } from '@/components/ui';
import { CaseRow } from '@/components/cases';
import { fetchGovDashboard, type GovDashboardPayload } from '@/lib/gov-client';
import { timeAgo } from '@/lib/gov-ui-helpers';

export default function CitizenHomePage() {
  const { t, pick, lang } = useI18n();
  const { user } = useAuth();
  const [data, setData] = useState<GovDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);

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

  const allCases = data?.grievances || [];
  const mine = user?.role === 'CITIZEN' ? allCases.filter((g) => g.citizen_id === user.id || allCases.length <= 12) : allCases;
  const open = mine.filter((g) => !['resolved', 'closed', 'rejected'].includes(g.status)).length;
  const done = mine.filter((g) => ['resolved', 'closed'].includes(g.status)).length;
  const stats = data?.analytics;
  const announcements = data?.announcements || [];

  const quick = [
    { to: '/citizen/chat', Icon: Bot, label: t('navChat'), tone: 'bg-brand text-white' },
    { to: '/citizen/new', Icon: FilePlus2, label: t('navNew'), tone: 'bg-accent text-[#2B1B03]' },
    { to: '/citizen/track', Icon: Search, label: t('navTrack'), tone: 'bg-night text-white' },
    { to: '/citizen/transparency', Icon: BarChart3, label: t('navTransparency'), tone: 'bg-white text-brand border border-line' },
  ];

  return (
    <CitizenShell>
      <div className="space-y-8">
        {/* Hero */}
        <Card className="relative overflow-hidden p-0 border-0">
          <div className="bg-night-grad p-6 sm:p-10 relative">
            <div className="absolute -right-16 -top-16 w-72 h-72 rounded-full chakra-ring opacity-[0.08]" />
            <div className="relative max-w-2xl">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-accent bg-accent/12 border border-accent/25 px-3 py-1 rounded-full">
                <Siren className="w-3.5 h-3.5" /> {t('citizenPortal')}
              </span>
              <h1 className="font-display text-[30px] sm:text-[42px] leading-[1.08] text-white mt-4 animate-rise">
                {user?.name ? `${t('heroTitle')}, ${user.name.split(' ')[0]}` : t('heroTitle')}
              </h1>
              <p className="text-white/65 mt-3 text-[15px] leading-relaxed">{t('heroSub')}</p>
              <div className="flex flex-wrap gap-3 mt-6">
                <Link href="/citizen/chat">
                  <Button variant="accent" size="lg">
                    <Bot className="w-4 h-4" /> {t('navChat')}
                  </Button>
                </Link>
                <Link href="/citizen/new">
                  <Button variant="outline" size="lg" className="bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white">
                    <FilePlus2 className="w-4 h-4" /> {t('navNew')}
                  </Button>
                </Link>
                <Link href="/citizen/track">
                  <Button variant="outline" size="lg" className="bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white">
                    <Search className="w-4 h-4" /> {t('navTrack')}
                  </Button>
                </Link>
              </div>
            </div>
          </div>

          {/* Announcement ticker */}
          {announcements.length > 0 && (
            <div className="bg-accent-50 border-t border-[#F0D6A8] overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#8A5A09] shrink-0">
                  <Megaphone className="w-3.5 h-3.5" /> {t('recentNotices')}
                </span>
                <div className="relative flex-1 overflow-hidden">
                  <div className="flex gap-10 whitespace-nowrap animate-marquee w-max">
                    {[...announcements, ...announcements].map((a, i) => (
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

        {/* Personal & City stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Stat label={t('myOpen')} value={loading ? '—' : open} icon={<Timer className="w-5 h-5" />} tone="bg-accent-50 text-accent-600" />
          <Stat label={t('myResolved')} value={loading ? '—' : done} icon={<CheckCircle2 className="w-5 h-5" />} tone="bg-ok-50 text-ok" />
          <Stat
            label={t('kpiSla')}
            value={stats ? `${stats.slaCompliance}%` : '—'}
            sub={t('cityPulse')}
            icon={<Gauge className="w-5 h-5" />}
          />
          <Stat
            label={t('kpiSatisfaction')}
            value={stats ? `${stats.satisfaction}/5` : '—'}
            sub={t('cityPulse')}
            icon={<Smile className="w-5 h-5" />}
            tone="bg-[#E7EEF8] text-[#1D4E89]"
          />
        </div>

        {/* Quick actions */}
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

        {/* Recent cases + notices */}
        <div className="grid lg:grid-cols-[1.6fr_1fr] gap-6">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-xl">{t('yourCases')}</h2>
              <Link href="/citizen/complaints" className="text-[13px] font-bold text-brand hover:underline">
                {t('viewAll')}
              </Link>
            </div>
            {loading ? (
              <SkeletonRows n={3} />
            ) : mine.length === 0 ? (
              <Card className="p-8 text-center">
                <p className="font-display text-lg">{t('noData')}</p>
                <p className="text-sm text-muted mt-1.5">{t('heroSub')}</p>
                <Link href="/citizen/new" className="inline-block mt-4">
                  <Button>
                    <FilePlus2 className="w-4 h-4" /> {t('navNew')}
                  </Button>
                </Link>
              </Card>
            ) : (
              <div className="space-y-3">
                {mine.slice(0, 4).map((g, i) => (
                  <CaseRow key={g.id} g={g} to={`/citizen/complaints/${g.token}`} index={i} />
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-xl">{t('recentNotices')}</h2>
              <Link href="/citizen/notifications" className="text-[13px] font-bold text-brand hover:underline">
                {t('viewAll')}
              </Link>
            </div>
            <div className="space-y-3">
              {announcements.slice(0, 3).map((a) => (
                <Card key={a.id} className="p-4">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-brand bg-brand-50 px-2 py-0.5 rounded">
                      {a.category}
                    </span>
                    <span className="text-[11px] text-muted">{timeAgo(a.created_at, lang)}</span>
                  </div>
                  <p className="font-semibold text-[14px] leading-snug">{pick(a as unknown as Record<string, unknown>, 'title')}</p>
                  <p className="text-[12.5px] text-muted mt-1.5 line-clamp-2">{a.body_en}</p>
                </Card>
              ))}
            </div>
          </div>
        </div>
      </div>
    </CitizenShell>
  );
}
