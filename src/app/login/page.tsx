'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { DEMO_ACCOUNTS, ROLE_LABELS } from '@/lib/auth';
import { getDefaultDashboardPath } from '@/lib/permissions';
import { Lock, Mail, UserCheck, Shield, AlertCircle, ArrowRight } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const { switchRole } = useAuth();
  const [email, setEmail] = useState('citizen@jansahayak.gov.in');
  const [password, setPassword] = useState('demo123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleCredentialLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Login failed');
      }

      router.push(getDefaultDashboardPath(data.user.role));
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleInstantRoleLogin = async (role: string) => {
    setLoading(true);
    try {
      await switchRole(role);
      router.push(getDefaultDashboardPath(role));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
      <div className="text-center space-y-2 mb-8">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-100 text-orange-900 text-xs font-bold">
          <Shield className="w-3.5 h-3.5 text-orange-600" />
          अधिकृत प्रवेश दालन • Official Government Portal
        </div>
        <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900">
          JanSahayak AI • Login
        </h1>
        <p className="text-xs sm:text-sm text-slate-500">
          Sign in using role credentials or select a 1-click evaluation profile below
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Credential Login Form */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-5">
          <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-3">
            Credential Sign-In (माहिती प्रविष्ट करा)
          </h2>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleCredentialLogin} className="space-y-4 text-xs">
            <div>
              <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                Official Email / युझरनेम
              </label>
              <div className="relative">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 font-medium"
                  required
                />
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                Password / पासवर्ड
              </label>
              <div className="relative">
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 font-medium"
                  required
                />
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
              <span className="text-[11px] text-slate-400 block mt-1">Default demo password: demo123</span>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs uppercase tracking-wider shadow-sm transition disabled:opacity-50"
            >
              {loading ? 'Authenticating...' : 'Sign In • प्रवेश करा'}
            </button>
          </form>
        </div>

        {/* 1-Click Role Profiles */}
        <div className="bg-slate-50 rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-base font-bold text-slate-900">
              1-Click Evaluation Profiles
            </h2>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
              Quick Test
            </span>
          </div>

          <div className="space-y-2">
            {DEMO_ACCOUNTS.map((acc) => {
              const meta = ROLE_LABELS[acc.role];
              return (
                <button
                  key={acc.role}
                  onClick={() => handleInstantRoleLogin(acc.role)}
                  disabled={loading}
                  className="w-full p-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-left transition flex items-center justify-between group shadow-2xs"
                >
                  <div>
                    <div className="font-bold text-xs text-slate-900 group-hover:text-orange-600 transition">
                      {acc.name}
                    </div>
                    <div className="text-[10px] text-slate-500">{meta?.desc}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-orange-600 group-hover:translate-x-1 transition" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

