'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  BellRing,
  Bot,
  FilePlus2,
  Home,
  LogIn,
  LogOut,
  Megaphone,
  Search,
  Shield,
  UserRound,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n-ui';
import { useAuth } from '@/context/AuthContext';
import { BrandLockup } from './Brand';
import LanguageSwitcher from './LanguageSwitcher';
import { cx } from './ui';

const NAV = [
  { to: '/', key: 'navHome', Icon: Home, exact: true },
  { to: '/citizen/chat', key: 'navChat', Icon: Bot },
  { to: '/citizen/new', key: 'navNew', Icon: FilePlus2 },
  { to: '/citizen/complaints', key: 'navMine', Icon: BellRing },
  { to: '/citizen/track', key: 'navTrack', Icon: Search },
  { to: '/citizen/transparency', key: 'navTransparency', Icon: BarChart3 },
  { to: '/citizen/notifications', key: 'navNotices', Icon: Megaphone },
];

export default function CitizenShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { user, logout, unreadCount } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [menu, setMenu] = useState(false);

  const isStaff = user && user.role !== 'CITIZEN';

  return (
    <div className="min-h-screen bg-civic flex flex-col">
      <header className="sticky top-0 z-40 border-b border-line bg-paper-2/90 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="h-16 flex items-center justify-between gap-4">
            <Link href="/" className="shrink-0">
              <BrandLockup />
            </Link>

            <nav className="hidden lg:flex items-center gap-1">
              {NAV.map(({ to, key, Icon, exact }) => {
                const isActive = exact ? pathname === to : pathname.startsWith(to);
                return (
                  <Link
                    key={to}
                    href={to}
                    className={cx(
                      'relative px-3 py-2 rounded-xl text-[13px] font-semibold inline-flex items-center gap-1.5 transition',
                      isActive ? 'text-brand bg-brand-50' : 'text-muted hover:text-ink hover:bg-black/5'
                    )}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{t(key)}</span>
                    {to === '/citizen/notifications' && unreadCount > 0 && (
                      <span className="ml-0.5 bg-danger text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full">
                        {unreadCount}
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

              {isStaff && (
                <Link
                  href="/staff/admin"
                  className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-night text-white text-[12px] font-semibold hover:bg-night-2 transition"
                >
                  <Shield className="w-3.5 h-3.5 text-accent" />
                  <span>Console</span>
                </Link>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenu((m) => !m)}
                  className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-xl border border-line bg-white hover:border-brand-400 transition"
                >
                  <span className="w-7 h-7 rounded-lg bg-brand text-white grid place-items-center text-[12px] font-bold">
                    {(user?.name || 'C').slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden sm:block text-[13px] font-semibold max-w-[110px] truncate">
                    {user?.name?.split(' ')[0] || 'Citizen'}
                  </span>
                </button>

                {menu && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
                    <div className="absolute right-0 mt-2 w-64 card p-2 z-20 animate-rise">
                      <div className="px-3 py-2 border-b border-line mb-1">
                        <p className="text-[11px] uppercase tracking-wider text-muted font-bold">{t('signedInAs')}</p>
                        <p className="text-sm font-semibold truncate">{user?.name || 'Citizen Demo'}</p>
                        <p className="text-[12px] text-muted truncate">{user?.email || 'citizen@jansahayak.gov.in'}</p>
                      </div>
                      <div className="sm:hidden px-3 py-2">
                        <LanguageSwitcher />
                      </div>
                      <Link
                        href="/citizen/profile"
                        onClick={() => setMenu(false)}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-brand-50 hover:text-brand"
                      >
                        <UserRound className="w-4 h-4" /> {t('navProfile')}
                      </Link>
                      <Link
                        href="/staff/admin"
                        onClick={() => setMenu(false)}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-brand-50 hover:text-brand"
                      >
                        <Shield className="w-4 h-4" /> Governance Console
                      </Link>
                      <Link
                        href="/login"
                        onClick={() => setMenu(false)}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-brand-50 hover:text-brand"
                      >
                        <LogIn className="w-4 h-4" /> Switch Portal / Login
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          setMenu(false);
                          logout();
                          router.push('/login');
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-danger hover:bg-danger-50"
                      >
                        <LogOut className="w-4 h-4" /> {t('logout')}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-9 pb-28 lg:pb-12">
        {children}
      </main>

      <footer className="hidden lg:block border-t border-line bg-paper-2/70">
        <div className="max-w-7xl mx-auto px-6 py-5 flex items-center justify-between text-[12px] text-muted">
          <span>© {new Date().getFullYear()} {t('nagarpalika')} · {t('tagline')}</span>
          <span className="font-semibold">Helpline 1800-120-8040 (24x7)</span>
        </div>
      </footer>

      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-line bg-paper-2/95 backdrop-blur-xl">
        <div className="grid grid-cols-5">
          {NAV.slice(0, 5).map(({ to, key, Icon, exact }) => {
            const isActive = exact ? pathname === to : pathname.startsWith(to);
            return (
              <Link
                key={to}
                href={to}
                className={cx('flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold transition', isActive ? 'text-brand' : 'text-muted')}
              >
                <span className={cx('w-9 h-7 rounded-lg grid place-items-center transition', isActive && 'bg-brand-50')}>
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
