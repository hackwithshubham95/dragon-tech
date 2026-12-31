// JanSahayak AI - Authentication and Session Helpers

export interface UserSession {
  id: string;
  name: string;
  email: string;
  role: 'CITIZEN' | 'CFC_CLERK' | 'GRIEVANCE_DESK_OPERATOR' | 'DEPARTMENT_SUPERVISOR' | 'FIELD_OFFICER' | 'SENIOR_OFFICER' | 'ADMIN' | 'AUDITOR';
  phone?: string | null;
  department_id?: string | null;
}

export const DEMO_ACCOUNTS: UserSession[] = [
  {
    id: 'citizen-demo-1',
    name: 'Ramesh Patil (नागरिक / Citizen)',
    email: 'citizen@jansahayak.gov.in',
    role: 'CITIZEN',
    phone: '+91 98220 11001',
  },
  {
    id: 'cfc-clerk-demo',
    name: 'Vijay Shinde (CFC Inward Clerk)',
    email: 'cfc@jansahayak.gov.in',
    role: 'CFC_CLERK',
    phone: '+91 98220 22001',
  },
  {
    id: 'grievance-desk-demo',
    name: 'Pooja Kulkarni (Grievance Desk Triage)',
    email: 'grievance@jansahayak.gov.in',
    role: 'GRIEVANCE_DESK_OPERATOR',
    phone: '+91 98220 33001',
  },
  {
    id: 'supervisor-swm-demo',
    name: 'Er. Anand Gaikwad (SWM Department Head)',
    email: 'supervisor.swm@jansahayak.gov.in',
    role: 'DEPARTMENT_SUPERVISOR',
    phone: '+91 98220 44001',
  },
  {
    id: 'field-swm-demo',
    name: 'Sanjay More (Sanitary Inspector / JE)',
    email: 'field.swm@jansahayak.gov.in',
    role: 'FIELD_OFFICER',
    phone: '+91 98220 55001',
  },
  {
    id: 'senior-officer-demo',
    name: 'Dr. Pravin Salunkhe (Addl. Municipal Commissioner)',
    email: 'senior@jansahayak.gov.in',
    role: 'SENIOR_OFFICER',
    phone: '+91 98220 66001',
  },
  {
    id: 'admin-demo',
    name: 'Sachin Thorat (Municipal IT Administrator)',
    email: 'admin@jansahayak.gov.in',
    role: 'ADMIN',
    phone: '+91 98220 77001',
  },
];

export const ROLE_LABELS: Record<string, { en: string; mr: string; desc: string }> = {
  CITIZEN: {
    en: 'Citizen',
    mr: 'नागरिक',
    desc: 'Submit, track, and provide feedback on municipal grievances',
  },
  CFC_CLERK: {
    en: 'CFC / Inward Clerk',
    mr: 'नागरी सुविधा केंद्र कारकून',
    desc: 'Register walk-in citizen applications and enter physical inward forms',
  },
  GRIEVANCE_DESK_OPERATOR: {
    en: 'Grievance Desk Operator',
    mr: 'तक्रार निवारण कक्ष ऑपरेटर',
    desc: 'Triage, verify completeness, and route grievances to departments',
  },
  DEPARTMENT_SUPERVISOR: {
    en: 'Department Supervisor / Head',
    mr: 'विभाग प्रमुख / सहाय्यक आयुक्त',
    desc: 'Manage departmental workload, monitor SLA risks, and allocate engineers',
  },
  FIELD_OFFICER: {
    en: 'Field Officer / Inspector',
    mr: 'क्षेत्रीय अभियंता / स्वच्छता निरीक्षक',
    desc: 'Site inspection, evidence capture, work order execution and resolution report',
  },
  SENIOR_OFFICER: {
    en: 'Senior Officer / Commissioner',
    mr: 'वरिष्ठ अधिकारी / अतिरिक्त आयुक्त',
    desc: 'Escalations, sanction approvals, policy reviews, and executive oversight',
  },
  ADMIN: {
    en: 'System Administrator',
    mr: 'प्रणाली प्रशासक',
    desc: 'Department, category, role, SLA rule, and system configuration management',
  },
  AUDITOR: {
    en: 'Auditor (Read-Only)',
    mr: 'लेखापरीक्षक (केवळ वाचन)',
    desc: 'Read-only audit trail, charter, AI governance, and RTI compliance inspection',
  },
};

