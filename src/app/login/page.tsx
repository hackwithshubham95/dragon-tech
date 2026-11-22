'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { DEMO_ACCOUNTS, ROLE_LABELS } from '@/lib/auth';
import { getDefaultDashboardPath } from '@/lib/permissions';
import {
  Lock,
  Mail,
  Phone,
  UserCheck,
  Shield,
  ShieldAlert,
  AlertCircle,
  ArrowRight,
  User,
  CheckCircle2,
  Building2,
  FileText,
  KeyRound,
  Sparkles,
  Search,
} from 'lucide-react';

// Officer profiles for Admin/Staff tab
const STAFF_PROFILES = [
  {
    role: 'ADMIN',
    name: 'Sachin Thorat',
    designation: 'Municipal IT Systems Administrator',
    email: 'admin@jansahayak.gov.in',
    badge: 'प्रशासक (Admin)',
    color: 'border-slate-800 bg-slate-900 text-white',
    targetPath: '/staff/admin',
  },
  {
    role: 'SENIOR_OFFICER',
    name: 'Dr. Pravin Salunkhe',
    designation: 'Addl. Municipal Commissioner (Executive Sanctions)',
    email: 'senior@jansahayak.gov.in',
    badge: 'अतिरिक्त आयुक्त (Senior Officer)',
    color: 'border-rose-800 bg-rose-700 text-white',
    targetPath: '/staff/senior-officer',
  },
  {
    role: 'DEPARTMENT_SUPERVISOR',
    name: 'Er. Anand Gaikwad',
    designation: 'Department Head - Solid Waste Management (SWM)',
    email: 'supervisor.swm@jansahayak.gov.in',
    badge: 'विभाग प्रमुख (Supervisor)',
    color: 'border-indigo-800 bg-indigo-700 text-white',
    targetPath: '/staff/supervisor',
  },
  {
    role: 'FIELD_OFFICER',
    name: 'Sanjay More',
    designation: 'Sanitary Inspector / Junior Engineer',
    email: 'field.swm@jansahayak.gov.in',
    badge: 'क्षेत्रीय अभियंता (Field Officer)',
    color: 'border-teal-800 bg-teal-700 text-white',
    targetPath: '/staff/field-officer',
  },
  {
    role: 'GRIEVANCE_DESK_OPERATOR',
    name: 'Pooja Kulkarni',
    designation: 'Central Grievance Desk Triage Officer',
    email: 'grievance@jansahayak.gov.in',
    badge: 'तक्रार निवारण कक्ष (Grievance Desk)',
    color: 'border-blue-800 bg-blue-700 text-white',
    targetPath: '/staff/grievance-desk',
  },
  {
    role: 'CFC_CLERK',
    name: 'Vijay Shinde',
    designation: 'Citizen Facilitation Centre (Inward Counter)',
    email: 'cfc@jansahayak.gov.in',
    badge: 'नागरी सुविधा केंद्र (CFC Clerk)',
    color: 'border-amber-700 bg-amber-600 text-white',
    targetPath: '/citizen/new?inward=1',
  },
];

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();

  // Tab State: 'CITIZEN' (User) vs 'ADMIN' (Admin/Staff)
  const initialTab =
    searchParams.get('tab') === 'admin' || searchParams.get('role') === 'ADMIN'
      ? 'ADMIN'
      : 'CITIZEN';
  const [activeTab, setActiveTab] = useState<'CITIZEN' | 'ADMIN'>(initialTab);

  // Form State
  const [identifier, setIdentifier] = useState('citizen@jansahayak.gov.in');
  const [password, setPassword] = useState('demo123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Switch default identifier when tab changes
  useEffect(() => {
    if (activeTab === 'CITIZEN') {
      setIdentifier('citizen@jansahayak.gov.in');
    } else {
      setIdentifier('admin@jansahayak.gov.in');
    }
    setError('');
  }, [activeTab]);

  const handleFormLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) {
      setError('Please enter your email, mobile number, or officer ID.');
      return;
    }

    setLoading(true);
    setError('');

    const res = await login({
      identifier: identifier.trim(),
      password: password.trim(),
    });

    if (!res.success) {
      setError(res.error || 'Authentication failed. Please verify credentials.');
      setLoading(false);
      return;
    }

    // Redirect to assigned dashboard
    const target = res.redirectUrl || getDefaultDashboardPath(res.user?.role || 'CITIZEN');
    router.push(target);
  };

  const handleInstantRoleLogin = async (roleName: string, directEmail?: string) => {
    setLoading(true);
    setError('');

    const res = await login({
      role: roleName,
      identifier: directEmail,
      password: 'demo123',
    });

    if (!res.success) {
      setError(res.error || 'Instant login failed.');
      setLoading(false);
      return;
    }

    const target = res.redirectUrl || getDefaultDashboardPath(roleName);
    router.push(target);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Official Maharashtra Emblem Branding Header */}
      <div className="text-center space-y-2">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-orange-100 text-orange-900 text-xs font-bold border border-orange-200">
          <span className="w-2 h-2 rounded-full bg-orange-600 animate-ping" />
          महाराष्ट्र शासन • नागरी तक्रार निवारण सेवा (JanSahayak AI)
        </div>
        <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
          Unified Access Portal • एकत्रित प्रवेश दालन
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 max-w-xl mx-auto">
          Single login portal for Citizens to lodge and track civic complaints, and for Municipal
          Staff & Administrators to manage redressal operations.
        </p>
      </div>

      {/* Segmented Tab Switcher (Citizen vs Admin/Staff) */}
      <div className="bg-slate-100 p-1.5 rounded-2xl flex max-w-md mx-auto border border-slate-200 shadow-inner">
        <button
          type="button"
          onClick={() => setActiveTab('CITIZEN')}
          className={`flex-1 py-3 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
            activeTab === 'CITIZEN'
              ? 'bg-white text-orange-600 shadow-md ring-1 ring-orange-200'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
          }`}
        >
          <User className="w-4 h-4" />
          <span>नागरिक प्रवेश (Citizen / User)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ADMIN')}
          className={`flex-1 py-3 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
            activeTab === 'ADMIN'
              ? 'bg-slate-900 text-white shadow-md'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
          }`}
        >
          <Shield className="w-4 h-4" />
          <span>प्रशासक व अधिकारी (Admin & Staff)</span>
        </button>
      </div>

      {/* Main Login Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Tab specific top ribbon */}
        <div
          className={`px-6 py-4 flex items-center justify-between border-b ${
            activeTab === 'CITIZEN'
              ? 'bg-gradient-to-r from-orange-50 to-amber-50 border-orange-100'
              : 'bg-gradient-to-r from-slate-900 to-slate-800 text-white border-slate-700'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold shadow-xs ${
                activeTab === 'CITIZEN'
                  ? 'bg-orange-600 text-white'
                  : 'bg-amber-400 text-slate-950'
              }`}
            >
              {activeTab === 'CITIZEN' ? <User className="w-5 h-5" /> : <Shield className="w-5 h-5" />}
            </div>
            <div>
              <h2
                className={`text-sm sm:text-base font-bold ${
                  activeTab === 'CITIZEN' ? 'text-slate-900' : 'text-white'
                }`}
              >
                {activeTab === 'CITIZEN'
                  ? 'Citizen Portal • नागरिक प्रवेश'
                  : 'Administrative Portal • प्रशासक व अधिकारी प्रवेश'}
              </h2>
              <p
                className={`text-[11px] ${
                  activeTab === 'CITIZEN' ? 'text-slate-500' : 'text-slate-300'
                }`}
              >
                {activeTab === 'CITIZEN'
                  ? 'Lodge grievances, upload evidence, track resolutions & inspect audit logs'
                  : 'Authorized access for Municipal IT Administrators, Commissioners, Supervisors & Engineers'}
              </p>
            </div>
          </div>

          <span
            className={`hidden sm:inline-flex text-[11px] font-bold px-2.5 py-1 rounded-full border ${
              activeTab === 'CITIZEN'
                ? 'bg-orange-100 text-orange-800 border-orange-200'
                : 'bg-slate-800 text-amber-300 border-slate-700'
            }`}
          >
            {activeTab === 'CITIZEN' ? 'Public Redressal' : 'Staff Restricted'}
          </span>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* CITIZEN / USER VIEW */}
          {activeTab === 'CITIZEN' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
              {/* Left Column: Form Login */}
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Sign in with Mobile or Email
                  </span>
                  <button
                    type="button"
                    onClick={() => setIdentifier('citizen@jansahayak.gov.in')}
                    className="text-[11px] text-orange-600 hover:underline font-semibold"
                  >
                    Use Demo Email
                  </button>
                </div>

                <form onSubmit={handleFormLogin} className="space-y-4 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Mobile Number or Email (मोबाईल क्र. / ईमेल)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="citizen@jansahayak.gov.in or +91 98220 11001"
                        className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 font-medium focus:bg-white focus:ring-2 focus:ring-orange-500 focus:outline-none"
                        required
                      />
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700 uppercase tracking-wider">
                        Password / पासवर्ड
                      </label>
                      <span className="text-[10px] text-slate-400">Default demo: demo123</span>
                    </div>
                    <div className="relative">
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 font-medium focus:bg-white focus:ring-2 focus:ring-orange-500 focus:outline-none"
                        required
                      />
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs uppercase tracking-wider shadow-sm transition disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {loading ? (
                      'Authenticating...'
                    ) : (
                      <>
                        <span>नागरिक प्रवेश • Sign In as Citizen</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </div>

              {/* Right Column: 1-Click Instant Citizen Login & Civic Shortcuts */}
              <div className="bg-orange-50/60 rounded-2xl border border-orange-100 p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-orange-600" />
                  <h3 className="font-bold text-xs uppercase tracking-wider text-orange-950">
                    Quick Citizen Evaluation Access
                  </h3>
                </div>

                <div className="bg-white rounded-xl border border-orange-200 p-4 space-y-3 shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-emerald-100 border border-emerald-300 flex items-center justify-center text-emerald-800 font-bold text-sm">
                      RP
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">Ramesh Patil (नागरिक)</div>
                      <div className="text-[11px] text-slate-500">citizen@jansahayak.gov.in • Ward 1</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleInstantRoleLogin('CITIZEN', 'citizen@jansahayak.gov.in')}
                    disabled={loading}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition flex items-center justify-center gap-2 shadow-xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>⚡ 1-Click Instant Citizen Login</span>
                  </button>
                </div>

                <div className="pt-2 border-t border-orange-100 space-y-2">
                  <span className="text-[11px] font-bold text-slate-600 block">
                    Direct Public Services (No Login Required):
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Link
                      href="/citizen/new"
                      className="p-2.5 rounded-xl bg-white hover:bg-orange-100/50 border border-orange-200 text-slate-800 text-[11px] font-semibold flex items-center gap-2 transition"
                    >
                      <FileText className="w-3.5 h-3.5 text-orange-600" />
                      <span>+ Lodge Grievance</span>
                    </Link>
                    <Link
                      href="/"
                      className="p-2.5 rounded-xl bg-white hover:bg-orange-100/50 border border-orange-200 text-slate-800 text-[11px] font-semibold flex items-center gap-2 transition"
                    >
                      <Search className="w-3.5 h-3.5 text-orange-600" />
                      <span>Track with Token</span>
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ADMIN & MUNICIPAL STAFF VIEW */}
          {activeTab === 'ADMIN' && (
            <div className="space-y-6">
              {/* Admin / Staff Credential Form */}
              <div className="bg-slate-50 rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-slate-700" />
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      Official Staff Credential Login
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 font-medium">Demo Password: demo123</span>
                </div>

                <form onSubmit={handleFormLogin} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs items-end">
                  <div className="sm:col-span-1">
                    <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Official Email / ID
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="admin@jansahayak.gov.in"
                        className="w-full text-xs bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 font-medium focus:ring-2 focus:ring-slate-800 focus:outline-none"
                        required
                      />
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Security Password
                    </label>
                    <div className="relative">
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 font-medium focus:ring-2 focus:ring-slate-800 focus:outline-none"
                        required
                      />
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    </div>
                  </div>

                  <div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs uppercase tracking-wider shadow-sm transition disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer h-[38px]"
                    >
                      {loading ? 'Authenticating...' : 'Sign In as Officer'}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              </div>

              {/* 1-Click Evaluation Profiles for Hackathon & Review */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                      1-Click Evaluation Profiles (मूल्यांकन अधिकारी प्रोफाइल)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Select any municipal role below to automatically switch session and open their dedicated dashboard:
                    </p>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                    6 Staff Roles
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {STAFF_PROFILES.map((p) => (
                    <div
                      key={p.role}
                      className="bg-white rounded-xl border border-slate-200 hover:border-slate-400 p-3.5 space-y-2.5 transition shadow-2xs hover:shadow-xs group flex flex-col justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              p.role === 'ADMIN'
                                ? 'bg-slate-900 text-white'
                                : p.role === 'SENIOR_OFFICER'
                                ? 'bg-rose-100 text-rose-800'
                                : p.role === 'DEPARTMENT_SUPERVISOR'
                                ? 'bg-indigo-100 text-indigo-800'
                                : p.role === 'FIELD_OFFICER'
                                ? 'bg-teal-100 text-teal-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {p.badge}
                          </span>
                        </div>
                        <div className="font-bold text-xs text-slate-900 group-hover:text-orange-600 transition">
                          {p.name}
                        </div>
                        <div className="text-[10px] text-slate-500 leading-tight">
                          {p.designation}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono truncate">
                          {p.email}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setIdentifier(p.email)}
                          className="flex-1 text-[10px] py-1.5 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold transition"
                        >
                          Use Email
                        </button>
                        <button
                          type="button"
                          onClick={() => handleInstantRoleLogin(p.role, p.email)}
                          disabled={loading}
                          className="flex-1 text-[10px] py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <span>⚡ Enter</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Demo Credentials Footer Banner */}
      <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 text-xs text-slate-600 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
        <div>
          <span className="font-bold text-slate-800">Demo Credentials Hint: </span>
          All citizen and administrative staff accounts use password{' '}
          <code className="bg-white px-1.5 py-0.5 rounded font-mono font-bold text-orange-700 border border-slate-300">
            demo123
          </code>
          .
        </div>
        <div className="text-[11px] text-slate-500">
          Simulated Municipal Data • HackFusion 2026
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto px-4 py-16 text-center text-slate-500 text-sm">
          Loading login portal...
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
