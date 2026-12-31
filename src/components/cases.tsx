'use client';

import Link from 'next/link';
import { motion } from '@/lib/motion';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  Paperclip,
  ThumbsUp,
  UserRound,
} from 'lucide-react';
import type { GEvent, Grievance } from '@/lib/ui-api';
import { useI18n } from '@/lib/i18n';
import { useMeta } from '@/context/MetaContext';
import { PRIORITY_TONE, STAGE_ORDER, STATUS_TONE, slaInfo, stageIndex, timeAgo } from '@/lib/ui-helpers';
import { Badge, Card, Progress, cx } from './ui';

export function StatusBadge({ status }: { status: string }) {
  const { tStatus } = useI18n();
  return <Badge tone={STATUS_TONE[status] || STATUS_TONE.open}>{tStatus(status)}</Badge>;
}

export function PriorityBadge({ priority }: { priority: string }) {
  const { tPriority } = useI18n();
  return <Badge tone={PRIORITY_TONE[priority] || PRIORITY_TONE.medium}>{tPriority(priority)}</Badge>;
}

export function SlaBar({ g, compact }: { g: Grievance; compact?: boolean }) {
  const { t } = useI18n();
  const s = slaInfo(g);
  const tone = s.done ? 'bg-ok' : s.breached ? 'bg-danger' : s.pct > 75 ? 'bg-accent' : 'bg-brand';
  return (
    <div className={compact ? 'w-full' : 'w-full'}>
      <div className="flex items-center justify-between text-[11px] font-semibold mb-1">
        <span className="text-muted">SLA · {g.sla_hours}h</span>
        <span className={cx(s.breached && !s.done ? 'text-danger' : s.done ? 'text-ok' : 'text-muted')}>
          {s.done ? <CheckCircle2 className="w-3 h-3 inline -mt-0.5 mr-1" /> : null}
          {s.breached && !s.done ? `${s.label} ${t('slaOver')}` : s.done ? '' : `${s.label} ${t('slaLeft')}`}
        </span>
      </div>
      <Progress pct={s.pct} tone={tone} />
    </div>
  );
}

