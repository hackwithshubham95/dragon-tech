import { readGovStore } from './gov-store';
import { isPostgresProvider } from './prisma';
import {
  computeDeterministicSentiment,
  computeOfficerPriorityScore,
  normalizeSentimentValue,
} from './services/queue-scoring';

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
      return 'AUDITOR';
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
  const evidenceRows = Array.isArray(c.evidence) ? c.evidence : [];
  const latestEvidence = evidenceRows.length > 0 ? evidenceRows[0] : null;
  const beforeEvidence =
    evidenceRows.find((e: any) => String(e?.role || '').toUpperCase() === 'BEFORE') || null;
  const afterEvidence =
    evidenceRows.find((e: any) => String(e?.role || '').toUpperCase() === 'AFTER') || null;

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

  let aiExtracted: any = {};
  if (c.ai_extracted_json) {
    try {
      aiExtracted = JSON.parse(c.ai_extracted_json);
    } catch {}
  }

  let autoVerdict: any = null;
  if (c.auto_resolve_verdict_json) {
    try {
      autoVerdict = JSON.parse(c.auto_resolve_verdict_json);
    } catch {}
  }

  let smartSeverityData: any = aiExtracted?.smart_severity || null;
  let evidenceVerificationData: any = smartSeverityData?.evidenceVerification || null;
  if (!evidenceVerificationData && (beforeEvidence?.verification_json || latestEvidence?.verification_json)) {
    try {
      evidenceVerificationData = JSON.parse(beforeEvidence?.verification_json || latestEvidence?.verification_json);
    } catch {}
  }

  const normalizedSent = normalizeSentimentValue(aiExtracted?.sentiment);
  const detSent = computeDeterministicSentiment(c.description || c.original_text, c.urgency, Boolean(c.sensitive_flag));
  const aiSentiment = normalizedSent || detSent.sentiment;
  const aiSentimentSource = normalizedSent
    ? aiExtracted?.sentiment_source || (aiExtracted?.is_mock === false ? 'LIVE_AI_MODEL' : 'DETERMINISTIC_LEXICON')
    : detSent.sentiment_source;

  const latestReview = Array.isArray(c.human_reviews) && c.human_reviews.length > 0 ? c.human_reviews[0] : null;
  const failedVerdictConditions = Array.isArray(autoVerdict?.conditions)
    ? autoVerdict.conditions.filter((cond: any) => !cond.passed).map((cond: any) => cond.label)
    : [];

  let policyGateReason = latestReview?.review_reason || '';
  if (!policyGateReason && c.sensitive_flag) {
    policyGateReason = 'Sensitive grievance flagged — human review mandatory, auto-close blocked.';
  } else if (!policyGateReason && c.identity_protection_flag) {
    policyGateReason = 'Identity-hiding protection active — PII masked and auto-close blocked.';
  } else if (!policyGateReason && autoVerdict?.approved) {
    policyGateReason = `Auto-resolve ${autoVerdict.ruleId || 'AUTO_RESOLVE_V1'} approved awaiting citizen sign-off.`;
  } else if (!policyGateReason && failedVerdictConditions.length > 0) {
    policyGateReason = `Held for staff workflow (${failedVerdictConditions[0]}).`;
  } else if (!policyGateReason) {
    policyGateReason = `Standard municipal charter SLA (${slaHours}h).`;
  }

  const slaAlertsRaw = Array.isArray(c.sla_risk_alerts) ? c.sla_risk_alerts : Array.isArray(c.sla_alerts) ? c.sla_alerts : [];
  const slaAlerts = slaAlertsRaw.map((a: any) => ({
    id: a.id,
    risk_level: a.risk_level,
    risk_score: a.risk_score,
    reason: a.reason,
    recommended_action: a.recommended_action,
  }));

  const priorityBreakdown = computeOfficerPriorityScore({
    priority: c.priority,
    urgency: c.urgency,
    severity: latestInspection?.severity,
    sensitiveFlag: Boolean(c.sensitive_flag),
    publicSafetyFlag: Boolean(aiExtracted?.public_safety_flag),
    affectedPopulation: c.affected_population || aiExtracted?.affected_population,
    description: c.description || c.original_text,
  });

  const taskRows = Array.isArray(c.tasks) ? c.tasks : [];
  const handoffCount = taskRows.reduce(
    (sum: number, t: any) =>
      sum + (Number(t.transfer_count || 0) || (Array.isArray(t.handoffs) ? t.handoffs.length : 0)),
    0
  );
  const hasHandoff = handoffCount > 0 || taskRows.length > 1;
  const citizenPhotoUrls = evidenceRows
    .filter((e: any) => String(e?.role || '').toUpperCase() !== 'AFTER' && e?.file_url)
    .map((e: any) => String(e.file_url))
    .filter((u: string, idx: number, arr: string[]) => Boolean(u) && arr.indexOf(u) === idx)
    .slice(0, 3);
  const taskSummary = taskRows.length > 0
    ? {
        total: taskRows.length,
        completed: taskRows.filter((t: any) => t.status === 'COMPLETED').length,
        blocked: taskRows.filter((t: any) => t.status === 'BLOCKED').length,
        warning_issued: taskRows.filter((t: any) => t.status === 'WARNING_ISSUED').length,
        loop_frozen: taskRows.filter((t: any) => t.status === 'LOOP_FROZEN').length,
        can_close: taskRows.filter((t: any) => t.required !== false && t.status !== 'COMPLETED').length === 0,
      }
    : null;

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
    department_name: c.department?.name || null,
    department_code: c.department?.code || null,
    ward_id: c.zone_id,
    latitude: typeof c.latitude === 'number' ? c.latitude : null,
    longitude: typeof c.longitude === 'number' ? c.longitude : null,
    has_handoff: hasHandoff,
    handoff_count: handoffCount,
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
    updated_at: new Date(c.updated_at).toISOString(),
    due_at: new Date(c.sla_deadline).toISOString(),
    resolved_at:
      c.status === 'RESOLUTION_REPORTED' || c.status === 'CITIZEN_NOTIFIED'
        ? new Date(c.updated_at).toISOString()
        : null,
    closed_at: c.status === 'CLOSED' ? new Date(c.updated_at).toISOString() : null,
    photo_url: beforeEvidence?.file_url || latestEvidence?.file_url || latestInspection?.photo_url || null,
    photo_urls: citizenPhotoUrls,
    before_photo_url: beforeEvidence?.file_url || (!afterEvidence && latestEvidence?.file_url) || null,
    before_photo_caption: beforeEvidence?.caption || (!afterEvidence && latestEvidence?.caption) || null,
    after_photo_url: afterEvidence?.file_url || null,
    after_photo_caption: afterEvidence?.caption || null,
    evidence_verification: (() => {
      const rawJson = afterEvidence?.verification_json || beforeEvidence?.verification_json;
      let parsed: Record<string, any> | null = null;
      if (rawJson) {
        try {
          parsed = JSON.parse(rawJson);
        } catch {
          parsed = null;
        }
      }
      if (!parsed && !evidenceVerificationData && !latestEvidence?.verification_status) {
        return null;
      }
      return {
        ...(parsed || {}),
        ...(evidenceVerificationData
          ? {
              status:
                evidenceVerificationData.status ||
                beforeEvidence?.verification_status ||
                latestEvidence?.verification_status ||
                parsed?.status ||
                null,
              reason: evidenceVerificationData.reason || parsed?.reason || null,
              matchesComplaint:
                evidenceVerificationData.matchesComplaint ?? parsed?.matchesComplaint ?? null,
              issueVisible: evidenceVerificationData.issueVisible ?? parsed?.issueVisible ?? null,
              isBlurry: evidenceVerificationData.isBlurry ?? parsed?.isBlurry ?? null,
              isIrrelevant: evidenceVerificationData.isIrrelevant ?? parsed?.isIrrelevant ?? null,
              isDuplicate: Boolean(evidenceVerificationData.isDuplicate ?? parsed?.isDuplicate),
              confidence: evidenceVerificationData.confidence ?? parsed?.confidence ?? null,
              provider: evidenceVerificationData.provider || parsed?.provider || null,
              modelUsed: evidenceVerificationData.modelUsed || parsed?.modelUsed || null,
            }
          : latestEvidence?.verification_status && !parsed?.status
            ? { status: latestEvidence.verification_status }
            : {}),
      };
    })(),
    is_public: !c.sensitive_flag,
    upvotes: (upvotesMap ? upvotesMap[c.id] : isPostgresProvider() ? 0 : readGovStore().upvotes[c.id]) || 0,
    estimated_cost: latestInspection?.estimated_cost ?? latestApproval?.estimated_cost ?? null,
    approval_status: approvalStatus,
    confidence_score: c.confidence_score ?? null,
    sensitive_flag: !!c.sensitive_flag,
    needs_officer: Boolean(c.needs_officer),
    ai_summary: String(aiExtracted?.summary || c.description || c.original_text || '').slice(0, 140),
    ai_sentiment: aiSentiment,
    ai_sentiment_source: aiSentimentSource,
    policy_gate_reason: policyGateReason,
    duplicate_group: c.root_incident
      ? {
          incident_code: c.root_incident.incident_code,
          report_count: c.root_incident._count?.complaints ?? c.root_incident.report_count ?? 1,
          title: c.root_incident.title || c.category,
        }
      : null,
    sla_alerts: slaAlerts,
    priority_score_breakdown: priorityBreakdown,
    ai_unverified_label: 'AI-generated, not verified',
    evidence_mode: c.evidence_mode || null,
    task_summary: taskSummary,
    smart_severity: smartSeverityData,
  };
}
