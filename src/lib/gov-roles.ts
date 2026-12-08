export type ModuleId =
  | 'command'
  | 'grid'
  | 'charter'
  | 'ai'
  | 'ledger'
  | 'audit'
  | 'staff'
  | 'agentic'
  | 'clerk'
  | 'desk'
  | 'supervisor'
  | 'field'
  | 'estimation';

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
    path: '/staff/admin',
    label: 'Executive Command Center',
    label_mr: 'कार्यकारी कमांड सेंटर',
    icon: 'LayoutDashboard',
    group: 'governance',
    blurb: 'Citywide KPIs, GIS incident map and department league table',
  },
  {
    id: 'grid',
    path: '/staff/grid',
    label: 'Grievance Master Grid',
    label_mr: 'तक्रार मुख्य सूची',
    icon: 'Table2',
    group: 'governance',
    blurb: '19-state filtering, SLA countdowns, bulk actions and clustering',
  },
  {
    id: 'charter',
    path: '/staff/charter',
    label: 'SLA Citizen Charter',
    label_mr: 'नागरी सनद',
    icon: 'ScrollText',
    group: 'governance',
    blurb: 'Baseline resolution hours, escalation ladder and holiday pauses',
  },
  {
    id: 'ai',
    path: '/staff/ai',
    label: 'AI & RAG Governance',
    label_mr: 'AI व RAG प्रशासन',
    icon: 'BrainCircuit',
    group: 'governance',
    blurb: 'Confidence threshold, knowledge base indexing and guardrails',
  },
  {
    id: 'ledger',
    path: '/staff/ledger',
    label: 'Sanctions & Financial Ledger',
    label_mr: 'मंजुरी व आर्थिक नोंदवही',
    icon: 'Landmark',
    group: 'governance',
    blurb: 'Work orders above ₹25,000 with expenditure variance tracking',
  },
  {
    id: 'audit',
    path: '/staff/audit',
    label: 'Audit, Trace & RTI',
    label_mr: 'लेखापरीक्षण व माहिती अधिकार',
    icon: 'ShieldCheck',
    group: 'governance',
    blurb: 'Hash-chained decision trail, PII masking and RTI dossiers',
  },
  {
    id: 'staff',
    path: '/staff/staff',
    label: 'Staff & 7-Role RBAC',
    label_mr: 'कर्मचारी व भूमिका नियंत्रण',
    icon: 'Users',
    group: 'governance',
    blurb: 'Directory, ward beats, leave handover and account provisioning',
  },
  {
    id: 'agentic',
    path: '/staff/agentic-tools',
    label: 'Agentic Tools 06',
    label_mr: 'स्वायत्त कार्य साधने ०६',
    icon: 'Zap',
    group: 'governance',
    blurb: 'Autonomous backend execution, webhooks & WhatsApp alerts',
  },
  {
    id: 'clerk',
    path: '/staff/clerk',
    label: 'Intake Desk',
    label_mr: 'स्वीकृती कक्ष',
    icon: 'ClipboardPen',
    group: 'operations',
    blurb: 'Walk-in, phone and camp registrations',
  },
  {
    id: 'desk',
    path: '/staff/grievance-desk',
    label: 'Triage & Routing',
    label_mr: 'छाननी व नियुक्ती',
    icon: 'Inbox',
    group: 'operations',
    blurb: 'Verify and route grievances to ward engineers',
  },
  {
    id: 'supervisor',
    path: '/staff/supervisor',
    label: 'Supervision & SLA',
    label_mr: 'पर्यवेक्षण व SLA',
    icon: 'Timer',
    group: 'operations',
    blurb: 'Breach watch, escalation and completion sign-off',
  },
  {
    id: 'field',
    path: '/staff/field-officer',
    label: 'Field Inspection',
    label_mr: 'क्षेत्र पाहणी',
    icon: 'HardHat',
    group: 'operations',
    blurb: 'Site findings, severity and cost estimates',
  },
  {
    id: 'estimation',
    path: '/staff/estimation',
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
  summary: string;
}

export const STATUTORY_ROLES: RoleDef[] = [
  { id: 'CFC_CLERK', label: 'CFC Clerk', label_mr: 'लिपिक', rank: 1, summary: 'Counter intake and token issue' },
  { id: 'GRIEVANCE_DESK_OPERATOR', label: 'Desk Operator', label_mr: 'कक्ष चालक', rank: 2, summary: 'Triage, classification and ward routing' },
  { id: 'DEPARTMENT_SUPERVISOR', label: 'Supervisor', label_mr: 'पर्यवेक्षक', rank: 3, summary: 'SLA watch, escalation and work verification' },
  { id: 'FIELD_OFFICER', label: 'Field Junior Engineer', label_mr: 'क्षेत्र कनिष्ठ अभियंता', rank: 4, summary: 'Site inspection, photos and cost estimates' },
  { id: 'SENIOR_OFFICER', label: 'Senior Officer', label_mr: 'वरिष्ठ अधिकारी', rank: 5, summary: 'Financial sanction above ₹25,000 and escalations' },
  { id: 'ADMIN', label: 'Administrator', label_mr: 'प्रशासक', rank: 6, summary: 'Full governance control including AI and charter policy' },
  { id: 'AUDITOR', label: 'Auditor', label_mr: 'लेखापरीक्षक', rank: 7, summary: 'Read-only audit trail, RTI dossiers and compliance' },
];

export const ROLE_ACCESS: Record<string, ModuleId[]> = {
  CFC_CLERK: ['command', 'grid', 'clerk'],
  GRIEVANCE_DESK_OPERATOR: ['command', 'grid', 'clerk', 'desk', 'agentic'],
  DEPARTMENT_SUPERVISOR: ['command', 'grid', 'charter', 'staff', 'desk', 'supervisor', 'field', 'agentic'],
  FIELD_OFFICER: ['command', 'grid', 'field'],
  SENIOR_OFFICER: ['command', 'grid', 'charter', 'ledger', 'audit', 'staff', 'supervisor', 'estimation', 'agentic'],
  ADMIN: ['command', 'grid', 'charter', 'ai', 'ledger', 'audit', 'staff', 'agentic', 'clerk', 'desk', 'supervisor', 'field', 'estimation'],
  AUDITOR: ['command', 'grid', 'audit', 'charter', 'ai'],
};

export function canonicalRole(role: string): RoleDef {
  return STATUTORY_ROLES.find((r) => r.id === role) || STATUTORY_ROLES[5];
}

export function allowedModules(role: string): ModuleId[] {
  return ROLE_ACCESS[role] || ROLE_ACCESS.ADMIN;
}

export function canAccess(role: string, id: ModuleId) {
  return allowedModules(role).includes(id);
}

export function isReadOnly(role: string) {
  return role === 'AUDITOR';
}
