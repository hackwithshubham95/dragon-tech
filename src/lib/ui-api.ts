export type Lang = 'en' | 'mr' | 'hi';

export interface Ward {
  id: string;
  code: string;
  name_en: string;
  name_mr: string;
  name_hi: string;
  population: number;
  corporator: string;
}

export interface Department {
  id: string;
  code: string;
  name_en: string;
  name_mr: string;
  name_hi: string;
  sla_hours: number;
  head_name: string;
  tone: string;
}

export interface Staff {
  id: string;
  name_en: string;
  name_mr: string;
  designation: string;
  department_id: string | null;
  department_name?: string | null;
  department_code?: string | null;
  ward_id: string | null;
  latitude?: number | null;
  longitude?: number | null;
  has_handoff?: boolean;
  handoff_count?: number;
  phone: string;
  email: string;
  active_cases: number;
  officer_id?: string | null;
}

export interface Announcement {
  id: number;
  title_en: string;
  title_mr: string;
  title_hi: string;
  body_en: string;
  body_mr: string;
  body_hi: string;
  category: string;
  ward_id: string | null;
  created_at: string;
}

export interface Grievance {
  id: string;
  token: string;
  title: string;
  title_mr: string | null;
  title_hi: string | null;
  description: string;
  category: string;
  raw_category?: string;
  raw_status?: string;
  department_id: string | null;
  department_name?: string | null;
  department_code?: string | null;
  ward_id: string | null;
  latitude?: number | null;
  longitude?: number | null;
  has_handoff?: boolean;
  handoff_count?: number;
  citizen_user_id: string | null;
  citizen_name: string;
  citizen_phone: string;
  location_text: string;
  landmark: string;
  priority: string;
  status: string;
  stage: string;
  channel: string;
  assigned_to: string | null;
  assigned_role: string | null;
  escalation_level: number;
  reopen_count?: number;
  sla_hours: number;
  created_at: string;
  updated_at?: string;
  due_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  photo_url: string | null;
  photo_urls?: string[];
  before_photo_url?: string | null;
  before_photo_caption?: string | null;
  after_photo_url?: string | null;
  after_photo_caption?: string | null;
  evidence_verification?: {
    verdict?: 'MATCHED' | 'SUSPICIOUS' | 'UNCERTAIN' | string;
    requiresHumanReview?: boolean;
    canProveRepairAlone?: boolean;
    matched?: string[];
    suspicious?: string[];
    uncertain?: string[];
    sha256?: string;
    perceptualHash?: string;
    distanceKm?: number | null;
    beforeCapturedAt?: string | null;
    afterCapturedAt?: string | null;
    verifiedAt?: string;
    summary?: string;
    aiVision?: {
      analyzed?: boolean;
      provider?: string;
      model?: string;
      same_issue_type?: boolean | null;
      same_location_likely?: boolean | null;
      repair_visible?: boolean | null;
      confidence?: number | null;
      before_summary?: string;
      after_summary?: string;
      ai_verdict?: 'LIKELY_VERIFIED' | 'NEEDS_HUMAN_REVIEW' | 'MISMATCH_SUSPECTED' | 'UNAVAILABLE' | string;
      reason?: string;
    } | null;
    status?: string | null;
    reason?: string | null;
    matchesComplaint?: boolean | null;
    issueVisible?: boolean | null;
    isBlurry?: boolean | null;
    isIrrelevant?: boolean | null;
    isDuplicate?: boolean;
    confidence?: number | null;
    provider?: string | null;
    modelUsed?: string | null;
  } | null;
  is_public: boolean;
  upvotes: number;
  estimated_cost: number | null;
  approval_status: string;
  confidence_score?: number | null;
  sensitive_flag?: boolean;
  sensitive_redacted?: boolean;
  needs_officer?: boolean;
  ai_summary?: string;
  ai_sentiment?: string;
  ai_sentiment_source?: string;
  policy_gate_reason?: string;
  duplicate_group?: {
    incident_code: string;
    report_count: number;
    title: string;
  } | null;
  sla_alerts?: Array<{
    id?: string;
    risk_level: string;
    risk_score: number;
    reason: string;
    recommended_action?: string;
  }>;
  priority_score_breakdown?: {
    score: number;
    severity: number;
    urgency: number;
    affected_population_factor: number;
    weights: {
      severity: number;
      urgency: number;
      affected_population: number;
    };
    formula: string;
    inputs_display: string;
    excluded_factors_note: string;
  };
  ai_unverified_label?: string;
  evidence_mode?: string | null;
  smart_severity?: {
    severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
    slaHours?: number;
    reason: string;
    confidence: number;
    evidenceRequired: boolean;
    evidencePolicy?: 'MANDATORY' | 'RECOMMENDED' | 'NOT_REQUIRED';
    recommendedDepartment?: string;
    recommendedDepartmentName?: string;
    suggestedPriority?: 'IMMEDIATE' | 'STANDARD' | 'ROUTINE' | 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
    matchedKeywords?: string[];
    manualVerificationBypass?: boolean;
    manualBypassReason?: string | null;
    provider?: string;
    modelUsed?: string;
    aiFailed?: boolean;
    fallbackReason?: string;
    analyzedAt?: string;
    adminOverride?: {
      by: string;
      userId?: string;
      role: string;
      fromSeverity: string;
      toSeverity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
      reason: string;
      at: string;
    } | null;
  } | null;
  task_summary?: {
    total: number;
    completed: number;
    blocked: number;
    warning_issued: number;
    loop_frozen: number;
    can_close: boolean;
  } | null;
}

