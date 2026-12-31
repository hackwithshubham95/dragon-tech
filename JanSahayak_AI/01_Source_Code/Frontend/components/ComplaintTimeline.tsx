'use client';

import React from 'react';
import { CheckCircle2, Clock, AlertCircle, ArrowRight, User, Shield, Wrench } from 'lucide-react';
import { STATE_METADATA, ComplaintState } from '@/lib/state-machine';

interface TimelineEvent {
  id: string;
  created_at: string | Date;
  from_status?: string;
  to_status?: string;
  remarks?: string | null;
  changed_by?: { name: string; role: string } | null;
  description?: string;
  event_type?: string;
}

interface ComplaintTimelineProps {
  currentStatus: string;
  statusHistory?: TimelineEvent[];
  events?: TimelineEvent[];
}

const CANONICAL_STEPS = [
  { key: 'REGISTERED', label: '1. Registration', labelMr: 'नोंदणी', roles: 'Citizen / CFC' },
  { key: 'TRIAGED', label: '2. Grievance Desk', labelMr: 'वर्गीकरण', roles: 'Desk Operator' },
  { key: 'ASSIGNED', label: '3. Dept Routing', labelMr: 'विभाग वाटप', roles: 'Supervisor' },
  { key: 'INSPECTION_PENDING', label: '4. Site Inspection', labelMr: 'स्थळ पाहणी', roles: 'Field Officer' },
  { key: 'WORK_ASSIGNED', label: '5. Work Execution', labelMr: 'काम अंमलबजावणी', roles: 'Contractor/Crew' },
  { key: 'RESOLUTION_REPORTED', label: '6. Verification', labelMr: 'पडताळणी', roles: 'Engineer' },
  { key: 'CITIZEN_NOTIFIED', label: '7. Notification', labelMr: 'नागरिक सूचना', roles: 'System / SMS' },
  { key: 'CLOSED', label: '8. Redressed', labelMr: 'निवारण व बंद', roles: 'Citizen / Admin' },
];

export default function ComplaintTimeline({
  currentStatus,
  statusHistory = [],
  events = [],
}: ComplaintTimelineProps) {
  // Determine index of current status in canonical flow
  const currentStepIndex = CANONICAL_STEPS.findIndex((s) => s.key === currentStatus);

  // Combine and sort events
  const combinedHistory = [
    ...statusHistory.map((h) => ({
      ...h,
      type: 'STATUS_CHANGE',
      title: `Status: ${STATE_METADATA[h.to_status as ComplaintState]?.label || h.to_status}`,
      details: h.remarks || 'Status progression updated',
      actor: h.changed_by?.name || 'Municipal Officer',
      actorRole: h.changed_by?.role || 'Staff',
    })),
    ...events
      .filter((e) => e.event_type !== 'STATUS_CHANGED')
      .map((e) => ({
        ...e,
        type: 'SYSTEM_EVENT',
        title: e.event_type?.replace(/_/g, ' ') || 'Event',
        details: e.description || '',
        actor: 'JanSahayak Workflow',
        actorRole: 'System',
      })),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-6">
      <div>
        <h3 className="text-base font-bold text-slate-900 flex items-center justify-between">
          <span>Municipal Redressal Progression • तक्रार निवारण टप्पे</span>
          <span className="text-xs font-semibold px-2 py-0.5 rounded bg-orange-100 text-orange-800">
            Current: {STATE_METADATA[currentStatus as ComplaintState]?.label || currentStatus}
          </span>
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          Standard Maharashtra Nagarpalika Citizen Charter Workflow
        </p>
      </div>

      {/* Progress Stepper Bar */}
      <div className="relative">
        <div className="hidden lg:grid grid-cols-8 gap-2">
          {CANONICAL_STEPS.map((step, idx) => {
            const isCompleted =
              currentStatus === 'CLOSED' ||
              (currentStepIndex >= 0 && idx < currentStepIndex);
            const isCurrent = currentStepIndex === idx;

            return (
              <div key={step.key} className="flex flex-col items-center text-center">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition mb-2 ${
                    isCompleted
                      ? 'bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-200'
                      : isCurrent
                      ? 'bg-orange-600 text-white shadow-md ring-4 ring-orange-100 animate-pulse'
                      : 'bg-slate-100 text-slate-400 border border-slate-200'
                  }`}
                >
                  {isCompleted ? <CheckCircle2 className="w-5 h-5" /> : idx + 1}
                </div>
                <span
                  className={`text-[11px] font-bold leading-tight ${
                    isCurrent
                      ? 'text-orange-600'
                      : isCompleted
                      ? 'text-emerald-700'
                      : 'text-slate-400'
                  }`}
                >
                  {step.label}
                </span>
                <span className="text-[10px] text-slate-500">{step.labelMr}</span>
                <span className="text-[9px] text-slate-400 mt-0.5">{step.roles}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Detailed Audit & History Log */}
      <div className="border-t border-slate-100 pt-5">
        <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-3">
          Detailed Activity & Verification Log ({combinedHistory.length} entries)
        </h4>

        {combinedHistory.length === 0 ? (
          <p className="text-xs text-slate-400 italic">No activity logs recorded yet.</p>
        ) : (
          <div className="space-y-4">
            {combinedHistory.map((item, i) => (
              <div key={item.id || i} className="flex items-start gap-3 text-xs">
                <div className="w-6 h-6 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 mt-0.5 text-slate-600">
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 bg-slate-50/70 rounded-lg p-3 border border-slate-200">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-1">
                    <span className="font-bold text-slate-900">{item.title}</span>
                    <span className="text-[11px] text-slate-500">
                      {new Date(item.created_at).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-slate-700">{item.details}</p>
                  <div className="flex items-center gap-2 mt-2 text-[11px] text-slate-500 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3 h-3 text-slate-400" />
                      {item.actor}
                    </span>
                    <span>•</span>
                    <span className="px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 text-[10px]">
                      {item.actorRole}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

