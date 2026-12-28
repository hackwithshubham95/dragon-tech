// JanSahayak AI - Municipal Grievance Redressal State Machine
// 19 Formal Redressal States for Maharashtra Municipal Corporations

export type ComplaintState =
  | 'DRAFT'
  | 'REGISTERED'
  | 'TRIAGED'
  | 'ASSIGNED'
  | 'INSPECTION_PENDING'
  | 'ACTION_PLANNED'
  | 'APPROVAL_PENDING'
  | 'WORK_ASSIGNED'
  | 'VERIFICATION_PENDING'
  | 'RESOLUTION_REPORTED'
  | 'CITIZEN_NOTIFIED'
  | 'CLOSED'
  | 'HUMAN_REVIEW_REQUIRED'
  | 'ESCALATED'
  | 'WAITING_FOR_CITIZEN_INFORMATION'
  | 'WAITING_FOR_EXTERNAL_AGENCY'
  | 'DUPLICATE_RELATED'
  | 'REOPENED'
  | 'CANCELLED_WITH_REASON';

export interface StateMetadata {
  label: string;
  labelMarathi: string;
  category: 'INITIAL' | 'PROCESSING' | 'FIELD' | 'REVIEW' | 'TERMINAL' | 'EXCEPTION';
  badgeColor: string; // Tailored according to spec: Green=resolved, Yellow=pending/medium, Red=sensitive/escalated/breached, Blue=AI/routing
  description: string;
}

