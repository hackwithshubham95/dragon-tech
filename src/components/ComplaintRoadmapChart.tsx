'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Building2,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FileText,
  Hammer,
  HardHat,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import type { GEvent } from '@/lib/ui-api';

export interface RoadmapTraceEvent {
  step?: string;
  action?: string;
  actor_name?: string;
  actor_role?: string;
  result?: string;
  notes?: string;
  created_at?: string;
  timestamp?: string;
}

interface ComplaintRoadmapChartProps {
  token?: string;
  status?: string;
  stage?: string;
  assignedTo?: string | null;
  departmentName?: string | null;
  events?: Array<GEvent | RoadmapTraceEvent>;
  compact?: boolean;
}

interface StepDef {
  num: string;
  index: number; // 1..10
  color: string;
  darkText?: boolean;
  label: { en: string; mr: string; hi: string };
  sub: { en: string; mr: string; hi: string };
  role: { en: string; mr: string; hi: string };
  Icon: React.ComponentType<{ className?: string }>;
}

const STEPS: StepDef[] = [
  {
    num: '01',
    index: 1,
    color: '#035388',
    label: { en: 'Registered', mr: 'तक्रार नोंदणी', hi: 'पंजीकृत' },
    sub: {
      en: 'Complaint logged & unique token issued.',
      mr: 'तक्रार नोंदवून अद्वितीय टोकन दिले.',
      hi: 'शिकायत दर्ज कर टोकन जारी किया।',
    },
    role: { en: 'Citizen / Clerk', mr: 'नागरिक / लिपिक', hi: 'नागरिक / क्लर्क' },
    Icon: FileText,
  },
  {
    num: '02',
    index: 2,
    color: '#3898EC',
    label: { en: 'AI Policy Gate', mr: 'AI व नियम तपासणी', hi: 'AI व नीति जाँच' },
    sub: {
      en: 'AI categorized & checked Category Master SLA.',
      mr: 'AI वर्गीकरण व SLA नियमांची पडताळणी.',
      hi: 'AI वर्गीकरण और SLA नियमों की जाँच।',
    },
    role: { en: 'Agents 01–04', mr: 'AI प्रणाली', hi: 'AI सिस्टम' },
    Icon: Bot,
  },
  {
    num: '03',
    index: 3,
    color: '#55A630',
    label: { en: 'Desk Triage', mr: 'कक्ष छाननी', hi: 'डेस्क छंटनी' },
    sub: {
      en: 'Desk operator verified ward, boundary & duplicates.',
      mr: 'प्रभाग, सीमा व दुहेरी तक्रारींची पडताळणी.',
      hi: 'वार्ड, सीमा और डुप्लीकेट की सत्यापन।',
    },
    role: { en: 'Desk Operator', mr: 'कक्ष चालक', hi: 'डेस्क ऑपरेटर' },
    Icon: ClipboardCheck,
  },
  {
    num: '04',
    index: 4,
    color: '#9CC012',
    label: { en: 'Dept Assigned', mr: 'अधिकारी नियुक्ती', hi: 'अधिकारी नियुक्त' },
    sub: {
      en: 'Allocated to responsible municipal officer.',
      mr: 'संबंधित विभाग व अधिकाऱ्याकडे वर्ग केले.',
      hi: 'संबंधित विभाग और अधिकारी को सौंपा।',
    },
    role: { en: 'Dept Supervisor', mr: 'विभाग पर्यवेक्षक', hi: 'विभाग पर्यवेक्षक' },
    Icon: Building2,
  },
  {
    num: '05',
    index: 5,
    color: '#F4C414',
    darkText: true,
    label: { en: 'Field Inspection', mr: 'क्षेत्र पाहणी', hi: 'स्थल निरीक्षण' },
    sub: {
      en: 'Junior engineer visited site & uploaded findings.',
      mr: 'अभियंत्याची प्रत्यक्ष स्थळ पाहणी व नोंद.',
      hi: 'इंजीनियर द्वारा मौके का निरीक्षण व रिपोर्ट।',
    },
    role: { en: 'Field Engineer', mr: 'क्षेत्र अभियंता', hi: 'फील्ड इंजीनियर' },
    Icon: HardHat,
  },
  {
    num: '06',
    index: 6,
    color: '#F28B1D',
    label: { en: 'Cost Estimate', mr: 'अंदाजपत्रक', hi: 'अनुमान लागत' },
    sub: {
      en: 'Material, crew & technical cost estimate prepared.',
      mr: 'दुरुस्तीचे तांत्रिक व आर्थिक अंदाजपत्रक तयार.',
      hi: 'मरम्मत का तकनीकी व वित्तीय अनुमान तैयार।',
    },
    role: { en: 'Estimation Team', mr: 'अंदाजपत्रक कक्ष', hi: 'अनुमान टीम' },
    Icon: Calculator,
  },
  {
    num: '07',
    index: 7,
    color: '#EE768E',
    label: { en: 'Sanction Gate', mr: 'मंजुरी आदेश', hi: 'वित्तीय स्वीकृति' },
    sub: {
      en: 'Work order reviewed & financially approved.',
      mr: 'वरिष्ठ अधिकाऱ्याकडून कामास मंजुरी.',
      hi: 'वरिष्ठ अधिकारी द्वारा कार्य स्वीकृत।',
    },
    role: { en: 'Senior Officer', mr: 'वरिष्ठ अधिकारी', hi: 'वरिष्ठ अधिकारी' },
    Icon: ShieldCheck,
  },
  {
    num: '08',
    index: 8,
    color: '#D92929',
    label: { en: 'Work Ongoing', mr: 'प्रत्यक्ष काम सुरू', hi: 'कार्य प्रगति पर' },
    sub: {
      en: 'Municipal field crew executing on-ground repair.',
      mr: 'प्रत्यक्ष दुरुस्तीचे काम मैदानावर सुरू आहे.',
      hi: 'मैदान पर मरम्मत कार्य प्रगति पर है।',
    },
    role: { en: 'Field Crew', mr: 'फिल्ड पथक', hi: 'फील्ड टीम' },
    Icon: Hammer,
  },
  {
    num: '09',
    index: 9,
    color: '#D81B7A',
    label: { en: 'Resolved', mr: 'निवारण पूर्ण', hi: 'निवारण पूर्ण' },
    sub: {
      en: 'Work verified complete; Email/WhatsApp alert sent.',
      mr: 'काम पूर्ण होऊन नागरिकाला संदेश पाठवला.',
      hi: 'कार्य पूर्ण व नागरिक को सूचना भेजी गई।',
    },
    role: { en: 'Supervisor', mr: 'पर्यवेक्षक', hi: 'पर्यवेक्षक' },
    Icon: FileCheck2,
  },
  {
    num: '10',
    index: 10,
    color: '#6D1658',
    label: { en: 'Closed & Rated', mr: 'प्रमाणित व बंद', hi: 'सत्यापित व बंद' },
    sub: {
      en: 'Citizen confirmed satisfaction & audit locked.',
      mr: 'नागरिक अभिप्रायानंतर प्रकरण बंद केले.',
      hi: 'नागरिक संतुष्टि के बाद प्रकरण बंद।',
    },
    role: { en: 'Citizen & Audit', mr: 'नागरिक व ऑडिट', hi: 'नागरिक व ऑडिट' },
    Icon: UserCheck,
  },
];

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

