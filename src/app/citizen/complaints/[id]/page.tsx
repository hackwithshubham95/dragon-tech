'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  MapPin,
  RotateCcw,
  Shield,
  Star,
  UserRound,
} from 'lucide-react';
import CitizenShell from '@/components/CitizenShell';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/lib/i18n-ui';
import { Button, Card, ErrorNote, Spinner, Textarea, cx } from '@/components/ui';
import { PriorityBadge, SlaBar, StageTrack, StatusBadge, TimelineList } from '@/components/cases';
import { fmtDate, mapRawStatusToSimple, mapRawStatusToStage, type UiGrievance } from '@/lib/gov-ui-helpers';
import { getAvailableNextStates, STATE_METADATA, ComplaintState } from '@/lib/state-machine';

export default function ComplaintDetailPage() {
  const params = useParams();
  const id = params?.id as string;
  const { t } = useI18n();
  const { user } = useAuth();

  const [complaint, setComplaint] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setErr('');
    try {
      const res = await fetch(`/api/complaints/${id}`);
      if (!res.ok) throw new Error('Complaint not found or invalid identifier');
      const data = await res.json();
      setComplaint(data.complaint);
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('error'));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    load();
  }, [load]);

  const sendTransition = async (targetState: string, remarksText: string) => {
    if (!complaint) return;
    setBusy(true);
    setErr('');
    try {
      const res = await fetch(`/api/complaints/${complaint.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toState: targetState,
          actorId: user?.id || 'citizen-demo-1',
          actorRole: user?.role || 'CITIZEN',
          remarks: remarksText,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed');
      setComment('');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <CitizenShell>
        <Spinner label={t('loading')} />
      </CitizenShell>
    );
  }

  if (!complaint) {
    return (
      <CitizenShell>
        <Card className="p-8 text-center">
          <p className="font-display text-xl">{t('noData')}</p>
          <Link href="/citizen/complaints" className="inline-block mt-4">
            <Button variant="outline">{t('back')}</Button>
          </Link>
        </Card>
      </CitizenShell>
    );
  }

  const uiG: UiGrievance = {
    id: complaint.id,
    token: complaint.complaint_id,
    title: complaint.description,
    description: complaint.description,
    category: complaint.category,
    status: mapRawStatusToSimple(complaint.status),
    rawStatus: complaint.status,
    stage: mapRawStatusToStage(complaint.status),
    priority: (complaint.priority || 'MEDIUM').toLowerCase(),
    urgency: complaint.urgency || 'MEDIUM',
    department_id: complaint.department_id,
    department_code: complaint.department?.code || 'GEN',
    department_name: complaint.department?.name || 'Municipal Dept',
    ward_id: complaint.zone_id || '',
    ward_code: complaint.zone?.zone_code || 'WARD-01',
    ward_name: complaint.zone?.name || complaint.location,
    location_text: complaint.location,
    citizen_id: complaint.citizen_id,
    citizen_name: complaint.citizen?.name || 'Citizen',
    citizen_phone: complaint.citizen?.phone || '',
    assigned_to: complaint.assigned_officer?.user?.name || null,
    sensitive_flag: complaint.sensitive_flag,
    identity_protection_flag: complaint.identity_protection_flag,
    confidence_score: complaint.confidence_score ?? 0.9,
    sla_hours: Math.max(
      12,
      Math.round((new Date(complaint.sla_deadline).getTime() - new Date(complaint.created_at).getTime()) / 3600000)
    ),
    due_at: complaint.sla_deadline,
    created_at: complaint.created_at,
    updated_at: complaint.updated_at,
    resolved_at: null,
    closed_at: null,
    estimated_cost: 0,
    root_incident_code: complaint.root_incident?.incident_code || null,
    escalation_level: complaint.status === 'ESCALATED' ? 1 : 0,
    upvotes: 1,
    channel: 'web',
  };

  const timelineEvents = (complaint.events || []).map((ev: any) => ({
    id: ev.id,
    action: ev.event_type,
    actor_name: ev.actor_role || 'System',
    actor_role: ev.actor_role || 'SYSTEM',
    remarks: ev.description,
    created_at: ev.created_at,
  }));

  const canRate = ['RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED'].includes(complaint.status);
  const nextStates = getAvailableNextStates(complaint.status as ComplaintState, (user?.role || 'CITIZEN') as any);

  return (
    <CitizenShell>
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <Link href="/citizen/complaints" className="inline-flex items-center gap-1.5 text-[13px] font-bold text-muted hover:text-brand">
            <ArrowLeft className="w-4 h-4" /> {t('navMine')}
          </Link>
          <Link href={`/citizen/complaints/${complaint.complaint_id}/trace`} className="text-[12.5px] font-bold text-brand hover:underline">
            View Decision Trace &rarr;
          </Link>
        </div>

        {err && <ErrorNote message={err} onRetry={load} retryLabel={t('retry')} />}

        <Card className="p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="font-mono text-[12px] font-bold text-brand bg-brand-50 px-2.5 py-1 rounded-lg">
              {complaint.complaint_id}
            </span>
            <StatusBadge status={uiG.status} />
            <PriorityBadge priority={uiG.priority} />
            {complaint.sensitive_flag && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-danger-50 text-danger border border-[#EFC6BE]">
                <Shield className="w-3 h-3" /> Sensitive · Protected Identity
              </span>
            )}
          </div>

          <h1 className="font-display text-2xl sm:text-[28px] leading-snug">{complaint.category}</h1>
          <p className="text-[15px] text-muted mt-2 leading-relaxed">{complaint.description}</p>

          <div className="flex flex-wrap gap-x-5 gap-y-2 mt-4 pt-4 border-t border-line text-[13px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-brand" /> {complaint.location}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-brand" /> {complaint.department?.name}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock className="w-4 h-4 text-brand" /> SLA: {fmtDate(complaint.sla_deadline)}
            </span>
            {uiG.assigned_to && (
              <span className="inline-flex items-center gap-1.5">
                <UserRound className="w-4 h-4 text-brand" /> {uiG.assigned_to}
              </span>
            )}
          </div>

          <div className="mt-5">
            <SlaBar g={uiG} />
          </div>

          <div className="mt-6 pt-5 border-t border-line">
            <StageTrack stage={uiG.stage} />
          </div>
        </Card>

        {canRate && (
          <Card className="p-5 sm:p-6 border-ok/30 bg-ok-50/40">
            <h2 className="font-display text-xl">{t('feedbackTitle')}</h2>
            <p className="text-sm text-muted mt-1">{t('feedbackSub')}</p>
            <div className="flex gap-2 my-4">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  type="button"
                  key={n}
                  onClick={() => setRating(n)}
                  className={cx(
                    'w-10 h-10 rounded-xl border grid place-items-center transition',
                    n <= rating ? 'bg-accent border-accent text-[#2B1B03]' : 'bg-white border-line text-muted'
                  )}
                >
                  <Star className={cx('w-5 h-5', n <= rating && 'fill-current')} />
                </button>
              ))}
            </div>
            <Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Share feedback on how this issue was resolved..." />
            <div className="flex flex-wrap gap-3 mt-4">
              <Button
                onClick={() => sendTransition('CLOSED', `Citizen confirmed closure (${rating}/5 stars). ${comment}`)}
                loading={busy}
              >
                <CheckCircle2 className="w-4 h-4" /> {t('sendFeedback')}
              </Button>
              <Button
                variant="outline"
                className="border-danger/40 text-danger"
                onClick={() => sendTransition('REOPENED', `Citizen reopened issue: ${comment || 'Issue not resolved satisfactorily.'}`)}
                loading={busy}
              >
                <RotateCcw className="w-4 h-4" /> {t('reopen')}
              </Button>
            </div>
          </Card>
        )}

        {!canRate && nextStates.length > 0 && user?.role !== 'CITIZEN' && (
          <Card className="p-5">
            <h2 className="font-display text-lg mb-3">Quick Officer State Transitions</h2>
            <div className="flex flex-wrap gap-2">
              {nextStates.map((st) => (
                <Button
                  key={st}
                  variant="outline"
                  size="sm"
                  loading={busy}
                  onClick={() => sendTransition(st, comment || `Transitioned to ${STATE_METADATA[st].label}`)}
                >
                  {STATE_METADATA[st]?.label || st}
                </Button>
              ))}
            </div>
          </Card>
        )}

        <Card className="p-5 sm:p-6">
          <h2 className="font-display text-xl mb-5">{t('timeline')}</h2>
          <TimelineList events={timelineEvents} />
        </Card>
      </div>
    </CitizenShell>
  );
}
