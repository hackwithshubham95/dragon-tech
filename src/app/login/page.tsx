'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Building2, CheckCircle2, Eye, EyeOff, Shield, Sparkles, UserPlus, UserRound } from 'lucide-react';
import AdminAccountForm from '@/components/AdminAccountForm';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/lib/i18n-ui';
import { Mark } from '@/components/Brand';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { Button, Card, ErrorNote, Field, Input, cx } from '@/components/ui';

type Portal = 'citizen' | 'admin';

const DEMO_CITIZENS = [
  { email: 'citizen@jansahayak.gov.in', password: 'demo123', name: 'Ramesh Patil · Citizen Demo' },
  { email: 'sunita.citizen@jansahayak.gov.in', password: 'demo123', name: 'Sunita Deshmukh · Citizen Demo 2' },
];

const DEMO_OFFICIALS = [
  { email: 'cfc@jansahayak.gov.in', password: 'demo123', role: 'CFC_CLERK', name: 'Vijay Shinde — CFC Clerk' },
  { email: 'grievance@jansahayak.gov.in', password: 'demo123', role: 'GRIEVANCE_DESK_OPERATOR', name: 'Pooja Kulkarni — Grievance Desk' },
  { email: 'supervisor.swm@jansahayak.gov.in', password: 'demo123', role: 'DEPARTMENT_SUPERVISOR', name: 'Er. Anand Gaikwad — Dept Supervisor' },
  { email: 'field.swm@jansahayak.gov.in', password: 'demo123', role: 'FIELD_OFFICER', name: 'Sanjay More — Field Officer / JE' },
  { email: 'senior@jansahayak.gov.in', password: 'demo123', role: 'SENIOR_OFFICER', name: 'Dr. Pravin Salunkhe — Senior Officer' },
  { email: 'admin@jansahayak.gov.in', password: 'demo123', role: 'ADMIN', name: 'Sachin Thorat — Administrator (Full Access)' },
];

