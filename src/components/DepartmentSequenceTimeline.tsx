'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  GitBranch,
  Lock,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useRealtimeEvents } from '@/lib/use-realtime';
import { Card, cx } from '@/components/ui';

interface DeptTaskRow {
  id: string;
  order: number;
  title: string;
  department_code: string;
  department_name: string;
  owner_name: string;
  status: string;
  sequence_state: 'completed' | 'current' | 'locked' | 'pending' | 'frozen';
  depends_on_dept?: string | null;
  depends_on_dept_name?: string | null;
  depends_on_status?: string | null;
  transfer_count: number;
  updated_at: string;
  handoffs: Array<{
    id: string;
    from_dept: string;
    to_dept: string;
    progress_made: boolean;
    reason?: string | null;
    created_at: string;
  }>;
}

interface PhotoItem {
  id: string;
  file_url: string;
  caption: string;
  role: string;
  verification_status: string | null;
  created_at: string;
}

interface TimelineResponse {
  complaintId: string;
  token: string;
  status: string;
  department?: { id: string; code: string; name: string } | null;
  has_handoff: boolean;
  handoff_count: number;
  tasks: DeptTaskRow[];
  evidence: {
    before_photos: PhotoItem[];
    after_photos: PhotoItem[];
    total: number;
  };
}

