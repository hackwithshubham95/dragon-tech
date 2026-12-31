'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from '@/lib/motion';
import { BarChart3, BellRing, Bot, FilePlus2, Home, LogOut, Megaphone, Search, Shield, UserRound } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { BrandLockup } from './Brand';
import LanguageSwitcher from './LanguageSwitcher';
import NotificationBell from './NotificationBell';
import { DRAFTS_CHANGED_EVENT, getDraftStorageKey, loadComplaintDrafts } from '@/lib/complaint-drafts';
import { cx } from './ui';

const NAV = [
  { to: '/', key: 'navHome', Icon: Home, end: true },
  { to: '/new', key: 'navNew', Icon: FilePlus2 },
  { to: '/citizen/chat', key: 'navChat', Icon: Bot },
  { to: '/my', key: 'navMine', Icon: BellRing },
  { to: '/track', key: 'navTrack', Icon: Search },
  { to: '/transparency', key: 'navTransparency', Icon: BarChart3 },
  { to: '/notices', key: 'navNotices', Icon: Megaphone },
];

export default function CitizenShell({ children }: { children: ReactNode }) {
  const { t, pick } = useI18n();
  const { user, profile, signOut } = useAuth();
  const meta = useMeta();
  const pathname = usePathname() || '/';
  const [menu, setMenu] = useState(false);
  const [draftCount, setDraftCount] = useState(0);

  useEffect(() => {
    const key = getDraftStorageKey(user?.id, user?.email);
    const refresh = () => setDraftCount(loadComplaintDrafts(key).length);
    refresh();
    window.addEventListener(DRAFTS_CHANGED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(DRAFTS_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [user?.id, user?.email, pathname]);

  const isRouteActive = (to: string, end?: boolean) => {
    if (end) return pathname === to;
    if (to === '/new' && (pathname === '/citizen/new' || pathname === '/file')) return true;
    if (to === '/my' && pathname.startsWith('/citizen/complaints')) return true;
    if (to === '/notices' && pathname === '/citizen/notifications') return true;
    return pathname === to || pathname.startsWith(`${to}/`);
  };

  return (
    <div className="min-h-screen bg-civic flex flex-col">
      <header className="sticky top-0 z-40 border-b border-line bg-paper-2/85 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="h-16 flex items-center justify-between gap-4">
            <Link href="/" className="shrink-0">
              <BrandLockup />
            </Link>

            <nav className="hidden lg:flex items-center gap-1">
              {NAV.map(({ to, key, Icon, end }) => {
                const active = isRouteActive(to, end);
                return (
                  <Link
                    key={to}
                    href={to}
                    className={cx(
                      'relative px-3 py-2 rounded-xl text-[13px] font-semibold inline-flex items-center gap-1.5 transition',
                      active ? 'text-brand bg-brand-50' : 'text-muted hover:text-ink hover:bg-black/5'
                    )}
                  >
                    <Icon className="w-4 h-4" />
                    {t(key)}
                    {to === '/new' && draftCount > 0 && (
                      <span
                        title={`${draftCount} saved draft(s)`}
                        className="ml-0.5 px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold leading-none"
                      >
                        {draftCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>

            <div className="flex items-center gap-2">
              <div className="hidden sm:block">
                <LanguageSwitcher />
              </div>
              <NotificationBell />
              <div className="relative">
                <button
                  onClick={() => setMenu((m) => !m)}
                  className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-xl border border-line bg-white hover:border-brand-400 transition"
                >
                  <span className="w-7 h-7 rounded-lg bg-brand text-white grid place-items-center text-[12px] font-bold">
                    {(profile?.full_name || 'C').slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden sm:block text-[13px] font-semibold max-w-[110px] truncate">{profile?.full_name || 'Citizen'}</span>
                </button>
                <AnimatePresence>
                  {menu && (
                    <>
                      <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
                      <motion.div className="absolute right-0 mt-2 w-60 card p-2 z-20">
                        <div className="px-3 py-2">
                          <p className="text-[11px] uppercase tracking-wider text-muted font-bold">{t('signedInAs')}</p>
                          <p className="text-sm font-semibold truncate">{profile?.email || t('login')}</p>
                          {user && (
                            <p className="text-[12px] text-muted">
                              {t('ward')}: {meta.wardName(profile?.ward_id ?? null, pick)}
                            </p>
                          )}
                        </div>
                        <div className="sm:hidden px-3 py-2">
                          <LanguageSwitcher />
                        </div>
                        {user ? (
                          <>
                            <Link
                              href="/profile"
                              onClick={() => setMenu(false)}
                              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-brand-50 hover:text-brand"
                            >
                              <UserRound className="w-4 h-4" /> {t('navProfile')}
                            </Link>
                            <Link
                              href="/login"
                              onClick={() => setMenu(false)}
                              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-brand-50 hover:text-brand"
                            >
                              <Shield className="w-4 h-4" /> {t('adminPortal')}
                            </Link>
                            <button
                              onClick={() => {
                                setMenu(false);
                                void signOut();
                              }}
                              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-danger hover:bg-danger-50"
                            >
                              <LogOut className="w-4 h-4" /> {t('logout')}
                            </button>
                          </>
                        ) : (
                          <Link
                            href="/login"
                            onClick={() => setMenu(false)}
                            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-brand hover:bg-brand-50"
                          >
                            <Shield className="w-4 h-4" /> {t('login')}
                          </Link>
                        )}
                      </motion.div>
                    </>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-9 pb-28 lg:pb-12">{children}</main>

      <footer className="hidden lg:block border-t border-line bg-paper-2/70">
        <div className="max-w-7xl mx-auto px-6 py-5 flex items-center justify-between text-[12px] text-muted">
          <span>
            © {new Date().getFullYear()} {t('nagarpalika')} · {t('tagline')}
          </span>
          <span className="font-semibold">Helpline 1800-233-0404</span>
        </div>
      </footer>

      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-line bg-paper-2/95 backdrop-blur-xl">
        <div className="grid grid-cols-5">
          {NAV.slice(0, 5).map(({ to, key, Icon, end }) => {
            const active = isRouteActive(to, end);
            return (
              <Link
                key={to}
                href={to}
                className={cx('flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold transition', active ? 'text-brand' : 'text-muted')}
              >
                <span className={cx('w-9 h-7 rounded-lg grid place-items-center transition', active && 'bg-brand-50')}>
                  <Icon className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate max-w-[70px]">{t(key)}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
