'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgeIndianRupee,
  CheckSquare,
  Landmark,
  ReceiptText,
  Scale,
  Stamp,
} from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import SanctionDrawer from '@/components/SanctionDrawer';
import { fetchGovDashboard, type GovDashboardPayload } from '@/lib/gov-client';
import { fmtMoney, type UiGrievance } from '@/lib/gov-ui-helpers';
import {
  GButton,
  GEmpty,
  GError,
  GLoading,
  Kpi,
  Panel,
  PanelHead,
  PageTitle,
  StateBadge,
} from '@/components/gov-ui';

export default function SanctionsLedgerPage() {
  const [data, setData] = useState<GovDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [drawerCase, setDrawerCase] = useState<UiGrievance | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      setData(await fetchGovDashboard());
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load financial ledger');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const cases = data?.grievances || [];
  const approvals = data?.approvals || [];

  const queue = useMemo(
    () => cases.filter((g) => g.rawStatus === 'APPROVAL_PENDING' || g.rawStatus === 'ACTION_PLANNED'),
    [cases]
  );

  const totalPendingValue = queue.reduce((acc, g) => acc + (g.estimated_cost || 125000), 0);

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={5} />
      ) : (
        <div className="space-y-5">
          <PageTitle
            title="Sanctions & Financial Ledger"
            sub="Work orders above ₹25,000 requiring Senior Officer approval, DSR rate scrutiny and expenditure tracking."
            icon={<Landmark className="w-5 h-5" />}
          />

          {toast && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-4 py-2.5 text-[12.5px] font-semibold">
              {toast}
            </div>
          )}
          {err && <GError message={err} onRetry={load} />}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Pending Sanctions" value={queue.length} delta="awaiting executive order" tone="indigo" icon={<Stamp className="w-4 h-4" />} />
            <Kpi label="Locked Value" value={fmtMoney(totalPendingValue)} delta="above ₹25k threshold" tone="amber" icon={<BadgeIndianRupee className="w-4 h-4" />} />
            <Kpi label="Total Approvals" value={approvals.length} delta="sanction decisions recorded" tone="green" icon={<CheckSquare className="w-4 h-4" />} />
            <Kpi label="Sanctioned Budget" value={fmtMoney(data?.analytics.sanctionedBudget)} delta="FY 2026 municipal works" icon={<Scale className="w-4 h-4" />} />
          </div>

          <Panel>
            <PanelHead
              title="Sanction Review Queue"
              sub="Click any work estimate to verify materials, L1/L2/L3 contractor quotes, and approve or return."
              icon={<ReceiptText className="w-4 h-4" />}
            />
            <div className="divide-y divide-slate-100">
              {queue.map((g) => (
                <div key={g.id} className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-mono text-[11px] font-bold text-slate-700">{g.token}</span>
                      <StateBadge tone="indigo">{g.rawStatus}</StateBadge>
                      <span className="text-[11px] text-slate-500">{g.department_name}</span>
                    </div>
                    <p className="text-[14px] font-bold text-slate-900 truncate">{g.title}</p>
                    <p className="text-[12px] text-slate-500 mt-0.5">{g.location_text}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="text-[16px] font-bold text-slate-900 tabular-nums">{fmtMoney(g.estimated_cost || 185000)}</p>
                      <p className="text-[11px] text-slate-400">DSR Estimate</p>
                    </div>
                    <GButton variant="accent" onClick={() => setDrawerCase(g)}>
                      Open Sanction File
                    </GButton>
                  </div>
                </div>
              ))}
              {queue.length === 0 && (
                <GEmpty icon={<Stamp className="w-5 h-5" />} title="No pending work order sanctions" hint="Field estimates exceeding ₹25,000 appear here." />
              )}
            </div>
          </Panel>

          <SanctionDrawer
            grievance={drawerCase}
            onClose={() => setDrawerCase(null)}
            onDecided={(m) => {
              setToast(m);
              setTimeout(() => setToast(''), 2800);
              load();
            }}
          />
        </div>
      )}
    </AdminShell>
  );
}