export interface GEvent {
  id: string | number;
  grievance_id: string;
  stage: string;
  action: string;
  actor_name: string;
  actor_role: string;
  remarks: string;
  remarks_mr: string;
  attachment_url: string | null;
  created_at: string;
}

export interface Inspection {
  id: string | number;
  grievance_id: string;
  engineer_name: string;
  findings: string;
  severity: string;
  estimated_cost: number;
  materials: string;
  recommendation: string;
  photo_url: string | null;
  status: string;
  created_at: string;
}

export interface Approval {
  id: string | number;
  grievance_id: string;
  inspection_id: string | number | null;
  amount: number;
  decision: string;
  approver_name: string;
  approver_role: string;
  remarks: string;
  created_at: string;
}

export interface Feedback {
  id: string | number;
  grievance_id: string;
  citizen_user_id: string | null;
  citizen_name: string;
  rating: number;
  comment: string;
  reopened: boolean;
  created_at: string;
}

export interface WorkUpdateRecord {
  id: string;
  complaint_db_id: string;
  complaint_token: string;
  complaint_title: string;
  original_created_at: string;
  old_due_at: string | null;
  new_due_at: string | null;
  date_changed: boolean;
  old_department_id: string | null;
  old_department_code: string | null;
  old_department_name: string | null;
  new_department_id: string | null;
  new_department_code: string | null;
  new_department_name: string | null;
  department_changed: boolean;
  officer_review_report: string;
  clearance_status: 'IN_REVIEW' | 'CLEARED' | 'PENDING_INFO' | string;
  actor_name: string;
  actor_role: string;
  policy_version?: string | null;
  created_at: string;
}

export interface Profile {
  id: string;
  user_id: string;
  email: string;
  full_name: string;
  phone: string;
  ward_id: string | null;
  role: 'citizen' | 'admin';
  designation: string;
  lang: Lang;
  created_at: string;
}

export interface Meta {
  wards: Ward[];
  departments: Department[];
  staff: Staff[];
  announcements: Announcement[];
}

const qs = (params?: Record<string, unknown>) => {
  if (!params) return '';
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.append(k, String(v));
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
};

export const GRIEVANCE_LIVE_CHANNEL = 'jansahayak-grievance-live';
export const GRIEVANCE_LIVE_EVENT = 'jansahayak:grievance-live';

export function emitGrievanceLiveUpdate(detail?: { path?: string }) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(GRIEVANCE_LIVE_EVENT, { detail }));
  } catch {}
  try {
    if ('BroadcastChannel' in window) {
      const ch = new BroadcastChannel(GRIEVANCE_LIVE_CHANNEL);
      ch.postMessage({ type: 'UPDATED', at: Date.now(), ...detail });
      ch.close();
    }
  } catch {}
}

export async function apiGet<T>(path: string, params?: Record<string, unknown>): Promise<T> {
  const res = await fetch(`/api/${path}${qs(params)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Request failed (${res.status})`);
  return res.json();
}

export async function apiSend<T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Request failed (${res.status})`);
  const data = await res.json();
  if (/^(grievances|approvals|inspections|feedback|events|complaints|sla)/.test(path)) {
    emitGrievanceLiveUpdate({ path });
  }
  return data;
}

export async function uploadEvidence(file: File): Promise<string> {
  const base64: string = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const out = await apiSend<{ url: string }>('upload', 'POST', {
    fileName: file.name,
    fileBase64: base64,
    contentType: file.type,
  });
  return out.url;
}
