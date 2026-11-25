// JanSahayak AI - Policy & Safety Agent
// Evaluates municipal policy rules using the Grievance Category Master as the runtime source of truth for:
// - responsible department
// - SLA days
// - sensitivity
// - identity-hiding
// - default priority
// - auto-resolution permission
// (Do not hard-code sensitive categories separately).

import { AiIntakeResult } from './ai-intake';
import { prisma } from '@/lib/prisma';

export interface PolicyEvaluationResult {
  department_id: string;
  department_code: string;
  department_name: string;
  category_id?: string;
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
  data_origin?: string;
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

export interface CategoryMasterRow {
  category_id: string;
  category: string;
  subcategory: string;
  responsible_department_id: string;
  responsible_department: string;
  default_assignee?: string | null;
  sla_days: number;
  sensitive: boolean;
  identity_hiding: boolean;
  default_priority: string;
  auto_resolution_allowed: boolean;
  policy_note?: string | null;
}

/**
 * Trilingual Semantic Category Mapping (English, Marathi, Hindi)
 * Maps common civic expressions directly to statutory category IDs (C001 - C030).
 */
const STATUTORY_CATEGORY_KEYWORDS: Record<string, string[]> = {
  C001: ['pothole', 'potholes', 'खड्डे', 'खड्डा', 'रस्ता खराब', 'रस्त्याची दुरवस्था', 'damaged road', 'road damage', 'asphalt'],
  C002: ['footpath', 'sidewalk', 'फूटपाथ', 'पादचारी मार्ग', 'pavement', 'पादचारी'],
  C003: ['pipeline leak', 'pipe leak', 'pipe burst', 'पाणी गळती', 'पाइपलाइन', 'पाईप फुटला', 'पाण्याची पाईप', 'water leakage'],
  C004: ['irregular water', 'no water', 'पाणीपुरवठा', 'पाणी येत नाही', 'पाण्याची टंचाई', 'कम दाबाने पाणी', 'लो प्रेशर', 'water supply'],
  C005: ['dirty water', 'contaminated', 'water quality', 'दूषित पाणी', 'पिवळे पाणी', 'दुर्गंधीयुक्त पाणी', 'गढूळ पाणी'],
  C006: ['missed waste', 'garbage not collected', 'घंटागाडी', 'कचरा उचलला नाही', 'गाडी आली नाही', 'door to door waste', 'door-to-door'],
  C007: ['open dumping', 'litter', 'कचऱ्याचे ढीग', 'उघड्यावर कचरा', 'डम्पिंग', 'डंपिंग', 'कचरा साचला', 'overflowing garbage bin', 'garbage dump', 'कचराकुंडी'],
  C008: ['drainage', 'gutter', 'गटार', 'सांडपाणी', 'नाला', 'blocked drain', 'wastewater overflow', 'open drain overflow', 'manhole', 'गटार तुंबली'],
  C009: ['streetlight', 'पथदिवा', 'पथदिवे', 'स्ट्रीटलाईट', 'दिवा लागत नाही', 'light not working', 'dark street', 'खांबावरील दिवा'],
  C010: ['exposed wire', 'electrical hazard', 'विजेची तार', 'विजेचा खांब', 'शॉक', 'ठिणग्या', 'electric spark', 'hanging wire', 'तारा लटकत', 'करंट'],
  C011: ['phc', 'dispensary', 'दवाखाना', 'आरोग्य केंद्र', 'health centre', 'hospital facility', 'प्राथमिक आरोग्य'],
  C012: ['public toilet', 'urinal', 'सार्वजनिक शौचालय', 'शौचालय घाण', 'sanitation condition', 'दुर्गंधी शौचालय'],
  C013: ['certificate delay', 'दाखला', 'जन्म दाखला', 'मृत्यू दाखला', 'विलंब', 'delayed certificate', 'उत्पन्न दाखला'],
  C014: ['land record', 'सातबारा', '7/12', 'फेरफार', 'जमीन नोंद', 'तलाठी'],
  C015: ['gram panchayat', 'ग्रामपंचायत', 'गाव विकास'],
  C016: ['public park', 'garden', 'सार्वजनिक बाग', 'उद्यान', 'बगीचा'],
  C017: ['women safety', 'harassment', 'महिला सुरक्षा', 'छेडछाड', 'पाठलाग', 'eve teasing', 'molestation', 'महिला छेड'],
  C018: ['child safety', 'child labour', 'बाल सुरक्षा', 'बाल कामगार', 'child abuse', 'अनाथ बालक'],
  C019: ['welfare scheme', 'pension', 'योजना अर्ज', 'पेन्शन', 'अनुदान', 'संजय गांधी निराधार'],
  C020: ['school', 'शाळा', 'शाळेची इमारत', 'वर्गखोली', 'school infrastructure', 'मुख्याध्यापक'],
  C021: ['bus stop', 'बस स्थानक', 'बस थांबा', 'एसटी बस', 'transport facility', 'बस शेड'],
  C022: ['agriculture', 'कृषी', 'बियाणे', 'खते', 'farming', 'कृषी अधिकारी'],
  C023: ['canal', 'irrigation', 'पाटबंधारे', 'कालवा', 'शेतीचे पाणी', 'कॅनॉल'],
  C024: ['veterinary', 'पशुवैद्यकीय', 'जनावरे', 'पशु दवाखाना', 'गाई म्हशी'],
  C025: ['ration', 'रेशन दुकान', 'धान्य', 'रास्त भाव', 'रेशनिंग', 'food supplies'],
  C026: ['threat', 'violence', 'धमकी', 'मारहाण', 'जीव धोक्यात', 'safety concern', 'danger', 'गुंडगिरी'],
  C027: ['flooding', 'storm', 'पावसाचे पाणी', 'पूर', 'झाड पडले', 'waterlogging', 'घरात पाणी'],
  C028: ['wrong department', 'चुकीच्या विभागात', 'पुनर्निर्देशन', 'department routing'],
  C029: ['repeated', 'unresolved', 'वारंवार तक्रार', 'अजूनही निकाली नाही', 'पेंडिंग', 'पुन्हा तक्रार'],
  C030: ['confidential medical', 'bribe', 'corruption', 'लाच', 'भ्रष्टाचार', 'हप्ता', 'पैसे मागितले', 'लाचखोरी'],
};

export class PolicyService {
  /**
   * Runtime Source of Truth: Evaluates policy directly against GrievanceCategoryMaster.
   * Derives sensitivity, identity protection, SLA days, responsible department, and auto-resolution
   * entirely from the database without hard-coding category rules.
   */
  static async evaluateFromMaster(
    intake: AiIntakeResult,
    targetCategoryId?: string
  ): Promise<PolicyEvaluationResult> {
    // 1. Fetch category master records
    let categoryMasterRows: CategoryMasterRow[] = [];
    try {
      categoryMasterRows = await prisma.grievanceCategoryMaster.findMany();
    } catch (e) {
      console.warn('Could not query grievanceCategoryMaster from database, using fallback', e);
    }

    // 2. Fetch departments and zones
    let departments: any[] = [];
    try {
      departments = await prisma.department.findMany({
        include: { zones: true },
      });
    } catch (e) {}

    return this.evaluatePolicy(intake, departments, categoryMasterRows, targetCategoryId);
  }

