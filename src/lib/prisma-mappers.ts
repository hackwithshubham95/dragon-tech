import { readGovStore } from './gov-store';

export function mapPrismaStatusToUi(status: string): string {
  switch (status) {
    case 'CLOSED':
      return 'closed';
    case 'RESOLUTION_REPORTED':
    case 'CITIZEN_NOTIFIED':
      return 'resolved';
    case 'CANCELLED_WITH_REASON':
      return 'rejected';
    case 'ESCALATED':
    case 'REOPENED':
      return 'escalated';
    case 'DRAFT':
    case 'REGISTERED':
      return 'open';
    default:
      return 'in_progress';
  }
}

export function mapPrismaStatusToStage(status: string): string {
  switch (status) {
    case 'DRAFT':
    case 'REGISTERED':
      return 'registered';
    case 'TRIAGED':
    case 'HUMAN_REVIEW_REQUIRED':
    case 'WAITING_FOR_CITIZEN_INFORMATION':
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
    case 'WAITING_FOR_EXTERNAL_AGENCY':
      return 'in_progress';
    case 'RESOLUTION_REPORTED':
    case 'CITIZEN_NOTIFIED':
      return 'resolved';
    case 'CLOSED':
      return 'closed';
    case 'CANCELLED_WITH_REASON':
      return 'rejected';
    case 'ESCALATED':
    case 'REOPENED':
      return 'in_progress';
    default:
      return 'registered';
  }
}

export function mapCategoryToUiKey(category: string, deptCode?: string): string {
  const c = (category || '').toLowerCase();
  if (c.includes('water') || deptCode === 'WTR') return 'water';
  if (c.includes('drain') || c.includes('gutter') || c.includes('sewage') || deptCode === 'SAN') return 'drainage';
  if (c.includes('road') || c.includes('pothole') || c.includes('bridge') || deptCode === 'PWD') return 'road';
  if (c.includes('light') || c.includes('pole') || c.includes('electric') || deptCode === 'ELE') return 'streetlight';
  if (c.includes('garbage') || c.includes('waste') || c.includes('dump') || deptCode === 'SWM') return 'garbage';
  if (c.includes('stray') || c.includes('animal')) return 'stray';
  if (c.includes('encroach') || c.includes('illegal construction')) return 'encroachment';
  if (c.includes('tax')) return 'property_tax';
  if (c.includes('health')) return 'health';
  if (c.includes('tree') || c.includes('garden')) return 'garden';
  return c || 'other';
}

export function mapPriorityToUi(priority?: string | null, urgency?: string | null): string {
  if (urgency === 'EMERGENCY' || priority === 'CRITICAL') return 'critical';
  if (priority === 'HIGH' || urgency === 'HIGH') return 'high';
  if (priority === 'LOW' || urgency === 'LOW') return 'low';
  return 'medium';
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

export function mapDesignationToRole(designation?: string | null): string {
  switch (designation) {
    case 'clerk':
      return 'CFC_CLERK';
    case 'desk_operator':
    case 'grievance_desk':
      return 'GRIEVANCE_DESK_OPERATOR';
    case 'supervisor':
      return 'DEPARTMENT_SUPERVISOR';
    case 'field_je':
    case 'field_engineer':
      return 'FIELD_OFFICER';
    case 'senior_officer':
    case 'senior_engineer':
      return 'SENIOR_OFFICER';
    case 'admin':
    case 'executive':
      return 'ADMIN';
    case 'auditor':
      return 'ADMIN';
    default:
      return 'CITIZEN';
  }
}

export function mapComplaintToUiGrievance(c: any, upvotesMap?: Record<string, number>) {
  const latestInspection = Array.isArray(c.inspection_reports) && c.inspection_reports.length > 0
    ? c.inspection_reports[0]
    : null;
  const latestApproval = Array.isArray(c.approvals) && c.approvals.length > 0
    ? c.approvals[0]
    : null;
  const latestEvidence = Array.isArray(c.evidence) && c.evidence.length > 0
    ? c.evidence[0]
    : null;

  let approvalStatus = 'not_required';
  if (c.status === 'APPROVAL_PENDING') {
    approvalStatus = 'pending_sanction';
  } else if (latestApproval?.status === 'APPROVED') {
    approvalStatus = 'sanctioned';
  } else if (latestApproval?.status === 'RETURNED_FOR_CORRECTION') {
    approvalStatus = 'revision_required';
  } else if (latestApproval?.status === 'REJECTED') {
    approvalStatus = 'rejected';
  }

  const slaHours = Math.max(
    6,
    Math.round((new Date(c.sla_deadline).getTime() - new Date(c.created_at).getTime()) / 3600000) || 48
  );

  return {
    id: c.id,
    token: c.complaint_id,
    title: c.description?.slice(0, 90) || c.category,
    title_mr: c.language === 'mr' ? c.original_text?.slice(0, 90) : null,
    title_hi: c.language === 'hi' ? c.original_text?.slice(0, 90) : null,
    description: c.original_text || c.description || '',
    category: mapCategoryToUiKey(c.category, c.department?.code),
    raw_category: c.category,
    raw_status: c.status,
    department_id: c.department_id,
    ward_id: c.zone_id,
    citizen_user_id: c.citizen_id,
    citizen_name: c.citizen?.name || 'Citizen',
    citizen_phone: c.citizen?.phone || '',
    location_text: c.location || '',
    landmark: c.subcategory || '',
    priority: mapPriorityToUi(c.priority, c.urgency),
    status: mapPrismaStatusToUi(c.status),
    stage: mapPrismaStatusToStage(c.status),
    channel: c.created_by && c.created_by !== c.citizen_id ? 'walk_in' : 'web',
    assigned_to: c.assigned_officer?.user?.name || null,
    assigned_role: c.assigned_officer ? 'field_je' : 'desk_operator',
    escalation_level: c.status === 'ESCALATED' ? 1 : 0,
    reopen_count: c.reopen_count ?? 0,
    sla_hours: slaHours,
    created_at: new Date(c.created_at).toISOString(),
    due_at: new Date(c.sla_deadline).toISOString(),
    resolved_at:
      c.status === 'RESOLUTION_REPORTED' || c.status === 'CITIZEN_NOTIFIED'
        ? new Date(c.updated_at).toISOString()
        : null,
    closed_at: c.status === 'CLOSED' ? new Date(c.updated_at).toISOString() : null,
    photo_url: latestEvidence?.file_url || latestInspection?.photo_url || null,
    is_public: !c.sensitive_flag,
    upvotes: (upvotesMap ? upvotesMap[c.id] : readGovStore().upvotes[c.id]) || 0,
    estimated_cost: latestInspection?.estimated_cost ?? latestApproval?.estimated_cost ?? null,
    approval_status: approvalStatus,
    confidence_score: c.confidence_score ?? null,
    sensitive_flag: !!c.sensitive_flag,
  };
}
