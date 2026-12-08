'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileSearch, Ruler } from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import { useAuth } from '@/context/AuthContext';
import { fetchGovDashboard, type GovDashboardPayload } from '@/lib/gov-client';
import { fmtMoney } from '@/lib/gov-ui-helpers';
import { GButton, GEmpty, GError, GLoading, Panel, PageTitle, StateBadge } from '@/components/gov-ui';

export default function EstimateReviewPage() {
  const { user } = useAuth();
  const [data, setData] = useState<GovDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchGovDashboard());
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load inspections');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const items = data?.inspections || [];

  const transition = async (complaintId: string, toState: string, remarks: string) => {
    setBusyId(complaintId);
    try {
      await fetch(`/api/complaints/${complaintId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toState,
          actorId: user?.id || 'senior-officer-demo',
          actorRole: user?.role || 'DEPARTMENT_SUPERVISOR',
          remarks,
        }),
      });
      await load();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminShell>
      {loading ? (
        <GLoading rows={4} />
      ) : (
        <div className="space-y-5">
          <PageTitle
            title="Technical Estimate Review"
            sub="Verify field inspection findings and cost estimates before routing to Senior Officer sanction."
            icon={<Ruler className="w-5 h-5" />}
          />

          {err && <GError message={err} onRetry={load} />}

          {items.length === 0 ? (
            <Panel>
              <GEmpty icon={<FileSearch className="w-6 h-6" />} title="No estimates awaiting review" hint="Field inspection reports appear here." />
            </Panel>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {items.map((ins: any) => (
                <Panel key={ins.id} className="p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold bg-slate-100 px-2 py-0.5 rounded text-slate-800">
                      {ins.complaint?.complaint_id || ins.complaint_id}
                    </span>
                    <StateBadge tone={ins.severity === 'CRITICAL' ? 'red' : 'amber'}>{ins.severity}</StateBadge>
                  </div>
                  <p className="text-[14px] font-bold text-slate-900">{ins.complaint?.description || ins.findings}</p>
                  <div className="text-[12.5px] text-slate-600 space-y-1">
                    <p>
                      <span className="font-semibold text-slate-800">Findings:</span> {ins.findings}
                    </p>
                    {ins.materials_required && (
                      <p>
                        <span className="font-semibold text-slate-800">Materials:</span> {ins.materials_required}
                      </p>
                    )}
                    <p>
                      <span className="font-semibold text-slate-800">Estimated Cost:</span>{' '}
                      <span className="font-bold text-orange-600">{fmtMoney(ins.estimated_cost)}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                    <GButton
                      variant="success"
                      loading={busyId === ins.complaint_id}
                      onClick={() => transition(ins.complaint_id, 'APPROVAL_PENDING', 'Technical estimate verified & recommended for financial sanction.')}
                    >
                      Recommend for Sanction
                    </GButton>
                    <GButton
                      variant="outline"
                      loading={busyId === ins.complaint_id}
                      onClick={() => transition(ins.complaint_id, 'INSPECTION_PENDING', 'Returned to field engineer for scope/rate revision.')}
                    >
                      Return for Revision
                    </GButton>
                  </div>
                </Panel>
              ))}
            </div>
          )}
        </div>
      )}
    </AdminShell>
  );
}
