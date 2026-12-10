// JanSahayak AI - Safe Auto-Resolve Engine (T7)
// Strictly gates automated resolution (REGISTERED -> CITIZEN_NOTIFIED awaiting citizen confirmation).
// Never sets CLOSED. Records condition-by-condition AUTO_RESOLVE_V1 verdict in AuditLog for every registered complaint.

import { prisma } from '@/lib/prisma';
import { validateStateTransition } from '@/lib/state-machine';
import { AiIntakeResult } from './ai-intake';
import { PolicyEvaluationResult } from './policy-service';
import { RetrievedHistoricalCase } from './rag-service';
import { DETERMINISTIC_RULES_MODEL, recordAiSystemAudit } from './ai-audit';
import { EmailService } from './email-service';

export const AUTO_RESOLVE_RULE_ID = 'AUTO_RESOLVE_V1';

export interface AutoResolveConditionResult {
  key:
    | 'master_allows_auto_resolution'
    | 'not_sensitive'
    | 'not_identity_hiding'
    | 'no_ai_failure'
    | 'confidence_above_threshold'
    | 'no_cost_field_contractor_approval'
    | 'no_safety_or_legal_flag';
  label: string;
  passed: boolean;
  detail: string;
}

export interface AutoResolveVerdict {
  ruleId: typeof AUTO_RESOLVE_RULE_ID;
  approved: boolean;
  actor: 'AI_SYSTEM';
  evaluatedAt: string;
  targetStatus: 'CITIZEN_NOTIFIED' | null;
  resolutionSource?: 'HISTORICAL_PRECEDENT' | 'CATEGORY_MASTER';
  resolutionText?: string;
  unverifiedLabel: string;
  conditions: AutoResolveConditionResult[];
}

const PHYSICAL_FIELD_CATEGORIES = new Set([
  'C001', 'C002', 'C003', 'C004', 'C005', 'C006', 'C007', 'C008',
  'C009', 'C010', 'C011', 'C012', 'C016', 'C020', 'C021', 'C023', 'C027',
]);

const FIELD_WORK_OR_COST_REGEX =
  /₹|\brs\.?\b|\binr\b|rupees|cost|estimate|budget|contractor|tender|\bjcb\b|excavator|pothole|pipeline|leakage|burst|garbage|bin|overflow|dumping|drain|gutter|manhole|sewage|exposed wire|pole|asphalt|repair|excavate|खर्च|कंत्राटदार|खड्डा|गळती|कचरा|गटार|ठेकेदार|गड्ढा|रिसाव/i;

export function localizedUnverifiedPrefix(lang?: string): string {
  if (lang === 'mr') return '[AI-निर्मित, अद्याप पडताळलेले नाही]';
  if (lang === 'hi') return '[AI-जनित, सत्यापित नहीं]';
  return '[AI-generated, not verified]';
}

