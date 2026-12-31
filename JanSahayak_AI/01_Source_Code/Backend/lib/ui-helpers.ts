import type { Grievance } from './ui-api';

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

export interface Sla {
  pct: number;
  breached: boolean;
  done: boolean;
  label: string;
  hoursLeft: number;
}

export function slaInfo(g: Grievance): Sla {
  const done = ['resolved', 'closed', 'rejected'].includes(g.status);
  const created = new Date(g.created_at).getTime();
  const due = g.due_at ? new Date(g.due_at).getTime() : created + 72 * 3600000;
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

export function fmtDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtMoney(n: number | null | undefined) {
  const v = Number(n || 0);
  if (v >= 10000000) return `₹${(v / 10000000).toFixed(2)} Cr`;
  if (v >= 100000) return `₹${(v / 100000).toFixed(2)} L`;
  return `₹${v.toLocaleString('en-IN')}`;
}
