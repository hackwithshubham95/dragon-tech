'use client';

import React from 'react';
import { STATE_METADATA, ComplaintState } from '@/lib/state-machine';

interface ComplaintStatusBadgeProps {
  status: string;
  size?: 'sm' | 'md' | 'lg';
  showMarathi?: boolean;
}

export default function ComplaintStatusBadge({
  status,
  size = 'md',
  showMarathi = true,
}: ComplaintStatusBadgeProps) {
  const meta = STATE_METADATA[status as ComplaintState] || {
    label: status,
    labelMarathi: status,
    category: 'PROCESSING',
    badgeColor: 'bg-slate-100 text-slate-700 border-slate-300',
    description: status,
  };

  // Map to the required strict color rules:
  // - Green: resolved (CLOSED, RESOLUTION_REPORTED)
  // - Yellow: pending or medium risk (REGISTERED, INSPECTION_PENDING, WORK_ASSIGNED, ACTION_PLANNED, WAITING_FOR_CITIZEN_INFORMATION)
  // - Red: sensitive, escalated, or breached (ESCALATED, CANCELLED_WITH_REASON, REOPENED)
  // - Blue or purple: AI-related information / triage / review (TRIAGED, HUMAN_REVIEW_REQUIRED, APPROVAL_PENDING)
  let colorClasses = meta.badgeColor;

  if (status === 'CLOSED' || status === 'RESOLUTION_REPORTED') {
    colorClasses = 'bg-emerald-100 text-emerald-800 border-emerald-300';
  } else if (status === 'ESCALATED' || status === 'REOPENED') {
    colorClasses = 'bg-red-100 text-red-800 border-red-300 font-semibold';
  } else if (status === 'TRIAGED' || status === 'HUMAN_REVIEW_REQUIRED' || status === 'APPROVAL_PENDING') {
    colorClasses = 'bg-indigo-100 text-indigo-800 border-indigo-300';
  } else {
    colorClasses = 'bg-amber-100 text-amber-800 border-amber-300';
  }

  const sizeClasses = {
    sm: 'text-[10px] px-2 py-0.5',
    md: 'text-xs px-2.5 py-1',
    lg: 'text-sm px-3.5 py-1.5',
  }[size];

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-medium rounded-full border shadow-xs tracking-tight ${sizeClasses} ${colorClasses}`}
      title={meta.description}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
      <span>{meta.label}</span>
      {showMarathi && meta.labelMarathi && (
        <span className="opacity-80 text-[10px] hidden sm:inline">({meta.labelMarathi})</span>
      )}
    </span>
  );
}

