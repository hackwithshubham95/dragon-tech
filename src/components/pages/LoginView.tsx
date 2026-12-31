'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from '@/lib/motion';
import { Building2, CheckCircle2, Eye, EyeOff, Shield, ShieldCheck, Sparkles, UserRound } from 'lucide-react';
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
  { email: 'admin@jansahayak.gov.in', password: 'demo123', name: 'Sachin Thorat — Administrator', staffRole: 'ADMIN' },
  { email: 'field.swm@jansahayak.gov.in', password: 'demo123', name: 'Sanjay More — Field Officer (SWM)', staffRole: 'OFFICER' },
  { email: 'field.ele@jansahayak.gov.in', password: 'demo123', name: 'Kiran Deshpande — Field Officer (ELE)', staffRole: 'OFFICER' },
  { email: 'supervisor.swm@jansahayak.gov.in', password: 'demo123', name: 'Er. Anand Gaikwad — Supervisor', staffRole: 'OFFICER' },
  { email: 'senior@jansahayak.gov.in', password: 'demo123', name: 'Dr. Pravin Salunkhe — Senior Officer', staffRole: 'OFFICER' },
  { email: 'grievance@jansahayak.gov.in', password: 'demo123', name: 'Pooja Kulkarni — Desk Officer', staffRole: 'OFFICER' },
  { email: 'cfc@jansahayak.gov.in', password: 'demo123', name: 'Vijay Shinde — CFC Clerk Officer', staffRole: 'OFFICER' },
];

