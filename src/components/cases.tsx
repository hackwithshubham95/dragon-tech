'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  ThumbsUp,
  UserRound,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n-ui';
import { PRIORITY_TONE, STAGE_ORDER, STATUS_TONE, slaInfo, stageIndex, timeAgo, type UiGrievance } from '@/lib/gov-ui-helpers';
import { Badge, Card, Progress, cx } from './ui';

export function StatusBadge({ status }: { status: string }) {
  const { tStatus } = useI18n();
  return <Badge tone={STATUS_TONE[status.toLowerCase()] || STATUS_TONE.open}>{tStatus(status)}</Badge>;
}

export function PriorityBadge({ priority }: { priority: string }) {
  const { tPriority } = useI18n();
  return <Badge tone={PRIORITY_TONE[priority.toLowerCase()] || PRIORITY_TONE.medium}>{tPriority(priority)}</Badge>;
}

export function SlaBar({ g, compact }: { g: UiGrievance; compact?: boolean }) {
  const { t } = useI18n();
  const s = slaInfo(g);
  const tone = s.done ? 'bg-ok' : s.breached ? 'bg-danger' : s.pct > 75 ? 'bg-accent' : 'bg-brand';
  return (
    <div className={compact ? 'w-full' : 'w-full'}>
      <div className="flex items-center justify-between text-[11px] font-semibold mb-1">
        <span className="text-muted">SLA · {g.sla_hours}h</span>
        <span className={cx(s.breached && !s.done ? 'text-danger' : s.done ? 'text-ok' : 'text-muted')}>
          {s.done ? <CheckCircle2 className="w-3 h-3 inline -mt-0.5 mr-1" /> : null}
          {s.breached && !s.done ? `${s.label} ${t('slaOver')}` : s.done ? 'Resolved' : `${s.label} ${t('slaLeft')}`}
        </span>
      </div>
      <Progress pct={s.pct} tone={tone} />
    </div>
  );
}

export function StageTrack({ stage }: { stage: string }) {
  const { tStage } = useI18n();
  const idx = stageIndex(stage);
  const steps = STAGE_ORDER.filter((s) => s !== 'triaged');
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
                <div
                  className={cx(
                    'w-5 h-5 rounded-full grid place-items-center shrink-0 border-2 transition-all',
                    current
                      ? 'bg-accent border-accent pulse-ring'
                      : active
                        ? 'bg-brand border-brand'
                        : 'bg-white border-[#E4DDCE]'
                  )}
                >
                  {active && !current && <CheckCircle2 className="w-3 h-3 text-white" />}
                </div>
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

export function CaseRow({ g, to, index: _index = 0 }: { g: UiGrievance; to: string; index?: number }) {
  const { lang, tCategory, tStage } = useI18n();
  const s = slaInfo(g);

  return (
    <div className="animate-rise">
      <Link href={to} className="block group">
        <Card className="p-4 transition-all duration-200 group-hover:border-brand-400 group-hover:shadow-[0_18px_30px_-24px_rgba(13,92,86,.8)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap mb-1.5">
                <span className="font-mono text-[11px] font-bold text-brand bg-brand-50 px-2 py-0.5 rounded-md">{g.token}</span>
                <StatusBadge status={g.status} />
                <PriorityBadge priority={g.priority} />
                {g.escalation_level > 0 && (
                  <Badge tone="bg-[#F6E4F1] text-[#7A2D63] border-[#E6C2DA]">
                    <AlertTriangle className="w-3 h-3" /> L{g.escalation_level}
                  </Badge>
                )}
              </div>
              <p className="font-semibold text-[15px] leading-snug text-ink line-clamp-2 group-hover:text-brand transition-colors">
                {g.title}
              </p>
              <div className="flex items-center gap-x-3 gap-y-1 flex-wrap mt-2 text-[12px] text-muted">
                <span className="inline-flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5" /> {tCategory(g.category)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> {g.location_text || g.ward_name}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> {timeAgo(g.created_at, lang)}
                </span>
                {g.upvotes > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <ThumbsUp className="w-3.5 h-3.5" /> {g.upvotes}
                  </span>
                )}
              </div>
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
    </div>
  );
}

export interface TimelineEventItem {
  id: string;
  stage?: string;
  action: string;
  actor_name: string;
  actor_role: string;
  remarks: string;
  created_at: string;
}

const ACTION_TONE: Record<string, string> = {
  COMPLAINT_REGISTERED: 'bg-brand text-white',
  COMPLAINT_TRIAGED: 'bg-[#1D4E89] text-white',
  OFFICER_ASSIGNED: 'bg-[#1D4E89] text-white',
  INSPECTION_RECORDED: 'bg-accent text-[#2B1B03]',
  APPROVAL_GRANTED: 'bg-ok text-white',
  RESOLUTION_REPORTED: 'bg-ok text-white',
  COMPLAINT_CLOSED: 'bg-night text-white',
  COMPLAINT_ESCALATED: 'bg-[#7A2D63] text-white',
  COMPLAINT_REOPENED: 'bg-danger text-white',
};

export function TimelineList({ events }: { events: TimelineEventItem[] }) {
  const { lang, tDesignation } = useI18n();
  return (
    <ol className="relative pl-6">
      <span className="absolute left-[9px] top-2 bottom-2 w-[2px] bg-[#E4DDCE] rounded" />
      {events.map((e, i) => (
        <li key={e.id} className="relative pb-6 last:pb-0 animate-rise">
          <span
            className={cx(
              'absolute -left-6 top-0.5 w-5 h-5 rounded-full grid place-items-center text-[10px] font-bold ring-4 ring-paper-2',
              ACTION_TONE[e.action] || 'bg-[#D9D2C4] text-night'
            )}
          >
            {i + 1}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[14px]">{e.action.replace(/_/g, ' ')}</span>
            <Badge tone="bg-paper text-muted border-line">{tDesignation(e.actor_role)}</Badge>
            <span className="text-[11px] text-muted">{timeAgo(e.created_at, lang)}</span>
          </div>
          <p className="text-[13px] text-muted mt-1 leading-relaxed">{e.remarks}</p>
          <p className="text-[11px] text-muted/80 mt-1 font-medium">— {e.actor_name}</p>
        </li>
      ))}
    </ol>
  );
}
