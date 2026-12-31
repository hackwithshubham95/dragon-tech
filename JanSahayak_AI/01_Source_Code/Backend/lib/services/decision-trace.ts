// JanSahayak AI - Audit & Observability Decision Trace Service
// Produces structured, transparent decision traces for complaints without exposing hidden internal chain-of-thought.
// Provides Officer Audit View, Admin Compliance Audit View, and Public Demo Trace View (with PII masked).

import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import { readRuntimeGovernanceStoreAsync } from '@/lib/portal-store';
import type { AutoResolveVerdict } from './auto-resolve';

export interface ExplainabilityRetrievedCase {
  case_id: string;
  similarity_score: number | null;
  retrieval_mode: string;
  match_rationale?: string;
}

export interface DecisionExplainability {
  confidence: number | null;
  confidence_threshold: number;
  confidence_threshold_source: string;
  policy_rule_id: string;
  policy_reasons: string[];
  flags: {
    sensitive: boolean;
    identity_hiding: boolean;
    public_safety: boolean;
    legal_or_enforcement: boolean;
    human_review_required: boolean;
    auto_resolve_approved: boolean;
  };
  provider_mode: string;
  model_used: string;
  retrieved_cases: ExplainabilityRetrievedCase[];
  auto_resolve_verdict: AutoResolveVerdict | null;
  ai_audit_records: Array<{
    id: string;
    action: string;
    agent_name: string;
    model_name: string;
    confidence: number | null;
    reasoning: string;
    created_at: string;
  }>;
  unverified_label: string;
}

export interface DecisionTraceStep {
  case_id: string;
  step:
    | 'CITIZEN_INTAKE'
    | 'AI_STRUCTURED_EXTRACTION'
    | 'POLICY_CHECK'
    | 'RAG_MEMORY_RETRIEVAL'
    | 'DUPLICATE_INCIDENT_GROUPING'
    | 'CITIZEN_CONFIRMATION'
    | 'DEPARTMENT_ROUTING'
    | 'HUMAN_REVIEW'
    | 'OFFICER_ASSIGNMENT'
    | 'FIELD_INSPECTION'
    | 'EXECUTIVE_APPROVAL'
    | 'WORK_ORDER_EXECUTION'
    | 'RESOLUTION_VERIFICATION'
    | 'CITIZEN_NOTIFICATION'
    | 'CLOSURE_AUDIT';
  input_summary: string;
  result: string;
  confidence?: number;
  policy_rule?: string;
  human_review_required?: boolean;
  actor_role?: string;
  actor_name?: string;
  timestamp: string;
  model_version?: string;
  policy_version?: string;
  details?: any;
}

export interface ComplaintAuditPackage {
  case_id: string;
  original_complaint: string;
  extracted_fields: any;
  language: string;
  confidence_score: number | null;
  department_selected: {
    id: string;
    name: string;
    code: string;
  };
  zone_selected?: {
    id: string;
    name: string;
  } | null;
  citizen_profile: {
    name: string;
    phone: string;
    email: string;
  };
  similar_historical_cases: any[];
  duplicate_group_result: {
    is_grouped: boolean;
    root_incident_code?: string | null;
    linked_complaints_count: number;
  };
  applied_policy_rules: string[];
  tool_actions: any[];
  status_changes: any[];
  human_approvals: any[];
  human_overrides: any[];
  notifications: any[];
  errors: string[];
  model_version: string;
  policy_version: string;
  current_status?: string;
  sla_deadline?: Date | string | null;
  decision_trace: DecisionTraceStep[];
  explainability: DecisionExplainability;
  view_mode: 'OFFICER' | 'ADMIN' | 'PUBLIC_MASKED';
}

