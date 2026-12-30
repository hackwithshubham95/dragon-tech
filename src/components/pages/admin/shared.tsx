'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Lock, RefreshCw } from 'lucide-react';
import { apiGet, type Grievance } from '@/lib/ui-api';
import { useAuth } from '@/context/AuthContext';
import { canAccess, canonicalRole, defaultDashboardForDesignation, type ModuleId } from '@/lib/roles';
import { GButton, GEmpty, Panel } from '@/components/gov-ui';
import { Button, Card, EmptyState, ErrorNote, SkeletonRows } from '@/components/ui';

export function AccessGate({ module, children }: { module: ModuleId; children: ReactNode }) {
  const { designation } = useAuth();
  if (designation === 'citizen' || !canAccess(designation, module)) {
    const label = designation === 'citizen' ? 'Citizen' : canonicalRole(designation).label;
    const homeHref = designation === 'citizen' ? '/' : defaultDashboardForDesignation(designation);
    return (
      <Panel>
        <GEmpty
          icon={<Lock className="w-5 h-5" />}
          title="This module is outside your role scope"
          hint={`The ${label} role does not carry rights for this console. Request elevation from the Administrator.`}
          action={
            <Link href={homeHref}>
              <GButton variant="outline">Go to my workspace</GButton>
            </Link>
          }
        />
      </Panel>
    );
  }
  return <>{children}</>;
}

export function PageHead({
  title,
  subtitle,
  icon,
  onRefresh,
  loading,
  right,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  onRefresh?: () => void;
  loading?: boolean;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
      <div className="flex items-start gap-3 min-w-0">
        {icon && <div className="w-10 h-10 rounded-xl bg-[#0F172A] text-orange-500 grid place-items-center shrink-0">{icon}</div>}
        <div className="min-w-0">
          <h1 className="text-[20px] sm:text-[23px] font-bold text-slate-900 tracking-tight leading-tight">{title}</h1>
          {subtitle && <p className="text-[12.5px] text-slate-500 mt-1 max-w-3xl">{subtitle}</p>}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {right}
        {onRefresh && (
          <GButton variant="outline" onClick={onRefresh} loading={loading}>
            <RefreshCw className="w-3.5 h-3.5" />
          </GButton>
        )}
      </div>
    </div>
  );
}

export function useCases(params: Record<string, unknown>) {
  const [rows, setRows] = useState<Grievance[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const key = JSON.stringify(params);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const data = await apiGet<Grievance[]>('grievances', JSON.parse(key));
      setRows(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load cases');
    } finally {
      setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    load();
  }, [load]);

  return { rows, loading, err, reload: load, setRows };
}

export function QueueState({
  loading,
  err,
  empty,
  onRetry,
  children,
  emptyIcon,
  emptyTitle,
  emptyHint,
}: {
  loading: boolean;
  err: string;
  empty: boolean;
  onRetry: () => void;
  children: ReactNode;
  emptyIcon?: ReactNode;
  emptyTitle: string;
  emptyHint?: string;
}) {
  if (loading) return <SkeletonRows n={4} />;
  if (err) return <ErrorNote message={err} onRetry={onRetry} />;
  if (empty)
    return (
      <Card>
        <EmptyState icon={emptyIcon} title={emptyTitle} hint={emptyHint} action={<Button variant="outline" onClick={onRetry}>Refresh</Button>} />
      </Card>
    );
  return <>{children}</>;
}
