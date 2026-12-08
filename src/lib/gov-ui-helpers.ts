'use client';

export type Tone = 'green' | 'amber' | 'red' | 'indigo' | 'slate';

export interface UiGrievance {
  id: string;
  token: string;
  title: string;
  description: string;
  category: string;
  subcategory?: string | null;
  status: string; // normalized: open, in_progress, resolved, closed, escalated, rejected
  rawStatus: string; // 19-state backend status
  stage: string; // registered, triaged, assigned, inspection, estimation, approval, in_progress, resolved, closed
  priority: string; // low, medium, high, critical
  urgency: string; // LOW, MEDIUM, HIGH, EMERGENCY
  department_id: string;
  department_code: string;
  department_name: string;
  ward_id: string;
  ward_code: string;
  ward_name: string;
  location_text: string;
  citizen_id: string;
  citizen_name: string;
  citizen_phone: string;
  assigned_to: string | null;
  sensitive_flag: boolean;
  identity_protection_flag: boolean;
  confidence_score: number;
  sla_hours: number;
  due_at: string;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  closed_at: string | null;
  estimated_cost: number;
  root_incident_code: string | null;
  escalation_level: number;
  upvotes: number;
  channel: string;
}

export interface StateDef {
  id: string;
  label: string;
  label_mr: string;
  tone: Tone;
  group: 'intake' | 'assessment' | 'financial' | 'execution' | 'closure' | 'exception';
}

export const REDRESSAL_STATES: StateDef[] = [
  { id: 'DRAFT', label: 'Draft', label_mr: 'मसुदा', tone: 'slate', group: 'intake' },
  { id: 'REGISTERED', label: 'Registered', label_mr: 'नोंदणीकृत', tone: 'slate', group: 'intake' },
  { id: 'TRIAGED', label: 'Triaged', label_mr: 'वर्गीकृत', tone: 'indigo', group: 'intake' },
  { id: 'DUPLICATE_RELATED', label: 'Duplicate Related', label_mr: 'दुबार संलग्न', tone: 'slate', group: 'intake' },
  { id: 'HUMAN_REVIEW_REQUIRED', label: 'Human Review', label_mr: 'मानवी तपासणी', tone: 'indigo', group: 'assessment' },
  { id: 'ASSIGNED', label: 'Assigned', label_mr: 'नियुक्त', tone: 'indigo', group: 'assessment' },
  { id: 'INSPECTION_PENDING', label: 'Inspection Pending', label_mr: 'पाहणी प्रलंबित', tone: 'amber', group: 'assessment' },
  { id: 'ACTION_PLANNED', label: 'Action Planned', label_mr: 'कृती आराखडा', tone: 'indigo', group: 'financial' },
  { id: 'APPROVAL_PENDING', label: 'Approval Pending', label_mr: 'मंजुरी प्रलंबित', tone: 'indigo', group: 'financial' },
  { id: 'WORK_ASSIGNED', label: 'Work Assigned', label_mr: 'काम दिले', tone: 'amber', group: 'execution' },
  { id: 'VERIFICATION_PENDING', label: 'Verification Pending', label_mr: 'पडताळणी प्रलंबित', tone: 'amber', group: 'execution' },
  { id: 'RESOLUTION_REPORTED', label: 'Resolution Reported', label_mr: 'निराकरण कळवले', tone: 'green', group: 'closure' },
  { id: 'CITIZEN_NOTIFIED', label: 'Citizen Notified', label_mr: 'नागरिक सूचित', tone: 'indigo', group: 'closure' },
  { id: 'CLOSED', label: 'Closed', label_mr: 'बंद', tone: 'green', group: 'closure' },
  { id: 'REOPENED', label: 'Reopened', label_mr: 'पुन्हा उघडले', tone: 'red', group: 'exception' },
  { id: 'ESCALATED', label: 'Escalated', label_mr: 'वरिष्ठांकडे', tone: 'red', group: 'exception' },
  { id: 'WAITING_FOR_CITIZEN_INFORMATION', label: 'Awaiting Citizen', label_mr: 'नागरिक माहिती प्रलंबित', tone: 'amber', group: 'exception' },
  { id: 'WAITING_FOR_EXTERNAL_AGENCY', label: 'External Agency', label_mr: 'बाह्य यंत्रणा प्रलंबित', tone: 'amber', group: 'exception' },
  { id: 'CANCELLED_WITH_REASON', label: 'Cancelled', label_mr: 'रद्द', tone: 'slate', group: 'exception' },
];

