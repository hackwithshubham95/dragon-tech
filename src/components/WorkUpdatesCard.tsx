'use client';

import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  UserRound,
} from 'lucide-react';
import type { WorkUpdateRecord } from '@/lib/ui-api';
import { fmtDate, timeAgo } from '@/lib/ui-helpers';
import { useI18n } from '@/lib/i18n';
import { cx } from '@/components/ui';

function clearanceBadge(status: string) {
  switch (status) {
    case 'CLEARED':
      return {
        label: 'Cleared',
        cls: 'bg-green-100 text-green-800 border-green-300',
        Icon: CheckCircle2,
      };
    case 'PENDING_INFO':
      return {
        label: 'More Info Needed',
        cls: 'bg-amber-100 text-amber-800 border-amber-300',
        Icon: Clock,
      };
    default:
      return {
        label: 'Under Officer Review',
        cls: 'bg-sky-100 text-sky-800 border-sky-300',
        Icon: ClipboardCheck,
      };
  }
}

interface WorkUpdatesCardProps {
  updates: WorkUpdateRecord[];
  title?: string;
  subtitle?: string;
  showComplaintLink?: boolean;
  compact?: boolean;
  embedded?: boolean;
}

export default function WorkUpdatesCard({
  updates,
  title = 'Work Updates on Your Complaints',
  subtitle = 'Live date updates, department changes, and officer clearance reports posted specifically for your complaints.',
  showComplaintLink = false,
  compact = false,
  embedded = false,
}: WorkUpdatesCardProps) {
  const { lang } = useI18n();

  if (!updates || updates.length === 0) return null;

  return (
    <section
      className={cx(
        embedded
          ? 'rounded-xl border border-green-300 bg-green-50/60 p-4'
          : cx(
              'rounded-2xl border-2 border-green-300 bg-gradient-to-br from-green-50/90 via-white to-emerald-50/50 shadow-sm',
              compact ? 'p-4' : 'p-5 sm:p-6'
            )
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-green-600 text-white grid place-items-center shrink-0 shadow-xs">
            <ClipboardCheck className="w-5 h-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl leading-tight text-slate-900">{title}</h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-green-600 text-white">
                {updates.length} Update{updates.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-[13px] text-slate-600 mt-0.5">{subtitle}</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {updates.map((u) => {
          const cb = clearanceBadge(u.clearance_status);
          const StatusIcon = cb.Icon;
          return (
            <div
              key={u.id}
              className="rounded-xl border border-green-200 bg-white p-4 shadow-[0_1px_2px_rgba(22,101,52,0.06)] space-y-3"
            >
              {/* Top row: Update tag + Complaint ID + Clearance badge + Time */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-green-600 text-white text-[10px] font-bold uppercase tracking-wider">
                  Update
                </span>
                <span className="font-mono text-[12px] font-bold text-green-800 bg-green-50 border border-green-200 px-2 py-0.5 rounded-md">
                  {u.complaint_token}
                </span>
                <span
                  className={cx(
                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border',
                    cb.cls
                  )}
                >
                  <StatusIcon className="w-3 h-3" />
                  {cb.label}
                </span>
                <span className="text-[11px] text-slate-500 ml-auto">
                  {timeAgo(u.created_at, lang)} · {fmtDate(u.created_at)}
                </span>
              </div>

              {showComplaintLink && (
                <div className="space-y-0.5">
                  <p className="text-[14px] font-bold text-slate-900 leading-snug">
                    {u.complaint_title}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Original submitted date: <strong className="text-slate-700">{fmtDate(u.original_created_at)}</strong> (preserved)
                  </p>
                </div>
              )}

              {/* Date & Department Update Grid */}
              <div className="grid sm:grid-cols-2 gap-2.5">
                <div
                  className={cx(
                    'rounded-lg border px-3 py-2 text-[12px]',
                    u.date_changed
                      ? 'border-green-300 bg-green-50/70'
                      : 'border-slate-200 bg-slate-50/70'
                  )}
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <CalendarClock className="w-3.5 h-3.5 text-green-700" />
                    {u.date_changed ? 'Target Work Date Updated' : 'Target Work Date'}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                    {u.date_changed ? (
                      <>
                        <span className="text-slate-500 line-through">{fmtDate(u.old_due_at)}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-green-700" />
                        <span className="text-green-800">{fmtDate(u.new_due_at)}</span>
                      </>
                    ) : (
                      <span>{fmtDate(u.new_due_at || u.old_due_at)} (unchanged)</span>
                    )}
                  </div>
                </div>

                <div
                  className={cx(
                    'rounded-lg border px-3 py-2 text-[12px]',
                    u.department_changed
                      ? 'border-green-300 bg-green-50/70'
                      : 'border-slate-200 bg-slate-50/70'
                  )}
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5 text-green-700" />
                    {u.department_changed ? 'Department Changed' : 'Department'}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                    {u.department_changed ? (
                      <>
                        <span className="text-slate-500 line-through">
                          {u.old_department_name || u.old_department_code || 'Previous'}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-green-700" />
                        <span className="text-green-800">
                          {u.new_department_name || u.new_department_code || 'Updated'}
                        </span>
                      </>
                    ) : (
                      <span>{u.new_department_name || u.old_department_name || '—'} (unchanged)</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Officer Review Report for Clearance */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 space-y-1">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-green-700" />
                  Officer Review Report for Clearance
                </p>
                <p className="text-[13px] text-slate-800 leading-relaxed whitespace-pre-line">
                  {u.officer_review_report}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <UserRound className="w-3 h-3" />
                    {u.actor_name} ({u.actor_role.replace(/_/g, ' ')})
                  </span>
                  {showComplaintLink && (
                    <Link
                      href={`/g/${u.complaint_db_id}`}
                      className="inline-flex items-center gap-1 font-bold text-green-700 hover:text-green-800 hover:underline"
                    >
                      View Complaint <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
