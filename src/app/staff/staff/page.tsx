'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Search, ShieldCheck, UserPlus, Users, X } from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import AdminAccountForm from '@/components/AdminAccountForm';
import { fetchGovDashboard, type GovDashboardPayload } from '@/lib/gov-client';
import { allowedModules, MODULES, STATUTORY_ROLES } from '@/lib/gov-roles';
import { GButton, GInput, GLoading, Panel, PanelHead, PageTitle, StateBadge } from '@/components/gov-ui';

export default function StaffRbacPage() {
  const [data, setData] = useState<GovDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [create, setCreate] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchGovDashboard());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const staff = data?.staff || [];
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return staff;
    return staff.filter((s) => `${s.name} ${s.email} ${s.role} ${s.department_name}`.toLowerCase().includes(t));
  }, [staff, q]);

  const roleCounts = useMemo(() => {
    const m: Record<string, number> = {};
    staff.forEach((s) => {
      m[s.role] = (m[s.role] || 0) + 1;
    });
    return m;
  }, [staff]);

  const matrixModules = MODULES.slice(0, 7);

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={5} />
      ) : (
        <div className="space-y-5">
          <PageTitle
            title="Staff Directory & 7-Role RBAC"
            sub="Municipal workforce across seven statutory posts with ward beat mapping and console account provisioning."
            icon={<Users className="w-5 h-5" />}
            right={
              <GButton variant="accent" onClick={() => setCreate(true)}>
                <UserPlus className="w-3.5 h-3.5" /> Create account
              </GButton>
            }
          />

          {/* 7 Statutory Tier Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {STATUTORY_ROLES.map((r) => (
              <Panel key={r.id} className="p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">TIER {r.rank}</p>
                <p className="text-[13px] font-bold text-slate-900 mt-0.5 truncate">{r.label}</p>
                <p className="text-[11px] text-slate-500 mt-1">{roleCounts[r.id] || 0} on roll</p>
              </Panel>
            ))}
          </div>

          <div className="grid xl:grid-cols-[1.1fr_1fr] gap-4">
            {/* Officer Directory */}
            <Panel>
              <PanelHead
                title="Officer directory"
                sub="Active municipal officials across all departments."
                icon={<Users className="w-4 h-4" />}
                right={
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <GInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search..." className="pl-8 h-8 w-44 text-xs" />
                  </div>
                }
              />
              <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
                {filtered.map((s) => (
                  <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-[#0F172A] text-white grid place-items-center text-xs font-bold shrink-0">
                        {s.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-slate-900 truncate">{s.name}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {s.role} · {s.department_code} · {s.email}
                        </p>
                      </div>
                    </div>
                    <StateBadge tone={s.is_available ? 'green' : 'amber'}>{s.is_available ? 'Active' : 'On Leave'}</StateBadge>
                  </div>
                ))}
              </div>
            </Panel>

            {/* RBAC Permission Matrix */}
            <Panel>
              <PanelHead
                title="RBAC permission matrix"
                sub="Console modules unlocked per statutory post."
                icon={<ShieldCheck className="w-4 h-4" />}
              />
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11.5px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[9.5px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 font-bold">Role</th>
                      {matrixModules.map((m) => (
                        <th key={m.id} className="px-2 py-2.5 font-bold text-center">
                          {m.label.split(' ')[0]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {STATUTORY_ROLES.map((r) => {
                      const allowed = allowedModules(r.id);
                      return (
                        <tr key={r.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-bold text-slate-800">{r.label}</td>
                          {matrixModules.map((m) => (
                            <td key={m.id} className="px-2 py-2.5 text-center">
                              {allowed.includes(m.id) ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 inline" />
                              ) : (
                                <X className="w-3.5 h-3.5 text-slate-300 inline" />
                              )}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>

          <AdminAccountForm open={create} onClose={() => setCreate(false)} onCreated={load} />
        </div>
      )}
    </AdminShell>
  );
}