export const STATE_MAP: Record<string, StateDef> = Object.fromEntries(REDRESSAL_STATES.map((s) => [s.id, s]));

export const TONE_BADGE: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  slate: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const TONE_DOT: Record<Tone, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
  indigo: 'bg-indigo-500',
  slate: 'bg-slate-400',
};

export const TONE_BAR: Record<Tone, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
  indigo: 'bg-indigo-500',
  slate: 'bg-slate-400',
};

export const STATUS_TONE: Record<string, string> = {
  open: 'bg-accent-50 text-[#8A5A09] border-[#F0D6A8]',
  in_progress: 'bg-[#E7EEF8] text-[#1D4E89] border-[#C2D5EE]',
  resolved: 'bg-ok-50 text-[#1F5E3A] border-[#BCDCC7]',
  closed: 'bg-[#EEEBE3] text-[#5E5343] border-[#DCD5C6]',
  rejected: 'bg-danger-50 text-[#8C2718] border-[#EFC6BE]',
  escalated: 'bg-[#F6E4F1] text-[#7A2D63] border-[#E6C2DA]',
};

export const PRIORITY_TONE: Record<string, string> = {
  low: 'bg-[#EEF2EF] text-[#4A6054] border-[#D6DFD9]',
  medium: 'bg-[#E7EEF8] text-[#1D4E89] border-[#C2D5EE]',
  high: 'bg-accent-50 text-[#8A5A09] border-[#F0D6A8]',
  critical: 'bg-danger-50 text-[#8C2718] border-[#EFC6BE]',
  emergency: 'bg-danger-50 text-[#8C2718] border-[#EFC6BE]',
};

export const STAGE_ORDER = [
  'registered',
  'triaged',
  'assigned',
  'inspection',
  'estimation',
  'approval',
  'in_progress',
  'resolved',
  'closed',
];

export function stageIndex(stage: string) {
  const i = STAGE_ORDER.indexOf(stage);
  return i < 0 ? 0 : i;
}

export function mapRawStatusToStage(raw: string): string {
  switch (raw) {
    case 'DRAFT':
    case 'REGISTERED':
      return 'registered';
    case 'TRIAGED':
    case 'HUMAN_REVIEW_REQUIRED':
    case 'DUPLICATE_RELATED':
      return 'triaged';
    case 'ASSIGNED':
      return 'assigned';
    case 'INSPECTION_PENDING':
      return 'inspection';
    case 'ACTION_PLANNED':
      return 'estimation';
    case 'APPROVAL_PENDING':
      return 'approval';
    case 'WORK_ASSIGNED':
    case 'VERIFICATION_PENDING':
    case 'ESCALATED':
    case 'REOPENED':
      return 'in_progress';
    case 'RESOLUTION_REPORTED':
    case 'CITIZEN_NOTIFIED':
      return 'resolved';
    case 'CLOSED':
    case 'CANCELLED_WITH_REASON':
      return 'closed';
    default:
      return 'registered';
  }
}

export function mapRawStatusToSimple(raw: string): string {
  if (raw === 'CLOSED') return 'closed';
  if (raw === 'CANCELLED_WITH_REASON') return 'rejected';
  if (raw === 'RESOLUTION_REPORTED' || raw === 'CITIZEN_NOTIFIED') return 'resolved';
  if (raw === 'ESCALATED' || raw === 'REOPENED') return 'escalated';
  if (['REGISTERED', 'DRAFT', 'HUMAN_REVIEW_REQUIRED'].includes(raw)) return 'open';
  return 'in_progress';
}

export function redressalState(g: { rawStatus?: string; status?: string }): StateDef {
  const key = (g.rawStatus || g.status || 'REGISTERED').toUpperCase();
  return STATE_MAP[key] || STATE_MAP.REGISTERED;
}