export class DecisionTraceService {
  /**
   * Generates a comprehensive audit package and decision trace for any complaint.
   * View modes:
   * - 'OFFICER': Full operational context.
   * - 'ADMIN': Full security metadata, IP addresses, and database audit logs.
   * - 'PUBLIC_MASKED': PII (names, phone, email) is sanitized for public tracking / demo audit.
   */
  static async getComplaintAuditPackage(
    complaintIdentifier: string,
    viewMode: 'OFFICER' | 'ADMIN' | 'PUBLIC_MASKED' = 'OFFICER'
  ): Promise<ComplaintAuditPackage | null> {
    const complaint = await prisma.complaint.findFirst({
      where: {
        OR: [{ id: complaintIdentifier }, { complaint_id: complaintIdentifier }],
      },
      include: {
        citizen: true,
        department: true,
        zone: true,
        assigned_officer: { include: { user: true } },
        events: { orderBy: { created_at: 'asc' } },
        status_history: {
          include: { changed_by: { select: { id: true, name: true, role: true } } },
          orderBy: { created_at: 'asc' },
        },
        inspection_reports: {
          include: { inspector: { select: { id: true, name: true, role: true } } },
          orderBy: { created_at: 'asc' },
        },
        work_orders: { orderBy: { created_at: 'asc' } },
        resolution_reports: {
          include: { resolved_by: { select: { id: true, name: true, role: true } } },
          orderBy: { created_at: 'asc' },
        },
        approvals: {
          include: { approver: { select: { id: true, name: true, role: true } } },
          orderBy: { created_at: 'asc' },
        },
        human_reviews: {
          include: { reviewer: { select: { id: true, name: true, role: true } } },
          orderBy: { created_at: 'asc' },
        },
        notifications: { orderBy: { created_at: 'asc' } },
        root_incident: { include: { complaints: { select: { id: true, complaint_id: true } } } },
      },
    });

    if (!complaint) return null;

    // Fetch active model, policy version & T3 AI_SYSTEM audit records
    const [modelVer, policyVer, aiAuditLogs] = await Promise.all([
      prisma.modelVersion.findFirst({ where: { status: 'ACTIVE' } }),
      prisma.policyVersion.findFirst({ where: { is_current: true } }),
      prisma.auditLog.findMany({
        where: { complaint_id: complaint.id, actor_type: 'AI_SYSTEM' },
        orderBy: { created_at: 'asc' },
      }),
    ]);

    const isProtectedCase = Boolean(complaint.sensitive_flag || complaint.identity_protection_flag);
    const redactIfPublic = (text?: string | null): string => {
      if (!text) return '';
      if (isProtectedCase && viewMode === 'PUBLIC_MASKED') return '[REDACTED - PROTECTED]';
      return viewMode === 'PUBLIC_MASKED' || isProtectedCase ? SecurityGuard.redactPiiText(text) : text;
    };

    const modelVersionStr = modelVer ? `${modelVer.model_name} (v${modelVer.version})` : 'JanSahayak-IndicTriage-v1.0.4';
    const policyVersionStr = policyVer ? `${policyVer.policy_name} (${policyVer.version_number})` : 'Maharashtra Citizen Charter 2026.1';

    // Parse AI Extracted JSON safely
    let aiExtracted: any = {};
    if (complaint.ai_extracted_json) {
      try {
        aiExtracted = JSON.parse(complaint.ai_extracted_json);
      } catch (e) {
        aiExtracted = { category: complaint.category, urgency: complaint.urgency };
      }
    }

    // Citizen Info Masking: ALWAYS masked for PUBLIC_MASKED and for any sensitive or identity-protected case
    let citizenProfile = {
      name: complaint.citizen.name,
      phone: complaint.citizen.phone || '',
      email: complaint.citizen.email,
    };

    if (isProtectedCase) {
      citizenProfile = {
        name: 'Protected identity',
        phone: '',
        email: '',
      };
    } else if (viewMode === 'PUBLIC_MASKED') {
      const masked = SecurityGuard.maskPii(citizenProfile);
      citizenProfile = {
        name: masked.maskedName,
        phone: masked.maskedPhone,
        email: masked.maskedEmail,
      };
    }

    // Build the Linear Decision Trace without hidden chain-of-thought
    const decisionTrace: DecisionTraceStep[] = [];

    // Step 1: Intake
    decisionTrace.push({
      case_id: complaint.complaint_id,
      step: 'CITIZEN_INTAKE',
      input_summary: complaint.original_text.slice(0, 100),
      result: `Recorded via portal in language '${complaint.language}'.`,
      confidence: complaint.confidence_score || 0.95,
      timestamp: complaint.created_at.toISOString(),
      model_version: modelVersionStr,
      policy_version: policyVersionStr,
    });

    // Step 2: Policy Check
    const isSensitive = complaint.sensitive_flag;
    const isHumanReviewReq = complaint.status === 'HUMAN_REVIEW_REQUIRED';
    decisionTrace.push({
      case_id: complaint.complaint_id,
      step: 'POLICY_CHECK',
      input_summary: `Category: ${complaint.category} | Urgency: ${complaint.urgency} | Sensitive: ${isSensitive}`,
      result: isSensitive
        ? 'Flagged for statutory oversight. Automated closure blocked.'
        : 'Routine civic complaint mapped to standard charter SLA.',
      confidence: complaint.confidence_score || 0.92,
      policy_rule: isSensitive ? 'RULE-SENSITIVE-ENFORCEMENT-01' : 'RULE-CIVIC-ROUTINE-SOP',
      human_review_required: isHumanReviewReq,
      timestamp: complaint.created_at.toISOString(),
      model_version: modelVersionStr,
      policy_version: policyVersionStr,
    });

    // Step 3: RAG Memory Precedent retrieval
    const ragEvent = complaint.events.find((e) => e.event_type.includes('RAG'));
    if (ragEvent) {
      let ragPayload: any = {};
      try {
        if (ragEvent.payload_json) ragPayload = JSON.parse(ragEvent.payload_json);
      } catch {}
      decisionTrace.push({
        case_id: complaint.complaint_id,
        step: 'RAG_MEMORY_RETRIEVAL',
        input_summary: `Query matching category '${complaint.category}' (${ragPayload.retrieval_mode || 'SPARSE_FALLBACK'})`,
        result: ragEvent.description,
        timestamp: ragEvent.created_at.toISOString(),
        model_version: ragPayload.embedding_model || modelVersionStr,
        policy_version: policyVersionStr,
        details: {
          retrieval_mode: ragPayload.retrieval_mode || 'SPARSE_FALLBACK',
          vector_store_backend: ragPayload.vector_store_backend || 'IN_MEMORY_SPARSE_FALLBACK',
          embedding_model: ragPayload.embedding_model || 'deterministic-sparse-v1',
          fallback_reason: ragPayload.fallback_reason || null,
          historical_case_ids: ragPayload.historical_case_ids || [],
        },
      });
    }

    // Step 4: Duplicate Grouping
    if (complaint.root_incident) {
      decisionTrace.push({
        case_id: complaint.complaint_id,
        step: 'DUPLICATE_INCIDENT_GROUPING',
        input_summary: `Location overlap in ${complaint.location}`,
        result: `Clustered into Root Incident #${complaint.root_incident.incident_code} with ${complaint.root_incident.complaints.length} reports. Token preserved.`,
        timestamp: complaint.created_at.toISOString(),
        model_version: modelVersionStr,
        policy_version: policyVersionStr,
      });
    }

    // Step 5: Department Routing
    decisionTrace.push({
      case_id: complaint.complaint_id,
      step: 'DEPARTMENT_ROUTING',
      input_summary: `Routed to ${complaint.department.name} (${complaint.department.code})`,
      result: `Target SLA deadline set to ${new Date(complaint.sla_deadline).toLocaleString('en-IN')}`,
      timestamp: complaint.created_at.toISOString(),
      policy_version: policyVersionStr,
    });

    // Step 6: Human Review (if any)
    for (const hr of complaint.human_reviews) {
      decisionTrace.push({
        case_id: complaint.complaint_id,
        step: 'HUMAN_REVIEW',
        input_summary: hr.review_reason,
        result: `Status: ${hr.status}. ${hr.findings || 'Pending review.'}`,
        actor_name: viewMode === 'PUBLIC_MASKED' ? 'Desk Officer' : hr.reviewer?.name,
        actor_role: 'GRIEVANCE_DESK_OPERATOR',
        timestamp: (hr.reviewed_at || hr.created_at).toISOString(),
        policy_version: policyVersionStr,
      });
    }

    // Step 7: Officer Assignment
    if (complaint.assigned_officer) {
      decisionTrace.push({
        case_id: complaint.complaint_id,
        step: 'OFFICER_ASSIGNMENT',
        input_summary: `Assigned for field action`,
        result: `Allocated to ${viewMode === 'PUBLIC_MASKED' ? 'Sanitary Inspector' : complaint.assigned_officer.user.name} (${complaint.assigned_officer.designation})`,
        timestamp: complaint.updated_at.toISOString(),
        policy_version: policyVersionStr,
      });
    }

    // Step 8: Inspection Reports
    for (const ir of complaint.inspection_reports) {
      decisionTrace.push({
        case_id: complaint.complaint_id,
        step: 'FIELD_INSPECTION',
        input_summary: ir.findings.slice(0, 100),
        result: `Action recommended: ${ir.recommended_action}. Estimated Cost: ₹${ir.estimated_cost || 0}`,
        actor_name: viewMode === 'PUBLIC_MASKED' ? 'Field Engineer' : ir.inspector.name,
        actor_role: 'FIELD_OFFICER',
        timestamp: ir.created_at.toISOString(),
        policy_version: policyVersionStr,
      });
    }

    // Step 9: Approvals
    for (const ap of complaint.approvals) {
      decisionTrace.push({
        case_id: complaint.complaint_id,
        step: 'EXECUTIVE_APPROVAL',
        input_summary: `Approval type: ${ap.approval_type} (Decision: ${ap.status})`,
        result: ap.comments || 'Executive sanction review completed.',
        actor_name: viewMode === 'PUBLIC_MASKED' ? 'Additional Municipal Commissioner' : ap.approver.name,
        actor_role: 'SENIOR_OFFICER',
        timestamp: (ap.approved_at || ap.created_at).toISOString(),
        policy_version: policyVersionStr,
      });
    }

    // Step 10: Work Order
    for (const wo of complaint.work_orders) {
      decisionTrace.push({
        case_id: complaint.complaint_id,
        step: 'WORK_ORDER_EXECUTION',
        input_summary: `Order #${wo.order_code} handed to ${wo.contractor_or_crew}`,
        result: `Status: ${wo.status}. ${wo.description}`,
        timestamp: wo.created_at.toISOString(),
      });
    }

    // Step 11: Resolution & Verification
    for (const rr of complaint.resolution_reports) {
      decisionTrace.push({
        case_id: complaint.complaint_id,
        step: 'RESOLUTION_VERIFICATION',
        input_summary: rr.actions_taken.slice(0, 100),
        result: `Ground work verified. Materials used: ${rr.materials_used || 'Standard consumables'}.`,
        actor_name: viewMode === 'PUBLIC_MASKED' ? 'Resolving Engineer' : rr.resolved_by.name,
        actor_role: 'FIELD_OFFICER',
        timestamp: rr.created_at.toISOString(),
      });
    }

    // Step 12: Closure Audit
    if (complaint.status === 'CLOSED') {
      const closeEvent = complaint.events.find((e) => e.event_type === 'COMPLAINT_CLOSED');
      decisionTrace.push({
        case_id: complaint.complaint_id,
        step: 'CLOSURE_AUDIT',
        input_summary: 'Citizen satisfaction & charter audit sign-off',
        result: closeEvent?.description || 'Grievance redressed and closed with audit verification.',
        timestamp: (closeEvent?.created_at || complaint.updated_at).toISOString(),
      });
    }

    // Parse T10 Explainability Metadata (from T3 AI_SYSTEM AuditLog, RAG event & T7 Auto-Resolve Verdict)
    const runtimeGov = await readRuntimeGovernanceStoreAsync();
    const parseJsonSafe = (raw?: string | null): any => {
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    };

    const intakeAudit = aiAuditLogs.find((a) => a.action === 'AI_INTAKE_REGISTERED');
    const policyAudit = aiAuditLogs.find((a) => a.action === 'AI_POLICY_EVALUATE');
    const ragAudit = aiAuditLogs.find((a) => a.action === 'AI_RAG_RETRIEVAL');
    const autoResolveAudit = aiAuditLogs.find((a) => a.action === 'AUTO_RESOLVE_EVALUATION');

    const intakeMeta = parseJsonSafe(intakeAudit?.new_values) || {};
    const policyMeta = parseJsonSafe(policyAudit?.new_values) || {};
    const ragAuditMeta = parseJsonSafe(ragAudit?.new_values) || {};
    const autoAuditMeta = parseJsonSafe(autoResolveAudit?.new_values) || {};

    let autoResolveVerdict: AutoResolveVerdict | null = null;
    if (complaint.auto_resolve_verdict_json) {
      autoResolveVerdict = parseJsonSafe(complaint.auto_resolve_verdict_json);
    } else if (autoAuditMeta?.conditions) {
      autoResolveVerdict = {
        ruleId: autoAuditMeta.ruleId || 'AUTO_RESOLVE_V1',
        approved: Boolean(autoAuditMeta.approved),
        actor: 'AI_SYSTEM',
        evaluatedAt: autoResolveAudit?.created_at?.toISOString() || complaint.created_at.toISOString(),
        targetStatus: autoAuditMeta.targetStatus || null,
        resolutionSource: autoAuditMeta.resolutionSource,
        resolutionText: autoAuditMeta.resolutionText,
        unverifiedLabel: 'AI-generated, not verified',
        conditions: autoAuditMeta.conditions,
      };
    }

    if (autoResolveVerdict && viewMode === 'PUBLIC_MASKED') {
      autoResolveVerdict = {
        ...autoResolveVerdict,
        resolutionText: autoResolveVerdict.resolutionText
          ? SecurityGuard.redactPiiText(autoResolveVerdict.resolutionText)
          : undefined,
        conditions: autoResolveVerdict.conditions.map((c) => ({
          ...c,
          detail: SecurityGuard.redactPiiText(c.detail),
        })),
      };
    }

    let ragEventPayload: any = {};
    if (ragEvent?.payload_json) {
      ragEventPayload = parseJsonSafe(ragEvent.payload_json) || {};
    }
    const rawRetrievedList: any[] =
      ragAuditMeta?.historical_cases ||
      ragEventPayload?.historical_cases ||
      (Array.isArray(ragEventPayload?.historical_case_ids)
        ? ragEventPayload.historical_case_ids.map((cid: string) => ({
            case_id: cid,
            similarity_score: null,
            match_rationale: 'Precedent linked in trace',
          }))
        : []);

    const ragModeLabel =
      ragAuditMeta?.retrieval_mode ||
      ragEventPayload?.retrieval_mode ||
      aiExtracted?.rag_retrieval_mode ||
      'SPARSE_FALLBACK';

    const retrievedCases: ExplainabilityRetrievedCase[] = rawRetrievedList.map((item: any) => ({
      case_id: String(item.case_id || item),
      similarity_score: typeof item.similarity_score === 'number' ? item.similarity_score : null,
      retrieval_mode: ragModeLabel,
      match_rationale: item.match_rationale ? redactIfPublic(item.match_rationale) : undefined,
    }));

    const confidenceThreshold =
      typeof policyMeta?.confidence_threshold === 'number'
        ? policyMeta.confidence_threshold
        : runtimeGov.confidenceThreshold;
    const confidenceThresholdSource =
      policyMeta?.confidence_threshold_source || runtimeGov.confidenceThresholdSource;

    const policyRuleId =
      policyMeta?.primary_rule_id ||
      (isSensitive
        ? 'POLICY_SENSITIVE_HOLD'
        : complaint.identity_protection_flag
        ? 'POLICY_IDENTITY_PROTECTION'
        : autoResolveVerdict?.approved
        ? 'POLICY_AUTO_RESOLVE_ELIGIBLE'
        : 'RULE-CIVIC-ROUTINE-SOP');

    const rawPolicyReasons: string[] = [];
    if (Array.isArray(policyMeta?.policy_reasons)) {
      rawPolicyReasons.push(...policyMeta.policy_reasons);
    } else if (Array.isArray(policyMeta?.reasons) && policyMeta.reasons.length > 0) {
      rawPolicyReasons.push(...policyMeta.reasons);
    } else {
      rawPolicyReasons.push(
        isSensitive
          ? 'Sensitive case oversight active: Senior Officer review required and automated closure disabled.'
          : complaint.identity_protection_flag
          ? 'Identity protection active: reporter identity masked across public traces.'
          : 'Evaluated against GrievanceCategoryMaster runtime policy rules and SLA charter.'
      );
    }
    if (typeof complaint.confidence_score === 'number' && complaint.confidence_score < confidenceThreshold) {
      rawPolicyReasons.push(
        `AI extraction confidence (${Math.round(complaint.confidence_score * 100)}%) is below threshold (${Math.round(confidenceThreshold * 100)}%).`
      );
    }

    const providerMode =
      intakeMeta?.provider_mode ||
      aiExtracted?.provider_mode ||
      (aiExtracted?.is_mock ? 'MOCK_EXPLICIT' : 'SEEDED_RECORD');

    const modelUsed =
      intakeAudit?.model_name ||
      aiExtracted?.model_used ||
      modelVersionStr;

    const explainability: DecisionExplainability = {
      confidence: complaint.confidence_score ?? (typeof aiExtracted?.confidence === 'number' ? aiExtracted.confidence : null),
      confidence_threshold: confidenceThreshold,
      confidence_threshold_source: confidenceThresholdSource,
      policy_rule_id: policyRuleId,
      policy_reasons: Array.from(new Set(rawPolicyReasons)).map((r) => redactIfPublic(r)),
      flags: {
        sensitive: Boolean(complaint.sensitive_flag),
        identity_hiding: Boolean(complaint.identity_protection_flag),
        public_safety: Boolean(aiExtracted?.public_safety_flag),
        legal_or_enforcement: Boolean(aiExtracted?.legal_or_enforcement_flag),
        human_review_required: isHumanReviewReq || complaint.human_reviews.length > 0,
        auto_resolve_approved: Boolean(autoResolveVerdict?.approved),
      },
      provider_mode: providerMode,
      model_used: modelUsed,
      retrieved_cases: retrievedCases,
      auto_resolve_verdict: autoResolveVerdict,
      ai_audit_records: aiAuditLogs.map((a) => ({
        id: a.id,
        action: a.action,
        agent_name: a.agent_name || 'AI_AGENT',
        model_name: a.model_name || modelUsed,
        confidence: typeof a.confidence === 'number' ? a.confidence : null,
        reasoning: redactIfPublic(a.reasoning),
        created_at: a.created_at.toISOString(),
      })),
      unverified_label: 'AI-generated, not verified',
    };

    const sanitizedTrace =
      viewMode === 'PUBLIC_MASKED' || isProtectedCase
        ? decisionTrace.map((step) => ({
            ...step,
            input_summary:
              isProtectedCase && viewMode === 'PUBLIC_MASKED'
                ? '[REDACTED - PROTECTED]'
                : SecurityGuard.redactPiiText(step.input_summary),
            result:
              isProtectedCase && viewMode === 'PUBLIC_MASKED'
                ? '[REDACTED - PROTECTED]'
                : SecurityGuard.redactPiiText(step.result),
          }))
        : decisionTrace;

    const safeExtractedFields = (() => {
      if (isProtectedCase && viewMode === 'PUBLIC_MASKED') {
        return { redacted: true, category: 'Restricted' };
      }
      if (!isProtectedCase || !aiExtracted || typeof aiExtracted !== 'object') {
        return aiExtracted;
      }
      const cleaned: Record<string, any> = {};
      for (const [k, v] of Object.entries(aiExtracted)) {
        if (/citizen|phone|email|mobile|contact|full_name/i.test(k)) {
          cleaned[k] = '[REDACTED]';
        } else if (complaint.identity_protection_flag && /location|address|landmark|lat|lng|coord/i.test(k)) {
          cleaned[k] = '[REDACTED — Protected location]';
        } else if (typeof v === 'string') {
          cleaned[k] = SecurityGuard.redactPiiText(v);
        } else {
          cleaned[k] = v;
        }
      }
      return cleaned;
    })();

    return {
      case_id: complaint.complaint_id,
      original_complaint: redactIfPublic(complaint.original_text),
      extracted_fields: safeExtractedFields,
      language: complaint.language,
      confidence_score: complaint.confidence_score,
      department_selected: {
        id: complaint.department.id,
        name: complaint.department.name,
        code: complaint.department.code,
      },
      zone_selected: complaint.zone ? { id: complaint.zone.id, name: complaint.zone.name } : null,
      citizen_profile: citizenProfile,
      similar_historical_cases: retrievedCases,
      duplicate_group_result: {
        is_grouped: Boolean(complaint.root_incident),
        root_incident_code: complaint.root_incident?.incident_code || null,
        linked_complaints_count: complaint.root_incident?.complaints.length || 0,
      },
      applied_policy_rules: Array.from(new Set([policyRuleId, ...explainability.policy_reasons])),
      tool_actions: complaint.events.map((e) => ({
        id: e.id,
        type: e.event_type,
        description: redactIfPublic(e.description),
        timestamp: e.created_at,
      })),
      status_changes: complaint.status_history.map((sh) => ({
        from: sh.from_status,
        to: sh.to_status,
        changed_by:
          viewMode === 'PUBLIC_MASKED'
            ? 'Municipal Staff'
            : isProtectedCase && sh.changed_by_id === complaint.citizen_id
            ? 'Protected identity'
            : sh.changed_by?.name,
        remarks: redactIfPublic(sh.remarks),
        timestamp: sh.created_at,
      })),
      human_approvals: complaint.approvals.map((a) => ({
        type: a.approval_type,
        status: a.status,
        approver: viewMode === 'PUBLIC_MASKED' ? 'Senior Executive' : a.approver.name,
        comments: redactIfPublic(a.comments),
        timestamp: a.approved_at || a.created_at,
      })),
      human_overrides: complaint.human_reviews.map((hr) => ({
        reason: redactIfPublic(hr.review_reason),
        status: hr.status,
        findings: redactIfPublic(hr.findings),
        recommendation: redactIfPublic(hr.recommendation),
        reviewer: viewMode === 'PUBLIC_MASKED' ? 'Desk Officer' : hr.reviewer?.name,
        timestamp: hr.reviewed_at || hr.created_at,
      })),
      notifications: complaint.notifications.map((n) => ({
        id: n.id,
        channel: n.channel,
        title: redactIfPublic(n.title),
        message: redactIfPublic(n.message),
        delivery_status: n.delivery_status,
        timestamp: n.created_at,
      })),
      errors: [],
      model_version: modelVersionStr,
      policy_version: policyVersionStr,
      current_status: complaint.status,
      sla_deadline: complaint.sla_deadline,
      decision_trace: sanitizedTrace,
      explainability,
      view_mode: viewMode,
    };
  }
}