function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, totalSeconds);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function LoginView() {
  const { t, lang } = useI18n();
  const { demoMode, refreshProfile } = useAuth();
  const router = useRouter();

  const [portal, setPortal] = useState<Portal>('citizen');
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [step, setStep] = useState<1 | 2>(1);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [staffPosition, setStaffPosition] = useState<'ADMIN' | 'OFFICER'>('ADMIN');
  const [show, setShow] = useState(false);

  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpExpiresIn, setOtpExpiresIn] = useState(0);
  const [devPreviewOtp, setDevPreviewOtp] = useState('');

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');

  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const isSignup = mode === 'up' && portal === 'citizen';

  useEffect(() => {
    setErr('');
    setNotice('');
    setStep(1);
    setOtpDigits(['', '', '', '', '', '']);
    setDevPreviewOtp('');
    setOtpCooldown(0);
    setOtpExpiresIn(0);
    setStaffPosition('ADMIN');
  }, [portal, mode]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [otpCooldown]);

  useEffect(() => {
    if (step !== 2 || otpExpiresIn <= 0) return;
    const timer = setTimeout(() => setOtpExpiresIn((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [step, otpExpiresIn]);

  useEffect(() => {
    if (step === 2) {
      setTimeout(() => otpInputRefs.current[0]?.focus(), 80);
    }
  }, [step]);

  const requestOtp = async (payload: {
    email: string;
    password: string;
    full_name?: string;
    phone?: string;
    signup: boolean;
  }) => {
    setErr('');
    setNotice('');
    setDevPreviewOtp('');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: payload.email,
          password: payload.password,
          portal,
          staffPosition: portal === 'admin' && staffPosition ? staffPosition : undefined,
          signup: payload.signup,
          full_name: payload.full_name,
          phone: payload.phone,
          language: lang,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (typeof data.retryAfterSeconds === 'number') {
          setOtpCooldown(data.retryAfterSeconds);
        }
        setErr(data.error || 'Request failed. Please check your details.');
        return;
      }

      // Synthetic @jansahayak.gov.in demo accounts sign in cleanly right after password verification
      if (data.otpRequired === false && data.user) {
        await refreshProfile();
        if (portal === 'admin' && data.user.role !== 'CITIZEN') {
          router.push(data.redirectUrl || '/admin');
        } else {
          router.push('/');
        }
        return;
      }

      setStep(2);
      setOtpDigits(['', '', '', '', '', '']);
      setOtpCooldown(typeof data.cooldownSeconds === 'number' ? data.cooldownSeconds : 60);
      setOtpExpiresIn((typeof data.expiresInMinutes === 'number' ? data.expiresInMinutes : 10) * 60);
      if (data.simulatedPreviewCode) {
        setDevPreviewOtp(String(data.simulatedPreviewCode));
      }
      if (data.status === 'SENT') {
        setNotice(`Verification code sent to ${payload.email}.`);
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep1Submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Read FormData directly so browser autofill values are never missed by React state
    const fd = new FormData(e.currentTarget);
    const emailVal = String(fd.get('email') || email || '').trim();
    const passVal = String(fd.get('password') || password || '');
    const nameVal = String(fd.get('full_name') || name || '').trim();
    const phoneVal = String(fd.get('phone') || phone || '').trim();

    if (emailVal !== email) setEmail(emailVal);
    if (passVal !== password) setPassword(passVal);
    if (isSignup) {
      if (nameVal !== name) setName(nameVal);
      if (phoneVal !== phone) setPhone(phoneVal);
    }

    if (!emailVal || !emailVal.includes('@')) {
      setErr('Please enter a valid email address.');
      return;
    }
    if (isSignup) {
      if (nameVal.length < 2) {
        setErr('Please enter your full name.');
        return;
      }
      if (phoneVal.replace(/\D/g, '').length < 10) {
        setErr('Please enter a valid 10-digit phone number.');
        return;
      }
      if (passVal.trim().length < 6) {
        setErr('Password must be at least 6 characters.');
        return;
      }
    } else if (passVal.length < 4) {
      setErr('Please enter your password.');
      return;
    }

    await requestOtp({
      email: emailVal,
      password: passVal,
      full_name: isSignup ? nameVal : undefined,
      phone: isSignup ? phoneVal : undefined,
      signup: isSignup,
    });
  };

  const handleOtpChange = (index: number, raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '');
    if (!digitsOnly) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (digitsOnly.length > 1) {
      const next = ['', '', '', '', '', ''];
      for (let i = 0; i < Math.min(6, digitsOnly.length); i++) {
        next[i] = digitsOnly[i];
      }
      setOtpDigits(next);
      const focusIdx = Math.min(5, digitsOnly.length);
      otpInputRefs.current[focusIdx]?.focus();
      return;
    }

    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = digitsOnly;
      return next;
    });
    if (index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) next[i] = pasted[i];
    setOtpDigits(next);
    otpInputRefs.current[Math.min(5, pasted.length)]?.focus();
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const code = otpDigits.join('');
    if (!/^\d{6}$/.test(code)) {
      setErr('Please enter all 6 digits of the verification code.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          otp: code,
          portal,
          staffPosition: portal === 'admin' && staffPosition ? staffPosition : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.user) {
        setErr(data.error || 'OTP verification failed.');
        return;
      }
      await refreshProfile();
      if (portal === 'admin' && data.user.role !== 'CITIZEN') {
        router.push(data.redirectUrl || '/admin');
      } else {
        router.push('/');
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Network error verifying OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    if (busy || otpCooldown > 0) return;
    await requestOtp({
      email: email.trim(),
      password,
      full_name: isSignup ? name.trim() : undefined,
      phone: isSignup ? phone.trim() : undefined,
      signup: isSignup,
    });
  };

  const demos =
    portal === 'citizen'
      ? DEMO_CITIZENS
      : DEMO_OFFICIALS.filter((d) => d.staffRole === staffPosition);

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
              ['One-time email verification on first sign-in', 'OTP runs for new accounts & first login only; regular logins are instant'],
              ['Token-based tracking with a 9-stage audit trail', 'Clerk → desk → engineer → sanction, all visible'],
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
              <AnimatePresence mode="wait">
                {step === 2 ? (
                  <motion.div key={`${portal}-${mode}-otp`}>
                    <h2 className="font-display text-2xl">Verify your email</h2>

                    <div className="mt-3 mb-5 rounded-xl bg-paper border border-line px-3.5 py-2.5 text-[12.5px] text-muted flex items-center justify-between gap-2">
                      <span className="truncate">
                        Code sent to <strong className="text-ink">{email.trim()}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setStep(1);
                          setErr('');
                          setNotice('');
                          setOtpDigits(['', '', '', '', '', '']);
                          setDevPreviewOtp('');
                        }}
                        className="text-brand font-bold hover:underline shrink-0"
                      >
                        Change
                      </button>
                    </div>

                    <form onSubmit={handleVerifySubmit} className="space-y-4">
                      <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
                        {otpDigits.map((digit, idx) => (
                          <input
                            key={idx}
                            ref={(el) => {
                              otpInputRefs.current[idx] = el;
                            }}
                            type="text"
                            inputMode="numeric"
                            autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                            maxLength={6}
                            value={digit}
                            onChange={(e) => handleOtpChange(idx, e.target.value)}
                            onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                            onPaste={handleOtpPaste}
                            aria-label={`OTP digit ${idx + 1}`}
                            className="h-12 sm:h-14 w-full rounded-xl border border-line bg-white text-center font-mono text-xl font-bold text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-accent/40 transition"
                          />
                        ))}
                      </div>

                      <div className="flex items-center justify-between text-[12px] text-muted pt-0.5">
                        <span>
                          {otpExpiresIn > 0
                            ? `Expires in ${formatCountdown(otpExpiresIn)}`
                            : 'Code expired — please resend'}
                        </span>
                        <button
                          type="button"
                          disabled={busy || otpCooldown > 0}
                          onClick={() => void handleResend()}
                          className="font-bold text-brand hover:underline disabled:text-muted disabled:no-underline"
                        >
                          {otpCooldown > 0 ? `Resend OTP (${otpCooldown}s)` : 'Resend OTP'}
                        </button>
                      </div>

                      {devPreviewOtp && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] text-amber-900">
                          Simulated email mode (local preview): OTP is{' '}
                          <span className="font-mono font-bold tracking-widest">{devPreviewOtp}</span>
                        </div>
                      )}

                      {err && <ErrorNote message={err} />}
                      {notice && !err && (
                        <div className="rounded-xl border border-[#BCDCC7] bg-ok-50 text-[#1F5E3A] px-4 py-2.5 text-[12.5px] font-medium">
                          {notice}
                        </div>
                      )}

                      <Button
                        type="submit"
                        loading={busy}
                        size="lg"
                        variant={portal === 'admin' ? 'dark' : 'primary'}
                        className="w-full"
                      >
                        {isSignup ? 'Verify & Create Account' : 'Verify & Sign In'}
                      </Button>

                      <p className="text-center text-[11.5px] text-muted flex items-center justify-center gap-1.5 pt-1">
                        <ShieldCheck className="w-3.5 h-3.5 text-brand" />
                        Protected by 2-step email verification
                      </p>
                    </form>
                  </motion.div>
                ) : (
                  <motion.div key={`${portal}-${mode}-step1`}>
                    <h2 className="font-display text-2xl">
                      {isSignup ? t('signUp') : portal === 'admin' ? t('adminPortal') : t('login')}
                    </h2>
                    <p className="text-[13px] text-muted mt-1 mb-5">
                      {isSignup
                        ? 'Enter your details to create a verified citizen account.'
                        : portal === 'admin'
                          ? t('adminPortalDesc')
                          : t('citizenPortalDesc')}
                    </p>

                    <form onSubmit={handleStep1Submit} noValidate className="space-y-4">
                      {isSignup && (
                        <Field label={t('fullName')} required>
                          <Input
                            name="full_name"
                            autoComplete="name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Sunita Pawar"
                            required
                          />
                        </Field>
                      )}

                      {portal === 'admin' && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-paper border border-line">
                            {([
                              { id: 'ADMIN', label: 'Administration Login', Icon: Shield },
                              { id: 'OFFICER', label: 'Officer Login', Icon: UserRound },
                            ] as const).map(({ id, label, Icon }) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => {
                                  setStaffPosition(id);
                                  setErr('');
                                  setNotice('');
                                }}
                                className={cx(
                                  'flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-[12px] font-bold transition cursor-pointer',
                                  staffPosition === id
                                    ? 'bg-night text-white shadow-sm'
                                    : 'text-muted hover:text-ink'
                                )}
                              >
                                <Icon className={cx('w-3.5 h-3.5 shrink-0', staffPosition === id ? 'text-accent' : '')} />
                                <span className="truncate">{label}</span>
                              </button>
                            ))}
                          </div>
                          <p className="text-[11px] text-muted px-0.5">
                            {staffPosition === 'ADMIN'
                              ? 'Full municipal governance & administrator access.'
                              : 'For department officers, field engineers, supervisors & staff.'}
                          </p>
                        </div>
                      )}

                      <Field label={t('email')} required>
                        <Input
                          type="email"
                          name="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder={portal === 'admin' ? 'official@gmail.com' : 'yourname@gmail.com'}
                          required
                        />
                      </Field>

                      {isSignup && (
                        <Field label={t('phone')} required>
                          <Input
                            type="tel"
                            name="phone"
                            autoComplete="tel"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="+91 98220 12345"
                            required
                          />
                        </Field>
                      )}

                      <Field label={t('password')} required>
                        <div className="relative">
                          <Input
                            type={show ? 'text' : 'password'}
                            name="password"
                            autoComplete={isSignup ? 'new-password' : 'current-password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="••••••••"
                            className="pr-11"
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShow((s) => !s)}
                            aria-label={show ? 'Hide password' : 'Show password'}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                          >
                            {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </Field>

                      {err && <ErrorNote message={err} />}
                      {notice && (
                        <div className="rounded-xl border border-[#BCDCC7] bg-ok-50 text-[#1F5E3A] px-4 py-3 text-sm font-medium">
                          {notice}
                        </div>
                      )}

                      <Button
                        type="submit"
                        loading={busy}
                        size="lg"
                        variant={portal === 'admin' ? 'dark' : 'primary'}
                        className="w-full"
                      >
                        {isSignup ? 'Send Verification OTP' : 'Sign In'}
                      </Button>
                    </form>

                    {portal === 'citizen' && (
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
                    )}

                    {portal === 'admin' && (
                      <p className="text-[12px] text-muted mt-4 flex items-start gap-2 bg-paper rounded-xl p-3 border border-line">
                        <Building2 className="w-4 h-4 shrink-0 mt-0.5 text-brand" />
                        New official emails verify once via a 6-digit OTP on first sign-in. Regular logins skip OTP.
                      </p>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </Card>

            {demoMode && step === 1 && (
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
                        if (portal === 'admin' && 'staffRole' in d && (d.staffRole === 'ADMIN' || d.staffRole === 'OFFICER')) {
                          setStaffPosition(d.staffRole);
                        }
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
                  Password: <span className="font-mono font-bold">demo123</span> · Demo <span className="font-mono">@jansahayak.gov.in</span> accounts skip email OTP automatically.
                </p>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
