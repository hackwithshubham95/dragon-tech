'use client';

import React, { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from '@/lib/motion';
import {
  Activity,
  BrainCircuit,
  ClipboardPen,
  EyeOff,
  GitBranch,
  HardHat,
  Inbox,
  Landmark,
  Layers,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Ruler,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Table2,
  Timer,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useGov } from '@/context/GovContext';
import { useI18n } from '@/lib/i18n';
import { allowedModules, canonicalRole, canRoleAction, isReadOnly, MODULES } from '@/lib/roles';
import { Mark } from './Brand';
import LanguageSwitcher from './LanguageSwitcher';
import AdminAccountForm from './AdminAccountForm';
import NotificationBell from './NotificationBell';
import { Toggle, cx } from './gov-ui';

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  Layers,
  GitBranch,
  Table2,
  ScrollText,
  BrainCircuit,
  Sparkles,
  Zap,
  Activity,
  Landmark,
  ShieldCheck,
  Users,
  Mail,
  ClipboardPen,
  Inbox,
  Timer,
  HardHat,
  Ruler,
};

export default function AdminShell({ children }: { children: ReactNode }) {
  const { user, loading: authLoading, profile, designation, signOut } = useAuth();
  const { maskPII, setMaskPII } = useGov();
  const { t, lang } = useI18n();
  const pathname = usePathname() || '/admin';
  const [open, setOpen] = useState(false);
  const [newAccount, setNewAccount] = useState(false);

  const isAuthorizedOfficial = Boolean(user && user.role !== 'CITIZEN');
  const effectiveDesignation = isAuthorizedOfficial ? designation : '';
  const role = canonicalRole(effectiveDesignation || 'clerk');
  const readOnly = isAuthorizedOfficial && isReadOnly(effectiveDesignation);
  const canProvision = isAuthorizedOfficial && !readOnly && canRoleAction(effectiveDesignation, 'manage_accounts');
  const canTogglePii = isAuthorizedOfficial && canRoleAction(effectiveDesignation, 'unmask_pii');
  const effectiveMaskPII = canTogglePii ? maskPII : true;

  const { governance, operations } = useMemo(() => {
    if (!isAuthorizedOfficial) return { governance: [], operations: [] };
    const allowed = allowedModules(effectiveDesignation);
    const mods = MODULES.filter((m) => allowed.includes(m.id));
    return {
      governance: mods.filter((m) => m.group === 'governance'),
      operations: mods.filter((m) => m.group === 'operations'),
    };
  }, [effectiveDesignation, isAuthorizedOfficial]);

  const current = MODULES.find((m) => m.path === pathname);

  const isActivePath = (modPath: string) => {
    if (modPath === '/admin') return pathname === '/admin' || pathname === '/staff/admin';
    return pathname === modPath || pathname.startsWith(`${modPath}/`);
  };

  const navGroup = (title: string, mods: typeof MODULES) =>
    mods.length > 0 && (
      <div className="mb-5">
        <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">{title}</p>
        <div className="space-y-0.5">
          {mods.map((m) => {
            const Icon = ICONS[m.icon] || LayoutDashboard;
            const active = isActivePath(m.path);
            return (
              <Link
                key={m.id}
                href={m.path}
                onClick={() => setOpen(false)}
                className={cx(
                  'relative flex items-center gap-2.5 px-3 py-2 rounded-lg text-[12.5px] font-semibold transition-all',
                  active ? 'bg-orange-600 text-white' : 'text-slate-300 hover:text-white hover:bg-white/10'
                )}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{lang === 'mr' ? m.label_mr : m.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    );

  const Side = (
    <div className="flex flex-col h-full bg-[#0F172A]">
      <div className="px-4 py-4 border-b border-white/10 flex items-center gap-2.5">
        <Mark size={34} />
        <div className="min-w-0">
          <p className="text-white font-bold text-[14px] tracking-tight leading-tight truncate">JanSahayak AI</p>
          <p className="text-[9.5px] uppercase tracking-[0.12em] text-orange-500 font-bold truncate">Governance Console</p>
        </div>
      </div>

      <div className="px-4 py-3 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg bg-orange-600 text-white grid place-items-center text-[12px] font-bold shrink-0">
            {(profile?.full_name || 'O').slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-white truncate leading-tight">{profile?.full_name || 'Administrator'}</p>
            <p className="text-[10.5px] text-slate-400 truncate">
              {lang === 'mr' ? role.label_mr : role.label}
              {readOnly && <span className="ml-1 text-amber-400">· read-only</span>}
            </p>
          </div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-4">
        {navGroup('Governance', governance)}
        {navGroup('Operations', operations)}
      </nav>

      <div className="px-3 py-3 border-t border-white/10 space-y-2.5">
        {canProvision && (
          <button
            onClick={() => {
              setNewAccount(true);
              setOpen(false);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[12.5px] font-semibold bg-orange-600 text-white hover:bg-orange-700 transition"
          >
            <UserPlus className="w-4 h-4" /> Create account
          </button>
        )}
        {canTogglePii ? (
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              <EyeOff className="w-3.5 h-3.5" /> PII mask
            </span>
            <Toggle checked={maskPII} onChange={setMaskPII} />
          </div>
        ) : isAuthorizedOfficial ? (
          <div className="flex items-center justify-between gap-2 px-1 text-[11px] font-semibold text-amber-300/90">
            <span className="inline-flex items-center gap-1.5">
              <EyeOff className="w-3.5 h-3.5" /> PII protected
            </span>
            <span className="text-[10px] uppercase tracking-wider">Locked</span>
          </div>
        ) : null}
        <LanguageSwitcher dark />
        <Link
          href="/"
          className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold text-slate-300 border border-white/10 hover:bg-white/10 transition"
        >
          Citizen Portal
        </Link>
        <button
          onClick={() => void signOut()}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[12.5px] font-semibold text-slate-300 hover:text-white hover:bg-red-600/90 transition"
        >
          <LogOut className="w-4 h-4" /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="admin-scope min-h-screen bg-slate-50 lg:flex text-slate-900">
      <aside className="hidden lg:block w-[252px] shrink-0 sticky top-0 h-screen">{Side}</aside>

      <AnimatePresence>
        {open && (
          <motion.div className="lg:hidden fixed inset-0 z-50">
            <div className="absolute inset-0 bg-slate-900/55" onClick={() => setOpen(false)} />
            <motion.aside className="absolute left-0 top-0 bottom-0 w-[258px]">
              <button
                onClick={() => setOpen(false)}
                className="absolute right-2.5 top-4 w-8 h-8 grid place-items-center rounded-lg text-slate-300 hover:bg-white/10 z-10"
              >
                <X className="w-4 h-4" />
              </button>
              {Side}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-[#0F172A] border-b border-slate-800">
          <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button onClick={() => setOpen(true)} className="lg:hidden w-9 h-9 grid place-items-center rounded-lg border border-white/15 text-white">
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <p className="text-white font-bold text-[13.5px] tracking-tight truncate">
                  {current ? (lang === 'mr' ? current.label_mr : current.label) : 'Governance Console'}
                </p>
                <p className="hidden sm:block text-[11px] text-slate-400 truncate">
                  {current?.blurb || 'Shivneri Nagarpalika · Maharashtra'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 sm:gap-3">
              {canProvision && (
                <button
                  onClick={() => setNewAccount(true)}
                  className="inline-flex items-center gap-1.5 text-[11.5px] font-bold bg-orange-600 text-white hover:bg-orange-700 px-2.5 py-1.5 rounded-md transition"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Create account</span>
                </button>
              )}
              {effectiveMaskPII && isAuthorizedOfficial && (
                <span className="hidden sm:inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 rounded-md">
                  <EyeOff className="w-3.5 h-3.5" /> PII masked
                </span>
              )}
              <span className="hidden md:inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 rounded-md">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Live
              </span>
              <NotificationBell dark isAdmin />
              <span className="text-[11.5px] text-slate-400 font-medium hidden sm:block">
                {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 py-5 sm:py-6">
          {!authLoading && !isAuthorizedOfficial ? (
            <div className="max-w-lg mx-auto mt-12 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
              <ShieldCheck className="w-10 h-10 text-orange-600 mx-auto mb-3" />
              <h2 className="text-lg font-bold text-slate-900">{t('adminPortal')}</h2>
              <p className="text-sm text-slate-600 mt-1.5">{user?.role === 'CITIZEN' ? t('notOfficial') : t('adminPortalDesc')}</p>
              <Link
                href="/login"
                className="inline-flex items-center justify-center mt-5 px-5 py-2.5 rounded-xl bg-[#0F172A] text-white text-sm font-semibold hover:bg-slate-800 transition"
              >
                {t('login')}
              </Link>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      <AdminAccountForm
        open={newAccount}
        onClose={() => setNewAccount(false)}
        actorName={profile?.full_name || 'Administrator'}
        actorRole={effectiveDesignation}
      />
    </div>
  );
}