  /**
   * Evaluates municipal policy against extracted intake information.
   * Uses category master as runtime source of truth.
   */
  static evaluatePolicy(
    intake: AiIntakeResult,
    departments: DepartmentSummary[],
    categoryMasterRows?: CategoryMasterRow[],
    targetCategoryId?: string
  ): PolicyEvaluationResult {
    const applicableRules: string[] = [];
    const safetyWarnings: string[] = [];
    const humanReviewReasons: string[] = [];

    // Statutory Disclaimers: AI cannot determine liability or disciplinary action
    applicableRules.push('RULE-LEGAL-01: AI does not determine legal liability or penalty assessment.');
    applicableRules.push('RULE-DISCIPLINE-01: AI cannot impose fines or disciplinary actions on citizens or contractors.');

    // MATCH CATEGORY MASTER ROW (Runtime Source of Truth)
    let matchedMaster: CategoryMasterRow | null = null;

    if (categoryMasterRows && categoryMasterRows.length > 0) {
      if (targetCategoryId) {
        matchedMaster = categoryMasterRows.find((c) => c.category_id === targetCategoryId) || null;
      }

      // Keyword / Semantic Dictionary Matcher: Prioritize sensitive categories first (Zero-Compromise Security)
      if (!matchedMaster) {
        const rawDescription = (intake.description || '').toLowerCase();
        const sensitiveOrder = ['C010', 'C017', 'C018', 'C026', 'C030'];
        
        // 1. Check sensitive / high-risk categories first
        for (const catCode of sensitiveOrder) {
          const keywords = STATUTORY_CATEGORY_KEYWORDS[catCode] || [];
          if (keywords.some((kw) => rawDescription.includes(kw.toLowerCase()))) {
            matchedMaster = categoryMasterRows.find((c) => c.category_id === catCode) || null;
            if (matchedMaster) break;
          }
        }

        // 2. Check remaining routine categories
        if (!matchedMaster) {
          for (const [catCode, keywords] of Object.entries(STATUTORY_CATEGORY_KEYWORDS)) {
            if (sensitiveOrder.includes(catCode)) continue;
            if (keywords.some((kw) => rawDescription.includes(kw.toLowerCase()))) {
              matchedMaster = categoryMasterRows.find((c) => c.category_id === catCode) || null;
              if (matchedMaster) break;
            }
          }
        }
      }

      // Fallback: check category & subcategory tokens
      if (!matchedMaster) {
        const fullSearchText = `${intake.category || ''} ${intake.subcategory || ''}`.toLowerCase();
        for (const [catCode, keywords] of Object.entries(STATUTORY_CATEGORY_KEYWORDS)) {
          if (keywords.some((kw) => fullSearchText.includes(kw.toLowerCase()))) {
            matchedMaster = categoryMasterRows.find((c) => c.category_id === catCode) || null;
            if (matchedMaster) break;
          }
        }
      }

      // Fallback exact subcategory or category match
      if (!matchedMaster && intake.category) {
        const textToMatch = `${intake.category} ${intake.subcategory || ''} ${intake.description}`.toLowerCase();
        matchedMaster = categoryMasterRows.find((c) =>
          textToMatch.includes(c.subcategory.toLowerCase())
        ) || null;

        if (!matchedMaster) {
          matchedMaster = categoryMasterRows.find((c) =>
            textToMatch.includes(c.category.toLowerCase()) ||
            c.category.toLowerCase().includes(intake.category.toLowerCase())
          ) || null;
        }
      }
    }

    // Default Fallback values
    let deptId = departments[0]?.id || 'dept-unknown';
    let deptCode: string = intake.suggested_department_code || departments[0]?.code || 'GEN';
    let deptName = departments[0]?.name || 'Municipal General Administration';
    let defaultSlaHours = 48;
    let priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' = 'MEDIUM';
    let isSensitive = Boolean(intake.sensitive);
    let identityProtection = false;
    let autoResolutionAllowed = true;

    // Apply values from Runtime Source of Truth (GrievanceCategoryMaster)
    if (matchedMaster) {
      // 1. Responsible Department
      deptName = matchedMaster.responsible_department;
      // Match with departmental database record if available
      const dMatch = departments.find(
        (d) =>
          d.name.toLowerCase() === matchedMaster?.responsible_department.toLowerCase() ||
          d.code.toLowerCase() === matchedMaster?.responsible_department_id.toLowerCase()
      );
      if (dMatch) {
        deptId = dMatch.id;
        deptCode = dMatch.code;
      } else {
        deptId = matchedMaster.responsible_department_id;
        deptCode = matchedMaster.responsible_department_id;
      }

      // 2. SLA Days -> Hours
      defaultSlaHours = matchedMaster.sla_days * 24;

      // 3. Sensitivity from Master (Not hard-coded!)
      if (matchedMaster.sensitive) {
        isSensitive = true;
        applicableRules.push(`CATEGORY-MASTER-SENSITIVE: Category '${matchedMaster.subcategory}' is statutory sensitive in policy master.`);
      }

      // 4. Identity-Hiding from Master (Not hard-coded!)
      if (matchedMaster.identity_hiding) {
        identityProtection = true;
        applicableRules.push(`CATEGORY-MASTER-IDENTITY: Identity-hiding enabled for '${matchedMaster.subcategory}'.`);
      }

      // 5. Default Priority from Master
      priority = (matchedMaster.default_priority as any) || 'MEDIUM';

      // 6. Auto-Resolution Permission from Master
      autoResolutionAllowed = matchedMaster.auto_resolution_allowed;
      if (!autoResolutionAllowed) {
        applicableRules.push(`CATEGORY-MASTER-NO-AUTO-CLOSE: Auto-resolution prohibited for '${matchedMaster.subcategory}'.`);
      }

      if (matchedMaster.policy_note) {
        applicableRules.push(`POLICY-NOTE: ${matchedMaster.policy_note}`);
      }
    } else {
      // Standard department fallback
      const matchedDept = departments.find((d) => d.code === intake.suggested_department_code);
      if (matchedDept) {
        deptId = matchedDept.id;
        deptCode = matchedDept.code;
        deptName = matchedDept.name;
      }
    }

    // Zone Resolution (Check location string for ward matching)
    let matchedZoneId: string | null = null;
    let matchedZoneName: string | null = null;

    const matchedDepartmentObj = departments.find((d) => d.id === deptId || d.code === deptCode);
    if (matchedDepartmentObj?.zones && matchedDepartmentObj.zones.length > 0) {
      const locText = intake.location_text.toLowerCase();
      const foundZone = matchedDepartmentObj.zones.find(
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
        matchedZoneId = matchedDepartmentObj.zones[0].id;
        matchedZoneName = matchedDepartmentObj.zones[0].name;
      }
    }

    // MANDATORY HUMAN REVIEW CHECKS
    let mandatoryHumanReview = false;

    // Rule 1 & Master Policy: Sensitive or Identity-Hiding cases require human review
    if (isSensitive) {
      mandatoryHumanReview = true;
      humanReviewReasons.push('Sensitive Case: Statutory oversight requires human officer handling; autonomous closure prohibited.');
      applicableRules.push('RULE-CLOSURE-GUARD: Sensitive grievances are blocked from automated closure and require Senior Officer audit.');
    }

    if (identityProtection) {
      mandatoryHumanReview = true;
      humanReviewReasons.push('Identity Protection Required: Whistleblower / vulnerable citizen complainant.');
    }

    if (!autoResolutionAllowed) {
      mandatoryHumanReview = true;
      humanReviewReasons.push('Policy Master specifies auto-resolution is not permitted for this category.');
    }

    // Rule 5: Low-confidence cases must go to human review
    if (intake.confidence < 0.75) {
      mandatoryHumanReview = true;
      humanReviewReasons.push(
        `Low AI Confidence (${Math.round(intake.confidence * 100)}% < 75% threshold) - operator verification required.`
      );
      applicableRules.push('RULE-AI-CONF-01: Low confidence triage diverted to Desk Operator.');
    }

    // Rule 6: Safety-related complaints must receive human oversight
    if (intake.public_safety_flag || intake.urgency === 'EMERGENCY' || priority === 'CRITICAL') {
      mandatoryHumanReview = true;
      safetyWarnings.push('CRITICAL: Public Safety Hazard detected. Immediate human intervention required.');
      humanReviewReasons.push('Public Safety Risk: High voltage / open hazard requires priority officer oversight.');
      applicableRules.push('RULE-SAFETY-01: Emergency / public hazard cases flagged for senior supervisor inspection.');
      priority = 'CRITICAL';
    }

    // Rule 8: Legal or enforcement cases must require human review
    if (intake.legal_or_enforcement_flag) {
      mandatoryHumanReview = true;
      humanReviewReasons.push(
        'Town Planning / Enforcement / Legal matter: Administrative policy prohibits autonomous dispatch.'
      );
      applicableRules.push('RULE-LEGAL-REVIEW: Legal / Town planning disputes must undergo formal desk inquiry.');
    }

    const autoRoutingAllowed = !mandatoryHumanReview && autoResolutionAllowed && intake.confidence >= 0.85;
    const requiresSeniorApproval = isSensitive || intake.urgency === 'EMERGENCY' || intake.public_safety_flag || priority === 'CRITICAL';
    const suggestedStatus = mandatoryHumanReview ? 'HUMAN_REVIEW_REQUIRED' : 'REGISTERED';

    return {
      department_id: deptId,
      department_code: deptCode,
      department_name: deptName,
      category_id: matchedMaster?.category_id,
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
      data_origin: 'MAHARASHTRA_CIVIC_ARCHIVE',
    };
  }
}
