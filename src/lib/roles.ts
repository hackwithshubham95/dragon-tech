export type ModuleId =
  | 'command'
  | 'grid'
  | 'workflows'
  | 'charter'
  | 'ai'
  | 'agents_hub'
  | 'agentic'
  | 'trace'
  | 'ledger'
  | 'audit'
  | 'staff'
  | 'clerk'
  | 'desk'
  | 'supervisor'
  | 'field'
  | 'estimation'
  | 'emails'
  | 'extensions';

export interface ModuleDef {
  id: ModuleId;
  path: string;
  label: string;
  label_mr: string;
  icon: string;
  group: 'governance' | 'operations';
  blurb: string;
}

export const MODULES: ModuleDef[] = [
  {
    id: 'command',
    path: '/admin',
    label: 'Executive Command Center',
    label_mr: 'कार्यकारी कमांड सेंटर',
    icon: 'LayoutDashboard',
    group: 'governance',
    blurb: 'Citywide KPIs, GIS incident map and department league table',
  },
  {
    id: 'grid',
    path: '/admin/grid',
    label: 'Grievance Master Grid',
    label_mr: 'तक्रार मुख्य सूची',
    icon: 'Table2',
    group: 'governance',
    blurb: '19-state filtering, SLA countdowns, bulk actions and clustering',
  },
  {
    id: 'workflows',
    path: '/admin/workflows',
    label: 'Dependency Matrix & Handoffs',
    label_mr: 'विभाग अवलंबित्व व हस्तांतरण',
    icon: 'GitBranch',
    group: 'operations',
    blurb: 'Sequential dept pipelines, live SSE handoff monitor, RBAC officer desk & SLA escalations',
  },
  {
    id: 'charter',
    path: '/admin/charter',
    label: 'SLA Citizen Charter',
    label_mr: 'नागरी सनद',
    icon: 'ScrollText',
    group: 'governance',
    blurb: 'Baseline resolution hours, escalation ladder and holiday pauses',
  },
  {
    id: 'ai',
    path: '/admin/ai',
    label: 'AI & RAG Governance',
    label_mr: 'AI व RAG प्रशासन',
    icon: 'BrainCircuit',
    group: 'governance',
    blurb: 'Confidence threshold, knowledge base indexing and guardrails',
  },
  {
    id: 'agents_hub',
    path: '/admin/agents-hub',
    label: 'All 6 AI Agents Hub',
    label_mr: '६ AI एजंट्स केंद्र',
    icon: 'Sparkles',
    group: 'governance',
    blurb: 'End-to-end workbench for all 6 HackFusion agents and datasheet',
  },
  {
    id: 'extensions',
    path: '/admin/extensions',
    label: 'Extensions 01–07 Lab',
    label_mr: 'विस्तार ०१–०७ प्रयोगशाळा',
    icon: 'Layers',
    group: 'governance',
    blurb: 'Live V2–V4 policy updates, prompt guard, tasks, evidence, offline sync, hotspots & clock',
  },
  {
    id: 'agentic',
    path: '/staff/agentic-tools',
    label: 'Agentic Tools (06)',
    label_mr: 'स्वयंचलित साधने (०६)',
    icon: 'Zap',
    group: 'operations',
    blurb: 'Autonomous DB updates, webhooks and citizen notifications',
  },
  {
    id: 'trace',
    path: '/trace',
    label: 'Live Decision Trace',
    label_mr: 'निर्णय शोध',
    icon: 'Activity',
    group: 'governance',
    blurb: 'Real-time agent workflow and policy decision events',
  },
  {
    id: 'ledger',
    path: '/admin/ledger',
    label: 'Sanctions & Financial Ledger',
    label_mr: 'मंजुरी व आर्थिक नोंदवही',
    icon: 'Landmark',
    group: 'governance',
    blurb: 'Work orders above ₹25,000 with expenditure variance tracking',
  },
  {
    id: 'audit',
    path: '/admin/audit',
    label: 'Audit, Trace & RTI',
    label_mr: 'लेखापरीक्षण व माहिती अधिकार',
    icon: 'ShieldCheck',
    group: 'governance',
    blurb: 'Hash-chained decision trail, PII masking and RTI dossiers',
  },
  {
    id: 'staff',
    path: '/admin/staff',
    label: 'Staff & 7-Role RBAC',
    label_mr: 'कर्मचारी व भूमिका नियंत्रण',
    icon: 'Users',
    group: 'governance',
    blurb: 'Directory, ward beats, leave handover and account provisioning',
  },
  {
    id: 'emails',
    path: '/admin/emails',
    label: 'Email Delivery Logs',
    label_mr: 'ईमेल वितरण नोंदी',
    icon: 'Mail',
    group: 'governance',
    blurb: 'Resend transactional email tracking, retries and failure audit',
  },
  {
    id: 'clerk',
    path: '/admin/clerk',
    label: 'Intake Desk',
    label_mr: 'स्वीकृती कक्ष',
    icon: 'ClipboardPen',
    group: 'operations',
    blurb: 'Walk-in, phone and camp registrations',
  },
  {
    id: 'desk',
    path: '/admin/desk',
    label: 'Triage & Routing',
    label_mr: 'छाननी व नियुक्ती',
    icon: 'Inbox',
    group: 'operations',
    blurb: 'Verify and route grievances to ward engineers',
  },
  {
    id: 'supervisor',
    path: '/admin/supervisor',
    label: 'Supervision & SLA',
    label_mr: 'पर्यवेक्षण व SLA',
    icon: 'Timer',
    group: 'operations',
    blurb: 'Breach watch, escalation and completion sign-off',
  },
  {
    id: 'field',
    path: '/admin/field',
    label: 'Field Inspection',
    label_mr: 'क्षेत्र पाहणी',
    icon: 'HardHat',
    group: 'operations',
    blurb: 'Site findings, severity and cost estimates',
  },
  {
    id: 'estimation',
    path: '/admin/estimation',
    label: 'Estimate Review',
    label_mr: 'अंदाजपत्रक तपासणी',
    icon: 'Ruler',
    group: 'operations',
    blurb: 'Technical scrutiny before financial sanction',
  },
];

