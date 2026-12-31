'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Lock, MailCheck, ShieldAlert } from 'lucide-react';

interface TokenInfo {
  valid: boolean;
  targetType: 'department' | 'officer';
  targetLabel: string;
  officerName: string;
  email: string;
  needsPasswordSetup: boolean;
}

function OfficerActivateContent() {
  const params = useSearchParams();
  const token = params.get('token') || '';
  const type = params.get('type') || 'department';
  const id = params.get('id') || '';

  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState<TokenInfo | null>(null);
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [activated, setActivated] = useState(false);

  useEffect(() => {
    let active = true;
    async function check() {
      if (!token || !id) {
        setError('Missing activation token or department identifier.');
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(
          `/api/officer-contacts/verify?token=${encodeURIComponent(token)}&type=${encodeURIComponent(
            type
          )}&id=${encodeURIComponent(id)}&check=1&format=json`
        );
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data.valid) {
          setError(data.error || 'Invalid or expired activation link.');
          setLoading(false);
          return;
        }
        setInfo(data);
        if (!data.needsPasswordSetup) {
          const verifyRes = await fetch('/api/officer-contacts/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, type, id }),
          });
          const verifyData = await verifyRes.json();
          if (!active) return;
          if (!verifyRes.ok || !verifyData.success) {
            setError(verifyData.error || 'Verification failed.');
          } else {
            setActivated(true);
          }
        }
      } catch {
        if (active) setError('Unable to reach verification service.');
      } finally {
        if (active) setLoading(false);
      }
    }
    check();
    return () => {
      active = false;
    };
  }, [token, type, id]);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.trim().length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/officer-contacts/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, type, id, password: password.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Activation failed.');
        return;
      }
      setActivated(true);
    } catch {
      setError('Network error while activating account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#1D4E89] text-white grid place-items-center font-bold text-sm">
            JS
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#1D4E89]">
              JanSahayak AI
            </p>
            <h1 className="text-lg font-bold text-slate-900">Officer Account Activation</h1>
          </div>
        </div>

        {loading && (
          <p className="text-sm text-slate-600 py-6 text-center">
            Validating your activation link...
          </p>
        )}

        {!loading && error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-2">
            <div className="flex items-center gap-2 text-red-800 font-bold text-sm">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Activation Failed</span>
            </div>
            <p className="text-xs text-red-700 leading-relaxed">{error}</p>
            <div className="pt-2">
              <Link
                href="/login"
                className="inline-block text-xs font-bold text-[#1D4E89] hover:underline"
              >
                Go to Staff Login →
              </Link>
            </div>
          </div>
        )}

        {!loading && activated && info && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
            <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>Account Activated & Email Verified</span>
            </div>
            <p className="text-xs text-emerald-900 leading-relaxed">
              Your officer account (<strong>{info.email}</strong>) for{' '}
              <strong>{info.targetLabel}</strong> is now active. You will receive department
              grievance notifications and can log in to your department dashboard.
            </p>
            <Link
              href="/login"
              className="block w-full text-center py-2.5 px-4 rounded-xl bg-[#1D4E89] hover:bg-blue-900 text-white text-xs font-bold transition"
            >
              Sign In to Officer Dashboard
            </Link>
          </div>
        )}

        {!loading && !activated && info && info.needsPasswordSetup && (
          <form onSubmit={handleActivate} className="space-y-4">
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-[#1D4E89]">
                <MailCheck className="w-4 h-4" />
                <span>{info.targetLabel}</span>
              </div>
              <p className="text-slate-700">
                Officer: <strong>{info.officerName}</strong>
              </p>
              <p className="text-slate-700 font-mono">{info.email}</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Create Password (min 6 characters)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder="Enter new password"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-[#1D4E89]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder="Re-enter password"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-[#1D4E89]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-[#1D4E89] hover:bg-blue-900 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Activating Account...' : 'Activate Account & Verify Email'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function OfficerActivatePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 text-sm text-slate-600">
          Loading activation page...
        </div>
      }
    >
      <OfficerActivateContent />
    </Suspense>
  );
}