export function evaluateSafeAutoResolve(params: {
  intake: AiIntakeResult;
  policy: PolicyEvaluationResult;
  complaintText: string;
  estimatedCost?: number | null;
  requiresFieldWork?: boolean;
  requiresContractor?: boolean;
  requiresApproval?: boolean;
  precedents?: RetrievedHistoricalCase[];
  masterPolicyNote?: string | null;
  language?: string;
}): AutoResolveVerdict {
  const {
    intake,
    policy,
    complaintText,
    estimatedCost = 0,
    requiresFieldWork,
    requiresContractor = false,
    requiresApproval = false,
    precedents = [],
    masterPolicyNote,
    language = intake.language || 'en',
  } = params;

  const textLower = `${complaintText} ${intake.category || ''} ${intake.subcategory || ''}`.toLowerCase();
  const hasExplicitCost = typeof estimatedCost === 'number' && estimatedCost > 0;
  const impliedFieldOrCost =
    requiresFieldWork === false
      ? false
      : Boolean(
          requiresFieldWork === true ||
            (policy.category_id && PHYSICAL_FIELD_CATEGORIES.has(policy.category_id)) ||
            FIELD_WORK_OR_COST_REGEX.test(textLower)
        );
  const needsApproval = Boolean(requiresApproval || policy.requires_senior_approval || hasExplicitCost && (estimatedCost as number) > 25000);

  const conditions: AutoResolveConditionResult[] = [
    {
      key: 'master_allows_auto_resolution',
      label: 'Category master permits auto-resolution',
      passed: policy.auto_resolution_allowed === true,
      detail: policy.auto_resolution_allowed
        ? `Category '${policy.category_id || policy.matched_category || intake.category}' allows auto-resolution.`
        : `Category master prohibits auto-resolution (${policy.primary_rule_id}).`,
    },
    {
      key: 'not_sensitive',
      label: 'Not marked sensitive',
      passed: !policy.sensitive_case,
      detail: policy.sensitive_case
        ? 'Case flagged sensitive — autonomous resolution strictly blocked.'
        : 'Sensitive flag is false.',
    },
    {
      key: 'not_identity_hiding',
      label: 'Not identity-hiding / whistleblower',
      passed: !policy.identity_protection_required,
      detail: policy.identity_protection_required
        ? 'Identity protection active — autonomous resolution blocked.'
        : 'Identity-hiding flag is false.',
    },
    {
      key: 'no_ai_failure',
      label: 'No AI extraction failure or invalid model',
      passed: !intake.ai_failed && !intake.model_invalid,
      detail:
        intake.ai_failed || intake.model_invalid
          ? `AI failure/fallback flagged: ${intake.fallback_reason || 'ai_failed=true'}.`
          : `Provider ${intake.provider_mode} succeeded without error.`,
    },
    {
      key: 'confidence_above_threshold',
      label: `Confidence >= active threshold (${policy.confidence_threshold_used})`,
      passed: intake.confidence >= policy.confidence_threshold_used,
      detail: `Confidence=${intake.confidence} vs threshold=${policy.confidence_threshold_used} (${policy.confidence_threshold_source}).`,
    },
    {
      key: 'no_cost_field_contractor_approval',
      label: 'No estimated cost, field work, contractor, or approval need',
      passed: !hasExplicitCost && !impliedFieldOrCost && !requiresContractor && !needsApproval,
      detail:
        hasExplicitCost || impliedFieldOrCost || requiresContractor || needsApproval
          ? `Requires manual action (cost=${estimatedCost || 0}, fieldWork=${impliedFieldOrCost}, contractor=${requiresContractor}, approval=${needsApproval}).`
          : 'Zero cost, no physical field crew dispatch, no contractor, and no approval gate required.',
    },
    {
      key: 'no_safety_or_legal_flag',
      label: 'No public safety, emergency, or legal/enforcement flag',
      passed: !intake.public_safety_flag && !intake.legal_or_enforcement_flag && intake.urgency !== 'EMERGENCY',
      detail:
        intake.public_safety_flag || intake.legal_or_enforcement_flag || intake.urgency === 'EMERGENCY'
          ? `Safety/legal restriction active (safety=${Boolean(intake.public_safety_flag)}, legal=${Boolean(intake.legal_or_enforcement_flag)}, urgency=${intake.urgency}).`
          : 'No safety hazard, emergency urgency, or legal enforcement flag.',
    },
  ];

  const approved = conditions.every((c) => c.passed);
  const unverifiedLabel = localizedUnverifiedPrefix(language);

  let resolutionSource: AutoResolveVerdict['resolutionSource'];
  let resolutionText: string | undefined;

  if (approved) {
    const topPrecedent = precedents.find((p) => p.previous_resolution && p.previous_resolution.trim().length > 5);
    if (topPrecedent) {
      resolutionSource = 'HISTORICAL_PRECEDENT';
      resolutionText = `${unverifiedLabel} Standard administrative resolution guidance (grounded in historical precedent ${topPrecedent.case_id}): ${topPrecedent.previous_resolution}`;
    } else {
      resolutionSource = 'CATEGORY_MASTER';
      const note =
        (masterPolicyNote && masterPolicyNote.trim()) ||
        `Automated advisory guidance recorded under ${policy.department_name} (${policy.department_code}) charter SOP.`;
      resolutionText = `${unverifiedLabel} ${note}`;
    }
  }

  return {
    ruleId: AUTO_RESOLVE_RULE_ID,
    approved,
    actor: 'AI_SYSTEM',
    evaluatedAt: new Date().toISOString(),
    targetStatus: approved ? 'CITIZEN_NOTIFIED' : null,
    resolutionSource,
    resolutionText,
    unverifiedLabel: 'AI-generated, not verified',
    conditions,
  };
}

