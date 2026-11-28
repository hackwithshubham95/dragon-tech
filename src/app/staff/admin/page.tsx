'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { DEMO_ACCOUNTS, ROLE_LABELS } from '@/lib/auth';
import {
  Settings,
  Building2,
  FolderTree,
  Users,
  Clock,
  Shield,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Plus,
  Zap,
} from 'lucide-react';

interface Department {
  id: string;
  name: string;
  code: string;
  contact_email: string;
  is_active: boolean;
  zones: Array<{ id: string; name: string; zone_code: string }>;
  categories: Array<{ id: string; name: string; slug: string; default_priority: string; default_sla_hours: number }>;
}

export default function AdminPage() {
  const { user } = useAuth();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'DEPTS' | 'CATEGORIES' | 'USERS' | 'SLA'>('DEPTS');

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/departments');
      if (res.ok) {
        const data = await res.json();
        setDepartments(data.departments || []);
      }
    } catch (e) {
      console.error('Failed to load admin settings', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900 text-white text-xs font-bold mb-1">
            <Settings className="w-3.5 h-3.5 text-amber-400" />
            प्रशासकीय नियंत्रण कक्ष
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            Municipal System Administration & Governance
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Configure departments, service categories, role privileges, and SLA citizen charter thresholds
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Link
            href="/staff/agentic-tools"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition"
          >
            <Zap className="w-3.5 h-3.5 text-amber-300" />
            <span>Agentic Tools 06 Console</span>
          </Link>
          <button
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
          >
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap border-b border-slate-200 gap-2 sm:gap-4">
        {[
          { key: 'DEPTS', label: 'Departments & Wards', icon: Building2 },
          { key: 'CATEGORIES', label: 'Complaint Categories', icon: FolderTree },
          { key: 'USERS', label: 'Users & Roles (7 Roles)', icon: Users },
          { key: 'SLA', label: 'SLA Rules & Policies', icon: Clock },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key as any)}
              className={`pb-3 px-2 text-xs font-bold transition flex items-center gap-1.5 border-b-2 ${
                isActive
                  ? 'border-orange-600 text-orange-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Departments */}
      {activeTab === 'DEPTS' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900">
              5 Active Municipal Redressal Departments
            </h3>
            <span className="text-xs text-slate-500">
              Configured for Simulated Maharashtra Nagarpalika
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {departments.map((d) => (
              <div key={d.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold bg-slate-100 text-slate-800 px-2 py-0.5 rounded border border-slate-200">
                    {d.code}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                    Active
                  </span>
                </div>

                <div>
                  <h4 className="font-bold text-slate-900 text-sm">{d.name}</h4>
                  <p className="text-xs text-slate-500 mt-1">{d.contact_email}</p>
                </div>

                <div className="border-t border-slate-100 pt-3 text-xs space-y-1">
                  <span className="font-semibold text-slate-700 block">Wards / Zones:</span>
                  <div className="flex flex-wrap gap-1">
                    {d.zones.map((z) => (
                      <span
                        key={z.id}
                        className="text-[10px] bg-slate-50 border border-slate-200 px-2 py-0.5 rounded text-slate-700"
                      >
                        {z.name}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: Categories */}
      {activeTab === 'CATEGORIES' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900">
              Official Complaint Categories & Baseline SLA Hours
            </h3>
            <span className="text-xs text-slate-500">10 Municipal Categories</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Category Name</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Default Priority</th>
                  <th className="py-3 px-4">SLA Deadline Hours</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {departments.flatMap((d) =>
                  d.categories.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-4 font-bold text-slate-900">{c.name}</td>
                      <td className="py-3.5 px-4 text-blue-700 font-semibold">{d.name} ({d.code})</td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`font-semibold ${
                            c.default_priority === 'CRITICAL'
                              ? 'text-red-600 font-bold'
                              : c.default_priority === 'HIGH'
                              ? 'text-orange-600'
                              : 'text-slate-700'
                          }`}
                        >
                          {c.default_priority}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-800">
                        {c.default_sla_hours} Hours
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          Enforced
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Users & Roles */}
      {activeTab === 'USERS' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100">
              <h3 className="font-bold text-sm text-slate-900">
                Configured Demo Accounts Across 7 Municipal Roles
              </h3>
              <p className="text-xs text-slate-500">
                Use top Role Switcher or credentials below to authenticate as any municipal role
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4">Role Key</th>
                    <th className="py-3 px-4">Officer / User Name</th>
                    <th className="py-3 px-4">Login Email</th>
                    <th className="py-3 px-4">Role Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {DEMO_ACCOUNTS.map((acc) => {
                    const rMeta = ROLE_LABELS[acc.role];
                    return (
                      <tr key={acc.role} className="hover:bg-slate-50/80 transition">
                        <td className="py-3.5 px-4 font-mono font-bold text-orange-700">
                          {acc.role}
                        </td>
                        <td className="py-3.5 px-4 font-bold text-slate-900">{acc.name}</td>
                        <td className="py-3.5 px-4 font-mono text-slate-600">{acc.email}</td>
                        <td className="py-3.5 px-4 text-slate-500 max-w-xs">{rMeta?.desc}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SLA Rules & Policies */}
      {activeTab === 'SLA' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900">
                  Nagarpalika Citizen Charter (नागरी सनद) SLA Policy Rules
                </h3>
                <p className="text-xs text-slate-500">
                  Mandatory escalation timers enacted under Maharashtra Municipal Redressal Act
                </p>
              </div>
              <span className="text-xs font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                Active Policy v2026.1
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <span className="font-bold text-slate-800 block">Dangerous Pole / Electrocution</span>
                <p className="text-slate-600">Immediate 6-hour emergency SLA with auto-escalation to Senior Officer.</p>
                <span className="font-mono text-rose-700 font-bold block">Resolution: 6h • Escalation: 2h</span>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <span className="font-bold text-slate-800 block">Potable Water Mains Rupture</span>
                <p className="text-slate-600">12-hour high priority SLA with rapid plumber gang mobilization.</p>
                <span className="font-mono text-indigo-700 font-bold block">Resolution: 12h • Escalation: 6h</span>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <span className="font-bold text-slate-800 block">Solid Waste Missed Collection</span>
                <p className="text-slate-600">24-hour resolution SLA with door-to-door reserve ghanta-gadi dispatch.</p>
                <span className="font-mono text-amber-700 font-bold block">Resolution: 24h • Escalation: 18h</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

