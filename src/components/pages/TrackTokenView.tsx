'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ScanSearch, Search } from 'lucide-react';
import { apiGet, type Grievance } from '@/lib/ui-api';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/lib/i18n';
import { useMeta } from '@/context/MetaContext';
import { Button, Card, EmptyState, ErrorNote, Input } from '@/components/ui';
import { PriorityBadge, SlaBar, StatusBadge } from '@/components/cases';
import ComplaintRoadmapChart from '@/components/ComplaintRoadmapChart';
import DepartmentSequenceTimeline from '@/components/DepartmentSequenceTimeline';
import { useRealtimeEvents } from '@/lib/use-realtime';
import { fmtDate } from '@/lib/ui-helpers';
import CitizenShell from '@/components/CitizenShell';

export default function TrackTokenView() {
  const { t, pick, lang, tCategory } = useI18n();
  const { user } = useAuth();
  const meta = useMeta();
  const [token, setToken] = useState('');
  const [result, setResult] = useState<Grievance[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const runLookup = async (rawToken: string) => {
    const clean = rawToken.trim();
    if (!clean) return;
    setLoading(true);
    setErr('');
    setResult(null);
    try {
      const rows = await apiGet<Grievance[]>('grievances', { token: clean });
      setResult(rows);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : t('error'));
    } finally {
      setLoading(false);
    }
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    await runLookup(token);
  };

  useRealtimeEvents(
    (ev) => {
      if (result && result.length > 0 && (!ev.complaintToken || ev.complaintToken === result[0].token)) {
        void runLookup(result[0].token);
      }
    },
    { enabled: Boolean(user && result && result.length > 0) }
  );

  return (
    <CitizenShell>
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="text-center">
          <div className="w-14 h-14 rounded-2xl bg-brand text-white grid place-items-center mx-auto mb-4">
            <ScanSearch className="w-7 h-7" />
          </div>
          <h1 className="font-display text-[30px] leading-tight">{t('navTrack')}</h1>
          <p className="text-sm text-muted mt-1.5 max-w-md mx-auto">
            Enter the token printed on your receipt or SMS to see the live stage of the case.
          </p>
        </div>

        <Card className="p-5">
          <form onSubmit={search} className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <Input
                value={token}
                onChange={(e) => setToken(e.target.value.toUpperCase())}
                placeholder={t('trackPlaceholder')}
                className="pl-10 font-mono"
              />
            </div>
            <Button type="submit" loading={loading} size="lg">
              {t('search')}
            </Button>
          </form>
        </Card>

        {!user && (
          <Card className="p-4 border-[#E7D8B6] bg-[#FDF8EC] text-sm text-[#6E4F12] flex flex-wrap items-center justify-between gap-3">
            <span>
              {lang === 'mr'
                ? 'फक्त तुमच्या स्वतःच्या तक्रारी पाहण्यासाठी कृपया साइन इन करा.'
                : lang === 'hi'
                  ? 'केवल अपनी शिकायतें देखने के लिए कृपया साइन इन करें।'
                  : 'Sign in with your citizen account to track your submitted complaint tokens.'}
            </span>
            <Link href="/login">
              <Button size="sm">{t('login')}</Button>
            </Link>
          </Card>
        )}

        {err && <ErrorNote message={err} />}

        {result && result.length === 0 && (
          <Card>
            <EmptyState icon={<ScanSearch className="w-7 h-7" />} title={t('noData')} hint="Check the token and try again." />
          </Card>
        )}

        {result?.map((g) => (
          <Card key={g.id} className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="font-mono text-[12px] font-bold text-brand bg-brand-50 px-2.5 py-1 rounded-lg">{g.token}</span>
              <StatusBadge status={g.status} />
              <PriorityBadge priority={g.priority} />
            </div>
            <h2 className="font-display text-xl leading-snug">
              {(lang === 'mr' && g.title_mr) || (lang === 'hi' && g.title_hi) || g.title}
            </h2>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted mt-2">
              <span>{tCategory(g.category)}</span>
              <span>{meta.wardName(g.ward_id, pick)}</span>
              <span>{meta.deptName(g.department_id, pick)}</span>
              <span>
                {t('slaPromise')}: {fmtDate(g.due_at)}
              </span>
            </div>
            <div className="mt-5">
              <SlaBar g={g} />
            </div>
            <div className="mt-5">
              <ComplaintRoadmapChart
                variant="stepper8"
                grievanceId={g.id}
                token={g.token}
                status={g.status}
                rawStatus={g.raw_status}
                stage={g.stage}
                assignedTo={g.assigned_to}
                departmentName={meta.deptName(g.department_id, pick)}
                estimatedCost={g.estimated_cost}
                createdAt={g.created_at}
                updatedAt={g.updated_at}
                dueAt={g.due_at}
                resolvedAt={g.resolved_at}
                closedAt={g.closed_at}
                onLiveSync={(updated) =>
                  setResult((prev) =>
                    prev ? prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)) : prev
                  )
                }
              />
            </div>
            <div className="mt-5">
              <DepartmentSequenceTimeline complaintIdOrToken={g.token} showPhotos={true} />
            </div>
            <Link href={`/g/${g.id}`} className="inline-block mt-4">
              <Button variant="outline">
                {t('view')} <ArrowRight className="w-4 h-4" />
              </Button>
            </Link>
          </Card>
        ))}
      </div>
    </CitizenShell>
  );
}
