'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  IndianRupee,
  MapPin,
  MessageSquareQuote,
  RotateCcw,
  Star,
  ThumbsUp,
  UserRound,
} from 'lucide-react';
import { apiGet, apiSend, type Feedback, type GEvent, type Grievance, type WorkUpdateRecord } from '@/lib/ui-api';
import WorkUpdatesCard from '@/components/WorkUpdatesCard';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { useI18n } from '@/lib/i18n';
import { Button, Card, ErrorNote, Spinner, Textarea, cx } from '@/components/ui';
import { PriorityBadge, SlaBar, StageTrack, StatusBadge, TimelineList } from '@/components/cases';
import ComplaintRoadmapChart from '@/components/ComplaintRoadmapChart';
import DepartmentSequenceTimeline from '@/components/DepartmentSequenceTimeline';
import WorkProgressDrawer from '@/components/WorkProgressDrawer';
import { fmtDate, fmtMoney } from '@/lib/ui-helpers';
import CitizenShell from '@/components/CitizenShell';

export default function GrievanceDetailView({ id }: { id: string }) {
  const { t, lang, pick, tCategory } = useI18n();
  const { user, profile } = useAuth();
  const meta = useMeta();

  const [g, setG] = useState<Grievance | null>(null);
  const [events, setEvents] = useState<GEvent[]>([]);
  const [fb, setFb] = useState<Feedback[]>([]);
  const [workUpdates, setWorkUpdates] = useState<WorkUpdateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [voted, setVoted] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [rows, ev, f, upd] = await Promise.all([
        apiGet<Grievance[]>('grievances', { id }),
        apiGet<GEvent[]>('events', { grievance_id: id }),
        apiGet<Feedback[]>('feedback', { grievance_id: id }),
        fetch(`/api/complaints/${encodeURIComponent(id)}/work-update`, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      setG(rows[0] || null);
      setEvents(ev);
      setFb(f);
      if (Array.isArray(upd?.updates)) setWorkUpdates(upd.updates);
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('error'));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    load();
  }, [load]);

  const sendFeedback = async (reopened: boolean) => {
    if (!g) return;
    const trimmed = comment.trim();
    if (reopened && trimmed.length < 3) {
      setErr(t('disputeReasonRequired'));
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await apiSend('feedback', 'POST', {
        grievance_id: g.id,
        action: reopened ? 'DISPUTE' : 'CONFIRM',
        citizen_user_id: user?.id,
        citizen_name: profile?.full_name || 'Citizen',
        rating: reopened ? 1 : rating,
        comment: trimmed,
        reason: trimmed,
        reopened,
      });
      setComment('');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  const upvote = async () => {
    if (!g || voted) return;
    setVoted(true);
    try {
      await apiSend('grievances', 'PUT', { id: g.id, upvotes: (g.upvotes || 0) + 1 });
      setG({ ...g, upvotes: (g.upvotes || 0) + 1 });
    } catch {
      setVoted(false);
    }
  };

  if (loading) {
    return (
      <CitizenShell>
        <Spinner label={t('loading')} />
        <WorkProgressDrawer
        complaintId={g?.id || null}
        open={progressOpen}
        onClose={() => setProgressOpen(false)}
        canUpdate={false}
      />
    </CitizenShell>
    );
  }

  if (!g) {
    return (
      <CitizenShell>
        <Card className="p-8 text-center">
          <p className="font-display text-xl">{t('noData')}</p>
          <Link href="/my" className="inline-block mt-4">
            <Button variant="outline">{t('back')}</Button>
          </Link>
        </Card>
    </CitizenShell>
    );
  }

  const title = (lang === 'mr' && g.title_mr) || (lang === 'hi' && g.title_hi) || g.title;
  const myCase = g.citizen_user_id === user?.id;
  const canConfirm = myCase && g.status === 'resolved';
  const canDispute = myCase && (g.status === 'resolved' || g.status === 'closed');

  return (
    <CitizenShell>
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <Link href="/my" className="inline-flex items-center gap-1.5 text-[13px] font-bold text-muted hover:text-brand">
            <ArrowLeft className="w-4 h-4" /> {t('navMine')}
          </Link>
          <Link href={`/citizen/complaints/${g.id}/trace`} className="text-[12.5px] font-bold text-brand hover:underline">
            {t('decision_trace') === 'decision_trace' ? 'Decision Trace & Audit' : t('decision_trace')} →
          </Link>
        </div>

        {err && <ErrorNote message={err} onRetry={load} retryLabel={t('retry')} />}

        <Card className="p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="font-mono text-[12px] font-bold text-brand bg-brand-50 px-2.5 py-1 rounded-lg">{g.token}</span>
            <StatusBadge status={g.status} />
            <PriorityBadge priority={g.priority} />
            {(g.reopen_count ?? 0) > 0 && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                {t('reopenedCountLabel')}: {g.reopen_count} {t('timesSuffix')}
              </span>
            )}
            {myCase && (
              <button
                type="button"
                onClick={() => setProgressOpen(true)}
                className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
              >
                Work Progress
              </button>
            )}
            <span className="text-[12px] text-muted ml-auto">{tCategory(g.category)}</span>
          </div>

          <h1 className="font-display text-[26px] sm:text-[32px] leading-tight">{title}</h1>
          <p className="text-[14.5px] text-muted mt-2.5 leading-relaxed whitespace-pre-line">{g.description}</p>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-6">
            {[
              { Icon: MapPin, label: t('ward'), value: `${meta.wardName(g.ward_id, pick)} · ${g.location_text}` },
              { Icon: Building2, label: t('department'), value: meta.deptName(g.department_id, pick) },
              { Icon: UserRound, label: t('assignedTo'), value: g.assigned_to || t('unassigned') },
              { Icon: CalendarClock, label: t('slaPromise'), value: fmtDate(g.due_at) },
            ].map(({ Icon, label, value }) => (
              <div key={label} className="rounded-xl border border-line p-3">
                <p className="text-[10.5px] uppercase tracking-wider text-muted font-bold flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5" /> {label}
                </p>
                <p className="text-[13px] font-semibold mt-1 break-words">{value}</p>
              </div>
            ))}
          </div>

          <div className="mt-6">
            <SlaBar g={g} />
          </div>

          <div className="mt-6 pt-5 border-t border-line">
            <StageTrack stage={g.stage} priority={g.priority} />
          </div>

          {g.estimated_cost ? (
            <div className="mt-5 flex items-center gap-2 rounded-xl bg-accent-50 border border-[#F0D6A8] px-4 py-3">
              <IndianRupee className="w-4 h-4 text-[#8A5A09]" />
              <span className="text-[13px] font-semibold text-[#6E4A0B]">
                Sanctioned / estimated work value: {fmtMoney(g.estimated_cost)} · {g.approval_status.replace(/_/g, ' ')}
              </span>
            </div>
          ) : null}

          {g.is_public && (
            <div className="mt-5 flex items-center justify-between gap-3 rounded-xl bg-paper border border-line px-4 py-3">
              <span className="text-[13px] text-muted">
                <ThumbsUp className="w-4 h-4 inline -mt-0.5 mr-1.5 text-brand" />
                {g.upvotes} residents reported the same issue
              </span>
              <Button size="sm" variant={voted ? 'outline' : 'primary'} onClick={upvote} disabled={voted}>
                {t('upvote')}
              </Button>
            </div>
          )}
        </Card>

        {workUpdates.length > 0 && (
          <WorkUpdatesCard
            updates={workUpdates}
            title="Officer Work & Clearance Updates"
            subtitle="Date updates, department changes, and officer clearance reports posted for this complaint."
            compact
          />
        )}

        <ComplaintRoadmapChart
          grievanceId={g.id}
          token={g.token}
          status={g.status}
          rawStatus={g.raw_status}
          stage={g.stage}
          assignedTo={g.assigned_to}
          departmentName={meta.deptName(g.department_id, pick)}
          createdAt={g.created_at}
          updatedAt={g.updated_at}
          dueAt={g.due_at}
          resolvedAt={g.resolved_at}
          closedAt={g.closed_at}
          events={events}
          onLiveSync={(updated, evs) => {
            setG((prev) => (prev ? { ...prev, ...updated } : prev));
            if (evs.length > 0) setEvents(evs);
          }}
        />

        <DepartmentSequenceTimeline complaintIdOrToken={g.token} showPhotos={false} />

        <div className="grid lg:grid-cols-[1.4fr_1fr] gap-5">
          <Card className="p-5 sm:p-6 bg-paper-2">
            <h2 className="font-display text-xl mb-5">{t('timeline')}</h2>
            {events.length === 0 ? <p className="text-sm text-muted">{t('noData')}</p> : <TimelineList events={events} />}
          </Card>

          <div className="space-y-5">
            {(g.before_photo_url || g.after_photo_url || g.photo_url || (g.photo_urls && g.photo_urls.length > 0)) && (
              <Card className="p-5">
                <h2 className="font-display text-xl mb-3">
                  {g.after_photo_url ? 'Before & After Evidence' : t('evidence')}
                </h2>
                <div className={cx('grid gap-3', g.after_photo_url ? 'sm:grid-cols-2' : 'grid-cols-1')}>
                  {(g.photo_urls && g.photo_urls.length > 0
                    ? g.photo_urls
                    : g.before_photo_url || g.photo_url
                      ? [g.before_photo_url || g.photo_url || '']
                      : []
                  ).map((url, idx) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="block group"
                    >
                      <div className="rounded-xl border border-line overflow-hidden bg-paper">
                        <div className="px-3 py-1.5 bg-amber-50 border-b border-amber-200 text-[11px] font-bold text-amber-900">
                          BEFORE · Citizen {idx > 0 ? `#${idx + 1}` : ''}
                        </div>
                        <img
                          src={url}
                          alt={g.before_photo_caption || `Citizen complaint evidence ${idx + 1}`}
                          className="w-full object-cover h-48 group-hover:opacity-95 transition"
                        />
                      </div>
                    </a>
                  ))}
                  {g.after_photo_url && (
                    <a
                      href={g.after_photo_url}
                      target="_blank"
                      rel="noreferrer"
                      className="block group"
                    >
                      <div className="rounded-xl border border-emerald-200 overflow-hidden bg-emerald-50/30">
                        <div className="px-3 py-1.5 bg-emerald-50 border-b border-emerald-200 text-[11px] font-bold text-emerald-900">
                          AFTER · Officer Resolution
                        </div>
                        <img
                          src={g.after_photo_url}
                          alt={g.after_photo_caption || 'Officer resolution evidence'}
                          className="w-full object-cover h-48 group-hover:opacity-95 transition"
                        />
                        {g.after_photo_caption && (
                          <p className="px-3 py-1.5 text-[11.5px] text-muted border-t border-emerald-200">
                            {g.after_photo_caption}
                          </p>
                        )}
                      </div>
                    </a>
                  )}
                </div>
              </Card>
            )}

            {fb.length > 0 && (
              <Card className="p-5">
                <h2 className="font-display text-xl mb-3 flex items-center gap-2">
                  <MessageSquareQuote className="w-5 h-5 text-brand" /> {t('feedbackTitle')}
                </h2>
                {fb.map((f) => (
                  <div key={f.id} className="rounded-xl bg-paper border border-line p-3.5 mb-2 last:mb-0">
                    <div className="flex items-center gap-1 mb-1.5">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star key={i} className={cx('w-4 h-4', i < f.rating ? 'fill-accent text-accent' : 'text-[#D9D2C4]')} />
                      ))}
                      <span className="text-[11px] text-muted ml-1.5">{fmtDate(f.created_at)}</span>
                    </div>
                    <p className="text-[13px] text-muted">{f.comment || '—'}</p>
                  </div>
                ))}
              </Card>
            )}

            {(canConfirm || canDispute) && (
              <Card className="p-5 border-2 border-accent/40">
                <h2 className="font-display text-xl">{t('disputeTitle')}</h2>
                <p className="text-[13px] text-muted mt-1 mb-3">{t('feedbackSub')}</p>
                {canConfirm && (
                  <div className="flex gap-1.5 mb-4">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <button key={i} onClick={() => setRating(i + 1)} className="transition hover:scale-110">
                        <Star className={cx('w-8 h-8', i < rating ? 'fill-accent text-accent' : 'text-[#D9D2C4]')} />
                      </button>
                    ))}
                  </div>
                )}
                <Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('disputeReasonLabel')} />
                {g.sensitive_flag && (
                  <p className="text-[11.5px] text-amber-700 mt-2">{t('sensitiveReopenNote')}</p>
                )}
                <div className="flex flex-col sm:flex-row gap-2 mt-4">
                  {canConfirm && (
                    <Button className="flex-1" loading={busy} onClick={() => sendFeedback(false)}>
                      <CheckCircle2 className="w-4 h-4" /> {t('sendFeedback')}
                    </Button>
                  )}
                  {canDispute && (
                    <Button variant="outline" className="flex-1 text-danger border-[#EFC6BE]" loading={busy} onClick={() => sendFeedback(true)}>
                      <RotateCcw className="w-4 h-4" /> {t('reopen')}
                    </Button>
                  )}
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
      <WorkProgressDrawer
        complaintId={g?.id || null}
        open={progressOpen}
        onClose={() => setProgressOpen(false)}
        canUpdate={false}
      />
    </CitizenShell>
  );
}