export const STATE_METADATA: Record<ComplaintState, StateMetadata> = {
  DRAFT: {
    label: 'Draft',
    labelMarathi: 'मसुदा',
    category: 'INITIAL',
    badgeColor: 'bg-slate-100 text-slate-700 border-slate-300',
    description: 'Complaint is being drafted and not yet submitted.',
  },
  REGISTERED: {
    label: 'Registered',
    labelMarathi: 'नोंदणीकृत',
    category: 'INITIAL',
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
    description: 'Grievance submitted by citizen or inward clerk at CFC counter.',
  },
  TRIAGED: {
    label: 'Triaged',
    labelMarathi: 'वर्गीकृत',
    category: 'PROCESSING',
    badgeColor: 'bg-blue-100 text-blue-800 border-blue-300',
    description: 'Categorized and department identified by Grievance Desk.',
  },
  ASSIGNED: {
    label: 'Assigned',
    labelMarathi: 'नियुक्त',
    category: 'PROCESSING',
    badgeColor: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    description: 'Assigned to the respective ward officer / junior engineer.',
  },
  INSPECTION_PENDING: {
    label: 'Inspection Pending',
    labelMarathi: 'तपासणी प्रलंबित',
    category: 'FIELD',
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
    description: 'Field officer scheduled to inspect the ground reality.',
  },
  ACTION_PLANNED: {
    label: 'Action Planned',
    labelMarathi: 'कृती योजना तयार',
    category: 'FIELD',
    badgeColor: 'bg-cyan-100 text-cyan-800 border-cyan-300',
    description: 'Estimate prepared and resolution action formulated.',
  },
  APPROVAL_PENDING: {
    label: 'Approval Pending',
    labelMarathi: 'मंजुरी प्रलंबित',
    category: 'REVIEW',
    badgeColor: 'bg-purple-100 text-purple-800 border-purple-300',
    description: 'Awaiting sanction from Senior Officer / Ward Assistant Commissioner.',
  },
  WORK_ASSIGNED: {
    label: 'Work Assigned',
    labelMarathi: 'काम वाटप केले',
    category: 'FIELD',
    badgeColor: 'bg-yellow-100 text-yellow-800 border-yellow-300',
    description: 'Work order handed to municipal team or sanitation contractor.',
  },
  VERIFICATION_PENDING: {
    label: 'Verification Pending',
    labelMarathi: 'पडताळणी प्रलंबित',
    category: 'FIELD',
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
    description: 'Work reported done; site engineer verification pending.',
  },
  RESOLUTION_REPORTED: {
    label: 'Resolution Reported',
    labelMarathi: 'निवारण अहवाल सादर',
    category: 'PROCESSING',
    badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    description: 'Remediation completed with field report and photographic evidence.',
  },
  CITIZEN_NOTIFIED: {
    label: 'Citizen Notified',
    labelMarathi: 'नागरिकास सूचित केले',
    category: 'PROCESSING',
    badgeColor: 'bg-teal-100 text-teal-800 border-teal-300',
    description: 'Notification dispatched to citizen requesting satisfaction feedback.',
  },
  CLOSED: {
    label: 'Closed / Resolved',
    labelMarathi: 'बंद / निवारित',
    category: 'TERMINAL',
    badgeColor: 'bg-green-100 text-green-800 border-green-300',
    description: 'Redressed and closed successfully with audit sign-off.',
  },
  HUMAN_REVIEW_REQUIRED: {
    label: 'Human Review Required',
    labelMarathi: 'मानवी पुनरावलोकन आवश्यक',
    category: 'EXCEPTION',
    badgeColor: 'bg-purple-100 text-purple-800 border-purple-300',
    description: 'Ambiguous, policy dispute, or sensitive flags require desk review.',
  },
  ESCALATED: {
    label: 'Escalated',
    labelMarathi: 'वरिष्ठांकडे वर्ग (तातडीचे)',
    category: 'EXCEPTION',
    badgeColor: 'bg-red-100 text-red-800 border-red-300 animate-pulse',
    description: 'SLA breach or emergency hazard escalated to Commissioner / HOD.',
  },
  WAITING_FOR_CITIZEN_INFORMATION: {
    label: 'Waiting for Citizen Info',
    labelMarathi: 'नागरिकांच्या माहितीची प्रतीक्षा',
    category: 'PROCESSING',
    badgeColor: 'bg-yellow-100 text-yellow-800 border-yellow-300',
    description: 'Additional landmark, photo, or phone confirmation requested from citizen.',
  },
  WAITING_FOR_EXTERNAL_AGENCY: {
    label: 'External Agency Coordination',
    labelMarathi: 'बाह्य यंत्रणेशी समन्वय',
    category: 'PROCESSING',
    badgeColor: 'bg-orange-100 text-orange-800 border-orange-300',
    description: 'Liaising with MSEDCL, PWD, NHAI, or Railway authorities.',
  },
  DUPLICATE_RELATED: {
    label: 'Duplicate / Merged',
    labelMarathi: 'दुबार / जोडलेली तक्रार',
    category: 'EXCEPTION',
    badgeColor: 'bg-slate-100 text-slate-700 border-slate-300',
    description: 'Linked to primary neighborhood root incident.',
  },
  REOPENED: {
    label: 'Reopened',
    labelMarathi: 'पुन्हा उघडलेली',
    category: 'EXCEPTION',
    badgeColor: 'bg-rose-100 text-rose-800 border-rose-300',
    description: 'Citizen dissatisfied or problem recurred after closure.',
  },
  CANCELLED_WITH_REASON: {
    label: 'Cancelled with Reason',
    labelMarathi: 'सकारण रद्द',
    category: 'TERMINAL',
    badgeColor: 'bg-neutral-100 text-neutral-700 border-neutral-300',
    description: 'Rejected due to invalid jurisdiction, false report, or cancellation.',
  },
};

