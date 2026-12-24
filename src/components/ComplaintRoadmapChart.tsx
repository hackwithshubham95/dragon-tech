'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardCheck,
  FileSearch,
  Radio,
  Settings,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import {
  GRIEVANCE_LIVE_CHANNEL,
  GRIEVANCE_LIVE_EVENT,
  type GEvent,
  type Grievance,
} from '@/lib/ui-api';

export interface RoadmapTraceEvent {
  step?: string;
  action?: string;
  actor_name?: string;
  actor_role?: string;
  result?: string;
  notes?: string;
  remarks?: string;
  created_at?: string;
  timestamp?: string;
}

interface ComplaintRoadmapChartProps {
  grievanceId?: string;
  token?: string;
  status?: string;
  rawStatus?: string;
  stage?: string;
  assignedTo?: string | null;
  departmentName?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  dueAt?: string | null;
  resolvedAt?: string | null;
  closedAt?: string | null;
  events?: Array<GEvent | RoadmapTraceEvent>;
  compact?: boolean;
  variant?: 'compact4' | 'stepper8';
  estimatedCost?: number | null;
  pollIntervalMs?: number;
  onLiveSync?: (grievance: Grievance, events: GEvent[]) => void;
}

export interface LiveTrackStepData {
  stepNum: 1 | 2 | 3 | 4;
  code: string;
  title: string;
  metaLine: string;
  pillLabel: string;
  state: 'completed' | 'active' | 'pending' | 'cancelled';
  detailText: string;
}

/** Maps any UI-API stage, Prisma status, or trace history into active step 1..10. */
export function resolveActiveRoadmapStep(
  stage?: string,
  status?: string,
  events?: Array<GEvent | RoadmapTraceEvent>
): number {
  const s = (stage || '').toLowerCase().trim();
  const st = (status || '').toLowerCase().trim();

  // Highest signal from explicit stage
  const stageMap: Record<string, number> = {
    registered: 1,
    triaged: 2,
    human_review: 3,
    human_review_required: 3,
    assigned: 4,
    inspection: 5,
    inspection_pending: 5,
    inspection_completed: 5,
    estimation: 6,
    approval: 7,
    approval_pending: 7,
    approved: 7,
    in_progress: 8,
    work_completed: 9,
    resolved: 9,
    closed: 10,
  };

  let step = stageMap[s] || 0;

  // Check Prisma / upper-case status codes as well
  const statusMap: Record<string, number> = {
    draft: 1,
    registered: 1,
    triaged: 2,
    open: 2,
    more_info_required: 3,
    waiting_for_citizen_information: 3,
    duplicate_related: 3,
    human_review_required: 3,
    assigned: 4,
    inspection_pending: 5,
    inspection_completed: 5,
    action_planned: 6,
    waiting_for_external_agency: 6,
    approval_pending: 7,
    approved: 7,
    work_assigned: 8,
    verification_pending: 8,
    in_progress: 8,
    escalated: 8,
    reopened: 8,
    resolution_reported: 9,
    citizen_notified: 9,
    work_completed: 9,
    resolved: 9,
    closed: 10,
    cancelled_with_reason: 10,
    rejected: 10,
  };

  if (statusMap[st] && statusMap[st] > step) {
    step = statusMap[st];
  }

  // Reopened disputes stay in active remediation (step 8), never pushed to historical 9/10 closure events
  if (st === 'reopened') {
    return 8;
  }

  // Also scan event trail to never under-report progress if events exist
  if (events && events.length > 0) {
    for (const ev of events) {
      const stepVal = 'step' in ev ? ev.step || '' : '';
      const actVal = 'action' in ev ? ev.action || '' : '';
      const code = `${stepVal} ${actVal}`.toLowerCase();
      if (code.includes('closure') || code.includes('closed')) step = Math.max(step, 10);
      else if (code.includes('resolution') || code.includes('resolved')) step = Math.max(step, 9);
      else if (code.includes('work_order') || code.includes('in_progress')) step = Math.max(step, 8);
      else if (code.includes('approval') || code.includes('sanction')) step = Math.max(step, 7);
      else if (code.includes('estimat')) step = Math.max(step, 6);
      else if (code.includes('inspect')) step = Math.max(step, 5);
      else if (code.includes('assign')) step = Math.max(step, 4);
      else if (code.includes('human_review') || code.includes('desk') || code.includes('triag')) step = Math.max(step, 3);
      else if (code.includes('policy') || code.includes('ai_structured')) step = Math.max(step, 2);
    }
  }

  return Math.max(1, Math.min(10, step || 1));
}

/** Projects the 10-stage workflow state cleanly into the 4-stage live tracking line. */
export function mapStepToFourStageTrack(
  step10: number,
  status?: string
): { activeStep: 1 | 2 | 3 | 4; allCompleted: boolean; isCancelled: boolean } {
  const st = (status || '').toLowerCase().trim();
  if (st === 'rejected' || st === 'cancelled_with_reason') {
    return { activeStep: 4, allCompleted: false, isCancelled: true };
  }
  if (step10 <= 1) {
    return { activeStep: 1, allCompleted: false, isCancelled: false };
  }
  if (step10 >= 2 && step10 <= 5) {
    return { activeStep: 2, allCompleted: false, isCancelled: false };
  }
  if (step10 >= 6 && step10 <= 8) {
    return { activeStep: 3, allCompleted: false, isCancelled: false };
  }
  if (step10 === 9) {
    return { activeStep: 4, allCompleted: false, isCancelled: false };
  }
  return { activeStep: 4, allCompleted: true, isCancelled: false };
}

