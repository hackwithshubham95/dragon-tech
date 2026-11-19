// JanSahayak AI - Policy & Safety Agent
// Evaluates municipal policy rules, determines department/zone routing, SLA deadlines,
// enforces safety boundaries, and routes ambiguous/sensitive cases to mandatory human review.

import { AiIntakeResult } from './ai-intake';

export interface PolicyEvaluationResult {
  department_id: string;
  department_code: string;
  department_name: string;
  zone_id: string | null;
  zone_name: string | null;
  default_sla_hours: number;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  urgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
  sensitive_case: boolean;
  identity_protection_required: boolean;
  requires_senior_approval: boolean;
  auto_routing_allowed: boolean;
  mandatory_human_review: boolean;
  mandatory_human_review_reasons: string[];
  suggested_initial_status: 'REGISTERED' | 'HUMAN_REVIEW_REQUIRED' | 'TRIAGED';
  applicable_rules: string[];
  safety_warnings: string[];
}

export interface DepartmentSummary {
  id: string;
  code: string;
  name: string;
  zones?: Array<{ id: string; name: string; zone_code: string }>;
  categories?: Array<{
    id: string;
    name: string;
    default_priority: string;
    default_sla_hours: number;
  }>;
}

export class PolicyService {
  /**
   * Evaluates municipal policy against extracted intake information.
   * Strictly enforces the 8 mandatory civic safety rules.
   */
  static evaluatePolicy(
    intake: AiIntakeResult,
    departments: DepartmentSummary[]
  ): PolicyEvaluationResult {
    const applicableRules: string[] = [];
    const safetyWarnings: string[] = [];
    const humanReviewReasons: string[] = [];

    // Rule 3 & 4 Disclaimers: AI cannot determine liability or disciplinary action
    applicableRules.push('RULE-LEGAL-01: AI does not determine legal liability or penalty assessment.');
    applicableRules.push('RULE-DISCIPLINE-01: AI cannot impose fines or disciplinary actions on citizens or contractors.');

    // 1. Department Resolution
    let matchedDept = departments.find(
      (d) => d.code === intake.suggested_department_code
    );
    if (!matchedDept && departments.length > 0) {
      matchedDept = departments[0];
    }

    const deptId = matchedDept ? matchedDept.id : 'dept-unknown';
    const deptCode = matchedDept ? matchedDept.code : intake.suggested_department_code;
    const deptName = matchedDept ? matchedDept.name : 'Municipal General Administration';

    // 2. Category & SLA Lookup
    let defaultSlaHours = 48;
    let priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' = 'MEDIUM';

    if (matchedDept?.categories) {
      const matchedCat = matchedDept.categories.find(
        (c) => c.name.toLowerCase() === intake.category.toLowerCase()
      );
      if (matchedCat) {
        defaultSlaHours = matchedCat.default_sla_hours || 48;
        priority = (matchedCat.default_priority as any) || 'MEDIUM';
      }
    }

    // 3. Zone Resolution (Check location string for ward matching)
    let matchedZoneId: string | null = null;
    let matchedZoneName: string | null = null;

    if (matchedDept?.zones && matchedDept.zones.length > 0) {
      const locText = intake.location_text.toLowerCase();
      const foundZone = matchedDept.zones.find(
        (z) =>
          locText.includes(z.name.toLowerCase()) ||
          locText.includes(z.zone_code.toLowerCase()) ||
          locText.includes(`ward ${z.zone_code.replace(/\D/g, '')}`) ||
          locText.includes(`प्रभाग ${z.zone_code.replace(/\D/g, '')}`)
      );
      if (foundZone) {
        matchedZoneId = foundZone.id;
        matchedZoneName = foundZone.name;
      } else {
        // Default to first zone
        matchedZoneId = matchedDept.zones[0].id;
        matchedZoneName = matchedDept.zones[0].name;
      }
    }

    // 4. Sensitivity & Identity Protection Check
    let isSensitive = intake.sensitive || false;
    let identityProtection = false;

    if (
      intake.description.toLowerCase().includes('bribe') ||
      intake.description.toLowerCase().includes('लाच') ||
      intake.description.toLowerCase().includes('भ्रष्टाचार') ||
      intake.description.toLowerCase().includes('threat') ||
      intake.description.toLowerCase().includes('धमकी')
    ) {
      isSensitive = true;
      identityProtection = true;
      applicableRules.push('RULE-SENSITIVE-WHISTLEBLOWER: Whistleblower protection applied - complainant identity redacted.');
    }

    // 5. Mandatory Safety & Human Review Checks
    let mandatoryHumanReview = false;

    // Rule 5: Low-confidence cases must go to human review
    if (intake.confidence < 0.75) {
      mandatoryHumanReview = true;
      humanReviewReasons.push(
        `Low AI Confidence (${Math.round(intake.confidence * 100)}% < 75% threshold) - operator verification required.`
      );
      applicableRules.push('RULE-AI-CONF-01: Low confidence triage diverted to Desk Operator.');
    }

    // Rule 6: Safety-related complaints must receive human oversight
    if (intake.public_safety_flag || intake.urgency === 'EMERGENCY') {
      mandatoryHumanReview = true;
      safetyWarnings.push('CRITICAL: Public Safety Hazard detected. Immediate human intervention required.');
      humanReviewReasons.push('Public Safety Risk: High voltage / open hazard requires priority officer oversight.');
      applicableRules.push('RULE-SAFETY-01: Emergency / public hazard cases flagged for senior supervisor inspection.');
      priority = 'CRITICAL';
    }

    // Rule 7: Illegal dumping complaints may be routed, but penalties require authorized human action
    if (intake.category.toLowerCase().includes('illegal') || intake.category.toLowerCase().includes('dumping')) {
      isSensitive = true;
      safetyWarnings.push('Enforcement Note: Penalties or notices under Maharashtra Municipalities Act require Junior Engineer / HOD sanction.');
      applicableRules.push('RULE-ENFORCE-PENALTY: Automated penalty prohibition - requires site inspection and formal notice by Sanitary Inspector.');
    }

    // Rule 8: Town-planning, enforcement, corruption, discrimination, and legal cases must require human review
    if (intake.legal_or_enforcement_flag) {
      mandatoryHumanReview = true;
      humanReviewReasons.push(
        'Town Planning / Enforcement / Legal matter: Administrative policy prohibits autonomous dispatch.'
      );
      applicableRules.push('RULE-LEGAL-REVIEW: Legal / Town planning disputes must undergo formal desk inquiry.');
    }

    // Rule 1: Sensitive cases must never be automatically closed
    if (isSensitive) {
      applicableRules.push('RULE-CLOSURE-GUARD: Sensitive grievances are blocked from automated closure and require Senior Officer audit.');
    }

    // Determine initial status & routing allowance
    const autoRoutingAllowed = !mandatoryHumanReview && intake.confidence >= 0.85;
    const requiresSeniorApproval = isSensitive || intake.urgency === 'EMERGENCY' || intake.public_safety_flag;
    const suggestedStatus = mandatoryHumanReview ? 'HUMAN_REVIEW_REQUIRED' : 'REGISTERED';

    return {
      department_id: deptId,
      department_code: deptCode,
      department_name: deptName,
      zone_id: matchedZoneId,
      zone_name: matchedZoneName,
      default_sla_hours: defaultSlaHours,
      priority,
      urgency: intake.urgency,
      sensitive_case: isSensitive,
      identity_protection_required: identityProtection,
      requires_senior_approval: Boolean(requiresSeniorApproval),
      auto_routing_allowed: autoRoutingAllowed,
      mandatory_human_review: mandatoryHumanReview,
      mandatory_human_review_reasons: humanReviewReasons,
      suggested_initial_status: suggestedStatus,
      applicable_rules: applicableRules,
      safety_warnings: safetyWarnings,
    };
  }
}
