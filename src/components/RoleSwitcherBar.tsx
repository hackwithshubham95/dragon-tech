'use client';

import React from 'react';
import { useAuth } from '@/context/AuthContext';
import { ROLE_LABELS, UserSession } from '@/lib/auth';
import { ShieldCheck, UserCheck, RefreshCw, AlertCircle } from 'lucide-react';
import Link from 'next/link';

const ROLES = [
  { key: 'CITIZEN', label: 'नागरिक / Citizen', color: 'bg-emerald-600 hover:bg-emerald-700' },
  { key: 'CFC_CLERK', label: 'CFC कारकून / Clerk', color: 'bg-amber-600 hover:bg-amber-700' },
  { key: 'GRIEVANCE_DESK_OPERATOR', label: 'तक्रार निवारण कक्ष / Desk', color: 'bg-blue-600 hover:bg-blue-700' },
  { key: 'DEPARTMENT_SUPERVISOR', label: 'विभाग प्रमुख / Supervisor', color: 'bg-indigo-600 hover:bg-indigo-700' },
  { key: 'FIELD_OFFICER', label: 'अभियंता / Field Officer', color: 'bg-teal-600 hover:bg-teal-700' },
  { key: 'SENIOR_OFFICER', label: 'अतिरिक्त आयुक्त / Senior', color: 'bg-rose-700 hover:bg-rose-800' },
  { key: 'ADMIN', label: 'प्रशासक / Admin', color: 'bg-slate-800 hover:bg-slate-900' },
];

export default function RoleSwitcherBar() {
  const { user, switchRole, loading } = useAuth();

  return (
    <div className="bg-slate-900 text-white border-b border-slate-800 text-xs py-2 px-3 sm:px-6">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            LIVE SYSTEM ACTIVE
          </span>
          <span className="hidden sm:inline text-slate-300 font-medium">
            महाराष्ट्र शासन • नागरी तक्रार निवारण व सेवा हक्क प्रणाली
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <span className="text-slate-400 mr-1 font-medium">Switch Active Role:</span>
          {ROLES.map((r) => {
            const isActive = user?.role === r.key;
            return (
              <button
                key={r.key}
                onClick={() => switchRole(r.key)}
                disabled={loading}
                className={`px-2 py-1 rounded transition text-[11px] font-medium flex items-center gap-1 ${
                  isActive
                    ? 'bg-amber-400 text-slate-950 font-bold shadow-sm ring-1 ring-amber-300'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white border border-slate-700'
                }`}
                title={`Switch session to ${r.label}`}
              >
                {isActive && <UserCheck className="w-3 h-3 text-slate-950" />}
                {r.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

