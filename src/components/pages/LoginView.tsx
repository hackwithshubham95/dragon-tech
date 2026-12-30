'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from '@/lib/motion';
import { Building2, CheckCircle2, Eye, EyeOff, KeyRound, MailCheck, Shield, Sparkles, UserRound } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/lib/i18n';
import { Mark } from '@/components/Brand';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { Button, Card, ErrorNote, Field, Input, cx } from '@/components/ui';

type Portal = 'citizen' | 'admin';

const DEMO_CITIZENS = [
  { email: 'citizen@jansahayak.gov.in', password: 'demo123', name: 'Ramesh Patil · Ward 1' },
  { email: 'sunita.citizen@jansahayak.gov.in', password: 'demo123', name: 'Sunita Deshmukh · Ward 2' },
];

const DEMO_OFFICIALS = [
  { email: 'cfc@jansahayak.gov.in', password: 'demo123', name: 'Vijay Shinde — CFC Clerk' },
  { email: 'grievance@jansahayak.gov.in', password: 'demo123', name: 'Pooja Kulkarni — Grievance Desk' },
  { email: 'supervisor.swm@jansahayak.gov.in', password: 'demo123', name: 'Er. Anand Gaikwad — Supervisor' },
  { email: 'field.swm@jansahayak.gov.in', password: 'demo123', name: 'Sanjay More — Field Officer / JE' },
  { email: 'senior@jansahayak.gov.in', password: 'demo123', name: 'Dr. Pravin Salunkhe — Senior Officer' },
  { email: 'admin@jansahayak.gov.in', password: 'demo123', name: 'Sachin Thorat — Administrator' },
];