export function isEmergency(g: { urgency?: string; priority?: string; rawStatus?: string }) {
  return (
    (g.urgency === 'EMERGENCY' || g.priority === 'critical' || g.priority === 'CRITICAL') &&
    !['CLOSED', 'CANCELLED_WITH_REASON'].includes(g.rawStatus || '')
  );
}

export function maskName(name: string) {
  if (!name) return '—';
  return name
    .split(/\s+/)
    .map((part) => (part.length <= 1 ? part : `${part[0]}${'*'.repeat(Math.min(part.length - 1, 5))}`))
    .join(' ');
}

export function maskPhone(phone: string) {
  if (!phone) return '—';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return '+91 **** ****';
  return `+91 ${digits.slice(-10, -8) || '98'}*** **${digits.slice(-2)}`;
}

export function pii(value: string, masked: boolean, kind: 'name' | 'phone' = 'name') {
  if (!masked) return value || '—';
  return kind === 'phone' ? maskPhone(value) : maskName(value);
}

export function aiConfidence(seedStr: string) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const frac = (h >>> 0) / 4294967295;
  return Math.round((0.58 + frac * 0.41) * 100) / 100;
}

export const WARD_GEO: Record<string, { x: number; y: number }> = {
  'WARD-01': { x: 26, y: 30 },
  'WARD-02': { x: 48, y: 22 },
  'WARD-03': { x: 68, y: 34 },
  'WARD-04': { x: 24, y: 58 },
  'WARD-05': { x: 46, y: 49 },
  'WARD-06': { x: 76, y: 63 },
};

export interface SlaInfo {
  pct: number;
  breached: boolean;
  done: boolean;
  label: string;
  hoursLeft: number;
}

export function slaInfo(g: { status: string; rawStatus?: string; created_at: string; due_at: string; resolved_at?: string | null; closed_at?: string | null }): SlaInfo {
  const done = ['resolved', 'closed', 'rejected'].includes(g.status) || ['CLOSED', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CANCELLED_WITH_REASON'].includes(g.rawStatus || '');
  const created = new Date(g.created_at).getTime();
  const due = g.due_at ? new Date(g.due_at).getTime() : created + 48 * 3600000;
  const ref = done ? new Date(g.resolved_at || g.closed_at || Date.now()).getTime() : Date.now();
  const total = Math.max(due - created, 1);
  const pct = Math.min(100, Math.max(0, ((ref - created) / total) * 100));
  const hoursLeft = (due - ref) / 3600000;
  const breached = hoursLeft < 0;
  const abs = Math.abs(hoursLeft);
  const label =
    abs >= 48 ? `${Math.round(abs / 24)}d` : abs >= 1 ? `${Math.round(abs)}h` : `${Math.max(1, Math.round(abs * 60))}m`;
  return { pct, breached, done, label, hoursLeft };
}

export function timeAgo(iso: string, lang: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  const unit = (en: string, mr: string, hi: string) => (lang === 'mr' ? mr : lang === 'hi' ? hi : en);
  if (m < 1) return unit('just now', 'आत्ताच', 'अभी');
  if (m < 60) return `${m} ${unit('min ago', 'मिनिटांपूर्वी', 'मिनट पहले')}`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ${unit('h ago', 'तासांपूर्वी', 'घंटे पहले')}`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} ${unit('d ago', 'दिवसांपूर्वी', 'दिन पहले')}`;
  return new Date(iso).toLocaleDateString(lang === 'en' ? 'en-IN' : 'hi-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtMoney(n: number | null | undefined) {
  const v = Number(n || 0);
  if (v >= 10000000) return `₹${(v / 10000000).toFixed(2)} Cr`;
  if (v >= 100000) return `₹${(v / 100000).toFixed(2)} L`;
  return `₹${v.toLocaleString('en-IN')}`;
}

export function toCsv(rows: Record<string, unknown>[], headers: { key: string; label: string }[]) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = headers.map((h) => esc(h.label)).join(',');
  const body = rows.map((r) => headers.map((h) => esc(r[h.key])).join(',')).join('\n');
  return `${head}\n${body}`;
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