export function StageTrack({ stage, priority }: { stage: string; priority?: string | null }) {
  const { tStage } = useI18n();
  const idx = stageIndex(stage);
  const p = String(priority || '').trim().toLowerCase();
  const skipInspection = p === 'low' || p === 'medium';
  const steps = STAGE_ORDER.filter((s) => s !== 'triaged' && (!skipInspection || s !== 'inspection'));
  return (
    <div className="flex items-start gap-0 overflow-x-auto pb-2">
      {steps.map((s, i) => {
        const si = STAGE_ORDER.indexOf(s);
        const active = si <= idx;
        const current = si === idx;
        return (
          <div key={s} className="flex items-start min-w-[92px] flex-1">
            <div className="flex flex-col items-center flex-1">
              <div className="flex items-center w-full">
                <div className={cx('h-[3px] flex-1 rounded', i === 0 ? 'bg-transparent' : active ? 'bg-brand' : 'bg-[#E4DDCE]')} />
                <motion.div
                  className={cx(
                    'w-5 h-5 rounded-full grid place-items-center shrink-0 border-2',
                    current
                      ? 'bg-accent border-accent pulse-ring'
                      : active
                        ? 'bg-brand border-brand'
                        : 'bg-white border-[#E4DDCE]'
                  )}
                >
                  {active && !current && <CheckCircle2 className="w-3 h-3 text-white" />}
                </motion.div>
                <div className={cx('h-[3px] flex-1 rounded', i === steps.length - 1 ? 'bg-transparent' : si < idx ? 'bg-brand' : 'bg-[#E4DDCE]')} />
              </div>
              <span className={cx('text-[10px] leading-tight text-center mt-1.5 px-1', current ? 'text-ink font-bold' : 'text-muted')}>
                {tStage(s)}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CitizenFiveStageBar({ g }: { g: Grievance }) {
  const { lang } = useI18n();
  const labels = {
    en: ['Submitted', 'Assigned', 'In Progress', 'Handoff', 'Resolved'],
    mr: ['नोंदवले', 'नियुक्त', 'सुरू', 'हस्तांतरण', 'निकाली'],
    hi: ['दर्ज', 'नियुक्त', 'जारी', 'हैंडऑफ', 'हल हुआ'],
  }[lang];

  const st = (g.status || '').toLowerCase();
  const sg = (g.stage || '').toLowerCase();
  let activeIdx = 0; // 0 Submitted, 1 Assigned, 2 In Progress, 3 Handoff, 4 Resolved
  if (st === 'resolved' || st === 'closed') activeIdx = 4;
  else if (g.has_handoff && !['open', 'registered'].includes(st)) activeIdx = 3;
  else if (['in_progress', 'escalated'].includes(st) || ['inspection', 'estimation', 'approval', 'in_progress'].includes(sg)) activeIdx = 2;
  else if (g.assigned_to || sg === 'assigned') activeIdx = 1;
  else activeIdx = 0;

  return (
    <div className="flex items-center gap-1 overflow-x-auto pt-2">
      {labels.map((lbl, idx) => {
        const done = idx < activeIdx || (activeIdx === 4 && idx === 4);
        const current = idx === activeIdx && activeIdx < 4;
        return (
          <div key={lbl} className="flex items-center gap-1 shrink-0">
            <span
              className={cx(
                'px-2 py-0.5 rounded-full text-[10px] font-bold border inline-flex items-center gap-1',
                done
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : current
                    ? 'bg-amber-50 text-amber-900 border-amber-300'
                    : 'bg-paper text-muted border-line'
              )}
            >
              {done && <CheckCircle2 className="w-2.5 h-2.5" />}
              {lbl}
            </span>
            {idx < labels.length - 1 && (
              <span className={cx('w-2.5 h-[2px] rounded', idx < activeIdx ? 'bg-emerald-400' : 'bg-[#E4DDCE]')} />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function CaseRow({
  g,
  to,
  index = 0,
  showQueueSignals,
}: {
  g: Grievance;
  to: string;
  index?: number;
  showQueueSignals?: boolean;
}) {
  const { lang, pick, t, tCategory, tStage } = useI18n();
  const meta = useMeta();
  const title = (lang === 'mr' && g.title_mr) || (lang === 'hi' && g.title_hi) || g.title;
  const s = slaInfo(g);
  const displayQueueSignals = showQueueSignals ?? to.startsWith('/admin');
  const deptLabel = g.department_name || meta.deptName(g.department_id, pick);
  const thumbUrl = g.photo_url || g.before_photo_url || null;

  return (
    <motion.div data-index={index}>
      <Link href={to} className="block group">
        <Card className="p-4 transition-all duration-200 group-hover:border-brand-400 group-hover:shadow-[0_18px_30px_-24px_rgba(13,92,86,.8)]">
          <div className="flex items-start justify-between gap-3">
            {!displayQueueSignals && thumbUrl && (
              <img
                src={thumbUrl}
                alt={title}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border border-line object-cover shrink-0 bg-paper"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap mb-1.5">
                <span className="font-mono text-[11px] font-bold text-brand bg-brand-50 px-2 py-0.5 rounded-md">{g.token}</span>
                <StatusBadge status={g.status} />
                <PriorityBadge priority={g.priority} />
                {displayQueueSignals && g.needs_officer && (
                  <Badge tone="bg-amber-50 text-amber-800 border-amber-300">
                    <AlertTriangle className="w-3 h-3" /> {t('needsOfficerFlag')}
                  </Badge>
                )}
                {g.escalation_level > 0 && (
                  <Badge tone="bg-[#F6E4F1] text-[#7A2D63] border-[#E6C2DA]">
                    <AlertTriangle className="w-3 h-3" /> L{g.escalation_level}
                  </Badge>
                )}
              </div>
              <p className="font-semibold text-[15px] leading-snug text-ink line-clamp-2 group-hover:text-brand transition-colors">{title}</p>
              <div className="flex items-center gap-x-3 gap-y-1 flex-wrap mt-2 text-[12px] text-muted">
                <span className="inline-flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5" /> {tCategory(g.category)}
                </span>
                {deptLabel && (
                  <span className="inline-flex items-center gap-1 font-medium text-ink/80">
                    {deptLabel}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> {meta.wardName(g.ward_id, pick)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> {timeAgo(g.created_at, lang)}
                </span>
                {(g.photo_urls?.length || (g.photo_url ? 1 : 0)) > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Paperclip className="w-3.5 h-3.5" /> {g.photo_urls?.length || 1}
                  </span>
                )}
                {g.upvotes > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <ThumbsUp className="w-3.5 h-3.5" /> {g.upvotes}
                  </span>
                )}
              </div>
              {!displayQueueSignals && <CitizenFiveStageBar g={g} />}
              {displayQueueSignals && (
                <div className="mt-2.5 pt-2.5 border-t border-line/70 space-y-1.5 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {g.priority_score_breakdown && (
                      <span
                        title={`${g.priority_score_breakdown.formula} (${g.priority_score_breakdown.excluded_factors_note})`}
                        className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono font-bold text-[10.5px]"
                      >
                        {t('priorityScoreLabel')}: {g.priority_score_breakdown.score}/100 ({g.priority_score_breakdown.inputs_display})
                      </span>
                    )}
                    {typeof g.confidence_score === 'number' && (
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                        {t('confidenceLabel')}: {Math.round(g.confidence_score * 100)}%
                      </span>
                    )}
                    {g.ai_sentiment && (
                      <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold">
                        {t('sentimentLabel')}: {g.ai_sentiment} ({g.ai_sentiment_source === 'LIVE_AI_MODEL' ? t('sentimentLiveLabel') : t('sentimentDeterministicLabel')})
                      </span>
                    )}
                    {g.duplicate_group && (
                      <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200 font-semibold">
                        {t('duplicateGroupLabel')}: #{g.duplicate_group.incident_code} ({g.duplicate_group.report_count})
                      </span>
                    )}
                    {Array.isArray(g.sla_alerts) && g.sla_alerts.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-semibold">
                        {t('slaAlertLabel')}: {g.sla_alerts[0].risk_level} ({Math.round(g.sla_alerts[0].risk_score)}/100)
                      </span>
                    )}
                    <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                      {t('aiUnverifiedLabel')}
                    </span>
                  </div>
                  {g.ai_summary && (
                    <p className="text-muted line-clamp-1">
                      <strong className="text-ink">{t('aiSummaryLabel')}:</strong> {g.ai_summary}
                    </p>
                  )}
                  {g.policy_gate_reason && (
                    <p className="text-muted line-clamp-1">
                      <strong className="text-ink">{t('policyGateLabel')}:</strong> {g.policy_gate_reason}
                    </p>
                  )}
                </div>
              )}
            </div>
            <div className="hidden sm:flex flex-col items-end gap-2 w-40 shrink-0">
              <span className="text-[11px] font-semibold text-muted text-right">{tStage(g.stage)}</span>
              <SlaBar g={g} compact />
              {g.assigned_to && (
                <span className="text-[11px] text-muted inline-flex items-center gap-1 truncate max-w-full">
                  <UserRound className="w-3 h-3 shrink-0" /> <span className="truncate">{g.assigned_to}</span>
                </span>
              )}
            </div>
          </div>
          <div className="sm:hidden mt-3">
            <SlaBar g={g} compact />
          </div>
          {!s.done && s.breached && <p className="sm:hidden mt-2 text-[11px] font-semibold text-danger">SLA breached</p>}
        </Card>
      </Link>
    </motion.div>
  );
}

const ACTION_TONE: Record<string, string> = {
  registered: 'bg-brand text-white',
  assigned: 'bg-[#1D4E89] text-white',
  inspection_submitted: 'bg-accent text-[#2B1B03]',
  approval_recommended: 'bg-[#1D4E89] text-white',
  approval_sanctioned: 'bg-ok text-white',
  approval_rejected: 'bg-danger text-white',
  approval_revise: 'bg-accent text-[#2B1B03]',
  escalated: 'bg-[#7A2D63] text-white',
  resolved: 'bg-ok text-white',
  closed: 'bg-night text-white',
  reopened: 'bg-danger text-white',
};

export function TimelineList({ events }: { events: GEvent[] }) {
  const { lang, tStage, tDesignation } = useI18n();
  return (
    <ol className="relative pl-6">
      <span className="absolute left-[9px] top-2 bottom-2 w-[2px] bg-[#E4DDCE] rounded" />
      {events.map((e, i) => (
        <motion.li key={e.id} className="relative pb-6 last:pb-0">
          <span
            className={cx(
              'absolute -left-6 top-0.5 w-5 h-5 rounded-full grid place-items-center text-[10px] font-bold ring-4 ring-paper-2',
              ACTION_TONE[e.action] || 'bg-[#D9D2C4] text-night'
            )}
          >
            {i + 1}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[14px]">{tStage(e.stage)}</span>
            <Badge tone="bg-paper text-muted border-line">{tDesignation(e.actor_role)}</Badge>
            <span className="text-[11px] text-muted">{timeAgo(e.created_at, lang)}</span>
          </div>
          <p className="text-[13px] text-muted mt-1 leading-relaxed">{lang === 'mr' && e.remarks_mr ? e.remarks_mr : e.remarks}</p>
          <p className="text-[11px] text-muted/80 mt-1 font-medium">— {e.actor_name}</p>
          {e.attachment_url && (
            <a href={e.attachment_url} target="_blank" rel="noreferrer" className="inline-block mt-2">
              <img src={e.attachment_url} alt="evidence" className="h-24 rounded-lg border border-line object-cover" />
            </a>
          )}
        </motion.li>
      ))}
    </ol>
  );
}
