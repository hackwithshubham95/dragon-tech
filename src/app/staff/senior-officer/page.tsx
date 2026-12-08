'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert, Stamp } from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import SanctionDrawer from '@/components/SanctionDrawer';
import { useAuth } from '@/context/AuthContext';
import { fetchGovDashboard, type GovDashboardPayload } from '@/lib/gov-client';
import { fmtMoney, redressalState, type UiGrievance } from '@/lib/gov-ui-helpers';
import { GButton, GLoading, Kpi, Panel, PanelHead, PageTitle, StateBadge } from '@/components/gov-ui';

export default function SeniorOfficerPage() {
  const { user } = useAuth();
  const [data, setData] = useState<GovDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [sanction, setSanction] = useState<UiGrievance | null>(null);
  const [toast, setToast] = useState('');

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

  const cases = data?.grievances || [];
  const approvals = cases.filter((g) => g.rawStatus === 'APPROVAL_PENDING');
  const sensitive = cases.filter((g) => g.sensitive_flag || g.rawStatus === 'HUMAN_REVIEW_REQUIRED');
  const escalated = cases.filter((g) => g.rawStatus === 'ESCALATED' || g.urgency === 'EMERGENCY');

  const approveReview = async (id: string) => {
    await fetch(`/api/complaints/${id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toState: 'ASSIGNED',
        actorId: user?.id || 'senior-officer-demo',
        actorRole: 'SENIOR_OFFICER',
        remarks: 'Senior Officer completed sensitive human review and cleared assignment.',
      }),
    });
    setToast('Human review approved & routed');
    load();
  };

  return (
    <AdminShell titleOverride="Senior Officer · Sanctions & Escalations" subOverride="Executive sanctions, statutory human review & emergency escalations">
      {loading ? (
        <GLoading rows={5} />
      ) : (
        <div className="space-y-5">
          <PageTitle
            title="Executive Sanctions & Escalation Desk"
            sub="Senior Municipal Commissioner control desk for financial approvals > ₹25,000, sensitive human reviews, and SLA escalations."
            icon={<ShieldAlert className="w-5 h-5" />}
            right={
              <GButton variant="outline" onClick={load}>
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </GButton>
            }
          />

          {toast && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-4 py-2.5 text-[12.5px] font-semibold">
              {toast}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <Kpi label="Awaiting Sanction" value={approvals.length} tone="indigo" icon={<Stamp className="w-4 h-4" />} />
            <Kpi label="Sensitive / Human Review" value={sensitive.length} tone="amber" icon={<ShieldAlert className="w-4 h-4" />} />
            <Kpi label="Escalated / Emergency" value={escalated.length} tone="red" icon={<AlertTriangle className="w-4 h-4" />} />
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <Panel>
              <PanelHead title="Work Order Sanctions (> ₹25k)" icon={<Stamp className="w-4 h-4" />} />
              <div className="divide-y divide-slate-100">
                {approvals.map((g) => (
                  <div key={g.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-bold text-slate-600">{g.token}</span>
                      <p className="text-[13px] font-bold text-slate-900 truncate">{g.title}</p>
                      <p className="text-[11.5px] text-orange-600 font-semibold">{fmtMoney(g.estimated_cost || 185000)}</p>
                    </div>
                    <GButton size="xs" variant="accent" onClick={() => setSanction(g)}>
                      Review &amp; Sign
                    </GButton>
                  </div>
                ))}
                {approvals.length === 0 && <p className="p-6 text-center text-xs text-slate-500">No pending financial sanctions.</p>}
              </div>
            </Panel>

            <Panel>
              <PanelHead title="Mandatory Sensitive Human Review" icon={<ShieldAlert className="w-4 h-4" />} />
              <div className="divide-y divide-slate-100">
                {sensitive.map((g) => {
                  const st = redressalState(g);
                  return (
                    <div key={g.id} className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-slate-600">{g.token}</span>
                          <StateBadge tone={st.tone}>{st.label}</StateBadge>
                        </div>
                        <p className="text-[13px] font-bold text-slate-900 truncate mt-1">{g.title}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {g.rawStatus === 'HUMAN_REVIEW_REQUIRED' && (
                          <GButton size="xs" variant="success" onClick={() => approveReview(g.id)}>
                            <CheckCircle2 className="w-3.5 h-3.5" /> Clear Review
                          </GButton>
                        )}
                        <Link href={`/citizen/complaints/${g.token}`}>
                          <GButton size="xs" variant="outline">File</GButton>
                        </Link>
                      </div>
                    </div>
                  );
                })}
                {sensitive.length === 0 && <p className="p-6 text-center text-xs text-slate-500">No sensitive human reviews pending.</p>}
              </div>
            </Panel>
          </div>

          <SanctionDrawer grievance={sanction} onClose={() => setSanction(null)} onDecided={(m) => { setToast(m); load(); }} />
        </div>
      )}
    </AdminShell>
  );
}
