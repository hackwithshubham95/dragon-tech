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

export const STAFF_ROLE_VALUES: UserRole[] = [
  'CFC_CLERK',
  'GRIEVANCE_DESK_OPERATOR',
  'DEPARTMENT_SUPERVISOR',
  'FIELD_OFFICER',
  'SENIOR_OFFICER',
  'ADMIN',
  'AUDITOR',
];

export const STAFF_ROLE_LABELS: Record<UserRole, string> = {
  CITIZEN: 'Citizen',
  CFC_CLERK: 'Clerk',
  GRIEVANCE_DESK_OPERATOR: 'Desk Operator',
  DEPARTMENT_SUPERVISOR: 'Supervisor',
  FIELD_OFFICER: 'Field Junior Engineer',
  SENIOR_OFFICER: 'Senior Officer',
  ADMIN: 'Administrator',
  AUDITOR: 'Auditor',
};

/**
 * Validates optional staff position selection at login without allowing privilege escalation:
 * - Citizens are rejected for any staff position.
 * - Non-admin staff must match their actual assigned DB role.
 * - Administrators may scope their session down to work strictly as any selected staff post.
 */
export function resolveEffectiveStaffRole(
  actualRole: UserRole,
  requestedPosition?: unknown
): { ok: true; role: UserRole; scopedFromAdmin: boolean } | { ok: false; status: number; error: string } {
  const raw = typeof requestedPosition === 'string' ? requestedPosition.trim().toUpperCase() : '';
  if (!raw || raw === 'AUTO') {
    return { ok: true, role: actualRole, scopedFromAdmin: false };
  }
  if (actualRole === 'CITIZEN') {
    return {
      ok: false,
      status: 403,
      error: 'This email belongs to a Citizen account. Please use the Citizen Portal.',
    };
  }
  if (raw === 'OFFICER') {
    if (actualRole === 'ADMIN') {
      return {
        ok: false,
        status: 403,
        error: 'This email belongs to an Administrator account. Please select Administration Login.',
      };
    }
    return { ok: true, role: actualRole, scopedFromAdmin: false };
  }
  if (raw === 'ADMIN') {
    if (actualRole !== 'ADMIN') {
      return {
        ok: false,
        status: 403,
        error: 'This email belongs to an Officer account. Please select Officer Login.',
      };
    }
    return { ok: true, role: 'ADMIN', scopedFromAdmin: false };
  }
  if (!STAFF_ROLE_VALUES.includes(raw as UserRole)) {
    return { ok: false, status: 400, error: 'Invalid login type selected. Choose Administration or Officer Login.' };
  }
  const requested = raw as UserRole;
  if (actualRole === 'ADMIN') {
    return { ok: true, role: requested, scopedFromAdmin: requested !== 'ADMIN' };
  }
  if (requested !== actualRole) {
    return {
      ok: false,
      status: 403,
      error: `Your account is assigned as ${STAFF_ROLE_LABELS[actualRole]}, not ${STAFF_ROLE_LABELS[requested]}.`,
    };
  }
  return { ok: true, role: actualRole, scopedFromAdmin: false };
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