// Strict state transition map based on Maharashtra Nagarpalika administrative SOP
export const VALID_TRANSITIONS: Record<ComplaintState, ComplaintState[]> = {
  DRAFT: [
    'REGISTERED',
    'CANCELLED_WITH_REASON',
    // Prohibit direct transition to CLOSED!
  ],
  REGISTERED: [
    'TRIAGED',
    'ASSIGNED',
    'HUMAN_REVIEW_REQUIRED',
    'WAITING_FOR_CITIZEN_INFORMATION',
    'DUPLICATE_RELATED',
    'CANCELLED_WITH_REASON',
  ],
  TRIAGED: [
    'ASSIGNED',
    'ESCALATED',
    'HUMAN_REVIEW_REQUIRED',
    'WAITING_FOR_EXTERNAL_AGENCY',
    'CANCELLED_WITH_REASON',
  ],
  ASSIGNED: [
    'INSPECTION_PENDING',
    'WORK_ASSIGNED',
    'ACTION_PLANNED',
    'ESCALATED',
    'CANCELLED_WITH_REASON',
  ],
  INSPECTION_PENDING: [
    'ACTION_PLANNED',
    'APPROVAL_PENDING',
    'WORK_ASSIGNED',
    'WAITING_FOR_EXTERNAL_AGENCY',
    'CANCELLED_WITH_REASON',
  ],
  ACTION_PLANNED: [
    'APPROVAL_PENDING',
    'WORK_ASSIGNED',
    'ESCALATED',
    'CANCELLED_WITH_REASON',
  ],
  APPROVAL_PENDING: [
    'WORK_ASSIGNED',
    'ACTION_PLANNED',
    'INSPECTION_PENDING',
    'HUMAN_REVIEW_REQUIRED',
    'CANCELLED_WITH_REASON',
  ],
  WORK_ASSIGNED: [
    'VERIFICATION_PENDING',
    'RESOLUTION_REPORTED',
    'ESCALATED',
  ],
  VERIFICATION_PENDING: [
    'RESOLUTION_REPORTED',
    'WORK_ASSIGNED',
    'CITIZEN_NOTIFIED',
    'CLOSED',
  ],
  RESOLUTION_REPORTED: [
    'CITIZEN_NOTIFIED',
    'VERIFICATION_PENDING',
    'APPROVAL_PENDING',
    'CLOSED',
    'REOPENED',
  ],
  CITIZEN_NOTIFIED: [
    'CLOSED',
    'REOPENED',
  ],
  CLOSED: [
    'REOPENED',
  ],
  HUMAN_REVIEW_REQUIRED: [
    'TRIAGED',
    'ASSIGNED',
    'CANCELLED_WITH_REASON',
  ],
  ESCALATED: [
    'ASSIGNED',
    'APPROVAL_PENDING',
    'WORK_ASSIGNED',
    'HUMAN_REVIEW_REQUIRED',
  ],
  WAITING_FOR_CITIZEN_INFORMATION: [
    'REGISTERED',
    'TRIAGED',
    'CANCELLED_WITH_REASON',
  ],
  WAITING_FOR_EXTERNAL_AGENCY: [
    'TRIAGED',
    'ASSIGNED',
    'ACTION_PLANNED',
    'CLOSED',
  ],
  DUPLICATE_RELATED: [
    'CLOSED',
    'REOPENED',
  ],
  REOPENED: [
    'TRIAGED',
    'ASSIGNED',
    'INSPECTION_PENDING',
    'HUMAN_REVIEW_REQUIRED',
    'ESCALATED',
  ],
  CANCELLED_WITH_REASON: [
    'REOPENED', // Allowed only with senior/admin override
  ],
};

export interface AutoResolveTransitionProof {
  ruleId: string;
  approved: boolean;
  conditions: Array<{ key: string; passed: boolean }>;
}

/**
 * Validates whether a state transition is permitted.
 * Explicitly guards against invalid skips (such as DRAFT -> CLOSED).
 * Allows REGISTERED/TRIAGED -> CITIZEN_NOTIFIED ONLY for actor AI_SYSTEM with a stored, verified AUTO_RESOLVE_V1 proof.
 */