export default function DepartmentSequenceTimeline({
  complaintIdOrToken,
  showPhotos = true,
}: {
  complaintIdOrToken: string;
  showPhotos?: boolean;
}) {
  const { lang } = useI18n();
  const [data, setData] = useState<TimelineResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!complaintIdOrToken) return;
    try {
      const res = await fetch(
        `/api/complaints/${encodeURIComponent(complaintIdOrToken)}/timeline`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const json = (await res.json()) as TimelineResponse;
      setData(json);
    } catch {
      // Non-blocking
    } finally {
      setLoading(false);
    }
  }, [complaintIdOrToken]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useRealtimeEvents(
    (ev) => {
      if (
        !ev.complaintId ||
        ev.complaintId === data?.complaintId ||
        ev.complaintToken === complaintIdOrToken
      ) {
        void load();
      }
    },
    { enabled: Boolean(complaintIdOrToken) }
  );

  const labels = {
    en: {
      heading: 'Sequential Department Timeline',
      sub: 'Live status across municipal departments from DB',
      completed: 'Completed',
      current: 'Current',
      locked: 'Pending / Locked',
      pending: 'Pending',
      frozen: 'Escalated',
      waitingFor: 'Waiting for',
      handoff: 'Handoff',
      photosTitle: 'Before / After Verification Photos',
      before: 'BEFORE · Citizen Photo',
      after: 'AFTER · Verification Photo',
      noAfter: 'After verification photo will appear once work is resolved.',
      singleDept: 'Assigned Department',
    },
    mr: {
      heading: 'क्रमान्वये विभाग वेळापत्रक',
      sub: 'डेटाबेसवरून प्रत्येक विभागाची थेट स्थिती',
      completed: 'पूर्ण',
      current: 'सध्या सुरू',
      locked: 'प्रलंबित / लॉक',
      pending: 'प्रलंबित',
      frozen: 'वरिष्ठांकडे वर्ग',
      waitingFor: 'प्रतीक्षेत:',
      handoff: 'हस्तांतरण',
      photosTitle: 'पूर्वी / नंतरचे पडताळणी फोटो',
      before: 'पूर्वी · नागरिक फोटो',
      after: 'नंतर · दुरुस्ती पडताळणी फोटो',
      noAfter: 'काम पूर्ण झाल्यावर नंतरचा पडताळणी फोटो येथे दिसेल.',
      singleDept: 'नियुक्त विभाग',
    },
    hi: {
      heading: 'क्रमिक विभाग समयरेखा',
      sub: 'डेटाबेस से प्रत्येक विभाग की लाइव स्थिति',
      completed: 'पूर्ण',
      current: 'वर्तमान',
      locked: 'लंबित / लॉक',
      pending: 'लंबित',
      frozen: 'अग्रसारित',
      waitingFor: 'प्रतीक्षा:',
      handoff: 'हैंडऑफ',
      photosTitle: 'पहले / बाद की सत्यापन फ़ोटो',
      before: 'पहले · नागरिक फ़ोटो',
      after: 'बाद में · कार्य सत्यापन फ़ोटो',
      noAfter: 'कार्य पूरा होने पर बाद की सत्यापन फ़ोटो यहाँ दिखेगी।',
      singleDept: 'नियुक्त विभाग',
    },
  }[lang];

  if (loading) {
    return (
      <Card className="p-5 flex items-center gap-2 text-xs text-muted">
        <RefreshCw className="w-4 h-4 animate-spin text-brand" />
        <span>Loading department timeline…</span>
      </Card>
    );
  }

  if (!data) return null;

  const hasTasks = data.tasks && data.tasks.length > 0;
  const hasBefore = (data.evidence?.before_photos?.length || 0) > 0;
  const hasAfter = (data.evidence?.after_photos?.length || 0) > 0;

  return (
    <div className="space-y-4">
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg flex items-center gap-2">
              <GitBranch className="w-5 h-5 text-brand" /> {labels.heading}
            </h3>
            <p className="text-[12px] text-muted">{labels.sub}</p>
          </div>
          {data.has_handoff && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-bold">
              {labels.handoff} · {data.handoff_count || data.tasks.length - 1}
            </span>
          )}
        </div>

        {hasTasks ? (
          <div className="space-y-2.5">
            {data.tasks.map((task, idx) => {
              const state = task.sequence_state;
              const isCompleted = state === 'completed';
              const isCurrent = state === 'current';
              const isLocked = state === 'locked';
              const isFrozen = state === 'frozen';

              const badgeCls = isCompleted
                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                : isCurrent
                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                  : isFrozen
                    ? 'bg-rose-100 text-rose-800 border-rose-300'
                    : 'bg-slate-100 text-slate-600 border-slate-300';

              const cardCls = isCompleted
                ? 'border-emerald-200 bg-emerald-50/40'
                : isCurrent
                  ? 'border-amber-300 bg-amber-50/50 ring-1 ring-amber-200'
                  : isFrozen
                    ? 'border-rose-200 bg-rose-50/40'
                    : 'border-line bg-slate-50/70 opacity-90';

              return (
                <div key={task.id} className="relative">
                  <div className={cx('rounded-xl border p-3.5 transition', cardCls)}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <div
                          className={cx(
                            'w-7 h-7 rounded-full grid place-items-center shrink-0 mt-0.5',
                            isCompleted
                              ? 'bg-emerald-600 text-white'
                              : isCurrent
                                ? 'bg-amber-500 text-white'
                                : isFrozen
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-slate-300 text-slate-700'
                          )}
                        >
                          {isCompleted ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : isCurrent ? (
                            <Clock className="w-4 h-4" />
                          ) : isFrozen ? (
                            <ShieldAlert className="w-4 h-4" />
                          ) : (
                            <Lock className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-white border border-line text-ink">
                              {task.department_code}
                            </span>
                            <span className="text-[13px] font-bold text-ink">
                              {task.department_name}
                            </span>
                            <span className={cx('px-2 py-0.5 rounded-full border text-[10px] font-bold', badgeCls)}>
                              {isCompleted
                                ? labels.completed
                                : isCurrent
                                  ? labels.current
                                  : isFrozen
                                    ? labels.frozen
                                    : isLocked
                                      ? labels.locked
                                      : labels.pending}
                            </span>
                          </div>
                          <p className="text-[12px] text-muted mt-0.5">{task.title}</p>
                          {isLocked && task.depends_on_dept_name && (
                            <p className="text-[11px] font-semibold text-amber-800 mt-1 inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" /> {labels.waitingFor} {task.depends_on_dept_name}
                            </p>
                          )}
                          {task.handoffs.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              {task.handoffs.map((h) => (
                                <span
                                  key={h.id}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-semibold"
                                >
                                  {h.from_dept} <ArrowRight className="w-2.5 h-2.5" /> {h.to_dept}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="text-[10.5px] font-mono text-muted shrink-0">
                        #{idx + 1}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-line bg-paper/60 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-brand-50 text-brand border border-[#C6E0D9]">
                {data.department?.code || 'DEPT'}
              </span>
              <div>
                <p className="font-bold text-ink">{data.department?.name || labels.singleDept}</p>
                <p className="text-[11px] text-muted">{labels.singleDept} · {data.status.replace(/_/g, ' ')}</p>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-brand-50 text-brand border border-[#C6E0D9] text-[10.5px] font-bold">
              {['CLOSED', 'RESOLUTION_REPORTED'].includes(data.status)
                ? labels.completed
                : labels.current}
            </span>
          </div>
        )}
      </Card>

      {showPhotos && (hasBefore || hasAfter) && (
        <Card className="p-5 sm:p-6 space-y-3">
          <h3 className="font-display text-lg flex items-center gap-2">
            <Camera className="w-5 h-5 text-brand" /> {labels.photosTitle}
          </h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1 inline-block">
                {labels.before}
              </p>
              <div className={cx('grid gap-2', (data.evidence.before_photos.length || 0) > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
                {data.evidence.before_photos.map((p) => (
                  <a
                    key={p.id}
                    href={p.file_url}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-xl overflow-hidden border border-line bg-paper group"
                  >
                    <img
                      src={p.file_url}
                      alt={p.caption}
                      className="w-full h-40 object-cover group-hover:opacity-95 transition"
                    />
                  </a>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1 inline-block">
                {labels.after}
              </p>
              {hasAfter ? (
                <div className={cx('grid gap-2', data.evidence.after_photos.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
                  {data.evidence.after_photos.map((p) => (
                    <a
                      key={p.id}
                      href={p.file_url}
                      target="_blank"
                      rel="noreferrer"
                      className="block rounded-xl overflow-hidden border border-emerald-200 bg-emerald-50/20 group"
                    >
                      <img
                        src={p.file_url}
                        alt={p.caption}
                        className="w-full h-40 object-cover group-hover:opacity-95 transition"
                      />
                    </a>
                  ))}
                </div>
              ) : (
                <div className="h-40 rounded-xl border border-dashed border-line bg-paper/50 grid place-items-center p-4 text-center text-[12px] text-muted">
                  {labels.noAfter}
                </div>
              )}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