export interface RoleDef {
  id: string;
  label: string;
  label_mr: string;
  rank: number;
  aliases: string[];
  summary: string;
}

export const ROLES: RoleDef[] = [
  { id: 'clerk', label: 'Clerk', label_mr: 'लिपिक', rank: 1, aliases: ['CFC_CLERK'], summary: 'Counter intake and token issue' },
  {
    id: 'desk_operator',
    label: 'Desk Operator',
    label_mr: 'कक्ष चालक',
    rank: 2,
    aliases: ['grievance_desk', 'GRIEVANCE_DESK_OPERATOR'],
    summary: 'Triage, classification and ward routing',
  },
  {
    id: 'supervisor',
    label: 'Supervisor',
    label_mr: 'पर्यवेक्षक',
    rank: 3,
    aliases: ['DEPARTMENT_SUPERVISOR'],
    summary: 'SLA watch, escalation and work verification',
  },
  {
    id: 'field_je',
    label: 'Field Junior Engineer',
    label_mr: 'क्षेत्र कनिष्ठ अभियंता',
    rank: 4,
    aliases: ['field_engineer', 'FIELD_OFFICER'],
    summary: 'Site inspection, photos and cost estimates',
  },
  {
    id: 'senior_officer',
    label: 'Senior Officer',
    label_mr: 'वरिष्ठ अधिकारी',
    rank: 5,
    aliases: ['senior_engineer', 'SENIOR_OFFICER'],
    summary: 'Financial sanction above ₹25,000 and escalations',
  },
  {
    id: 'admin',
    label: 'Administrator',
    label_mr: 'प्रशासक',
    rank: 6,
    aliases: ['executive', 'ADMIN'],
    summary: 'Full governance control including AI and charter policy',
  },
  {
    id: 'auditor',
    label: 'Auditor',
    label_mr: 'लेखापरीक्षक',
    rank: 7,
    aliases: ['AUDITOR'],
    summary: 'Read-only audit trail, RTI dossiers and compliance',
  },
];

export const ROLE_ACCESS: Record<string, ModuleId[]> = {
  clerk: ['clerk'],
  desk_operator: ['desk', 'grid', 'workflows'],
  grievance_desk: ['desk', 'grid', 'workflows'],
  supervisor: ['supervisor', 'grid', 'field', 'workflows'],
  field_je: ['field', 'grid', 'workflows'],
  field_engineer: ['field', 'grid', 'workflows'],
  senior_engineer: ['ledger', 'estimation', 'grid', 'workflows'],
  senior_officer: ['ledger', 'estimation', 'grid', 'workflows'],
  admin: ['command', 'grid', 'workflows', 'charter', 'ai', 'agents_hub', 'agentic', 'trace', 'ledger', 'audit', 'staff', 'emails', 'extensions', 'clerk', 'desk', 'supervisor', 'field', 'estimation'],
  executive: ['command', 'grid', 'workflows', 'charter', 'ai', 'agents_hub', 'agentic', 'trace', 'ledger', 'audit', 'staff', 'emails', 'extensions', 'clerk', 'desk', 'supervisor', 'field', 'estimation'],
  auditor: ['audit', 'trace', 'grid', 'workflows'],
};

export type RoleUiAction =
  | 'excel_admin'
  | 'manage_accounts'
  | 'unmask_pii'
  | 'email_admin'
  | 'export_csv'
  | 'reassign_officer'
  | 'extend_sla'
  | 'cluster_duplicates'
  | 'sanction'
  | 'update_progress';