export function validateStateTransition(
  fromStatus: string,
  toStatus: string,
  options?: {
    actorRole?: string;
    autoResolveProof?: AutoResolveTransitionProof | null;
  }
): { isValid: boolean; error?: string } {
  const from = fromStatus as ComplaintState;
  const to = toStatus as ComplaintState;

  if (!STATE_METADATA[from]) {
    return { isValid: false, error: `Invalid current state: ${fromStatus}` };
  }

  if (!STATE_METADATA[to]) {
    return { isValid: false, error: `Invalid target state: ${toStatus}` };
  }

  if (from === to) {
    return { isValid: false, error: `Complaint is already in state '${from}'` };
  }

  // AI_SYSTEM is strictly prohibited from ever transitioning a complaint to CLOSED
  if (options?.actorRole === 'AI_SYSTEM' && to === 'CLOSED') {
    return {
      isValid: false,
      error: 'Safety Guard: Actor AI_SYSTEM is strictly prohibited from setting CLOSED.',
    };
  }

  // Explicit check for DRAFT to CLOSED prohibition
  if (from === 'DRAFT' && to === 'CLOSED') {
    return {
      isValid: false,
      error: 'Direct transition from DRAFT to CLOSED is strictly prohibited. Complaints must be registered and verified.',
    };
  }

  // Strictly gated AI_SYSTEM-only path for Safe Auto-Resolve (REGISTERED/TRIAGED -> CITIZEN_NOTIFIED)
  if (
    (from === 'REGISTERED' || from === 'TRIAGED') &&
    to === 'CITIZEN_NOTIFIED' &&
    options?.actorRole === 'AI_SYSTEM'
  ) {
    const proof = options.autoResolveProof;
    const allConditionsPassed =
      Boolean(proof?.approved) &&
      proof?.ruleId === 'AUTO_RESOLVE_V1' &&
      Array.isArray(proof.conditions) &&
      proof.conditions.length >= 7 &&
      proof.conditions.every((c) => c.passed === true);
    if (allConditionsPassed) {
      return { isValid: true };
    }
    return {
      isValid: false,
      error: 'AI_SYSTEM transition to CITIZEN_NOTIFIED rejected: valid AUTO_RESOLVE_V1 eligibility proof required.',
    };
  }

  const allowed = VALID_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    return {
      isValid: false,
      error: `Illegal state transition from ${from} to ${to}. Permitted next steps: ${allowed.join(', ') || 'None (Terminal)'}`,
    };
  }

  return { isValid: true };
}

/**
 * Returns permissible next actions for a given role and current complaint status.
 */
export function getAvailableNextStates(currentStatus: string, role: string): ComplaintState[] {
  const from = currentStatus as ComplaintState;
  const allAllowed = VALID_TRANSITIONS[from] || [];

  // Role based filtering of next actions
  if (role === 'CITIZEN') {
    return allAllowed.filter(s =>
      ['REGISTERED', 'CANCELLED_WITH_REASON', 'CLOSED', 'REOPENED'].includes(s)
    );
  }

  if (role === 'CFC_CLERK') {
    return allAllowed.filter(s =>
      ['REGISTERED', 'TRIAGED', 'WAITING_FOR_CITIZEN_INFORMATION', 'CANCELLED_WITH_REASON'].includes(s)
    );
  }

  if (role === 'GRIEVANCE_DESK_OPERATOR') {
    return allAllowed.filter(s =>
      ['TRIAGED', 'ASSIGNED', 'HUMAN_REVIEW_REQUIRED', 'DUPLICATE_RELATED', 'WAITING_FOR_CITIZEN_INFORMATION', 'WAITING_FOR_EXTERNAL_AGENCY', 'CANCELLED_WITH_REASON'].includes(s)
    );
  }

  if (role === 'FIELD_OFFICER') {
    return allAllowed.filter(s =>
      ['INSPECTION_PENDING', 'ACTION_PLANNED', 'WORK_ASSIGNED', 'VERIFICATION_PENDING', 'RESOLUTION_REPORTED'].includes(s)
    );
  }

  if (role === 'DEPARTMENT_SUPERVISOR') {
    return allAllowed.filter(s =>
      ['ASSIGNED', 'INSPECTION_PENDING', 'ACTION_PLANNED', 'APPROVAL_PENDING', 'WORK_ASSIGNED', 'VERIFICATION_PENDING', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CLOSED', 'ESCALATED'].includes(s)
    );
  }

  if (role === 'SENIOR_OFFICER' || role === 'ADMIN') {
    // Senior officers & Admins have wider authority
    return allAllowed;
  }

  if (role === 'AUDITOR') {
    return [];
  }

  return allAllowed;
}

