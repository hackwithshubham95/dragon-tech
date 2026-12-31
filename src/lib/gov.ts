import type { Grievance } from './ui-api';

export type Tone = 'green' | 'amber' | 'red' | 'indigo' | 'slate';

export interface StateDef {
  id: string;
  label: string;
  label_mr: string;
  tone: Tone;
  group: 'intake' | 'assessment' | 'financial' | 'execution' | 'closure' | 'exception';
}

export const REDRESSAL_STATES: StateDef[] = [
  { id: 'LODGED', label: 'Lodged', label_mr: 'नोंदवले', tone: 'slate', group: 'intake' },
  { id: 'ACKNOWLEDGED', label: 'Acknowledged', label_mr: 'पोच दिली', tone: 'slate', group: 'intake' },
  { id: 'TRIAGED', label: 'Triaged', label_mr: 'छाननी झाली', tone: 'indigo', group: 'intake' },
  { id: 'DUPLICATE_MERGED', label: 'Duplicate Merged', label_mr: 'दुबार विलीन', tone: 'slate', group: 'intake' },
  { id: 'HUMAN_REVIEW', label: 'Human Review', label_mr: 'मानवी तपासणी', tone: 'indigo', group: 'assessment' },
  { id: 'WARD_ASSIGNED', label: 'Ward Assigned', label_mr: 'प्रभागास दिले', tone: 'indigo', group: 'assessment' },
  { id: 'INSPECTION_PENDING', label: 'Inspection Pending', label_mr: 'पाहणी प्रलंबित', tone: 'amber', group: 'assessment' },
  { id: 'INSPECTION_DONE', label: 'Inspection Done', label_mr: 'पाहणी पूर्ण', tone: 'indigo', group: 'assessment' },
  { id: 'ESTIMATE_SUBMITTED', label: 'Estimate Submitted', label_mr: 'अंदाजपत्रक सादर', tone: 'indigo', group: 'financial' },
  { id: 'APPROVAL_PENDING', label: 'Approval Pending', label_mr: 'मंजुरी प्रलंबित', tone: 'indigo', group: 'financial' },
  { id: 'SANCTIONED', label: 'Sanctioned', label_mr: 'मंजूर', tone: 'green', group: 'financial' },
  { id: 'RETURNED_FOR_CORRECTION', label: 'Returned for Correction', label_mr: 'फेरतपासणीस परत', tone: 'amber', group: 'financial' },
  { id: 'WORK_ASSIGNED', label: 'Work Assigned', label_mr: 'काम दिले', tone: 'amber', group: 'execution' },
  { id: 'WORK_IN_PROGRESS', label: 'Work In Progress', label_mr: 'काम सुरू', tone: 'amber', group: 'execution' },
  { id: 'RESOLUTION_REPORTED', label: 'Resolution Reported', label_mr: 'निराकरण कळवले', tone: 'green', group: 'closure' },
  { id: 'CITIZEN_VERIFICATION', label: 'Citizen Verification', label_mr: 'नागरिक पडताळणी', tone: 'indigo', group: 'closure' },
  { id: 'CLOSED', label: 'Closed', label_mr: 'बंद', tone: 'green', group: 'closure' },
  { id: 'REOPENED', label: 'Reopened', label_mr: 'पुन्हा उघडले', tone: 'red', group: 'exception' },
  { id: 'ESCALATED', label: 'Escalated', label_mr: 'वरिष्ठांकडे', tone: 'red', group: 'exception' },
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

export function redressalState(g: Grievance): StateDef {
  if (g.raw_status === 'HUMAN_REVIEW_REQUIRED') return STATE_MAP.HUMAN_REVIEW;
  if (g.raw_status === 'DUPLICATE_RELATED') return STATE_MAP.DUPLICATE_MERGED;
  if (g.raw_status === 'REOPENED') return STATE_MAP.REOPENED;
  if (g.raw_status === 'WORK_ASSIGNED') return STATE_MAP.WORK_ASSIGNED;
  if (g.status === 'closed') return STATE_MAP.CLOSED;
  if (g.status === 'rejected') return STATE_MAP.RETURNED_FOR_CORRECTION;
  if (g.status === 'resolved') return STATE_MAP.RESOLUTION_REPORTED;
  if (g.status === 'escalated' || g.escalation_level > 0) return STATE_MAP.ESCALATED;
  switch (g.stage) {
    case 'registered':
      return g.channel === 'web' ? STATE_MAP.LODGED : STATE_MAP.ACKNOWLEDGED;
    case 'triaged':
      return STATE_MAP.TRIAGED;
    case 'assigned':
      return g.assigned_to ? STATE_MAP.INSPECTION_PENDING : STATE_MAP.WARD_ASSIGNED;
    case 'inspection':
      return STATE_MAP.INSPECTION_PENDING;
    case 'estimation':
      return g.approval_status === 'revision_required' ? STATE_MAP.RETURNED_FOR_CORRECTION : STATE_MAP.ESTIMATE_SUBMITTED;
    case 'approval':
      return STATE_MAP.APPROVAL_PENDING;
    case 'in_progress':
      return STATE_MAP.WORK_IN_PROGRESS;
    case 'resolved':
      return STATE_MAP.RESOLUTION_REPORTED;
    case 'closed':
      return STATE_MAP.CLOSED;
    default:
      return STATE_MAP.LODGED;
  }
}

export function isEmergency(g: Grievance) {
  return g.priority === 'critical' && !['closed', 'rejected'].includes(g.status);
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

export function aiConfidence(g: Grievance) {
  if (typeof g.confidence_score === 'number') {
    return Math.round(g.confidence_score * 100) / 100;
  }
  let h = 2166136261;
  const seed = `${g.token}:${g.category}`;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const frac = (h >>> 0) / 4294967295;
  return Math.round((0.55 + frac * 0.44) * 100) / 100;
}

export const WARD_GEO: Record<string, { x: number; y: number }> = {
  'W-01': { x: 28, y: 30 },
  'W-02': { x: 48, y: 22 },
  'W-03': { x: 68, y: 33 },
  'W-04': { x: 24, y: 57 },
  'W-05': { x: 44, y: 48 },
  'W-06': { x: 78, y: 62 },
  'W-07': { x: 57, y: 70 },
  'W-08': { x: 35, y: 78 },
  'WARD-01': { x: 26, y: 30 },
  'WARD-02': { x: 50, y: 22 },
  'WARD-03': { x: 70, y: 35 },
  'WARD-04': { x: 24, y: 60 },
  'WARD-05': { x: 48, y: 52 },
  'WARD-06': { x: 74, y: 68 },
};

export function toCsv(rows: Record<string, unknown>[], headers: { key: string; label: string }[]) {
  const safeCell = (v: unknown) => {
    const s = String(v ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };
  const head = headers.map((h) => safeCell(h.label)).join(',');
  const body = rows.map((r) => headers.map((h) => safeCell(r[h.key])).join(',')).join('\n');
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

export async function logAudit(entry: {
  entity: string;
  entity_id: string | number;
  action: string;
  actor_name: string;
  actor_role: string;
  details: string;
}) {
  try {
    await fetch('/api/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    });
  } catch (e) {
    console.error('audit log failed', e);
  }
}