function formatTrackDateTime(iso: string | null | undefined, lang: 'en' | 'mr' | 'hi', shortOnly = false): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const locale = lang === 'mr' ? 'mr-IN' : lang === 'hi' ? 'hi-IN' : 'en-US';
  try {
    if (shortOnly) {
      return d.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    }
    return d.toLocaleString(locale, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function findMatchingEventTime(
  events: Array<GEvent | RoadmapTraceEvent>,
  patterns: string[]
): string | null {
  if (!events || events.length === 0) return null;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    const stepVal = 'step' in ev ? ev.step || '' : '';
    const actVal = 'action' in ev ? ev.action || '' : '';
    const stageVal = 'stage' in ev ? (ev as GEvent).stage || '' : '';
    const hay = `${stepVal} ${actVal} ${stageVal}`.toLowerCase();
    if (patterns.some((p) => hay.includes(p))) {
      return ('created_at' in ev ? ev.created_at : undefined) || ('timestamp' in ev ? ev.timestamp : undefined) || null;
    }
  }
  return null;
}

export function buildLiveTrackingSteps(params: {
  lang: 'en' | 'mr' | 'hi';
  step10: number;
  status?: string;
  stage?: string;
  token?: string;
  assignedTo?: string | null;
  departmentName?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  dueAt?: string | null;
  resolvedAt?: string | null;
  closedAt?: string | null;
  events?: Array<GEvent | RoadmapTraceEvent>;
}): LiveTrackStepData[] {
  const {
    lang,
    step10,
    status,
    stage,
    token,
    assignedTo,
    departmentName,
    createdAt,
    updatedAt,
    dueAt,
    resolvedAt,
    closedAt,
    events = [],
  } = params;

  const { activeStep, allCompleted, isCancelled } = mapStepToFourStageTrack(step10, status);
  const st = (status || '').toLowerCase().trim();
  const sg = (stage || '').toLowerCase().trim();

  const stateFor = (num: 1 | 2 | 3 | 4): LiveTrackStepData['state'] => {
    if (isCancelled && num === 4) return 'cancelled';
    if (allCompleted) return 'completed';
    if (num < activeStep) return 'completed';
    if (num === activeStep) return 'active';
    return 'pending';
  };

  const t1 = formatTrackDateTime(
    createdAt || findMatchingEventTime(events, ['registered', 'created', 'lodged', 'intake']),
    lang
  );
  const t2 = formatTrackDateTime(
    findMatchingEventTime(events, ['assign', 'inspect', 'triag', 'human_review', 'policy']) ||
      (activeStep >= 2 ? updatedAt || createdAt : null),
    lang
  );
  const t3 = formatTrackDateTime(
    findMatchingEventTime(events, ['work', 'estimat', 'approv', 'sanction', 'reopen', 'escalat', 'in_progress']) ||
      (activeStep >= 3 ? updatedAt : null),
    lang
  );
  const t4Done = formatTrackDateTime(
    closedAt ||
      resolvedAt ||
      findMatchingEventTime(events, ['closed', 'closure', 'resolved', 'resolution']) ||
      (activeStep >= 4 ? updatedAt : null),
    lang
  );
  const t4Est = formatTrackDateTime(dueAt, lang, true);

  const labels = {
    en: {
      step: 'STEP',
      s1Title: 'Complaint Registered',
      s1PillDone: '✓ Registered',
      s1PillActive: 'Intake Live',
      s1Detail: 'Complaint logged into Nagarpalika registry with unique tracking token.',
      s2Title: 'Under Investigation',
      s2OfficerAssigned: assignedTo ? `Officer: ${assignedTo}` : departmentName ? departmentName : 'Officer Assigned',
      s2AiChecked: 'AI Policy Gate Checked',
      s2HumanReview: 'Human Review Desk',
      s2Inspection: 'Field Inspection',
      s2Waiting: 'Intake Triage',
      s2PillDone: '✓ Verified',
      s2PillHuman: 'Human Review',
      s2PillInspect: 'Inspecting',
      s2PillAssigned: 'Officer Assigned',
      s2PillActive: 'Investigating',
      s2PillPending: 'Pending',
      s3Title: 'Action In Progress',
      s3Reopened: 'Dispute Reopened',
      s3Escalated: 'Escalated to Senior',
      s3Approval: 'Sanction Gate Pending',
      s3Estimation: 'Cost Estimation',
      s3Dispatched: assignedTo ? `Field Team (${assignedTo})` : 'Field Team Dispatched',
      s3Waiting: 'Awaiting Action',
      s3PillDone: '✓ Work Complete',
      s3PillReopen: 'Reopened',
      s3PillEsc: 'Escalated',
      s3PillApproval: 'Approval Gate',
      s3PillEst: 'Estimating',
      s3PillRepair: 'On-Site Repair',
      s3PillPending: 'Pending',
      s4Title: 'Resolved & Closed',
      s4ClosedMeta: 'Verified & Closed',
      s4ResolvedMeta: 'Awaiting Citizen Sign-Off',
      s4CancelledMeta: 'Closed with Reason',
      s4EstPrefix: 'Est.',
      s4EstMeta: 'Final Verification',
      s4PillClosed: '✓ Closed',
      s4PillResolved: 'Confirm Resolution',
      s4PillCancelled: 'Cancelled',
      s4PillPending: 'Pending',
    },
    mr: {
      step: 'टप्पा',
      s1Title: 'तक्रार नोंदणी',
      s1PillDone: '✓ नोंदणी पूर्ण',
      s1PillActive: 'नोंदणी सुरू',
      s1Detail: 'अद्वितीय टोकनसह नगरपालिका प्रणालीत तक्रार नोंदवली.',
      s2Title: 'तपासणी सुरू',
      s2OfficerAssigned: assignedTo ? `अधिकारी: ${assignedTo}` : departmentName ? departmentName : 'अधिकारी नियुक्त',
      s2AiChecked: 'AI व नियम पडताळणी',
      s2HumanReview: 'मानवी तपासणी कक्ष',
      s2Inspection: 'प्रत्यक्ष स्थळ पाहणी',
      s2Waiting: 'प्राथमिक छाननी',
      s2PillDone: '✓ प्रमाणित',
      s2PillHuman: 'मानवी तपासणी',
      s2PillInspect: 'स्थळ पाहणी',
      s2PillAssigned: 'अधिकारी नियुक्त',
      s2PillActive: 'तपासणी सुरू',
      s2PillPending: 'प्रलंबित',
      s3Title: 'प्रत्यक्ष कार्यवाही सुरू',
      s3Reopened: 'तक्रार पुन्हा उघडली',
      s3Escalated: 'वरिष्ठांकडे वर्ग',
      s3Approval: 'आर्थिक मंजुरी प्रतीक्षेत',
      s3Estimation: 'अंदाजपत्रक तयार होत आहे',
      s3Dispatched: assignedTo ? `पथक (${assignedTo})` : 'फिल्ड पथक रवाना',
      s3Waiting: 'कार्यवाही प्रतीक्षेत',
      s3PillDone: '✓ काम पूर्ण',
      s3PillReopen: 'पुन्हा उघडली',
      s3PillEsc: 'वरिष्ठ स्तर',
      s3PillApproval: 'मंजुरी कक्ष',
      s3PillEst: 'अंदाजपत्रक',
      s3PillRepair: 'प्रत्यक्ष दुरुस्ती',
      s3PillPending: 'प्रलंबित',
      s4Title: 'निवारण व बंद',
      s4ClosedMeta: 'प्रमाणित व बंद',
      s4ResolvedMeta: 'नागरिक पुष्टी प्रतीक्षेत',
      s4CancelledMeta: 'कारणासह रद्द',
      s4EstPrefix: 'अपेक्षित',
      s4EstMeta: 'अंतिम पडताळणी',
      s4PillClosed: '✓ प्रकरण बंद',
      s4PillResolved: 'पुष्टी करा',
      s4PillCancelled: 'रद्द',
      s4PillPending: 'प्रलंबित',
    },
    hi: {
      step: 'चरण',
      s1Title: 'शिकायत दर्ज',
      s1PillDone: '✓ पंजीकृत',
      s1PillActive: 'लाइव पंजीकरण',
      s1Detail: 'यूनिक ट्रैकिंग टोकन के साथ नगर पालिका रजिस्ट्री में शिकायत दर्ज।',
      s2Title: 'जाँच प्रगति पर',
      s2OfficerAssigned: assignedTo ? `अधिकारी: ${assignedTo}` : departmentName ? departmentName : 'अधिकारी नियुक्त',
      s2AiChecked: 'AI नीति जाँच पूर्ण',
      s2HumanReview: 'मानव समीक्षा डेस्क',
      s2Inspection: 'स्थल निरीक्षण',
      s2Waiting: 'प्राथमिक छंटनी',
      s2PillDone: '✓ सत्यापित',
      s2PillHuman: 'मानव समीक्षा',
      s2PillInspect: 'निरीक्षण जारी',
      s2PillAssigned: 'अधिकारी नियुक्त',
      s2PillActive: 'जाँच जारी',
      s2PillPending: 'लंबित',
      s3Title: 'कार्रवाई प्रगति पर',
      s3Reopened: 'शिकायत पुनः खोली गई',
      s3Escalated: 'उच्च अधिकारी को अग्रसारित',
      s3Approval: 'वित्तीय स्वीकृति लंबित',
      s3Estimation: 'लागत अनुमान जारी',
      s3Dispatched: assignedTo ? `फील्ड टीम (${assignedTo})` : 'फील्ड टीम रवाना',
      s3Waiting: 'कार्रवाई लंबित',
      s3PillDone: '✓ कार्य पूर्ण',
      s3PillReopen: 'पुनः खोली गई',
      s3PillEsc: 'अग्रसारित',
      s3PillApproval: 'स्वीकृति द्वार',
      s3PillEst: 'अनुमान',
      s3PillRepair: 'स्थल पर मरम्मत',
      s3PillPending: 'लंबित',
      s4Title: 'समाधान व बंद',
      s4ClosedMeta: 'सत्यापित व बंद',
      s4ResolvedMeta: 'नागरिक पुष्टि लंबित',
      s4CancelledMeta: 'कारण सहित बंद',
      s4EstPrefix: 'अनुमानित',
      s4EstMeta: 'अंतिम सत्यापन',
      s4PillClosed: '✓ बंद',
      s4PillResolved: 'पुष्टि करें',
      s4PillCancelled: 'रद्द',
      s4PillPending: 'लंबित',
    },
  }[lang];

  const s1State = stateFor(1);
  const s2State = stateFor(2);
  const s3State = stateFor(3);
  const s4State = stateFor(4);

  // Step 2 dynamic metadata & pill
  let s2Sub = labels.s2Waiting;
  let s2Pill = s2State === 'completed' ? labels.s2PillDone : s2State === 'pending' ? labels.s2PillPending : labels.s2PillActive;
  if (step10 >= 5 || sg === 'inspection' || st.includes('inspection')) {
    s2Sub = assignedTo ? `${labels.s2Inspection} · ${assignedTo}` : labels.s2Inspection;
    if (s2State === 'active') s2Pill = labels.s2PillInspect;
  } else if (step10 === 4 || sg === 'assigned' || st === 'assigned' || assignedTo) {
    s2Sub = labels.s2OfficerAssigned;
    if (s2State === 'active') s2Pill = labels.s2PillAssigned;
  } else if (st.includes('human_review') || sg === 'human_review') {
    s2Sub = labels.s2HumanReview;
    if (s2State === 'active') s2Pill = labels.s2PillHuman;
  } else if (step10 >= 2) {
    s2Sub = departmentName ? `${labels.s2AiChecked} · ${departmentName}` : labels.s2AiChecked;
  }

  // Step 3 dynamic metadata & pill
  let s3Sub = labels.s3Waiting;
  let s3Pill = s3State === 'completed' ? labels.s3PillDone : s3State === 'pending' ? labels.s3PillPending : labels.s3PillRepair;
  if (st === 'reopened') {
    s3Sub = labels.s3Reopened;
    if (s3State === 'active') s3Pill = labels.s3PillReopen;
  } else if (st === 'escalated') {
    s3Sub = labels.s3Escalated;
    if (s3State === 'active') s3Pill = labels.s3PillEsc;
  } else if (step10 === 7 || sg === 'approval' || st.includes('approval')) {
    s3Sub = labels.s3Approval;
    if (s3State === 'active') s3Pill = labels.s3PillApproval;
  } else if (step10 === 6 || sg === 'estimation' || st === 'action_planned') {
    s3Sub = labels.s3Estimation;
    if (s3State === 'active') s3Pill = labels.s3PillEst;
  } else if (step10 >= 8) {
    s3Sub = labels.s3Dispatched;
    if (s3State === 'active') s3Pill = labels.s3PillRepair;
  }

  // Step 4 dynamic metadata & pill
  let s4Meta = t4Est ? `${labels.s4EstPrefix} ${t4Est} • ${labels.s4EstMeta}` : labels.s4EstMeta;
  let s4Pill = labels.s4PillPending;
  if (s4State === 'cancelled') {
    s4Meta = [t4Done, labels.s4CancelledMeta].filter(Boolean).join(' • ');
    s4Pill = labels.s4PillCancelled;
  } else if (s4State === 'completed') {
    s4Meta = [t4Done, labels.s4ClosedMeta].filter(Boolean).join(' • ');
    s4Pill = labels.s4PillClosed;
  } else if (s4State === 'active') {
    s4Meta = [t4Done, labels.s4ResolvedMeta].filter(Boolean).join(' • ');
    s4Pill = labels.s4PillResolved;
  }

  const latestRemark =
    events && events.length > 0
      ? ('remarks' in events[events.length - 1]
          ? (events[events.length - 1] as GEvent).remarks
          : (events[events.length - 1] as RoadmapTraceEvent).notes) || ''
      : '';

  return [
    {
      stepNum: 1,
      code: `${labels.step} 01`,
      title: labels.s1Title,
      metaLine: [t1, token ? `ID: #${token}` : ''].filter(Boolean).join(' • ') || labels.s1Detail,
      pillLabel: s1State === 'active' ? labels.s1PillActive : labels.s1PillDone,
      state: s1State,
      detailText: labels.s1Detail,
    },
    {
      stepNum: 2,
      code: `${labels.step} 02`,
      title: labels.s2Title,
      metaLine: s2State === 'pending' ? s2Sub : [t2, s2Sub].filter(Boolean).join(' • '),
      pillLabel: s2Pill,
      state: s2State,
      detailText: departmentName ? `${s2Sub} · ${departmentName}` : s2Sub,
    },
    {
      stepNum: 3,
      code: `${labels.step} 03`,
      title: labels.s3Title,
      metaLine: s3State === 'pending' ? s3Sub : [t3, s3Sub].filter(Boolean).join(' • '),
      pillLabel: s3Pill,
      state: s3State,
      detailText: latestRemark || s3Sub,
    },
    {
      stepNum: 4,
      code: `${labels.step} 04`,
      title: labels.s4Title,
      metaLine: s4Meta,
      pillLabel: s4Pill,
      state: s4State,
      detailText: s4Meta,
    },
  ];
}

export interface EightStepTrackData {
  stepNum: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  title: string;
  subText: string;
  activePill: string;
  state: 'completed' | 'active' | 'pending' | 'cancelled';
  detailText: string;
}

/** Maps internal 10-stage workflow state to the 8-step citizen tracking stepper. */
export function mapStep10ToEightStepTrack(
  step10: number,
  status?: string
): { activeStep: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; allCompleted: boolean; isCancelled: boolean } {
  const st = (status || '').toLowerCase().trim();
  if (st === 'rejected' || st === 'cancelled_with_reason') {
    return { activeStep: 8, allCompleted: false, isCancelled: true };
  }
  if (step10 <= 1) return { activeStep: 1, allCompleted: false, isCancelled: false };
  if (step10 >= 2 && step10 <= 4) return { activeStep: 2, allCompleted: false, isCancelled: false };
  if (step10 === 5) return { activeStep: 3, allCompleted: false, isCancelled: false };
  if (step10 === 6) return { activeStep: 4, allCompleted: false, isCancelled: false };
  if (step10 === 7) return { activeStep: 5, allCompleted: false, isCancelled: false };
  if (step10 === 8) return { activeStep: 6, allCompleted: false, isCancelled: false };
  if (step10 === 9) return { activeStep: 7, allCompleted: false, isCancelled: false };
  return { activeStep: 8, allCompleted: true, isCancelled: false };
}

export function buildEightStepTrackingSteps(params: {
  lang: 'en' | 'mr' | 'hi';
  step10: number;
  status?: string;
  stage?: string;
  token?: string;
  assignedTo?: string | null;
  departmentName?: string | null;
  estimatedCost?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  dueAt?: string | null;
  resolvedAt?: string | null;
  closedAt?: string | null;
  events?: Array<GEvent | RoadmapTraceEvent>;
}): EightStepTrackData[] {
  const {
    lang,
    step10,
    status,
    assignedTo,
    departmentName,
    estimatedCost,
    createdAt,
    updatedAt,
    dueAt,
    resolvedAt,
    closedAt,
    events = [],
  } = params;

  const { activeStep, allCompleted, isCancelled } = mapStep10ToEightStepTrack(step10, status);
  const st = (status || '').toLowerCase().trim();

  const stateFor = (num: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8): EightStepTrackData['state'] => {
    if (isCancelled && num === 8) return 'cancelled';
    if (allCompleted) return 'completed';
    if (num < activeStep) return 'completed';
    if (num === activeStep) return 'active';
    return 'pending';
  };

  const tReg = formatTrackDateTime(
    createdAt || findMatchingEventTime(events, ['registered', 'created', 'lodged', 'intake']),
    lang
  );
  const tInspect = formatTrackDateTime(findMatchingEventTime(events, ['inspect']), lang);
  const tRes = formatTrackDateTime(
    resolvedAt || findMatchingEventTime(events, ['resolved', 'resolution']),
    lang
  );
  const tClosed = formatTrackDateTime(
    closedAt || findMatchingEventTime(events, ['closed', 'closure']) || (allCompleted ? updatedAt : null),
    lang
  );
  const tEstClose = formatTrackDateTime(dueAt, lang, true);

  const l8 = {
    en: {
      t1: 'Registered',
      t2: 'Assigned to engineer',
      t3: 'Site inspection',
      t4: 'Estimate review',
      t5: 'Awaiting sanction',
      t6: 'Work in progress',
      t7: 'Work completed',
      t8: 'Closed with feedback',
      verified: 'Verified',
      inspecting: 'Inspecting',
      humanReview: 'Human Review Gate',
      aiTriaged: 'AI Policy Verified',
      estimating: 'Cost Estimate',
      sanctioned: 'Sanctioned',
      sanctionGate: 'Approval Pending',
      reopened: 'Dispute Reopened',
      escalated: 'Escalated',
      onSiteRepair: 'On-Site Repair',
      awaitingConfirm: 'Awaiting Sign-Off',
      verifiedClosed: 'Verified & Closed',
      cancelled: 'Cancelled',
      estPrefix: 'Est.',
      intakeLive: 'Intake Live',
      assignedPill: 'Assigned',
    },
    mr: {
      t1: 'नोंदणी झाली',
      t2: 'अभियंत्याकडे सोपवले',
      t3: 'स्थळ पाहणी',
      t4: 'अंदाजपत्रक तपासणी',
      t5: 'मंजुरी प्रतीक्षेत',
      t6: 'प्रत्यक्ष काम सुरू',
      t7: 'काम पूर्ण',
      t8: 'अभिप्रायासह बंद',
      verified: 'प्रमाणित',
      inspecting: 'पाहणी सुरू',
      humanReview: 'मानवी तपासणी कक्ष',
      aiTriaged: 'AI नियम तपासणी',
      estimating: 'अंदाजपत्रक',
      sanctioned: 'मंजूर',
      sanctionGate: 'मंजुरी प्रतीक्षेत',
      reopened: 'पुन्हा उघडली',
      escalated: 'वरिष्ठ स्तर',
      onSiteRepair: 'प्रत्यक्ष दुरुस्ती',
      awaitingConfirm: 'पुष्टी प्रतीक्षेत',
      verifiedClosed: 'प्रमाणित व बंद',
      cancelled: 'रद्द',
      estPrefix: 'अपेक्षित',
      intakeLive: 'नोंदणी सुरू',
      assignedPill: 'नियुक्त',
    },
    hi: {
      t1: 'पंजीकृत',
      t2: 'अभियंता को सौंपा',
      t3: 'स्थल निरीक्षण',
      t4: 'अनुमान समीक्षा',
      t5: 'स्वीकृति लंबित',
      t6: 'कार्य प्रगति पर',
      t7: 'कार्य पूर्ण',
      t8: 'प्रतिक्रिया सहित बंद',
      verified: 'सत्यापित',
      inspecting: 'निरीक्षण जारी',
      humanReview: 'मानव समीक्षा द्वार',
      aiTriaged: 'AI नीति जाँच',
      estimating: 'लागत अनुमान',
      sanctioned: 'स्वीकृत',
      sanctionGate: 'स्वीकृति लंबित',
      reopened: 'पुनः खोली गई',
      escalated: 'अग्रसारित',
      onSiteRepair: 'स्थल पर मरम्मत',
      awaitingConfirm: 'पुष्टि लंबित',
      verifiedClosed: 'सत्यापित व बंद',
      cancelled: 'रद्द',
      estPrefix: 'अनुमानित',
      intakeLive: 'लाइव पंजीकरण',
      assignedPill: 'नियुक्त',
    },
  }[lang];

  const s1 = stateFor(1);
  const s2 = stateFor(2);
  const s3 = stateFor(3);
  const s4 = stateFor(4);
  const s5 = stateFor(5);
  const s6 = stateFor(6);
  const s7 = stateFor(7);
  const s8 = stateFor(8);

  const s2Sub = assignedTo
    ? assignedTo
    : st.includes('human_review')
      ? l8.humanReview
      : s2 !== 'pending'
        ? departmentName || l8.aiTriaged
        : '';

  const s3Sub = s3 === 'completed' ? tInspect || l8.verified : s3 === 'active' ? l8.inspecting : '';
  const s4Sub =
    estimatedCost && estimatedCost > 0
      ? `₹${Number(estimatedCost).toLocaleString('en-IN')}`
      : s4 === 'active'
        ? l8.estimating
        : '';
  const s5Sub = s5 === 'completed' ? l8.sanctioned : s5 === 'active' ? l8.sanctionGate : '';

  let s6Pill = l8.onSiteRepair;
  if (st === 'reopened') s6Pill = l8.reopened;
  else if (st === 'escalated') s6Pill = l8.escalated;

  const s7Sub = s7 === 'active' ? l8.awaitingConfirm : s7 === 'completed' ? tRes || l8.verified : '';
  const s8Sub =
    s8 === 'cancelled'
      ? l8.cancelled
      : s8 === 'completed'
        ? tClosed || l8.verifiedClosed
        : tEstClose
          ? `${l8.estPrefix} ${tEstClose}`
          : '';

  return [
    {
      stepNum: 1,
      title: l8.t1,
      subText: tReg,
      activePill: l8.intakeLive,
      state: s1,
      detailText: tReg || l8.t1,
    },
    {
      stepNum: 2,
      title: l8.t2,
      subText: s2Sub,
      activePill: st.includes('human_review') ? l8.humanReview : l8.assignedPill,
      state: s2,
      detailText: s2Sub || l8.t2,
    },
    {
      stepNum: 3,
      title: l8.t3,
      subText: s3Sub,
      activePill: l8.inspecting,
      state: s3,
      detailText: s3Sub || l8.t3,
    },
    {
      stepNum: 4,
      title: l8.t4,
      subText: s4Sub,
      activePill: l8.estimating,
      state: s4,
      detailText: s4Sub || l8.t4,
    },
    {
      stepNum: 5,
      title: l8.t5,
      subText: s5Sub,
      activePill: l8.sanctionGate,
      state: s5,
      detailText: s5Sub || l8.t5,
    },
    {
      stepNum: 6,
      title: l8.t6,
      subText: s6 === 'active' && assignedTo ? assignedTo : '',
      activePill: s6Pill,
      state: s6,
      detailText: assignedTo ? `${s6Pill} · ${assignedTo}` : s6Pill,
    },
    {
      stepNum: 7,
      title: l8.t7,
      subText: s7Sub,
      activePill: l8.awaitingConfirm,
      state: s7,
      detailText: s7Sub || l8.t7,
    },
    {
      stepNum: 8,
      title: l8.t8,
      subText: s8Sub,
      activePill: s8 === 'cancelled' ? l8.cancelled : l8.verifiedClosed,
      state: s8,
      detailText: s8Sub || l8.t8,
    },
  ];
}

function StepIcon({ stepNum, state }: { stepNum: 1 | 2 | 3 | 4; state: LiveTrackStepData['state'] }) {
  if (state === 'cancelled' && stepNum === 4) {
    return <XCircle className="w-8 h-8" strokeWidth={2} />;
  }
  if (stepNum === 1) {
    return <ClipboardCheck className="w-8 h-8" strokeWidth={2.2} />;
  }
  if (stepNum === 2) {
    return <FileSearch className="w-8 h-8" strokeWidth={2.2} />;
  }
  if (stepNum === 3) {
    if (state === 'active') {
      return (
        <div className="relative flex items-center justify-center">
          <Settings className="w-8 h-8 animate-[spin_9s_linear_infinite]" strokeWidth={2.2} />
          <Radio className="w-3.5 h-3.5 absolute -top-1 -right-1.5 text-amber-200" strokeWidth={2.5} />
        </div>
      );
    }
    return <Settings className="w-8 h-8" strokeWidth={2.1} />;
  }
  return <ShieldCheck className="w-8 h-8" strokeWidth={2.1} />;
}

export default function ComplaintRoadmapChart({
  grievanceId,
  token,
  status,
  rawStatus,
  stage,
  assignedTo,
  departmentName,
  createdAt,
  updatedAt,
  dueAt,
  resolvedAt,
  closedAt,
  events = [],
  compact = false,
  variant = 'compact4',
  estimatedCost = null,
  pollIntervalMs = 3000,
  onLiveSync,
}: ComplaintRoadmapChartProps) {
  const { lang } = useI18n();
  const l = (lang === 'mr' || lang === 'hi' ? lang : 'en') as 'en' | 'mr' | 'hi';

  const [liveGrievance, setLiveGrievance] = useState<Grievance | null>(null);
  const [liveEvents, setLiveEvents] = useState<Array<GEvent | RoadmapTraceEvent> | null>(null);
  const [expandedStep, setExpandedStep] = useState<number | null>(null);
  const onLiveSyncRef = useRef(onLiveSync);
  const lastSyncSigRef = useRef<string>('');

  useEffect(() => {
    onLiveSyncRef.current = onLiveSync;
  }, [onLiveSync]);

  // Reset cached live data when viewing a different complaint
  useEffect(() => {
    setLiveGrievance(null);
    setLiveEvents(null);
    setExpandedStep(null);
    lastSyncSigRef.current = '';
  }, [grievanceId, token]);

  const effectiveStatus = liveGrievance?.raw_status || liveGrievance?.status || rawStatus || status;
  const effectiveStage = liveGrievance?.stage || stage;
  const effectiveAssigned = liveGrievance ? liveGrievance.assigned_to : assignedTo;
  const effectiveCreatedAt = liveGrievance?.created_at || createdAt;
  const effectiveUpdatedAt = liveGrievance?.updated_at || updatedAt;
  const effectiveDueAt = liveGrievance?.due_at || dueAt;
  const effectiveResolvedAt = liveGrievance?.resolved_at || resolvedAt;
  const effectiveClosedAt = liveGrievance?.closed_at || closedAt;
  const effectiveEvents = liveEvents ?? events;
  const effectiveToken = liveGrievance?.token || token;

  const syncNow = useCallback(async () => {
    const queryKey = grievanceId ? `id=${encodeURIComponent(grievanceId)}` : token ? `token=${encodeURIComponent(token)}` : '';
    if (!queryKey) return;

    try {
      const gRes = await fetch(`/api/grievances?${queryKey}`, { cache: 'no-store' });
      let latestG: Grievance | null = null;
      if (gRes.ok) {
        const rows = await gRes.json();
        if (Array.isArray(rows) && rows.length > 0) {
          latestG = rows[0];
          setLiveGrievance(latestG);
        }
      }

      const evKey = latestG?.id || grievanceId || token;
      let latestEvs: GEvent[] = [];
      if (evKey) {
        const eRes = await fetch(`/api/events?grievance_id=${encodeURIComponent(evKey)}`, { cache: 'no-store' });
        if (eRes.ok) {
          const evData = await eRes.json();
          if (Array.isArray(evData)) {
            latestEvs = evData;
            setLiveEvents(evData);
          }
        }
      }

      const sig = `${latestG?.raw_status || latestG?.status || ''}|${latestG?.stage || ''}|${latestG?.assigned_to || ''}|${latestG?.updated_at || ''}|${latestEvs.length}`;
      if (latestG && onLiveSyncRef.current && sig !== lastSyncSigRef.current) {
        lastSyncSigRef.current = sig;
        onLiveSyncRef.current(latestG, latestEvs);
      }
    } catch {
      // Silent background poll never breaks UI rendering
    }
  }, [grievanceId, token]);

  // Automatic live updates without page refresh (polling + cross-tab BroadcastChannel + tab focus)
  useEffect(() => {
    if (!grievanceId && !token) return;
    let active = true;

    const runSync = () => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      syncNow();
    };

    // Initial silent fetch so dates/events populate even when parent only had summary list row
    runSync();

    const timer = pollIntervalMs > 0 ? setInterval(runSync, pollIntervalMs) : null;
    const onFocusOrVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncNow();
      }
    };
    const onCustomEvent = () => syncNow();

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener(GRIEVANCE_LIVE_EVENT, onCustomEvent);

    let bc: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      try {
        bc = new BroadcastChannel(GRIEVANCE_LIVE_CHANNEL);
        bc.onmessage = () => syncNow();
      } catch {}
    }

    return () => {
      active = false;
      if (timer) clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener(GRIEVANCE_LIVE_EVENT, onCustomEvent);
      bc?.close();
    };
  }, [grievanceId, token, pollIntervalMs, syncNow]);

  const currentStep10 = useMemo(
    () => resolveActiveRoadmapStep(effectiveStage, effectiveStatus, effectiveEvents),
    [effectiveStage, effectiveStatus, effectiveEvents]
  );

  const trackSteps = useMemo(
    () =>
      buildLiveTrackingSteps({
        lang: l,
        step10: currentStep10,
        status: effectiveStatus,
        stage: effectiveStage,
        token: effectiveToken,
        assignedTo: effectiveAssigned,
        departmentName,
        createdAt: effectiveCreatedAt,
        updatedAt: effectiveUpdatedAt,
        dueAt: effectiveDueAt,
        resolvedAt: effectiveResolvedAt,
        closedAt: effectiveClosedAt,
        events: effectiveEvents,
      }),
    [
      l,
      currentStep10,
      effectiveStatus,
      effectiveStage,
      effectiveToken,
      effectiveAssigned,
      departmentName,
      effectiveCreatedAt,
      effectiveUpdatedAt,
      effectiveDueAt,
      effectiveResolvedAt,
      effectiveClosedAt,
      effectiveEvents,
    ]
  );

  const { activeStep, allCompleted, isCancelled } = useMemo(
    () => mapStepToFourStageTrack(currentStep10, effectiveStatus),
    [currentStep10, effectiveStatus]
  );

  const effectiveEstimatedCost = liveGrievance?.estimated_cost ?? estimatedCost;
  const eightSteps = useMemo(
    () =>
      buildEightStepTrackingSteps({
        lang: l,
        step10: currentStep10,
        status: effectiveStatus,
        stage: effectiveStage,
        token: effectiveToken,
        assignedTo: effectiveAssigned,
        departmentName,
        estimatedCost: effectiveEstimatedCost,
        createdAt: effectiveCreatedAt,
        updatedAt: effectiveUpdatedAt,
        dueAt: effectiveDueAt,
        resolvedAt: effectiveResolvedAt,
        closedAt: effectiveClosedAt,
        events: effectiveEvents,
      }),
    [
      l,
      currentStep10,
      effectiveStatus,
      effectiveStage,
      effectiveToken,
      effectiveAssigned,
      departmentName,
      effectiveEstimatedCost,
      effectiveCreatedAt,
      effectiveUpdatedAt,
      effectiveDueAt,
      effectiveResolvedAt,
      effectiveClosedAt,
      effectiveEvents,
    ]
  );
  const eightTrackMeta = useMemo(
    () => mapStep10ToEightStepTrack(currentStep10, effectiveStatus),
    [currentStep10, effectiveStatus]
  );

  const headings = {
    en: {
      liveAction: 'LIVE ACTION',
      liveSync: 'Live Tracking',
      completed: 'Completed',
      escalated: 'Escalated',
      reopened: 'Reopened',
      humanReview: 'Human Review Gate',
      deptLabel: 'Dept',
      officerLabel: 'Officer',
    },
    mr: {
      liveAction: 'थेट कृती',
      liveSync: 'थेट मागोवा',
      completed: 'पूर्ण झाले',
      escalated: 'वरिष्ठांकडे वर्ग',
      reopened: 'पुन्हा उघडली',
      humanReview: 'मानवी तपासणी कक्ष',
      deptLabel: 'विभाग',
      officerLabel: 'अधिकारी',
    },
    hi: {
      liveAction: 'लाइव कार्रवाई',
      liveSync: 'लाइव ट्रैकिंग',
      completed: 'पूर्ण',
      escalated: 'उच्च अधिकारी को अग्रसारित',
      reopened: 'पुनः खोली गई',
      humanReview: 'मानव समीक्षा द्वार',
      deptLabel: 'विभाग',
      officerLabel: 'अधिकारी',
    },
  }[l];

  const statusNormalized = (effectiveStatus || '').toLowerCase();
  const isEscalated = statusNormalized === 'escalated';
  const isReopened = statusNormalized === 'reopened';
  const isHumanReview = statusNormalized.includes('human_review');
  const activeStepObj = trackSteps.find((s) => s.state === 'active') || trackSteps[3];
  const detailStepObj = expandedStep ? trackSteps.find((s) => s.stepNum === expandedStep) : null;

  if (variant === 'stepper8') {
    const activeEightObj = eightSteps.find((s) => s.state === 'active') || eightSteps[7];
    const detailEightObj = expandedStep ? eightSteps.find((s) => s.stepNum === expandedStep) : null;
    const stepWordShort = l === 'mr' ? 'टप्पा' : l === 'hi' ? 'चरण' : 'Step';

    return (
      <div
        data-testid="live-tracking-stepper8"
        data-active-step={eightTrackMeta.activeStep}
        data-all-completed={eightTrackMeta.allCompleted ? 'true' : 'false'}
        className="rounded-2xl border border-[#E4DDCE] bg-white px-5 py-5 sm:px-7 sm:py-6 shadow-[0_8px_24px_-18px_rgba(20,36,31,0.2)]"
      >
        {/* Top Live Strip matching preview image */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-[#14241F]">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  eightTrackMeta.allCompleted
                    ? 'bg-[#0D5C56]'
                    : eightTrackMeta.isCancelled
                      ? 'bg-rose-500'
                      : 'bg-emerald-500 animate-pulse'
                }`}
              />
              {headings.liveSync}
            </span>
            {effectiveToken && (
              <span className="font-mono text-[11px] font-bold text-[#4E4637] bg-[#F5F1E6] border border-[#E4DDCE] px-2.5 py-0.5 rounded-full">
                #{effectiveToken}
              </span>
            )}
            {isEscalated && (
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                {headings.escalated}
              </span>
            )}
            {isReopened && (
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                {headings.reopened}
              </span>
            )}
            {isHumanReview && (
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                {headings.humanReview}
              </span>
            )}
          </div>

          <span className="text-[12px] font-semibold text-slate-500">
            {eightTrackMeta.allCompleted
              ? `${headings.completed} · 100%`
              : `${stepWordShort} ${eightTrackMeta.activeStep}/8 · ${activeEightObj.title}`}
          </span>
        </div>

        {/* DESKTOP 8-STEP HORIZONTAL STEPPER */}
        <div className="hidden md:grid grid-cols-8 gap-0 pt-10 pb-2 relative">
          {eightSteps.map((step, idx) => {
            const nextStep = eightSteps[idx + 1];
            const hasConnector = idx < eightSteps.length - 1;
            const isDoneDone = hasConnector && step.state === 'completed' && nextStep?.state === 'completed';
            const isDoneToActive = hasConnector && step.state === 'completed' && nextStep?.state === 'active';

            const nodeClass =
              step.state === 'completed'
                ? 'w-9 h-9 bg-[#0D5C56] text-white border-2 border-white shadow-[0_2px_10px_rgba(13,92,86,0.32)]'
                : step.state === 'active'
                  ? 'w-11 h-11 bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white border-[2.5px] border-orange-400 shadow-[0_0_0_6px_rgba(251,146,60,0.22),0_0_20px_rgba(37,99,235,0.36)]'
                  : step.state === 'cancelled'
                    ? 'w-9 h-9 bg-rose-50 text-rose-500 border-2 border-rose-300'
                    : 'w-9 h-9 bg-white text-slate-300 border-2 border-[#DDD5C4]';

            return (
              <div key={step.stepNum} className="relative flex flex-col items-center text-center px-1">
                <div className="relative w-full h-12 flex items-center justify-center">
                  {hasConnector && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 left-[calc(50%+20px)] right-[calc(-50%+20px)] flex items-center z-0"
                    >
                      {isDoneDone ? (
                        <div className="w-full h-[3.5px] rounded-full bg-[#0D5C56] relative overflow-hidden">
                          <div className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-emerald-200/70 to-transparent live-track-shine" />
                        </div>
                      ) : isDoneToActive ? (
                        <div className="w-full h-[4px] rounded-full bg-gradient-to-r from-[#0D5C56] via-[#2563EB] to-[#F97316] shadow-[0_0_10px_rgba(37,99,235,0.35)] relative overflow-hidden">
                          <div className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/80 to-transparent live-track-shine" />
                        </div>
                      ) : (
                        <div className="w-full h-0 border-t-[2.5px] border-dashed border-[#DDD5C4]" />
                      )}
                    </div>
                  )}

                  {step.state === 'active' && (
                    <div className="absolute -top-8 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white border border-orange-300 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-900 shadow-[0_4px_12px_-2px_rgba(249,115,22,0.28)]">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-85" />
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-orange-500" />
                        </span>
                        {headings.liveAction}
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setExpandedStep((prev) => (prev === step.stepNum ? null : step.stepNum))}
                    aria-label={`${stepWordShort} ${step.stepNum}: ${step.title}`}
                    className={`rounded-full flex items-center justify-center relative z-10 transition-all duration-400 hover:scale-105 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D5C56] ${nodeClass}`}
                  >
                    {step.state === 'completed' ? (
                      <Check className="w-4 h-4" strokeWidth={2.8} />
                    ) : step.state === 'cancelled' ? (
                      <XCircle className="w-4 h-4" strokeWidth={2.2} />
                    ) : step.state === 'active' ? (
                      <Settings className="w-5 h-5 animate-[spin_9s_linear_infinite]" strokeWidth={2.2} />
                    ) : null}
                  </button>
                </div>

                <div className="mt-2 space-y-0.5 px-0.5">
                  <p
                    className={`text-[12px] leading-tight ${
                      step.state === 'active'
                        ? 'font-extrabold text-[#2563EB]'
                        : step.state === 'completed'
                          ? 'font-semibold text-[#14241F]'
                          : step.state === 'cancelled'
                            ? 'font-bold text-rose-600'
                            : 'font-medium text-slate-500'
                    }`}
                  >
                    {step.title}
                  </p>
                  {step.subText && (
                    <p className="text-[10px] leading-tight text-slate-500 font-medium">{step.subText}</p>
                  )}
                  {step.state === 'active' && (
                    <div className="pt-1">
                      <span className="inline-block px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[9.5px] font-bold">
                        {step.activePill}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* MOBILE 8-STEP VERTICAL STEPPER */}
        <div className="md:hidden pt-4 space-y-0">
          {eightSteps.map((step, idx) => {
            const nextStep = eightSteps[idx + 1];
            const hasConnector = idx < eightSteps.length - 1;
            const isDoneDone = hasConnector && step.state === 'completed' && nextStep?.state === 'completed';
            const isDoneToActive = hasConnector && step.state === 'completed' && nextStep?.state === 'active';

            const mobNode =
              step.state === 'completed'
                ? 'w-7 h-7 bg-[#0D5C56] text-white'
                : step.state === 'active'
                  ? 'w-8 h-8 bg-[#2563EB] text-white ring-4 ring-orange-400/30'
                  : step.state === 'cancelled'
                    ? 'w-7 h-7 bg-rose-50 text-rose-500 border border-rose-300'
                    : 'w-7 h-7 bg-white border-2 border-[#DDD5C4]';

            return (
              <div key={step.stepNum} className="flex items-stretch gap-3">
                <div className="flex flex-col items-center">
                  <button
                    type="button"
                    onClick={() => setExpandedStep((prev) => (prev === step.stepNum ? null : step.stepNum))}
                    className={`rounded-full grid place-items-center shrink-0 transition ${mobNode}`}
                  >
                    {step.state === 'completed' ? (
                      <Check className="w-3.5 h-3.5" strokeWidth={2.8} />
                    ) : step.state === 'cancelled' ? (
                      <XCircle className="w-3.5 h-3.5" strokeWidth={2.2} />
                    ) : step.state === 'active' ? (
                      <Settings className="w-4 h-4 animate-[spin_9s_linear_infinite]" strokeWidth={2.2} />
                    ) : null}
                  </button>
                  {hasConnector && (
                    <div className="w-0.5 flex-1 min-h-[20px] my-1">
                      {isDoneDone ? (
                        <div className="w-full h-full bg-[#0D5C56]" />
                      ) : isDoneToActive ? (
                        <div className="w-full h-full bg-gradient-to-b from-[#0D5C56] via-[#2563EB] to-[#F97316]" />
                      ) : (
                        <div className="w-0 h-full border-l-2 border-dashed border-[#DDD5C4]" />
                      )}
                    </div>
                  )}
                </div>

                <div className="pb-3.5 pt-0.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p
                      className={`text-[13px] ${
                        step.state === 'active'
                          ? 'font-bold text-[#2563EB]'
                          : step.state === 'completed'
                            ? 'font-semibold text-[#14241F]'
                            : 'font-medium text-slate-500'
                      }`}
                    >
                      {step.title}
                    </p>
                    {step.state === 'active' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-orange-300 text-[9px] font-extrabold uppercase tracking-wider text-slate-900">
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-pulse" />
                        {headings.liveAction}
                      </span>
                    )}
                  </div>
                  {step.subText && <p className="text-[11px] text-slate-500 mt-0.5">{step.subText}</p>}
                  {step.state === 'active' && (
                    <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                      {step.activePill}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Clickable compact step detail drawer */}
        {!compact && detailEightObj && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div>
              <span className="font-bold text-[#14241F]">
                {stepWordShort} {detailEightObj.stepNum}/8 · {detailEightObj.title}:
              </span>{' '}
              <span>{detailEightObj.detailText}</span>
            </div>
            <div className="flex flex-wrap gap-3">
              {departmentName && (
                <span>
                  {headings.deptLabel}: <strong className="text-[#14241F]">{departmentName}</strong>
                </span>
              )}
              {effectiveAssigned && (
                <span>
                  {headings.officerLabel}: <strong className="text-[#14241F]">{effectiveAssigned}</strong>
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid="live-tracking-line"
      data-active-step={activeStep}
      data-all-completed={allCompleted ? 'true' : 'false'}
      className="rounded-2xl border border-slate-200/90 bg-gradient-to-b from-white via-[#F9FBFE] to-[#F2F6FC] p-5 sm:px-8 sm:py-7 shadow-[0_12px_32px_-22px_rgba(15,23,42,0.28)]"
    >
      {/* Subtle Live Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
            <span
              className={`w-2 h-2 rounded-full ${
                allCompleted ? 'bg-emerald-500' : isCancelled ? 'bg-rose-500' : 'bg-emerald-500 animate-pulse'
              }`}
            />
            {headings.liveSync}
          </span>
          {effectiveToken && (
            <span className="font-mono text-[11px] font-bold text-slate-700 bg-white border border-slate-200/80 px-2.5 py-0.5 rounded-full shadow-2xs">
              #{effectiveToken}
            </span>
          )}
          {isEscalated && (
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
              {headings.escalated}
            </span>
          )}
          {isReopened && (
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
              {headings.reopened}
            </span>
          )}
          {isHumanReview && (
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
              {headings.humanReview}
            </span>
          )}
        </div>

        <span className="text-[11px] font-semibold text-slate-500">
          {allCompleted ? `${headings.completed} · 100%` : `${activeStepObj.code} · ${activeStepObj.pillLabel}`}
        </span>
      </div>

      {/* DESKTOP / TABLET HORIZONTAL 4-STEP LIVE TRACKING LINE */}
      <div className="hidden md:grid grid-cols-4 gap-0 pt-10 pb-2 relative">
        {trackSteps.map((step, idx) => {
          const nextStep = trackSteps[idx + 1];
          const hasConnector = idx < trackSteps.length - 1;
          const isCompletedSegment =
            hasConnector &&
            step.state === 'completed' &&
            nextStep?.state === 'completed';
          const isActivePulseSegment =
            hasConnector &&
            step.state === 'completed' &&
            nextStep?.state === 'active';

          const circleClass =
            step.state === 'completed'
              ? idx === 0
                ? 'bg-gradient-to-br from-[#138A56] via-[#1CA568] to-[#26BD78] text-white border-[3px] border-white/80 shadow-[0_0_0_9px_rgba(22,163,74,0.14),0_12px_24px_-8px_rgba(22,163,74,0.48)]'
                : 'bg-gradient-to-br from-[#1BB06B] via-[#27C27B] to-[#34D399] text-white border-[3px] border-white/80 shadow-[0_0_0_9px_rgba(16,185,129,0.14),0_12px_24px_-8px_rgba(16,185,129,0.45)]'
              : step.state === 'active'
                ? 'bg-gradient-to-br from-[#2563EB] via-[#3B82F6] to-[#1D4ED8] text-white border-[3px] border-orange-400 shadow-[0_0_0_7px_rgba(251,146,60,0.22),0_0_28px_rgba(59,130,246,0.42)]'
                : step.state === 'cancelled'
                  ? 'bg-gradient-to-b from-rose-50 to-rose-100 text-rose-500 border-[2px] border-white shadow-[0_0_0_8px_rgba(244,63,94,0.12)]'
                  : 'bg-gradient-to-b from-[#F4F7FA] to-[#E3E9F0] text-slate-400 border-[2px] border-white shadow-[0_0_0_9px_rgba(148,163,184,0.16),0_8px_18px_-8px_rgba(100,116,139,0.25)]';

          const pillClass =
            step.state === 'completed'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
              : step.state === 'active'
                ? 'bg-blue-50 text-blue-700 border-blue-200 shadow-2xs'
                : step.state === 'cancelled'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : 'bg-slate-100/90 text-slate-500 border-slate-200';

          return (
            <div key={step.stepNum} className="relative flex flex-col items-center text-center px-2">
              {/* Circle + Connector Row */}
              <div className="relative w-full h-[84px] flex items-center justify-center">
                {/* Connector extending to center of next column */}
                {hasConnector && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 left-[calc(50%+44px)] right-[calc(-50%+44px)] flex items-center z-0"
                  >
                    {isCompletedSegment ? (
                      <div className="w-full h-[7px] rounded-full bg-gradient-to-r from-[#169B5C] via-[#1DB46E] to-[#2DD4BF] shadow-[0_0_12px_rgba(16,185,129,0.45)] relative overflow-hidden">
                        <div className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/75 to-transparent live-track-shine" />
                      </div>
                    ) : isActivePulseSegment ? (
                      <div className="w-full flex items-center relative">
                        <div className="w-[62%] h-[7px] rounded-l-full bg-gradient-to-r from-[#1DB46E] via-[#14B8A6] to-[#38BDF8] shadow-[0_0_14px_rgba(56,189,248,0.5)] relative overflow-hidden">
                          <div className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/75 to-transparent live-track-shine" />
                        </div>
                        <svg
                          viewBox="0 0 80 28"
                          preserveAspectRatio="none"
                          className="w-[38%] h-7 -ml-0.5 overflow-visible"
                        >
                          <defs>
                            <filter id={`pulse-shadow-${step.stepNum}`} x="-30%" y="-40%" width="160%" height="180%">
                              <feDropShadow dx="0" dy="0" stdDeviation="2.5" floodColor="#FB923C" floodOpacity="0.9" />
                            </filter>
                          </defs>
                          <path
                            d="M 0 14 L 80 14"
                            fill="none"
                            stroke="#93C5FD"
                            strokeWidth="4"
                            strokeLinecap="round"
                            opacity="0.55"
                          />
                          <path
                            d="M 0 14 L 14 14 C 20 14, 24 4, 30 4 C 36 4, 38 24, 44 24 C 50 24, 53 14, 59 14 L 80 14"
                            fill="none"
                            stroke="#FB923C"
                            strokeWidth="2.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            filter={`url(#pulse-shadow-${step.stepNum})`}
                            className="live-wave-flow"
                          />
                        </svg>
                      </div>
                    ) : (
                      <div className="w-full h-0 border-t-[3px] border-dashed border-slate-300/90" />
                    )}
                  </div>
                )}

                {/* Floating LIVE ACTION Pill above active node */}
                {step.state === 'active' && (
                  <div className="absolute -top-9 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-orange-300/90 text-[10px] font-extrabold uppercase tracking-wider text-slate-900 shadow-[0_6px_16px_-2px_rgba(249,115,22,0.32)]">
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-80" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-orange-500" />
                      </span>
                      {headings.liveAction}
                    </span>
                  </div>
                )}

                {/* Interactive Circular Node */}
                <button
                  type="button"
                  onClick={() => setExpandedStep((prev) => (prev === step.stepNum ? null : step.stepNum))}
                  aria-label={`${step.code}: ${step.title} (${step.pillLabel})`}
                  className={`w-[80px] h-[80px] rounded-full flex items-center justify-center relative z-10 transition-all duration-500 hover:scale-105 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${circleClass}`}
                >
                  <StepIcon stepNum={step.stepNum} state={step.state} />
                </button>
              </div>

              {/* Labels & Status Pill */}
              <div className="mt-4 space-y-1 max-w-[220px]">
                <p
                  className={`text-[11px] font-extrabold uppercase tracking-wider ${
                    step.state === 'completed'
                      ? 'text-teal-700'
                      : step.state === 'active'
                        ? 'text-blue-600'
                        : step.state === 'cancelled'
                          ? 'text-rose-600'
                          : 'text-slate-400'
                  }`}
                >
                  {step.code}
                </p>
                <h3
                  className={`text-[15.5px] font-bold leading-snug ${
                    step.state === 'completed'
                      ? 'text-slate-900'
                      : step.state === 'active'
                        ? 'text-blue-600 font-extrabold'
                        : step.state === 'cancelled'
                          ? 'text-rose-700'
                          : 'text-slate-400'
                  }`}
                >
                  {step.title}
                </h3>
                <p
                  className={`text-[11.5px] leading-snug min-h-[18px] ${
                    step.state === 'pending' ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  {step.metaLine}
                </p>
                <div className="pt-1.5">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full border text-[11px] font-bold ${pillClass}`}
                  >
                    {step.state === 'active' && (
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
                    )}
                    {step.pillLabel}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* MOBILE VERTICAL LIVE TRACKING LINE (< md screens) */}
      <div className="md:hidden space-y-0">
        {trackSteps.map((step, idx) => {
          const nextStep = trackSteps[idx + 1];
          const hasConnector = idx < trackSteps.length - 1;
          const isCompletedSegment =
            hasConnector && step.state === 'completed' && nextStep?.state === 'completed';
          const isActivePulseSegment =
            hasConnector && step.state === 'completed' && nextStep?.state === 'active';

          const mobileCircle =
            step.state === 'completed'
              ? 'bg-gradient-to-br from-[#169C5D] to-[#27C27B] text-white border-2 border-white shadow-[0_0_0_5px_rgba(16,185,129,0.16)]'
              : step.state === 'active'
                ? 'bg-gradient-to-br from-[#2563EB] to-[#3B82F6] text-white border-2 border-orange-400 shadow-[0_0_0_5px_rgba(251,146,60,0.22)]'
                : step.state === 'cancelled'
                  ? 'bg-rose-100 text-rose-500 border-2 border-white'
                  : 'bg-slate-200/80 text-slate-400 border-2 border-white';

          return (
            <div key={step.stepNum} className="flex items-stretch gap-4">
              <div className="flex flex-col items-center">
                <button
                  type="button"
                  onClick={() => setExpandedStep((prev) => (prev === step.stepNum ? null : step.stepNum))}
                  className={`w-12 h-12 rounded-full grid place-items-center shrink-0 transition-all duration-300 ${mobileCircle}`}
                >
                  {step.state === 'completed' ? (
                    <Check className="w-5 h-5" strokeWidth={2.8} />
                  ) : (
                    <span className="scale-75">
                      <StepIcon stepNum={step.stepNum} state={step.state} />
                    </span>
                  )}
                </button>
                {hasConnector && (
                  <div className="w-1 flex-1 min-h-[28px] my-1 rounded-full overflow-hidden flex justify-center">
                    {isCompletedSegment ? (
                      <div className="w-full h-full bg-gradient-to-b from-emerald-500 to-teal-400 rounded-full" />
                    ) : isActivePulseSegment ? (
                      <div className="w-full h-full bg-gradient-to-b from-emerald-500 via-cyan-400 to-orange-400 rounded-full animate-pulse" />
                    ) : (
                      <div className="w-0 h-full border-l-2 border-dashed border-slate-300" />
                    )}
                  </div>
                )}
              </div>

              <div className="pb-5 pt-0.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    {step.code}
                  </span>
                  {step.state === 'active' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-orange-300 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-900 shadow-2xs">
                      <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-pulse" />
                      {headings.liveAction}
                    </span>
                  )}
                </div>
                <p
                  className={`text-sm font-bold mt-0.5 ${
                    step.state === 'active'
                      ? 'text-blue-600'
                      : step.state === 'pending'
                        ? 'text-slate-400'
                        : 'text-slate-900'
                  }`}
                >
                  {step.title}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{step.metaLine}</p>
                <span className="inline-block mt-1.5 text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                  {step.pillLabel}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Optional compact stage inspector when citizen clicks any node */}
      {!compact && detailStepObj && (
        <div className="mt-4 pt-3.5 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div>
            <span className="font-bold text-slate-800">
              {detailStepObj.code} · {detailStepObj.title}:
            </span>{' '}
            <span>{detailStepObj.detailText}</span>
          </div>
          <div className="flex flex-wrap gap-3">
            {departmentName && (
              <span>
                {headings.deptLabel}: <strong className="text-slate-900">{departmentName}</strong>
              </span>
            )}
            {effectiveAssigned && (
              <span>
                {headings.officerLabel}: <strong className="text-slate-900">{effectiveAssigned}</strong>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