export default function LoginPage() {
  const { t } = useI18n();
  const { login } = useAuth();
  const router = useRouter();
  const [portal, setPortal] = useState<Portal>('citizen');
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [signup, setSignup] = useState(false);

  useEffect(() => {
    setErr('');
    setNotice('');
  }, [portal, mode]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setNotice('');
    if (!email.trim() || password.length < 4) {
      setErr('Enter a valid email and password.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'up' && portal === 'citizen') {
        const res = await fetch('/api/gov', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'CREATE_CITIZEN_ACCOUNT',
            full_name: name.trim(),
            email: email.trim(),
            password,
          }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Registration failed');
      }

      const result = await login({ email: email.trim(), password });
      if (!result.success || !result.user) {
        throw new Error(result.error || 'Sign in failed');
      }

      if (portal === 'admin' && result.user.role === 'CITIZEN') {
        setErr(t('notOfficial'));
        return;
      }

      router.push(portal === 'admin' ? result.redirectUrl || '/staff/admin' : '/');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Sign in failed');
    } finally {
      setBusy(false);
    }
  };

  const quickDemoLogin = async (demoEmail: string, demoPwd: string, targetRole?: string) => {
    setEmail(demoEmail);
    setPassword(demoPwd);
    setMode('in');
    setBusy(true);
    setErr('');
    try {
      const result = await login({ email: demoEmail, role: targetRole, password: demoPwd });
      if (result.success) {
        router.push(portal === 'admin' ? result.redirectUrl || '/staff/admin' : '/');
      } else {
        setErr(result.error || 'Login failed');
      }
    } finally {
      setBusy(false);
    }
  };

  const demos = portal === 'citizen' ? DEMO_CITIZENS : DEMO_OFFICIALS;

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Showcase panel */}
      <div className="relative hidden lg:flex flex-col justify-between bg-night-grad p-12 overflow-hidden">
        <div className="absolute -right-24 -top-24 w-96 h-96 rounded-full chakra-ring opacity-[0.07]" />
        <div className="absolute -left-20 bottom-10 w-72 h-72 rounded-full bg-accent/10 blur-3xl" />

        <Link href="/" className="relative flex items-center gap-3">
          <Mark size={46} />
          <div>
            <p className="font-display text-xl text-white">{t('appName')}</p>
            <p className="text-[11px] uppercase tracking-[0.18em] text-white/50 font-semibold">{t('nagarpalika')}</p>
          </div>
        </Link>

        <div className="relative max-w-md">
          <h1 className="font-display text-[44px] leading-[1.05] text-white animate-rise">{t('heroTitle')}</h1>
          <p className="text-white/65 mt-4 leading-relaxed">{t('heroSub')}</p>

          <div className="mt-9 space-y-3">
            {[
              ['Token-based tracking with a 19-state audit trail', 'Clerk → desk → engineer → sanction, all visible'],
              ['AI Intake, RAG Precedents & Agentic Execution', 'Marathi · Hindi · English voice & chat support'],
              ['SLA clocks on every department', 'Automatic escalation when deadlines reach 75%'],
            ].map(([a, b]) => (
              <div key={a} className="flex gap-3">
                <CheckCircle2 className="w-5 h-5 text-accent shrink-0 mt-0.5" />
                <div>
                  <p className="text-white text-sm font-semibold">{a}</p>
                  <p className="text-white/45 text-[13px]">{b}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative flex items-center gap-6 text-white/45 text-[12px] font-semibold">
          <span>24,000+ residents served</span>
          <span>6 Municipal Wards</span>
          <span>20 Policy Departments</span>
        </div>
      </div>

      {/* Form panel */}
      <div className="bg-civic min-h-screen flex flex-col">
        <div className="flex items-center justify-between p-5 lg:p-6">
          <Link href="/" className="lg:hidden flex items-center gap-2.5">
            <Mark size={36} />
            <div>
              <p className="font-display text-base leading-tight">{t('appName')}</p>
              <p className="text-[10px] uppercase tracking-wider text-muted font-bold">{t('nagarpalika')}</p>
            </div>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <Link href="/" className="text-xs font-semibold text-brand hover:underline px-2">
              {t('navHome')}
            </Link>
            <LanguageSwitcher />
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center px-5 pb-10">
          <div className="w-full max-w-[440px]">
            {/* Portal selector */}
            <div className="grid grid-cols-2 gap-3 mb-6">
              {([
                { id: 'citizen', Icon: UserRound, title: t('citizenPortal'), desc: t('citizenPortalDesc') },
                { id: 'admin', Icon: Shield, title: t('adminPortal'), desc: t('adminPortalDesc') },
              ] as const).map(({ id, Icon, title, desc }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setPortal(id);
                    setMode('in');
                  }}
                  className={cx(
                    'text-left p-3.5 rounded-2xl border-2 transition-all duration-200',
                    portal === id
                      ? id === 'admin'
                        ? 'border-night bg-night text-white shadow-lg'
                        : 'border-brand bg-brand text-white shadow-lg'
                      : 'border-line bg-white hover:border-brand-400'
                  )}
                >
                  <Icon className={cx('w-5 h-5 mb-2', portal === id ? 'text-accent' : 'text-brand')} />
                  <p className="text-[13px] font-bold leading-tight">{title}</p>
                  <p className={cx('text-[11px] mt-0.5 leading-snug', portal === id ? 'text-white/60' : 'text-muted')}>{desc}</p>
                </button>
              ))}
            </div>

            <Card className="p-6">
              <h2 className="font-display text-2xl">
                {portal === 'admin' ? t('adminPortal') : mode === 'up' ? t('signUp') : t('citizenPortal')}
              </h2>
              <p className="text-[13px] text-muted mt-1 mb-5">
                {portal === 'admin' ? t('adminPortalDesc') : t('citizenPortalDesc')}
              </p>

              <form onSubmit={submit} className="space-y-4">
                {mode === 'up' && portal === 'citizen' && (
                  <Field label={t('fullName')} required>
                    <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Sunita Pawar" required />
                  </Field>
                )}
                <Field label={t('email')} required>
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={portal === 'admin' ? 'admin@jansahayak.gov.in' : 'citizen@jansahayak.gov.in'}
                    required
                  />
                </Field>
                <Field label={t('password')} required>
                  <div className="relative">
                    <Input
                      type={show ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="pr-11"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShow((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                    >
                      {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </Field>

                {err && <ErrorNote message={err} />}
                {notice && (
                  <div className="rounded-xl border border-[#BCDCC7] bg-ok-50 text-[#1F5E3A] px-4 py-3 text-sm font-medium">{notice}</div>
                )}

                <Button type="submit" loading={busy} size="lg" variant={portal === 'admin' ? 'dark' : 'primary'} className="w-full">
                  {mode === 'up' ? t('signUp') : t('login')}
                </Button>
              </form>

              {portal === 'citizen' && (
                <>
                  <p className="text-center text-[13px] text-muted mt-5">
                    {mode === 'in' ? 'New to JanSahayak?' : 'Already registered?'}{' '}
                    <button
                      type="button"
                      onClick={() => setMode(mode === 'in' ? 'up' : 'in')}
                      className="font-bold text-brand hover:underline"
                    >
                      {mode === 'in' ? t('signUp') : t('login')}
                    </button>
                  </p>
                </>
              )}

              {portal === 'admin' && (
                <>
                  <div className="flex items-center gap-3 my-5">
                    <span className="h-px flex-1 bg-line" />
                    <span className="text-[12px] text-muted font-semibold">{t('or')}</span>
                    <span className="h-px flex-1 bg-line" />
                  </div>
                  <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => setSignup(true)}>
                    <UserPlus className="w-4 h-4" /> Create official account
                  </Button>
                  <p className="text-[12px] text-muted mt-4 flex items-start gap-2 bg-paper rounded-xl p-3 border border-line">
                    <Building2 className="w-4 h-4 shrink-0 mt-0.5 text-brand" />
                    Provisioning an account records the officer’s post in the RBAC register and writes an entry to the audit ledger.
                  </p>
                </>
              )}
            </Card>

            {/* Demo accounts */}
            <Card className="mt-4 p-4">
              <p className="text-[11px] uppercase tracking-wider text-muted font-bold flex items-center gap-1.5 mb-2.5">
                <Sparkles className="w-3.5 h-3.5 text-accent" /> {t('demoAccounts')} (Click for instant sign-in)
              </p>
              <div className="grid gap-1.5 max-h-56 overflow-y-auto pr-1">
                {demos.map((d) => (
                  <button
                    key={d.email}
                    type="button"
                    onClick={() => quickDemoLogin(d.email, d.password, (d as any).role)}
                    className="flex items-center justify-between gap-3 text-left px-3 py-2 rounded-xl border border-line bg-white hover:border-brand-400 hover:bg-brand-50/50 transition group"
                  >
                    <span className="min-w-0">
                      <span className="block text-[12.5px] font-semibold truncate">{d.name}</span>
                      <span className="block text-[11px] text-muted font-mono truncate">{d.email}</span>
                    </span>
                    <span className="text-[11px] font-bold text-brand opacity-70 group-hover:opacity-100 transition shrink-0">
                      {t('useThis')} &rarr;
                    </span>
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted mt-2.5">
                Demo password: <span className="font-mono font-bold">demo123</span>
              </p>
            </Card>

            <div className="admin-scope">
              <AdminAccountForm open={signup} onClose={() => setSignup(false)} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