const ROLE_UI_ACTIONS: Record<RoleUiAction, string[]> = {
  excel_admin: ['admin'],
  manage_accounts: ['admin'],
  unmask_pii: ['admin'],
  email_admin: ['admin'],
  export_csv: ['admin', 'auditor', 'senior_officer', 'supervisor'],
  reassign_officer: ['admin', 'desk_operator', 'supervisor', 'senior_officer'],
  extend_sla: ['admin', 'supervisor'],
  cluster_duplicates: ['admin', 'desk_operator', 'supervisor'],
  sanction: ['admin', 'senior_officer'],
  update_progress: ['admin', 'desk_operator', 'supervisor', 'field_je', 'senior_officer'],
};

export const READ_ONLY_ROLES = ['auditor'];

export function canonicalRole(designation: string) {
  const direct = ROLES.find((r) => r.id === designation);
  if (direct) return direct;
  const alias = ROLES.find((r) => r.aliases.includes(designation));
  return alias || ROLES[0];
}

export function allowedModules(designation: string): ModuleId[] {
  if (!designation || designation === 'citizen') return [];
  return ROLE_ACCESS[designation] || ROLE_ACCESS[canonicalRole(designation).id] || [];
}

export function canAccess(designation: string, id: ModuleId) {
  if (!designation || designation === 'citizen') return false;
  return allowedModules(designation).includes(id);
}

export function canRoleAction(designation: string, action: RoleUiAction): boolean {
  if (!designation || designation === 'citizen') return false;
  const canonical = canonicalRole(designation).id;
  return ROLE_UI_ACTIONS[action].includes(canonical);
}

export function isReadOnly(designation: string) {
  return READ_ONLY_ROLES.includes(canonicalRole(designation).id);
}

export function defaultDashboardForDesignation(designation?: string | null): string {
  if (!designation || designation === 'citizen') return '/';
  switch (canonicalRole(designation).id) {
    case 'clerk':
      return '/staff/clerk';
    case 'desk_operator':
      return '/staff/grievance-desk';
    case 'supervisor':
      return '/staff/supervisor';
    case 'field_je':
      return '/staff/field-officer';
    case 'senior_officer':
      return '/staff/ledger';
    case 'auditor':
      return '/admin/audit';
    case 'admin':
      return '/admin';
    default:
      return '/';
  }
}

export function moduleIdForPathname(pathname: string): ModuleId | null {
  const p = (pathname || '').split('?')[0].replace(/\/+$/, '') || '/';
  if (p === '/admin' || p === '/staff/admin') return 'command';
  if (p === '/admin/grid' || p === '/staff/grid' || p.startsWith('/admin/case/') || p.startsWith('/staff/incidents/')) {
    return 'grid';
  }
  if (p.startsWith('/admin/charter') || p.startsWith('/staff/charter')) return 'charter';
  if (p.startsWith('/admin/ai') || p.startsWith('/staff/ai')) return 'ai';
  if (p.startsWith('/admin/agents-hub') || p.startsWith('/staff/agents-hub')) return 'agents_hub';
  if (p.startsWith('/staff/agentic-tools')) return 'agentic';
  if (p.startsWith('/admin/extensions')) return 'extensions';
  if (p.startsWith('/trace')) return 'trace';
  if (p.startsWith('/admin/ledger') || p.startsWith('/staff/ledger') || p.startsWith('/staff/senior-officer')) {
    return 'ledger';
  }
  if (p.startsWith('/admin/audit') || p.startsWith('/staff/audit')) return 'audit';
  if (p.startsWith('/admin/staff') || p.startsWith('/staff/staff')) return 'staff';
  if (p.startsWith('/admin/emails')) return 'emails';
  if (p.startsWith('/admin/clerk') || p.startsWith('/staff/clerk')) return 'clerk';
  if (p.startsWith('/admin/desk') || p.startsWith('/staff/grievance-desk')) return 'desk';
  if (p.startsWith('/admin/supervisor') || p.startsWith('/staff/supervisor')) return 'supervisor';
  if (p.startsWith('/admin/field') || p.startsWith('/staff/field-officer')) return 'field';
  if (p.startsWith('/admin/estimation') || p.startsWith('/staff/estimation')) return 'estimation';
  return null;
}

export function mapRoleToDesignation(role?: string | null): string {
  switch (role) {
    case 'CITIZEN':
      return 'citizen';
    case 'CFC_CLERK':
      return 'clerk';
    case 'GRIEVANCE_DESK_OPERATOR':
      return 'desk_operator';
    case 'DEPARTMENT_SUPERVISOR':
      return 'supervisor';
    case 'FIELD_OFFICER':
      return 'field_je';
    case 'SENIOR_OFFICER':
      return 'senior_officer';
    case 'ADMIN':
      return 'admin';
    case 'AUDITOR':
      return 'auditor';
    default:
      return 'citizen';
  }
}