export async function recordAndApplySafeAutoResolve(params: {
  complaintId: string;
  complaintToken: string;
  currentStatus: string;
  citizenId: string;
  intake: AiIntakeResult;
  policy: PolicyEvaluationResult;
  complaintText: string;
  estimatedCost?: number | null;
  requiresFieldWork?: boolean;
  requiresContractor?: boolean;
  requiresApproval?: boolean;
  precedents?: RetrievedHistoricalCase[];
  masterPolicyNote?: string | null;
  resolverUserId: string;
}): Promise<AutoResolveVerdict> {
  const verdict = evaluateSafeAutoResolve({
    intake: params.intake,
    policy: params.policy,
    complaintText: params.complaintText,
    estimatedCost: params.estimatedCost,
    requiresFieldWork: params.requiresFieldWork,
    requiresContractor: params.requiresContractor,
    requiresApproval: params.requiresApproval,
    precedents: params.precedents,
    masterPolicyNote: params.masterPolicyNote,
    language: params.intake.language,
  });

  const summaryConditions = verdict.conditions
    .map((c) => `${c.key}=${c.passed ? 'PASS' : 'FAIL'}`)
    .join(', ');

  // Always record condition-by-condition verdict in T3 AI_SYSTEM AuditLog for EVERY registered case
  await recordAiSystemAudit({
    action: 'AUTO_RESOLVE_VERDICT',
    agent: 'AUTO_RESOLVE_AGENT',
    model: DETERMINISTIC_RULES_MODEL,
    deterministic: true,
    confidence: params.intake.confidence,
    complaintId: params.complaintId,
    complaintToken: params.complaintToken,
    reasoning: `[${verdict.ruleId}] Verdict=${verdict.approved ? 'APPROVED' : 'REJECTED'}. Checks: ${summaryConditions}.`,
    metadata: {
      rule_id: verdict.ruleId,
      verdict: verdict.approved ? 'APPROVED' : 'REJECTED',
      conditions: verdict.conditions,
      target_status: verdict.targetStatus,
      resolution_source: verdict.resolutionSource || null,
    },
  });

  if (!verdict.approved) {
    await prisma.complaint.update({
      where: { id: params.complaintId },
      data: { auto_resolve_verdict_json: JSON.stringify(verdict) },
    });
    return verdict;
  }

  // Double-check state-machine gate strictly for actor AI_SYSTEM with proof
  const transition = validateStateTransition(params.currentStatus, 'CITIZEN_NOTIFIED', {
    actorRole: 'AI_SYSTEM',
    autoResolveProof: verdict,
  });

  if (!transition.isValid) {
    verdict.approved = false;
    verdict.targetStatus = null;
    await prisma.complaint.update({
      where: { id: params.complaintId },
      data: { auto_resolve_verdict_json: JSON.stringify(verdict) },
    });
    return verdict;
  }

  await prisma.$transaction(async (tx) => {
    await tx.complaint.update({
      where: { id: params.complaintId },
      data: {
        status: 'CITIZEN_NOTIFIED',
        auto_resolve_verdict_json: JSON.stringify(verdict),
      },
    });

    await tx.resolutionReport.create({
      data: {
        complaint_id: params.complaintId,
        resolved_by_id: params.resolverUserId,
        actions_taken: verdict.resolutionText || '[AI-generated, not verified] Routine resolution recorded.',
        materials_used: 'None (zero-cost non-field administrative resolution)',
        citizen_signoff: false,
        is_verified: false,
        verification_notes: `${AUTO_RESOLVE_RULE_ID} | AI-generated, not verified | Awaiting citizen confirmation.`,
      },
    });

    await tx.complaintStatusHistory.create({
      data: {
        complaint_id: params.complaintId,
        from_status: params.currentStatus,
        to_status: 'CITIZEN_NOTIFIED',
        changed_by_id: null,
        remarks: `[AI_SYSTEM ${AUTO_RESOLVE_RULE_ID}] Moved to CITIZEN_NOTIFIED with unverified resolution pending citizen confirmation.`,
      },
    });

    await tx.complaintEvent.create({
      data: {
        complaint_id: params.complaintId,
        event_type: 'AI_AUTO_RESOLVED_UNVERIFIED',
        actor_id: null,
        actor_role: 'AI_SYSTEM',
        payload_json: JSON.stringify({
          rule_id: AUTO_RESOLVE_RULE_ID,
          resolution_source: verdict.resolutionSource,
          unverified: true,
        }),
        description: `[AI_SYSTEM] Auto-resolved (${AUTO_RESOLVE_RULE_ID}, unverified) awaiting citizen confirmation/dispute.`,
      },
    });

    await tx.notification.create({
      data: {
        user_id: params.citizenId,
        complaint_id: params.complaintId,
        channel: 'IN_APP',
        title: `[SIMULATED] #${params.complaintToken} Resolved (AI-generated, not verified)`,
        message: `Please confirm or dispute this proposed resolution for #${params.complaintToken}.`,
        is_read: false,
        delivery_status: 'DELIVERED',
      },
    });
  });

  await EmailService.sendResolutionNotification({
    complaintId: params.complaintId,
    resolutionSummary: verdict.resolutionText || '[AI-generated, not verified] Routine resolution recorded.',
    resolvedAt: new Date(),
    isVerified: false,
    reportId: 'auto-resolve-v1',
  }).catch(() => {});

  return verdict;
}
