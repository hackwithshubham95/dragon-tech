// JanSahayak AI - Role-Based Permission Definitions

export type UserRole =
  | 'CITIZEN'
  | 'CFC_CLERK'
  | 'GRIEVANCE_DESK_OPERATOR'
  | 'DEPARTMENT_SUPERVISOR'
  | 'FIELD_OFFICER'
  | 'SENIOR_OFFICER'
  | 'ADMIN'
  | 'AUDITOR';

export type PermissionAction =
  | 'COMPLAINT_CREATE'
  | 'COMPLAINT_VIEW_OWN'
  | 'COMPLAINT_VIEW_ALL'
  | 'COMPLAINT_TRIAGE'
  | 'COMPLAINT_ASSIGN'
  | 'COMPLAINT_INSPECT'
  | 'COMPLAINT_RESOLVE'
  | 'COMPLAINT_APPROVE'
  | 'COMPLAINT_ESCALATE'
  | 'COMPLAINT_REOPEN'
  | 'CONFIG_MANAGE';

const ROLE_PERMISSIONS: Record<UserRole, PermissionAction[]> = {
  CITIZEN: [
    'COMPLAINT_CREATE',
    'COMPLAINT_VIEW_OWN',
    'COMPLAINT_REOPEN',
  ],
  CFC_CLERK: [
    'COMPLAINT_CREATE',
    'COMPLAINT_VIEW_ALL',
    'COMPLAINT_TRIAGE',
  ],
  GRIEVANCE_DESK_OPERATOR: [
    'COMPLAINT_VIEW_ALL',
    'COMPLAINT_TRIAGE',
    'COMPLAINT_ASSIGN',
    'COMPLAINT_ESCALATE',
  ],
  DEPARTMENT_SUPERVISOR: [
    'COMPLAINT_VIEW_ALL',
    'COMPLAINT_ASSIGN',
    'COMPLAINT_INSPECT',
    'COMPLAINT_RESOLVE',
    'COMPLAINT_ESCALATE',
  ],
  FIELD_OFFICER: [
    'COMPLAINT_VIEW_ALL',
    'COMPLAINT_INSPECT',
    'COMPLAINT_RESOLVE',
  ],
  SENIOR_OFFICER: [
    'COMPLAINT_VIEW_ALL',
    'COMPLAINT_APPROVE',
    'COMPLAINT_ASSIGN',
    'COMPLAINT_ESCALATE',
    'COMPLAINT_REOPEN',
  ],
  ADMIN: [
    'COMPLAINT_CREATE',
    'COMPLAINT_VIEW_OWN',
    'COMPLAINT_VIEW_ALL',
    'COMPLAINT_TRIAGE',
    'COMPLAINT_ASSIGN',
    'COMPLAINT_INSPECT',
    'COMPLAINT_RESOLVE',
    'COMPLAINT_APPROVE',
    'COMPLAINT_ESCALATE',
    'COMPLAINT_REOPEN',
    'CONFIG_MANAGE',
  ],
  AUDITOR: [
    'COMPLAINT_VIEW_ALL',
  ],
};

export function hasPermission(role: string, action: PermissionAction): boolean {
  const userRole = role as UserRole;
  if (!ROLE_PERMISSIONS[userRole]) return false;
  return ROLE_PERMISSIONS[userRole].includes(action);
}

export function getDefaultDashboardPath(role: string): string {
  switch (role) {
    case 'CITIZEN':
      return '/';
    case 'CFC_CLERK':
      return '/staff/clerk';
    case 'GRIEVANCE_DESK_OPERATOR':
      return '/staff/grievance-desk';
    case 'DEPARTMENT_SUPERVISOR':
      return '/staff/supervisor';
    case 'FIELD_OFFICER':
      return '/staff/field-officer';
    case 'SENIOR_OFFICER':
      return '/staff/ledger';
    case 'ADMIN':
      return '/staff/admin';
    case 'AUDITOR':
      return '/admin/audit';
    default:
      return '/';
  }
}