export default function LoginView() {
  const { t, lang } = useI18n();
  const { login, demoMode, refreshProfile } = useAuth();
  const router = useRouter();
  const [portal, setPortal] = useState<Portal>('citizen');
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [authMethod, setAuthMethod] = useState<'password' | 'otp'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [show, setShow] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [devPreviewOtp, setDevPreviewOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setErr('');
    setNotice('');
    setOtpSent(false);
    setOtpCode('');
    setDevPreviewOtp('');
  }, [portal, mode, authMethod]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [otpCooldown]);

  const sendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErr('');
    setNotice('');
    setDevPreviewOtp('');
    if (!email.trim() || !email.includes('@')) {
      setErr('Enter a valid email address to receive an OTP.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          portal,
          language: lang,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (typeof data.retryAfterSeconds === 'number') {
          setOtpCooldown(data.retryAfterSeconds);
        }
        setErr(data.error || 'Failed to send OTP.');
        return;
      }
      setOtpSent(true);
      setOtpCode('');
      setOtpCooldown(typeof data.cooldownSeconds === 'number' ? data.cooldownSeconds : 60);
      setNotice(data.message || `A 6-digit OTP has been sent to ${email.trim()}.`);
      if (data.simulatedPreviewCode) {
        setDevPreviewOtp(String(data.simulatedPreviewCode));
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Network error sending OTP.');
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const cleaned = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      setErr('Enter the 6-digit OTP code from your email.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          otp: cleaned,
          portal,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.user) {
        setErr(data.error || 'OTP verification failed.');
        return;
      }
      await refreshProfile();
      if (data.user.role !== 'CITIZEN') {
        router.push('/admin');
      } else {
        router.push('/');
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Network error verifying OTP.');
    } finally {
      setBusy(false);
    }
  };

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
      const res = await login({
        email: email.trim(),
        password,
        signup: mode === 'up' && portal === 'citizen',
        full_name: name.trim(),
        language: mode === 'up' && portal === 'citizen' ? lang : undefined,
      });
      if (!res.success || !res.user) {
        setErr(res.error || 'Sign in failed');
        return;
      }
      if (portal === 'admin' && res.user.role === 'CITIZEN') {
        setErr(t('notOfficial'));
        return;
      }
      if (res.user.role !== 'CITIZEN') {
        router.push('/admin');
      } else {
        router.push('/');
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Sign in failed');
    } finally {
      setBusy(false);
    }
  };

  const demos = portal === 'citizen' ? DEMO_CITIZENS : DEMO_OFFICIALS;

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden lg:flex flex-col justify-between bg-night-grad p-12 overflow-hidden">
        <div className="absolute -right-24 -top-24 w-96 h-96 rounded-full chakra-ring opacity-[0.07]" />
        <div className="absolute -left-20 bottom-10 w-72 h-72 rounded-full bg-accent/10 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <Mark size={46} />
          <div>
            <p className="font-display text-xl text-white">{t('appName')}</p>
            <p className="text-[11px] uppercase tracking-[0.18em] text-white/50 font-semibold">{t('nagarpalika')}</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <motion.h1 className="font-display text-[44px] leading-[1.05] text-white">{t('heroTitle')}</motion.h1>
          <motion.p className="text-white/65 mt-4 leading-relaxed">{t('heroSub')}</motion.p>

          <div className="mt-9 space-y-3">
            {[
              ['Token-based tracking with a 9-stage audit trail', 'Clerk → desk → engineer → sanction, all visible'],
              ['SLA clocks on every department', 'Automatic escalation when deadlines slip'],
              ['Trilingual by design', 'English · मराठी · हिंदी across both portals'],
            ].map(([a, b]) => (
              <motion.div key={a} className="flex gap-3">
                <CheckCircle2 className="w-5 h-5 text-accent shrink-0 mt-0.5" />
                <div>
                  <p className="text-white text-sm font-semibold">{a}</p>
                  <p className="text-white/45 text-[13px]">{b}</p>
                </div>
              </motion.div>
            ))}
          </div>
        </div>

        <div className="relative flex items-center gap-6 text-white/45 text-[12px] font-semibold">
          <span>24,000+ residents served</span>
          <span>6 wards</span>
          <span>5 departments</span>
        </div>
      </div>

      <div className="bg-civic min-h-screen flex flex-col">
        <div className="flex items-center justify-between p-5 lg:p-6">
          <div className="lg:hidden flex items-center gap-2.5">
            <Mark size={36} />
            <div>
              <p className="font-display text-base leading-tight">{t('appName')}</p>
              <p className="text-[10px] uppercase tracking-wider text-muted font-bold">{t('nagarpalika')}</p>
            </div>
          </div>
          <div className="ml-auto">
            <LanguageSwitcher />
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center px-5 pb-10">
          <div className="w-full max-w-[440px]">
            <div className="grid grid-cols-2 gap-3 mb-6">
              {([
                { id: 'citizen', Icon: UserRound, title: t('citizenPortal'), desc: t('citizenPortalDesc') },
                { id: 'admin', Icon: Shield, title: t('adminPortal'), desc: t('adminPortalDesc') },
              ] as const).map(({ id, Icon, title, desc }) => (
                <button
                  key={id}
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
              <AnimatePresence mode="wait">
                <motion.div key={portal + mode}>
                  <h2 className="font-display text-2xl">
                    {portal === 'admin' ? t('adminPortal') : mode === 'up' ? t('signUp') : t('citizenPortal')}
                  </h2>
                  <p className="text-[13px] text-muted mt-1 mb-4">
                    {portal === 'admin' ? t('adminPortalDesc') : t('citizenPortalDesc')}
                  </p>

                  {mode === 'in' && (
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-paper border border-line mb-5">
                      <button
                        type="button"
                        onClick={() => setAuthMethod('password')}
                        className={cx(
                          'flex items-center justify-center gap-1.5 py-2 rounded-lg text-[12.5px] font-bold transition',
                          authMethod === 'password'
                            ? 'bg-white text-ink shadow-sm border border-line'
                            : 'text-muted hover:text-ink'
                        )}
                      >
                        <KeyRound className="w-3.5 h-3.5" /> Password
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthMethod('otp')}
                        className={cx(
                          'flex items-center justify-center gap-1.5 py-2 rounded-lg text-[12.5px] font-bold transition',
                          authMethod === 'otp'
                            ? 'bg-white text-brand shadow-sm border border-line'
                            : 'text-muted hover:text-ink'
                        )}
                      >
                        <MailCheck className="w-3.5 h-3.5" /> Email OTP
                      </button>
                    </div>
                  )}

                  {mode === 'in' && authMethod === 'otp' ? (
                    otpSent ? (
                      <form onSubmit={verifyOtp} className="space-y-4">
                        <div className="rounded-xl bg-paper border border-line px-3.5 py-2.5 text-[12.5px] text-muted flex items-center justify-between gap-2">
                          <span className="truncate">
                            Code sent to <strong className="text-ink">{email.trim()}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setOtpSent(false);
                              setOtpCode('');
                              setErr('');
                              setNotice('');
                              setDevPreviewOtp('');
                            }}
                            className="text-brand font-bold hover:underline shrink-0"
                          >
                            Change
                          </button>
                        </div>

                        <Field label="Enter 6-digit Email OTP" required>
                          <Input
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="123456"
                            className="text-center font-mono text-xl tracking-[0.45em] font-bold"
                            required
                          />
                        </Field>

                        {devPreviewOtp && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] text-amber-900">
                            Simulated email mode (local preview): OTP is{' '}
                            <span className="font-mono font-bold tracking-widest">{devPreviewOtp}</span>
                          </div>
                        )}

                        {err && <ErrorNote message={err} />}
                        {notice && (
                          <div className="rounded-xl border border-[#BCDCC7] bg-ok-50 text-[#1F5E3A] px-4 py-3 text-sm font-medium">{notice}</div>
                        )}

                        <Button type="submit" loading={busy} size="lg" variant={portal === 'admin' ? 'dark' : 'primary'} className="w-full">
                          Verify OTP & Sign In
                        </Button>

                        <div className="flex items-center justify-between text-[12px] text-muted pt-1">
                          <span>Expires in 10 minutes</span>
                          <button
                            type="button"
                            disabled={busy || otpCooldown > 0}
                            onClick={() => void sendOtp()}
                            className="font-bold text-brand hover:underline disabled:text-muted disabled:no-underline"
                          >
                            {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : 'Resend OTP'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <form onSubmit={sendOtp} className="space-y-4">
                        <Field label={t('email')} required>
                          <Input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="yourname@gmail.com"
                            required
                          />
                        </Field>
                        <p className="text-[11.5px] text-muted leading-relaxed">
                          We&apos;ll email a 6-digit one-time code to sign in securely (works for real email accounts; use Password for demo <span className="font-mono">@jansahayak.gov.in</span> accounts).
                        </p>

                        {err && <ErrorNote message={err} />}
                        {notice && (
                          <div className="rounded-xl border border-[#BCDCC7] bg-ok-50 text-[#1F5E3A] px-4 py-3 text-sm font-medium">{notice}</div>
                        )}

                        <Button type="submit" loading={busy} size="lg" variant={portal === 'admin' ? 'dark' : 'primary'} className="w-full">
                          Send OTP to Email
                        </Button>
                      </form>
                    )
                  ) : (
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
                  )}

                  {portal === 'citizen' && (
                    <p className="text-center text-[13px] text-muted mt-5">
                      {mode === 'in' ? 'New to JanSahayak?' : 'Already registered?'}{' '}
                      <button type="button" onClick={() => setMode(mode === 'in' ? 'up' : 'in')} className="font-bold text-brand hover:underline">
                        {mode === 'in' ? t('signUp') : t('login')}
                      </button>
                    </p>
                  )}

                  {portal === 'admin' && (
                    <p className="text-[12px] text-muted mt-4 flex items-start gap-2 bg-paper rounded-xl p-3 border border-line">
                      <Building2 className="w-4 h-4 shrink-0 mt-0.5 text-brand" />
                      {t('adminPortalDesc')}
                    </p>
                  )}
                </motion.div>
              </AnimatePresence>
            </Card>

            {demoMode && (
              <Card className="mt-4 p-4">
                <p className="text-[11px] uppercase tracking-wider text-muted font-bold flex items-center gap-1.5 mb-2.5">
                  <Sparkles className="w-3.5 h-3.5 text-accent" /> {t('demoAccounts')}
                </p>
                <div className="grid gap-1.5 max-h-56 overflow-y-auto pr-1">
                  {demos.map((d) => (
                    <button
                      key={d.email}
                      type="button"
                      onClick={() => {
                        setEmail(d.email);
                        setPassword(d.password);
                        setMode('in');
                        setAuthMethod('password');
                      }}
                      className="flex items-center justify-between gap-3 text-left px-3 py-2 rounded-xl border border-line bg-white hover:border-brand-400 hover:bg-brand-50/50 transition group"
                    >
                      <span className="min-w-0">
                        <span className="block text-[12.5px] font-semibold truncate">{d.name}</span>
                        <span className="block text-[11px] text-muted font-mono truncate">{d.email}</span>
                      </span>
                      <span className="text-[11px] font-bold text-brand opacity-0 group-hover:opacity-100 transition shrink-0">
                        {t('useThis')}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-muted mt-2.5">
                  Password for every demo account: <span className="font-mono font-bold">demo123</span>
                </p>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