export default function ComplaintRoadmapChart({
  token,
  status,
  stage,
  assignedTo,
  departmentName,
  events = [],
  compact = false,
}: ComplaintRoadmapChartProps) {
  const { lang } = useI18n();
  const l = (lang === 'mr' || lang === 'hi' ? lang : 'en') as 'en' | 'mr' | 'hi';

  const currentStep = useMemo(() => resolveActiveRoadmapStep(stage, status, events), [stage, status, events]);
  const [selectedStep, setSelectedStep] = useState<number>(currentStep);

  useEffect(() => {
    setSelectedStep(currentStep);
  }, [currentStep, token]);

  const activeInfo = STEPS.find((s) => s.index === selectedStep) || STEPS[currentStep - 1];
  const pct = Math.round((currentStep / 10) * 100);

  const headings = {
    en: {
      title: 'Live Complaint Update Chart',
      sub: 'Track every stage from citizen filing to final verified closure',
      stepWord: 'Stage',
      youAreHere: 'YOU ARE HERE',
      completed: 'Completed',
      pending: 'Upcoming',
      progress: 'Overall Progress',
      escalated: 'Escalated',
      reopened: 'Reopened',
      humanReview: 'Human Review Gate',
      clickHint: 'Click any step circle for stage details',
      deptLabel: 'Dept',
      officerLabel: 'Officer',
    },
    mr: {
      title: 'तक्रार प्रगती व अद्यतन तक्ता',
      sub: 'तक्रार नोंदणीपासून अंतिम निवारणापर्यंत प्रत्येक टप्पा पहा',
      stepWord: 'टप्पा',
      youAreHere: 'सद्यस्थिती',
      completed: 'पूर्ण झाले',
      pending: 'पुढील टप्पा',
      progress: 'एकूण प्रगती',
      escalated: 'वरिष्ठांकडे वर्ग',
      reopened: 'पुन्हा उघडली',
      humanReview: 'मानवी तपासणी कक्ष',
      clickHint: 'तपशीलासाठी कोणत्याही टप्प्यावर क्लिक करा',
      deptLabel: 'विभाग',
      officerLabel: 'अधिकारी',
    },
    hi: {
      title: 'शिकायत प्रगति व अपडेट चार्ट',
      sub: 'शिकायत दर्ज होने से अंतिम समाधान तक हर चरण देखें',
      stepWord: 'चरण',
      youAreHere: 'वर्तमान स्थिति',
      completed: 'पूर्ण',
      pending: 'आगामी',
      progress: 'कुल प्रगति',
      escalated: 'उच्च अधिकारी को अग्रसारित',
      reopened: 'पुनः खोली गई',
      humanReview: 'मानव समीक्षा द्वार',
      clickHint: 'विवरण के लिए किसी भी चरण पर क्लिक करें',
      deptLabel: 'विभाग',
      officerLabel: 'अधिकारी',
    },
  }[l];

  const getVisualState = (idx: number) => {
    const done = idx < currentStep;
    const isCurrent = idx === currentStep;
    const reached = idx <= currentStep;
    return { done, isCurrent, reached };
  };

  // Helper to return opacity/filter for SVG segments based on completion
  const segStyle = (idx: number): React.CSSProperties => {
    const { reached } = getVisualState(idx);
    return {
      opacity: reached ? 1 : 0.3,
      filter: idx === currentStep ? 'drop-shadow(0px 6px 12px rgba(15, 23, 42, 0.28))' : reached ? 'drop-shadow(0px 3px 6px rgba(15, 23, 42, 0.14))' : 'none',
      cursor: 'pointer',
      transition: 'all 220ms ease',
    };
  };

  const statusNormalized = (status || '').toLowerCase();
  const isEscalated = statusNormalized === 'escalated';
  const isReopened = statusNormalized === 'reopened';
  const isHumanReview = statusNormalized.includes('human_review');

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm space-y-5">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-brand-50 text-brand border border-[#C6E0D9] text-[11px] font-bold uppercase tracking-wider">
              <Sparkles className="w-3 h-3" /> {headings.stepWord} {currentStep}/10
            </span>
            {token && (
              <span className="font-mono text-xs font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md">
                {token}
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
          <h2 className="font-display text-xl sm:text-2xl text-slate-900 mt-1">{headings.title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{headings.sub}</p>
        </div>

        {/* Live completion pill */}
        <div className="flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{headings.progress}</p>
            <p className="text-sm font-extrabold text-slate-900">
              {pct}% · {STEPS[currentStep - 1].label[l]}
            </p>
          </div>
          <div className="w-11 h-11 rounded-full grid place-items-center font-extrabold text-xs text-white shadow-sm" style={{ backgroundColor: STEPS[currentStep - 1].color }}>
            {STEPS[currentStep - 1].num}
          </div>
        </div>
      </div>

      {/* DESKTOP / TABLET S-CURVE WINDING ARROW CHART */}
      <div className="hidden md:block w-full overflow-x-auto">
        <svg
          viewBox="0 0 1120 670"
          className="w-full h-auto max-w-5xl mx-auto select-none"
          role="img"
          aria-label="10-step winding complaint progress chart"
        >
          <defs>
            <filter id="pulseGlow" x="-25%" y="-25%" width="150%" height="150%">
              <feDropShadow dx="0" dy="0" stdDeviation="5" floodColor="#ea580c" floodOpacity="0.65" />
            </filter>
          </defs>

          {/* ================= ROW 1: LEFT -> RIGHT (01 -> 02 -> 03 -> 04 U-TURN) ================= */}

          {/* STEP 04 CURVED RIGHT U-TURN (renders behind 03 tip & 05 tail cleanly) */}
          <g onClick={() => setSelectedStep(4)} style={segStyle(4)}>
            <path
              d="M 810 80 H 865 A 105 105 0 0 1 865 290 H 825"
              fill="none"
              stroke="#9CC012"
              strokeWidth="48"
              strokeLinecap="round"
            />
            {/* Arrowhead pointing left into Row 2 Step 05 */}
            <polygon points="835,253 790,290 835,327" fill="#9CC012" />
            <circle
              cx="815"
              cy="80"
              r="24"
              fill="#ffffff"
              stroke={currentStep === 4 ? '#ea580c' : '#9CC012'}
              strokeWidth={currentStep === 4 ? 4 : 3}
              filter={currentStep === 4 ? 'url(#pulseGlow)' : undefined}
            />
            <text x="815" y="86" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">
              04
            </text>
            <text x="935" y="176" textAnchor="middle" fontSize="13" fontWeight="800" fill="#ffffff" transform="rotate(90 935 176)">
              {STEPS[3].label[l]}
            </text>
            {currentStep === 4 && (
              <g>
                <rect x="752" y="18" width="126" height="22" rx="11" fill="#0f172a" />
                <text x="815" y="33" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
                  {headings.youAreHere}
                </text>
              </g>
            )}
          </g>

          {/* STEP 03: GREEN ARROW (565 -> 805) */}
          <g onClick={() => setSelectedStep(3)} style={segStyle(3)}>
            <path
              d="M 555 56 H 750 L 792 80 L 750 104 H 555 A 24 24 0 0 1 555 56 Z"
              fill="#55A630"
            />
            <circle
              cx="575"
              cy="80"
              r="24"
              fill="#ffffff"
              stroke={currentStep === 3 ? '#ea580c' : '#55A630'}
              strokeWidth={currentStep === 3 ? 4 : 3}
              filter={currentStep === 3 ? 'url(#pulseGlow)' : undefined}
            />
            <text x="575" y="86" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">
              03
            </text>
            <text x="676" y="85" textAnchor="middle" fontSize="14" fontWeight="700" fill="#ffffff">
              {STEPS[2].label[l]}
            </text>
            {currentStep === 3 && (
              <g>
                <rect x="512" y="18" width="126" height="22" rx="11" fill="#0f172a" />
                <text x="575" y="33" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
                  {headings.youAreHere}
                </text>
              </g>
            )}
          </g>

          {/* STEP 02: SKY BLUE ARROW (315 -> 565) */}
          <g onClick={() => setSelectedStep(2)} style={segStyle(2)}>
            <path
              d="M 310 56 H 505 L 547 80 L 505 104 H 310 A 24 24 0 0 1 310 56 Z"
              fill="#3898EC"
            />
            <circle
              cx="330"
              cy="80"
              r="24"
              fill="#ffffff"
              stroke={currentStep === 2 ? '#ea580c' : '#3898EC'}
              strokeWidth={currentStep === 2 ? 4 : 3}
              filter={currentStep === 2 ? 'url(#pulseGlow)' : undefined}
            />
            <text x="330" y="86" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">
              02
            </text>
            <text x="432" y="85" textAnchor="middle" fontSize="14" fontWeight="700" fill="#ffffff">
              {STEPS[1].label[l]}
            </text>
            {currentStep === 2 && (
              <g>
                <rect x="267" y="18" width="126" height="22" rx="11" fill="#0f172a" />
                <text x="330" y="33" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
                  {headings.youAreHere}
                </text>
              </g>
            )}
          </g>

          {/* STEP 01: DEEP BLUE ARROW (65 -> 315) */}
          <g onClick={() => setSelectedStep(1)} style={segStyle(1)}>
            <path
              d="M 85 56 H 262 L 304 80 L 262 104 H 85 A 24 24 0 0 1 85 56 Z"
              fill="#035388"
            />
            <circle
              cx="88"
              cy="80"
              r="24"
              fill="#ffffff"
              stroke={currentStep === 1 ? '#ea580c' : '#035388'}
              strokeWidth={currentStep === 1 ? 4 : 3}
              filter={currentStep === 1 ? 'url(#pulseGlow)' : undefined}
            />
            <text x="88" y="86" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">
              01
            </text>
            <text x="190" y="85" textAnchor="middle" fontSize="14" fontWeight="700" fill="#ffffff">
              {STEPS[0].label[l]}
            </text>
            {currentStep === 1 && (
              <g>
                <rect x="25" y="18" width="126" height="22" rx="11" fill="#0f172a" />
                <text x="88" y="33" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
                  {headings.youAreHere}
                </text>
              </g>
            )}
          </g>

          {/* Row 1 caption summaries */}
          {[
            { x: 185, s: STEPS[0] },
            { x: 430, s: STEPS[1] },
            { x: 675, s: STEPS[2] },
          ].map(({ x, s }) => (
            <g key={s.num} onClick={() => setSelectedStep(s.index)} style={{ cursor: 'pointer', opacity: s.index <= currentStep ? 1 : 0.45 }}>
              <text x={x} y="142" textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
                {s.role[l]}
              </text>
              <text x={x} y="159" textAnchor="middle" fontSize="10.5" fill="#64748b">
                {s.sub[l].slice(0, 38)}
              </text>
            </g>
          ))}

          {/* ================= ROW 2: RIGHT -> LEFT (05 <- 06 <- 07 U-TURN) ================= */}

          {/* STEP 07 CURVED LEFT U-TURN (Row 2 -> Row 3) */}
          <g onClick={() => setSelectedStep(7)} style={segStyle(7)}>
            <path
              d="M 290 290 H 235 A 105 105 0 0 0 235 500 H 275"
              fill="none"
              stroke="#EE768E"
              strokeWidth="48"
              strokeLinecap="round"
            />
            {/* Arrowhead pointing right into Row 3 Step 08 */}
            <polygon points="265,463 310,500 265,537" fill="#EE768E" />
            <circle
              cx="285"
              cy="290"
              r="24"
              fill="#ffffff"
              stroke={currentStep === 7 ? '#ea580c' : '#EE768E'}
              strokeWidth={currentStep === 7 ? 4 : 3}
              filter={currentStep === 7 ? 'url(#pulseGlow)' : undefined}
            />
            <text x="285" y="296" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">
              07
            </text>
            <text x="165" y="396" textAnchor="middle" fontSize="13" fontWeight="800" fill="#ffffff" transform="rotate(-90 165 396)">
              {STEPS[6].label[l]}
            </text>
            {currentStep === 7 && (
              <g>
                <rect x="222" y="228" width="126" height="22" rx="11" fill="#0f172a" />
                <text x="285" y="243" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
                  {headings.youAreHere}
                </text>
              </g>
            )}
          </g>

          {/* STEP 06: ORANGE ARROW (545 -> 305, Right -> Left) */}
          <g onClick={() => setSelectedStep(6)} style={segStyle(6)}>
            <path
              d="M 555 266 H 355 L 313 290 L 355 314 H 555 A 24 24 0 0 0 555 266 Z"
              fill="#F28B1D"
            />
            <circle
              cx="535"
              cy="290"
              r="24"
              fill="#ffffff"
              stroke={currentStep === 6 ? '#ea580c' : '#F28B1D'}
              strokeWidth={currentStep === 6 ? 4 : 3}
              filter={currentStep === 6 ? 'url(#pulseGlow)' : undefined}
            />
            <text x="535" y="296" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">
              06
            </text>
            <text x="430" y="295" textAnchor="middle" fontSize="14" fontWeight="700" fill="#ffffff">
              {STEPS[5].label[l]}
            </text>
            {currentStep === 6 && (
              <g>
                <rect x="472" y="228" width="126" height="22" rx="11" fill="#0f172a" />
                <text x="535" y="243" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
                  {headings.youAreHere}
                </text>
              </g>
            )}
          </g>

          {/* STEP 05: GOLD ARROW (800 -> 555, Right -> Left) */}
          <g onClick={() => setSelectedStep(5)} style={segStyle(5)}>
            <path
              d="M 790 266 H 605 L 563 290 L 605 314 H 790 A 24 24 0 0 0 790 266 Z"
              fill="#F4C414"
            />
            <circle
              cx="778"
              cy="290"
              r="24"
              fill="#ffffff"
              stroke={currentStep === 5 ? '#ea580c' : '#F4C414'}
              strokeWidth={currentStep === 5 ? 4 : 3}
              filter={currentStep === 5 ? 'url(#pulseGlow)' : undefined}
            />
            <text x="778" y="296" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">
              05
            </text>
            <text x="678" y="295" textAnchor="middle" fontSize="14" fontWeight="800" fill="#0f172a">
              {STEPS[4].label[l]}
            </text>
            {currentStep === 5 && (
              <g>
                <rect x="715" y="228" width="126" height="22" rx="11" fill="#0f172a" />
                <text x="778" y="243" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
                  {headings.youAreHere}
                </text>
              </g>
            )}
          </g>

          {/* Row 2 caption summaries */}
          {[
            { x: 675, s: STEPS[4] },
            { x: 430, s: STEPS[5] },
          ].map(({ x, s }) => (
            <g key={s.num} onClick={() => setSelectedStep(s.index)} style={{ cursor: 'pointer', opacity: s.index <= currentStep ? 1 : 0.45 }}>
              <text x={x} y="352" textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
                {s.role[l]}
              </text>
              <text x={x} y="369" textAnchor="middle" fontSize="10.5" fill="#64748b">
                {s.sub[l].slice(0, 38)}
              </text>
            </g>
          ))}

          {/* ================= ROW 3: LEFT -> RIGHT (08 -> 09 -> 10) ================= */}

          {/* STEP 10: PLUM ARROW */}
          <g onClick={() => setSelectedStep(10)} style={segStyle(10)}>
            <path
              d="M 800 476 H 995 L 1042 500 L 995 524 H 800 A 24 24 0 0 1 800 476 Z"
              fill="#6D1658"
            />
            <circle
              cx="820"
              cy="500"
              r="24"
              fill="#ffffff"
              stroke={currentStep === 10 ? '#ea580c' : '#6D1658'}
              strokeWidth={currentStep === 10 ? 4 : 3}
              filter={currentStep === 10 ? 'url(#pulseGlow)' : undefined}
            />
            <text x="820" y="506" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">
              10
            </text>
            <text x="920" y="505" textAnchor="middle" fontSize="14" fontWeight="700" fill="#ffffff">
              {STEPS[9].label[l]}
            </text>
            {currentStep === 10 && (
              <g>
                <rect x="757" y="438" width="126" height="22" rx="11" fill="#0f172a" />
                <text x="820" y="453" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
                  {headings.youAreHere}
                </text>
              </g>
            )}
          </g>

          {/* STEP 09: MAGENTA ARROW */}
          <g onClick={() => setSelectedStep(9)} style={segStyle(9)}>
            <path
              d="M 555 476 H 748 L 792 500 L 748 524 H 555 A 24 24 0 0 1 555 476 Z"
              fill="#D81B7A"
            />
            <circle
              cx="575"
              cy="500"
              r="24"
              fill="#ffffff"
              stroke={currentStep === 9 ? '#ea580c' : '#D81B7A'}
              strokeWidth={currentStep === 9 ? 4 : 3}
              filter={currentStep === 9 ? 'url(#pulseGlow)' : undefined}
            />
            <text x="575" y="506" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">
              09
            </text>
            <text x="676" y="505" textAnchor="middle" fontSize="14" fontWeight="700" fill="#ffffff">
              {STEPS[8].label[l]}
            </text>
            {currentStep === 9 && (
              <g>
                <rect x="512" y="438" width="126" height="22" rx="11" fill="#0f172a" />
                <text x="575" y="453" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
                  {headings.youAreHere}
                </text>
              </g>
            )}
          </g>

          {/* STEP 08: CRIMSON ARROW */}
          <g onClick={() => setSelectedStep(8)} style={segStyle(8)}>
            <path
              d="M 315 476 H 505 L 548 500 L 505 524 H 315 A 24 24 0 0 1 315 476 Z"
              fill="#D92929"
            />
            <circle
              cx="332"
              cy="500"
              r="24"
              fill="#ffffff"
              stroke={currentStep === 8 ? '#ea580c' : '#D92929'}
              strokeWidth={currentStep === 8 ? 4 : 3}
              filter={currentStep === 8 ? 'url(#pulseGlow)' : undefined}
            />
            <text x="332" y="506" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">
              08
            </text>
            <text x="432" y="505" textAnchor="middle" fontSize="14" fontWeight="700" fill="#ffffff">
              {STEPS[7].label[l]}
            </text>
            {currentStep === 8 && (
              <g>
                <rect x="269" y="438" width="126" height="22" rx="11" fill="#0f172a" />
                <text x="332" y="453" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
                  {headings.youAreHere}
                </text>
              </g>
            )}
          </g>

          {/* Row 3 caption summaries */}
          {[
            { x: 432, s: STEPS[7] },
            { x: 675, s: STEPS[8] },
            { x: 920, s: STEPS[9] },
          ].map(({ x, s }) => (
            <g key={s.num} onClick={() => setSelectedStep(s.index)} style={{ cursor: 'pointer', opacity: s.index <= currentStep ? 1 : 0.45 }}>
              <text x={x} y="564" textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
                {s.role[l]}
              </text>
              <text x={x} y="581" textAnchor="middle" fontSize="10.5" fill="#64748b">
                {s.sub[l].slice(0, 38)}
              </text>
            </g>
          ))}

          {/* Legend */}
          <g transform="translate(80, 622)">
            <circle cx="8" cy="8" r="6" fill="#55A630" />
            <text x="20" y="12" fontSize="11" fontWeight="600" fill="#475569">
              {headings.completed}
            </text>
            <circle cx="130" cy="8" r="7" fill="#ffffff" stroke="#ea580c" strokeWidth="3" />
            <text x="144" y="12" fontSize="11" fontWeight="700" fill="#0f172a">
              {headings.youAreHere}
            </text>
            <circle cx="285" cy="8" r="6" fill="#cbd5e1" />
            <text x="298" y="12" fontSize="11" fontWeight="600" fill="#64748b">
              {headings.pending}
            </text>
            <text x="960" y="12" textAnchor="end" fontSize="11" fill="#64748b">
              {headings.clickHint}
            </text>
          </g>
        </svg>
      </div>

      {/* MOBILE STEPPER CARDS (< md screens) */}
      <div className="md:hidden grid grid-cols-1 gap-2">
        {STEPS.map((step) => {
          const { done, isCurrent, reached } = getVisualState(step.index);
          const Icon = step.Icon;
          return (
            <button
              key={step.num}
              type="button"
              onClick={() => setSelectedStep(step.index)}
              className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
                isCurrent
                  ? 'border-orange-500 bg-orange-50/70 shadow-xs'
                  : reached
                    ? 'border-slate-200 bg-white'
                    : 'border-slate-100 bg-slate-50 opacity-60'
              }`}
            >
              <span
                className="w-9 h-9 rounded-full grid place-items-center text-xs font-extrabold shrink-0"
                style={{
                  backgroundColor: step.color,
                  color: step.darkText ? '#0f172a' : '#ffffff',
                }}
              >
                {step.num}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold text-slate-900 truncate">{step.label[l]}</p>
                  {isCurrent && (
                    <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-slate-900 text-white">
                      {headings.youAreHere}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 truncate">{step.sub[l]}</p>
              </div>
              {done ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <Icon className="w-4 h-4 text-slate-400 shrink-0" />}
            </button>
          );
        })}
      </div>

      {/* SELECTED STAGE INSPECTOR CARD */}
      {!compact && activeInfo && (
        <div
          className="rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{
            borderColor: `${activeInfo.color}55`,
            backgroundColor: `${activeInfo.color}0D`,
          }}
        >
          <div className="flex items-start gap-3">
            <span
              className="w-10 h-10 rounded-xl grid place-items-center font-extrabold text-sm shrink-0 shadow-xs"
              style={{
                backgroundColor: activeInfo.color,
                color: activeInfo.darkText ? '#0f172a' : '#ffffff',
              }}
            >
              {activeInfo.num}
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-slate-900 text-sm">{activeInfo.label[l]}</h3>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                  {activeInfo.role[l]}
                </span>
                {activeInfo.index === currentStep ? (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-900 text-white">
                    {headings.youAreHere}
                  </span>
                ) : activeInfo.index < currentStep ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    {headings.completed}
                  </span>
                ) : (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
                    {headings.pending}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-1">{activeInfo.sub[l]}</p>
            </div>
          </div>

          <div className="text-xs text-slate-600 sm:text-right shrink-0 space-y-0.5">
            {departmentName && (
              <p>
                {headings.deptLabel}: <strong className="text-slate-900">{departmentName}</strong>
              </p>
            )}
            {assignedTo && (
              <p>
                {headings.officerLabel}: <strong className="text-slate-900">{assignedTo}</strong>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
