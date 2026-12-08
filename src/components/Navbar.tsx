'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { getDefaultDashboardPath } from '@/lib/permissions';
import { ROLE_LABELS } from '@/lib/auth';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import {
  FileText,
  PlusCircle,
  Bell,
  Search,
  Shield,
  Layers,
  CheckCircle2,
  AlertTriangle,
  Settings,
  User,
  Home,
  Menu,
  X,
  LogIn,
  Bot,
  Zap,
} from 'lucide-react';

export default function Navbar() {
  const { user, unreadCount } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [trackId, setTrackId] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (trackId.trim()) {
      router.push(`/citizen/complaints/${trackId.trim().toUpperCase()}`);
      setTrackId('');
    }
  };

  const role = user?.role || 'CITIZEN';

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40 shadow-sm">
      {/* Official Institutional Tricolor Top Ribbon */}
      <div className="grid grid-cols-3 h-1 w-full">
        <div className="bg-orange-600" />
        <div className="bg-white border-b border-slate-200" />
        <div className="bg-[#15803D]" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-16 gap-4">
          {/* Logo & Municipal Title */}
          <Link href="/" className="flex items-center gap-3 shrink-0">
            <div className="w-10 h-10 rounded-lg bg-orange-600 flex items-center justify-center text-white font-bold text-xl shadow-sm border border-orange-500">
              <span>ज</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-lg sm:text-xl text-slate-900 tracking-tight">
                  JanSahayak <span className="text-orange-600">AI</span>
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-orange-50 text-orange-800 border border-orange-200">
                  महाराष्ट्र शासन
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-none">
                Multilingual Municipal Grievance Redressal • जनसहाय्यक
              </p>
            </div>
          </Link>

          {/* Quick Track Input */}
          <form onSubmit={handleTrackSubmit} className="hidden lg:flex items-center relative max-w-xs w-full">
            <input
              type="text"
              value={trackId}
              onChange={(e) => setTrackId(e.target.value)}
              placeholder="Track Token (MH-MC-2026-XXXXX)..."
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white transition-colors"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2" />
          </form>

          {/* Navigation Items based on Role */}
          <nav className="hidden md:flex items-center gap-1 text-sm font-medium">
            <Link
              href="/"
              className={`px-3 py-1.5 rounded-md transition-colors ${
                pathname === '/' ? 'text-orange-700 bg-orange-50 font-semibold' : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              Home
            </Link>

            {/* Citizen Specific Links */}
            {(role === 'CITIZEN' || role === 'ADMIN') && (
              <>
                <Link
                  href="/citizen/chat"
                  className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 ${
                    pathname === '/citizen/chat'
                      ? 'text-[#15803D] bg-emerald-50 font-bold border border-emerald-200'
                      : 'text-[#15803D] bg-emerald-50/70 hover:bg-emerald-100/70 font-semibold border border-emerald-200'
                  }`}
                >
                  <Bot className="w-4 h-4 text-[#15803D]" />
                  <span>AI Chatbot (संभाषण)</span>
                </Link>
                <Link
                  href="/citizen/new"
                  className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 ${
                    pathname === '/citizen/new'
                      ? 'text-orange-700 bg-orange-50 font-semibold'
                      : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <PlusCircle className="w-4 h-4 text-orange-600" />
                  Submit Grievance
                </Link>
                <Link
                  href="/citizen/complaints"
                  className={`px-3 py-1.5 rounded-md transition-colors ${
                    pathname.startsWith('/citizen/complaints')
                      ? 'text-orange-700 bg-orange-50 font-semibold'
                      : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  My Complaints
                </Link>
              </>
            )}

            {/* Grievance Desk / CFC Clerk */}
            {(role === 'CFC_CLERK' || role === 'GRIEVANCE_DESK_OPERATOR' || role === 'ADMIN') && (
              <Link
                href="/staff/grievance-desk"
                className={`px-3 py-1.5 rounded-md transition flex items-center gap-1.5 ${
                  pathname.startsWith('/staff/grievance-desk')
                    ? 'text-blue-700 bg-blue-50 font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-4 h-4 text-blue-600" />
                Grievance Desk
              </Link>
            )}

            {/* Department Supervisor */}
            {(role === 'DEPARTMENT_SUPERVISOR' || role === 'ADMIN') && (
              <Link
                href="/staff/supervisor"
                className={`px-3 py-1.5 rounded-md transition flex items-center gap-1.5 ${
                  pathname.startsWith('/staff/supervisor')
                    ? 'text-indigo-700 bg-indigo-50 font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Shield className="w-4 h-4 text-indigo-600" />
                Dept Supervisor
              </Link>
            )}

            {/* Field Officer */}
            {(role === 'FIELD_OFFICER' || role === 'ADMIN') && (
              <Link
                href="/staff/field-officer"
                className={`px-3 py-1.5 rounded-md transition flex items-center gap-1.5 ${
                  pathname.startsWith('/staff/field-officer')
                    ? 'text-teal-700 bg-teal-50 font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 text-teal-600" />
                Field Inspection
              </Link>
            )}

            {/* Senior Officer */}
            {(role === 'SENIOR_OFFICER' || role === 'ADMIN') && (
              <Link
                href="/staff/senior-officer"
                className={`px-3 py-1.5 rounded-md transition flex items-center gap-1.5 ${
                  pathname.startsWith('/staff/senior-officer')
                    ? 'text-rose-700 bg-rose-50 font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                Escalations & Review
              </Link>
            )}

            {/* Admin */}
            {role === 'ADMIN' && (
              <Link
                href="/staff/admin"
                className={`px-3 py-1.5 rounded-md transition flex items-center gap-1.5 ${
                  pathname.startsWith('/staff/admin')
                    ? 'text-slate-900 bg-slate-100 font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Settings className="w-4 h-4 text-slate-700" />
                Admin
              </Link>
            )}

            {/* Agentic Tools (Card 06) */}
            <Link
              href="/staff/agentic-tools"
              className={`px-2.5 py-1.5 rounded-md transition-colors flex items-center gap-1.5 text-xs font-bold ${
                pathname === '/staff/agentic-tools'
                  ? 'text-white bg-slate-900 border border-slate-900'
                  : 'text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-orange-600" />
              <span>Agentic Tools 06</span>
            </Link>

            {/* HackFusion Multi-Agent & Observability Hub */}
            <Link
              href="/agents"
              className={`px-2.5 py-1.5 rounded-md transition-colors flex items-center gap-1.5 text-xs font-bold ${
                pathname === '/agents'
                  ? 'text-amber-950 bg-amber-100 border border-amber-300'
                  : 'text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200'
              }`}
            >
              <Bot className="w-3.5 h-3.5 text-amber-700" />
              <span>Agent 2 & 3 Studio</span>
            </Link>

            <Link
              href="/trace"
              className={`px-2.5 py-1.5 rounded-md transition-colors flex items-center gap-1.5 text-xs font-bold ${
                pathname === '/trace'
                  ? 'text-white bg-slate-800 border border-slate-800'
                  : 'text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-[#15803D]" />
              <span>Live Trace</span>
            </Link>
          </nav>

          {/* User Profile & Notifications */}
          <div className="flex items-center gap-2">
            {/* Notification Bell */}
            <Link
              href="/citizen/notifications"
              className="relative p-2 rounded-full text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              title="Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 bg-red-600 text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </Link>

            {/* Language Switcher */}
            <div className="hidden sm:block">
              <LanguageSwitcher />
            </div>

            {/* User Session Pill & Login Link */}
            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-slate-200">
              <Link
                href="/login"
                className="flex items-center gap-2 px-2.5 py-1 rounded-lg hover:bg-slate-100 transition-colors border border-transparent hover:border-slate-200"
                title="Switch User / Admin Login"
              >
                <div className="text-right">
                  <div className="text-xs font-bold text-slate-800 truncate max-w-[130px]">
                    {user?.name || 'Citizen'}
                  </div>
                  <div className="text-[10px] font-semibold text-orange-700 uppercase tracking-wider">
                    {role.replace('_', ' ')}
                  </div>
                </div>
                <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
                  <User className="w-4 h-4" />
                </div>
              </Link>

              <Link
                href="/login"
                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white flex items-center gap-1 shadow-sm transition-colors"
                title="Unified User & Admin Login"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Login</span>
              </Link>
            </div>

            {/* Mobile menu toggle */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 pt-3 pb-6 space-y-2">
          <div className="pb-2 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs text-slate-500 font-semibold">भाषा / Language:</span>
            <LanguageSwitcher />
          </div>
          <form onSubmit={handleTrackSubmit} className="mb-3">
            <input
              type="text"
              value={trackId}
              onChange={(e) => setTrackId(e.target.value)}
              placeholder="Track Token (MH-MC-2026-XXXXX)..."
              className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2"
            />
          </form>

          <Link
            href="/login"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-bold text-orange-600 bg-orange-50 hover:bg-orange-100 flex items-center justify-between"
          >
            <span>Login / प्रवेश (User & Admin)</span>
            <LogIn className="w-4 h-4" />
          </Link>

          <Link
            href="/citizen/chat"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 flex items-center justify-between"
          >
            <span>💬 AI Chatbot (संभाषण सहाय्यक)</span>
            <Bot className="w-4 h-4 text-emerald-600" />
          </Link>

          <Link
            href="/agents"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 flex items-center justify-between"
          >
            <span>🤖 Agent 2 & 3 Command Studio</span>
            <Bot className="w-4 h-4 text-amber-600" />
          </Link>

          <Link
            href="/trace"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-bold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 flex items-center justify-between"
          >
            <span>📊 Live Agentic Trace Hub</span>
            <Layers className="w-4 h-4 text-indigo-600" />
          </Link>

          <Link
            href="/"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Home / मुख्यपृष्ठ
          </Link>
          <Link
            href="/citizen/new"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-medium text-orange-600 hover:bg-orange-50"
          >
            + Submit Grievance / तक्रार नोंदवा
          </Link>
          <Link
            href="/citizen/complaints"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            My Complaints / माझ्या तक्रारी
          </Link>
          <Link
            href="/staff/grievance-desk"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-medium text-blue-700 hover:bg-blue-50"
          >
            Grievance Desk / तक्रार निवारण कक्ष
          </Link>
          <Link
            href="/staff/supervisor"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-medium text-indigo-700 hover:bg-indigo-50"
          >
            Department Supervisor / विभाग प्रमुख
          </Link>
          <Link
            href="/staff/field-officer"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-medium text-teal-700 hover:bg-teal-50"
          >
            Field Officer / क्षेत्रीय तपासणी
          </Link>
          <Link
            href="/staff/senior-officer"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-medium text-rose-700 hover:bg-rose-50"
          >
            Senior Officer / वरिष्ठ आढावा
          </Link>
          <Link
            href="/staff/admin"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-medium text-slate-800 hover:bg-slate-100"
          >
            Admin Dashboard / प्रशासक
          </Link>
          <Link
            href="/staff/agentic-tools"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-md text-sm font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 flex items-center justify-between"
          >
            <span>Agentic Tools 06 (स्वायत्त कृती)</span>
            <Zap className="w-4 h-4 text-blue-600" />
          </Link>
        </div>
      )}
    </header>
  );
}
