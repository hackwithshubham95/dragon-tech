// JanSahayak AI - Policy & Safety Agent (T5 Data-Driven Policy)
// Evaluates municipal policy rules using GrievanceCategoryMaster rows as runtime source of truth for:
// - responsible department
// - SLA days
// - sensitivity
// - identity-hiding
// - default priority
// - auto-resolution permission
// Wires /admin/ai runtime governance settings (confidence threshold & sensitive keywords) with env fallback.

import { AiIntakeResult } from './ai-intake';
import { prisma } from '@/lib/prisma';
import { readGovStore } from '@/lib/gov-store';
import { readRuntimeGovernanceStoreAsync } from '@/lib/portal-store';
import { mapMasterDeptToCode, resolveMasterDeptCodeStrict } from './fk-resolver';
import { cosineSimilarityDense } from './vector-store';
import { generateDenseEmbedding } from './embedding-service';

export interface PolicyEvaluationResult {
  department_id: string;
  department_code: string;
  department_name: string;
  responsible_department_id?: string;
  responsible_department?: string;
  default_assignee?: string | null;
  category_id?: string;
  matched_category?: string;
  matched_subcategory?: string;
  zone_id: string | null;
  zone_name: string | null;
  sla_days?: number;
  default_sla_hours: number;
  policy_note?: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  urgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
  sensitive_case: boolean;
  identity_protection_required: boolean;
  auto_resolution_allowed: boolean;
  requires_senior_approval: boolean;
  auto_routing_allowed: boolean;
  mandatory_human_review: boolean;
  mandatory_human_review_reasons: string[];
  suggested_initial_status: 'REGISTERED' | 'HUMAN_REVIEW_REQUIRED' | 'TRIAGED';
  applicable_rules: string[];
  safety_warnings: string[];
  primary_rule_id: string;
  match_method: 'TARGET_ID' | 'MASTER_TEXT_MATCH' | 'EMBEDDING_MATCH' | 'KEYWORD_HINT' | 'UNMATCHED_FALLBACK';
  confidence_threshold_used: number;
  confidence_threshold_source: 'ADMIN_AI_SETTINGS' | 'ENV_FALLBACK';
  matched_runtime_keywords: string[];
  unmapped_department?: boolean;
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

export interface RuntimeGovernanceConfig {
  confidenceThreshold: number;
  confidenceThresholdSource: 'ADMIN_AI_SETTINGS' | 'ENV_FALLBACK';
  blockingKeywords: Array<{ keyword: string; category: string }>;
}

/**
 * Optional trilingual keyword hints keyed by sample category IDs (hints only; never authoritative flags).
 */
const CATEGORY_KEYWORD_HINTS: Record<string, string[]> = {
  C001: ['pothole', 'potholes', 'खड्डे', 'खड्डा', 'गड्ढा', 'गड्ढे', 'सड़क', 'रस्ता खराब', 'रस्त्याची दुरवस्था', 'रस्ते खराब', 'damaged road', 'road damage', 'asphalt', 'khadda', 'khadde', 'rasta kharab'],
  C002: ['footpath', 'sidewalk', 'फूटपाथ', 'फुटपाथ', 'पादचारी मार्ग', 'pavement', 'पादचारी'],
  C003: ['pipeline leak', 'pipe leak', 'pipe burst', 'पाणी गळती', 'पाइपलाइन', 'पाईप फुटला', 'पाईप फुटली', 'पाण्याची पाईप', 'नळ गळत', 'पाइप गळत', 'रिसाव', 'water leakage'],
  C004: ['irregular water', 'no water', 'पाणीपुरवठा', 'पाणी येत नाही', 'पानी नहीं आ रहा', 'पाण्याची टंचाई', 'नळाला पाणी', 'कम दाबाने पाणी', 'लो प्रेशर', 'water supply', 'pani nahi', 'nalala pani'],
  C005: ['dirty water', 'contaminated', 'water quality', 'unusual colour', 'unusual color', 'unusual smell', 'दूषित पाणी', 'दूषित पानी', 'गंदा पानी', 'पिवळे पाणी', 'दुर्गंधीयुक्त पाणी', 'बदबूदार पानी', 'गढूळ पाणी', 'घाण पाणी', 'dushit pani'],
  C006: ['missed waste', 'garbage not collected', 'घंटागाडी', 'कचरा उचलला नाही', 'कचरा गाड़ी', 'गाडी आली नाही', 'गाड़ी नहीं आई', 'कूड़ा', 'door to door waste', 'door-to-door', 'ghantagadi'],
  C007: ['open dumping', 'litter', 'कचऱ्याचे ढीग', 'कचरे का ढेर', 'उघड्यावर कचरा', 'डम्पिंग', 'डंपिंग', 'कचरा साचला', 'कचऱ्याचा ढीग', 'overflowing garbage bin', 'garbage dump', 'कचराकुंडी', 'kachra'],
  C008: ['drainage', 'gutter', 'गटार', 'गटारे', 'गटर', 'नाली', 'नालिया', 'सांडपाणी', 'चेंबर', 'नाला', 'नाले', 'तुंबले', 'गटार तुंबली', 'blocked drain', 'wastewater overflow', 'open drain overflow', 'sandpani', 'gatar'],
  C009: ['streetlight', 'पथदिवा', 'पथदिवे', 'स्ट्रीटलाईट', 'स्ट्रीट लाइट', 'दिवा लागत नाही', 'दिवे बंद', 'बत्ती गुल', 'काळोख', 'अंधेरा', 'light not working', 'dark street', 'खांबावरील दिवा', 'diva band'],
  C010: ['exposed wire', 'exposed live', 'live wire', 'live electrical', 'bare wire', 'open wire', 'open transformer', 'damaged electrical cable', 'hanging cable', 'electrical hazard', 'electric shock', 'electrocution', 'high voltage', 'short circuit', 'विजेची तार', 'विजेची उघडी तार', 'उघडी तार', 'विजेच्या तारा', 'विजेचा खांब', 'बिजली के खंभे', 'नंगी तार', 'खुली तार', 'शॉक', 'शॉकचा धोका', 'ठिणग्या', 'चिंगारी', 'electric spark', 'hanging wire', 'तारा लटकत', 'करंट', 'शॉर्ट सर्किट'],
  C011: ['phc', 'dispensary', 'दवाखाना', 'अस्पताल', 'आरोग्य केंद्र', 'health centre', 'hospital facility', 'प्राथमिक आरोग्य'],
  C012: ['public toilet', 'urinal', 'unsafe public sanitation', 'toilet not cleaned', 'सार्वजनिक शौचालय', 'शौचालय घाण', 'sanitation condition', 'दुर्गंधी शौचालय', 'शौचालय'],
  C013: ['certificate delay', 'दाखला', 'प्रमाण पत्र', 'जन्म दाखला', 'मृत्यू दाखला', 'विलंब', 'delayed certificate', 'उत्पन्न दाखला'],
  C014: ['land record', 'सातबारा', '7/12', 'फेरफार', 'जमीन नोंद', 'तलाठी'],
  C015: ['gram panchayat', 'ग्रामपंचायत', 'गाव विकास'],
  C016: ['public park', 'garden', 'सार्वजनिक बाग', 'उद्यान', 'बगीचा'],
  C017: ['women safety', 'women-safety', 'woman safety', 'harassment', 'sexual harassment', 'stalking', 'domestic violence', 'domestic abuse', 'महिला सुरक्षा', 'महिलांची छेडछाड', 'छेडछाड', 'छेड़छाड़', 'पाठलाग', 'घरगुती हिंसा', 'घरेलू हिंसा', 'eve teasing', 'eve-teasing', 'molestation', 'महिला छेड'],
  C018: ['child safety', 'child-safety', 'child protection', 'child-protection', 'child labour', 'child labor', 'child abuse', 'child trafficking', 'child exploitation', 'missing child', 'बाल सुरक्षा', 'बाल संरक्षण', 'बाल कामगार', 'बाल मजदूरी', 'बाल शोषण', 'बालक', 'अनाथ बालक', 'बच्चे से मजदूरी', 'लहान मुलाकडून'],
  C019: ['welfare scheme', 'pension', 'योजना अर्ज', 'पेन्शन', 'पेंशन', 'अनुदान', 'संजय गांधी निराधार'],
  C020: ['school', 'classroom roof', 'school washroom', 'शाळा', 'स्कूल', 'शाळेची इमारत', 'वर्गखोली', 'school infrastructure', 'मुख्याध्यापक'],
  C021: ['bus stop', 'बस स्थानक', 'बस थांबा', 'बस स्टैंड', 'एसटी बस', 'transport facility', 'बस शेड'],
  C022: ['agriculture', 'कृषी', 'कृषि', 'बियाणे', 'खते', 'farming', 'कृषी अधिकारी'],
  C023: ['canal', 'irrigation', 'पाटबंधारे', 'कालवा', 'नहर', 'शेतीचे पाणी', 'कॅनॉल'],
  C024: ['veterinary', 'पशुवैद्यकीय', 'पशु चिकित्सालय', 'जनावरे', 'पशु दवाखाना', 'गाई म्हशी'],
  C025: ['ration shop', 'ration distribution', 'ration closed', 'ration', 'रेशन दुकान', 'राशन दुकान', 'धान्य', 'रास्त भाव', 'रेशनिंग', 'food supplies', 'pds'],
  C026: ['threat', 'violence', 'assault', 'extortion', 'acid attack', 'armed threat', 'public safety threat', 'immediate public safety', 'immediate danger', 'धमकी', 'जीवे मारण्याची धमकी', 'मारहाण', 'मारपीट', 'जान से मारने', 'जीव धोक्यात', 'जान को खतरा', 'public safety concern', 'safety concern', 'danger', 'गुंडगिरी'],
  C027: ['flooding', 'storm', 'पावसाचे पाणी', 'जलभराव', 'पूर', 'बाढ़', 'झाड पडले', 'पेड़ गिर', 'waterlogging', 'घरात पाणी'],
  C028: ['wrong department', 'चुकीच्या विभागात', 'गलत विभाग', 'पुनर्निर्देशन', 'department routing'],
  C029: ['repeated', 'unresolved', 'वारंवार तक्रार', 'अजूनही निकाली नाही', 'पेंडिंग', 'पुन्हा तक्रार'],
  C030: ['confidential medical', 'medical-service access', 'medical service access', 'confidential health', 'confidential treatment', 'patient privacy', 'medical record', 'medical privacy', 'hiv', 'aids', 'std', 'sti', 'abortion', 'mental health', 'psychiatric', 'doctor refused', 'गोपनीय आरोग्य', 'वैद्यकीय गोपनीयता', 'रुग्णाची गोपनीय', 'मानसिक आरोग्य', 'गोपनीय चिकित्सा', 'मरीज की गोपनीयता', 'चिकित्सा जानकारी', 'bribe', 'corruption', 'लाच', 'भ्रष्टाचार', 'रिश्वत', 'घूस', 'हप्ता', 'पैसे मागितले', 'पैसे मांग', 'लाचखोरी'],
  C036: ['medical waste', 'bio-medical waste', 'biomedical waste', 'hospital waste', 'clinical waste', 'बायोमेडिकल कचरा', 'वैद्यकीय कचरा', 'मेडिकल वेस्ट'],
  C037: ['portal data exposure', 'data exposure', 'data leak', 'data breach', 'personal data exposed', 'डेटा लीक', 'माहिती उघड', 'डेटा एक्सपोजर'],
  C040: ['school meal', 'mid-day meal', 'midday meal', 'mdms', 'शालेय पोषण आहार', 'मध्यान्ह भोजन', 'स्कूल मील'],
  C043: ['missing manhole', 'manhole cover', 'open manhole', 'uncovered manhole', 'मॅनहोल झाकण', 'उघडा मॅनहोल', 'मैनहोल ढक्कन', 'खुला मैनहोल'],
  C046: ['clinic cold storage', 'cold storage', 'vaccine storage', 'vaccine freezer', 'cold chain', 'लस साठवणूक', 'कोल्ड स्टोरेज', 'वैक्सीन स्टोरेज'],
  C047: ['account access', 'login locked', 'cannot login', 'locked account', 'खाते प्रवेश', 'लॉगिन होत नाही', 'अकाउंट एक्सेस'],
  C049: ['ration card', 'ration card correction', 'रेशन कार्ड', 'राशन कार्ड', 'रेशन कार्ड दुरुस्ती', 'राशन कार्ड सुधार'],
  C057: ['payment receipt missing', 'missing receipt', 'payment receipt', 'पावती मिळाली नाही', 'रसीद नहीं मिली'],
  C059: ['pension interruption', 'pension stopped', 'pension delayed', 'पेन्शन', 'पेंशन', 'पेन्शन बंद', 'पेंशन रुकी'],
  C060: ['retaliation', 'whistleblower retaliation', 'confidential retaliation', 'सूड', 'प्रतिशोध', 'बदला', 'तक्रारीनंतर धमकी'],
};

const POLICY_CACHE_TTL_MS = 30_000;

type PolicyMasterCache = {
  categoryMasterRows: CategoryMasterRow[];
  departments: any[];
  expiresAt: number;
};

const globalForPolicy = globalThis as unknown as {
  __jansahayakPolicyCache?: PolicyMasterCache;
};

function normalizeIndicDigits(text: string): string {
  return (text || '').replace(/[०-९]/g, (ch) => String(ch.charCodeAt(0) - 0x0966));
}

const GENERIC_POLICY_STOPWORDS = new Set([
  'open', 'issue', 'issues', 'service', 'services', 'concern', 'request', 'access',
  'condition', 'facility', 'public', 'government', 'municipal', 'district',
  'delayed', 'maintenance', 'related', 'complaint', 'area', 'near', 'help',
  'report', 'needing', 'broken', 'damaged', 'problem', 'safety',
]);

function tokenizePolicyText(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^\w\s\u0900-\u097F]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !GENERIC_POLICY_STOPWORDS.has(w));
}

export function readRuntimeGovernanceConfig(): RuntimeGovernanceConfig {
  const envThreshold = Number(process.env.AI_CONFIDENCE_THRESHOLD || 0.75);
  try {
    const store = readGovStore();
    const storeThresh = Number(store?.ai_settings?.confidence_threshold);
    const validStoreThresh = !Number.isNaN(storeThresh) && storeThresh > 0 && storeThresh <= 1;
    const blockingKeywords = Array.isArray(store?.keywords)
      ? store.keywords
          .filter((k) => k.blocks_auto_close && k.keyword)
          .map((k) => ({ keyword: String(k.keyword).trim().toLowerCase(), category: String(k.category || 'vigilance') }))
      : [];

    return {
      confidenceThreshold: validStoreThresh ? storeThresh : envThreshold,
      confidenceThresholdSource: validStoreThresh ? 'ADMIN_AI_SETTINGS' : 'ENV_FALLBACK',
      blockingKeywords,
    };
  } catch {
    return {
      confidenceThreshold: envThreshold,
      confidenceThresholdSource: 'ENV_FALLBACK',
      blockingKeywords: [],
    };
  }
}

export class PolicyService {
  static invalidateCache() {
    globalForPolicy.__jansahayakPolicyCache = undefined;
  }

  /**
   * Runtime Source of Truth: Evaluates policy directly against GrievanceCategoryMaster rows
   * and live /admin/ai governance settings without fixed sensitive-ID ordering.
   */
  static async evaluateFromMaster(
    intake: AiIntakeResult,
    targetCategoryId?: string,
    options?: { bypassCache?: boolean; embeddingScoresByCategoryId?: Map<string, number> }
  ): Promise<PolicyEvaluationResult> {
    const now = Date.now();
    const cached = !options?.bypassCache ? globalForPolicy.__jansahayakPolicyCache : undefined;
    let categoryMasterRows: CategoryMasterRow[];
    let departments: any[];

    if (cached && cached.expiresAt > now && cached.departments.length > 0) {
      categoryMasterRows = cached.categoryMasterRows;
      departments = cached.departments;
    } else {
      const [masterResult, deptResult] = await Promise.all([
        prisma.grievanceCategoryMaster
          .findMany({ where: { is_active_in_version: true } })
          .catch(() => prisma.grievanceCategoryMaster.findMany())
          .catch((e) => {
            console.warn('Could not query grievanceCategoryMaster from database, using fallback', e);
            return [] as CategoryMasterRow[];
          }),
        prisma.department.findMany({ include: { zones: true } }).catch(() => [] as any[]),
      ]);

      categoryMasterRows = masterResult as CategoryMasterRow[];
      departments = deptResult as any[];

      if (!options?.bypassCache && (departments.length > 0 || categoryMasterRows.length > 0)) {
        globalForPolicy.__jansahayakPolicyCache = {
          categoryMasterRows,
          departments,
          expiresAt: now + POLICY_CACHE_TTL_MS,
        };
      }
    }

    // Optional semantic embedding fallback when master text overlap alone is weak & API key is valid
    let embScores = options?.embeddingScoresByCategoryId;
    if (!embScores && categoryMasterRows.length > 0 && !targetCategoryId) {
      const hasValidEmbKey = [
        process.env.GEMINI_API_KEY || '',
        process.env.GEMINI_API_KEY_2 || '',
        process.env.GEMINI_API_KEY_3 || '',
        process.env.EMBEDDING_API_KEY || '',
        ...((process.env.GEMINI_API_KEYS || '').split(',')),
      ].some((k) => {
        const t = k.trim();
        return t.startsWith('AIza') || t.startsWith('AQ.');
      });
      if (hasValidEmbKey && process.env.ENABLE_EMBEDDINGS !== 'false') {
        const queryText = `${intake.category || ''} ${intake.subcategory || ''} ${intake.description || ''}`.trim();
        const queryEmb = await generateDenseEmbedding(queryText);
        if (queryEmb.embedding && queryEmb.embedding.length > 0) {
          embScores = new Map<string, number>();
          const rowEmbs = await Promise.all(
            categoryMasterRows.slice(0, 40).map(async (r) => {
              const res = await generateDenseEmbedding(`${r.category} ${r.subcategory}`);
              return { id: r.category_id, vec: res.embedding };
            })
          );
          for (const item of rowEmbs) {
            if (item.vec) {
              embScores.set(item.id, cosineSimilarityDense(queryEmb.embedding, item.vec));
            }
          }
        }
      }
    }

    const runtimeConfig = await readRuntimeGovernanceStoreAsync();
    return this.evaluatePolicy(intake, departments, categoryMasterRows, targetCategoryId, {
      runtimeConfig,
      embeddingScoresByCategoryId: embScores,
    });
  }

  /**
   * Evaluates municipal policy against extracted intake information.
   * Uses GrievanceCategoryMaster rows cleanly without any fixed sensitive-ID ordering.
   */
  static evaluatePolicy(
    intake: AiIntakeResult,
    departments: DepartmentSummary[],
    categoryMasterRows?: CategoryMasterRow[],
    targetCategoryId?: string,
    extra?: {
      runtimeConfig?: RuntimeGovernanceConfig;
      embeddingScoresByCategoryId?: Map<string, number>;
    }
  ): PolicyEvaluationResult {
    const runtimeConfig = extra?.runtimeConfig || readRuntimeGovernanceConfig();
    const applicableRules: string[] = [];
    const safetyWarnings: string[] = [];
    const humanReviewReasons: string[] = [];

    // Statutory Disclaimers: AI cannot determine liability or disciplinary action
    applicableRules.push('RULE-LEGAL-01: AI does not determine legal liability or penalty assessment.');
    applicableRules.push('RULE-DISCIPLINE-01: AI cannot impose fines or disciplinary actions on citizens or contractors.');

    // -------------------------------------------------------------------------
    // DATA-DRIVEN CATEGORY MASTER MATCHING (No fixed sensitive-ID ordering)
    // -------------------------------------------------------------------------
    let matchedMaster: CategoryMasterRow | null = null;
    let matchMethod: PolicyEvaluationResult['match_method'] = 'UNMATCHED_FALLBACK';

    if (categoryMasterRows && categoryMasterRows.length > 0) {
      if (targetCategoryId) {
        matchedMaster =
          categoryMasterRows.find((c) => c.category_id.toUpperCase() === targetCategoryId.toUpperCase()) || null;
        if (matchedMaster) matchMethod = 'TARGET_ID';
      }

      if (!matchedMaster) {
        const intakeCat = (intake.category || '').trim().toLowerCase();
        const intakeSub = (intake.subcategory || '').trim().toLowerCase();
        const intakeDesc = (intake.description || '').trim().toLowerCase();
        const combinedQuery = `${intakeCat} ${intakeSub} ${intakeDesc}`.trim();
        const queryTokens = new Set(tokenizePolicyText(combinedQuery));

        let bestRow: CategoryMasterRow | null = null;
        let bestScore = 0;
        let bestMethod: PolicyEvaluationResult['match_method'] = 'UNMATCHED_FALLBACK';

        for (const row of categoryMasterRows) {
          const rowCat = (row.category || '').trim().toLowerCase();
          const rowSub = (row.subcategory || '').trim().toLowerCase();
          const rowNote = (row.policy_note || '').trim().toLowerCase();

          let score = 0;
          let rowMethod: PolicyEvaluationResult['match_method'] = 'MASTER_TEXT_MATCH';

          // 1. Direct matching against master's own category, subcategory, and policy note
          if (rowSub && (intakeSub === rowSub || intakeCat === rowSub)) {
            score += 6.0;
          } else if (rowSub && (combinedQuery.includes(rowSub) || (intakeSub && rowSub.includes(intakeSub)))) {
            score += 4.2;
          }

          if (rowCat && (intakeCat === rowCat || intakeSub === rowCat)) {
            score += 4.0;
          } else if (rowCat && (combinedQuery.includes(rowCat) || (intakeCat && rowCat.includes(intakeCat)))) {
            score += 2.5;
          }

          // Token overlap against master category + subcategory + policy_note (works on completely unseen categories!)
          const masterTokens = new Set(tokenizePolicyText(`${rowCat} ${rowSub}`));
          let tokenHits = 0;
          masterTokens.forEach((tok) => {
            if (queryTokens.has(tok) || combinedQuery.includes(tok)) {
              tokenHits++;
            }
          });
          if (masterTokens.size > 0 && tokenHits > 0) {
            score += tokenHits * 1.1 + (tokenHits / masterTokens.size) * 2.0;
          }

          // Optional keyword hint bonus if category ID matches sample hints (hint only, never forces sensitive ID order)
          const hintKeywords = CATEGORY_KEYWORD_HINTS[row.category_id] || [];
          let hintScore = 0;
          for (const kw of hintKeywords) {
            const lowerKw = kw.toLowerCase();
            if (combinedQuery.includes(lowerKw)) {
              hintScore += 1.0 + Math.min(lowerKw.length / 12, 0.8);
            }
          }
          if (hintScore > 0) {
            score += Math.min(hintScore, 3.8);
            if (tokenHits === 0 && score === Math.min(hintScore, 3.8)) {
              rowMethod = 'KEYWORD_HINT';
            }
          }

          // Optional dense embedding similarity if provided
          const embSim = extra?.embeddingScoresByCategoryId?.get(row.category_id);
          if (typeof embSim === 'number' && embSim > 0.35) {
            score += embSim * 3.0;
            if (tokenHits === 0 && hintScore === 0) {
              rowMethod = 'EMBEDDING_MATCH';
            }
          }

          if (score > 0.4) {
            // Tie-break strictly using the DB row's own sensitivity/identity flags when scores are nearly identical
            const isHigher = score > bestScore + 0.05;
            const isNearTie = Math.abs(score - bestScore) <= 0.05;
            const currentSafer = Boolean(row.sensitive || row.identity_hiding);
            const bestSafer = Boolean(bestRow?.sensitive || bestRow?.identity_hiding);
            if (isHigher || (isNearTie && currentSafer && !bestSafer)) {
              bestRow = row;
              bestScore = score;
              bestMethod = rowMethod;
            }
          }
        }

        if (bestRow) {
          matchedMaster = bestRow;
          matchMethod = bestMethod;
        }
      }
    }

    // Default Fallback values (only used when no master row exists/matches)
    let deptId = departments[0]?.id || 'dept-unknown';
    let deptCode: string = intake.suggested_department_code || departments[0]?.code || 'GEN';
    let deptName = departments[0]?.name || 'Municipal General Administration';
    let defaultSlaHours = 48;
    let priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' = 'MEDIUM';
    let isSensitive = matchedMaster ? Boolean(matchedMaster.sensitive) : Boolean(intake.sensitive);
    let identityProtection = matchedMaster ? Boolean(matchedMaster.identity_hiding) : false;
    let autoResolutionAllowed = matchedMaster ? Boolean(matchedMaster.auto_resolution_allowed) : false;
    let primaryRuleId = matchedMaster ? `CATEGORY-MASTER-${matchedMaster.category_id}` : 'POLICY-FALLBACK-DEFAULT';
    let unmappedDepartment = false;

    // Apply values strictly from Runtime Source of Truth (GrievanceCategoryMaster)
    if (matchedMaster) {
      const exactDept = departments.find(
        (d) =>
          d.name.toLowerCase() === matchedMaster!.responsible_department.toLowerCase() ||
          d.code.toLowerCase() === matchedMaster!.responsible_department_id.toLowerCase()
      );
      const strictCode = resolveMasterDeptCodeStrict(
        matchedMaster.responsible_department_id,
        matchedMaster.responsible_department,
        matchedMaster.category_id
      );
      const dMatch =
        exactDept ||
        (strictCode ? departments.find((d) => d.code.toUpperCase() === strictCode) : undefined) ||
        (strictCode === 'GENERAL' ? departments.find((d) => d.code.toUpperCase() === 'SWM') : undefined);

      if (dMatch) {
        deptId = dMatch.id;
        deptCode = dMatch.code;
        deptName = exactDept ? dMatch.name : matchedMaster.responsible_department || dMatch.name;
      } else {
        unmappedDepartment = true;
        deptCode = strictCode || 'UNMAPPED';
        deptName = matchedMaster.responsible_department;
        console.warn(
          `[POLICY_ROUTING] Missing app department mapping for master '${matchedMaster.category_id}' (${matchedMaster.responsible_department_id} / ${matchedMaster.responsible_department}); routing safely to human review queue.`
        );
      }

      defaultSlaHours = matchedMaster.sla_days * 24;
      priority = (matchedMaster.default_priority as any) || 'MEDIUM';
      isSensitive = Boolean(matchedMaster.sensitive);
      identityProtection = Boolean(matchedMaster.identity_hiding);
      autoResolutionAllowed = Boolean(matchedMaster.auto_resolution_allowed);

      applicableRules.push(
        `CATEGORY-MASTER-${matchedMaster.category_id}: Matched '${matchedMaster.category} / ${matchedMaster.subcategory}' -> Dept '${matchedMaster.responsible_department}' (${matchedMaster.responsible_department_id}), SLA ${matchedMaster.sla_days}d.`
      );

      if (isSensitive) {
        applicableRules.push(`CATEGORY-MASTER-SENSITIVE: Category '${matchedMaster.subcategory}' is marked sensitive in master.`);
      }
      if (identityProtection) {
        applicableRules.push(`CATEGORY-MASTER-IDENTITY: Identity-hiding enabled for '${matchedMaster.subcategory}'.`);
      }
      if (!autoResolutionAllowed) {
        applicableRules.push(`CATEGORY-MASTER-NO-AUTO-CLOSE: Auto-resolution disabled in master for '${matchedMaster.subcategory}'.`);
      }
      if (matchedMaster.policy_note) {
        applicableRules.push(`POLICY-NOTE: ${matchedMaster.policy_note}`);
      }
    } else {
      const matchedDept = departments.find((d) => d.code === intake.suggested_department_code);
      if (matchedDept) {
        deptId = matchedDept.id;
        deptCode = matchedDept.code;
        deptName = matchedDept.name;
      } else {
        unmappedDepartment = true;
      }
      applicableRules.push('POLICY-UNMATCHED-CATEGORY: No category master row matched; routing conservatively for desk review.');
    }

    // Wire /admin/ai configured blocking keywords (gov-store.json) into runtime policy
    const hay = `${intake.description || ''} ${intake.category || ''} ${intake.subcategory || ''}`.toLowerCase();
    const matchedRuntimeKeywords: string[] = [];
    for (const kwObj of runtimeConfig.blockingKeywords) {
      if (kwObj.keyword && hay.includes(kwObj.keyword.toLowerCase())) {
        matchedRuntimeKeywords.push(kwObj.keyword);
      }
    }
    if (matchedRuntimeKeywords.length > 0) {
      isSensitive = true;
      autoResolutionAllowed = false;
      primaryRuleId = 'RUNTIME-ADMIN-KEYWORD-BLOCK';
      applicableRules.push(
        `RUNTIME-KEYWORD-BLOCK: Configured sensitive keyword(s) [${matchedRuntimeKeywords.join(', ')}] block auto-resolution and require human review.`
      );
    }

    // Zone Resolution (Check location string for ward matching)
    let matchedZoneId: string | null = null;
    let matchedZoneName: string | null = null;

    const matchedDepartmentObj = departments.find((d) => d.id === deptId || d.code === deptCode);
    const deptZones = matchedDepartmentObj?.zones || [];
    const allZones = departments.flatMap((d) => d.zones || []);
    const candidateZones = deptZones.length > 0 ? deptZones : allZones;
    if (candidateZones.length > 0) {
      const locText = normalizeIndicDigits(intake.location_text).toLowerCase();
      const matchWardToken = (z: { name: string; zone_code: string }) => {
        const zoneDigits = z.zone_code.replace(/\D/g, '');
        const zoneNum = zoneDigits ? String(parseInt(zoneDigits, 10)) : '';
        return (
          locText.includes(z.name.toLowerCase()) ||
          locText.includes(z.zone_code.toLowerCase()) ||
          (zoneNum.length > 0 &&
            (locText.includes(`ward ${zoneNum}`) ||
              locText.includes(`ward no ${zoneNum}`) ||
              locText.includes(`ward no. ${zoneNum}`) ||
              locText.includes(`ward ${zoneDigits}`) ||
              locText.includes(`prabhag ${zoneNum}`) ||
              locText.includes(`प्रभाग ${zoneNum}`) ||
              locText.includes(`प्रभाग क्र. ${zoneNum}`)))
        );
      };
      const foundZone = deptZones.find(matchWardToken) || allZones.find(matchWardToken);
      if (foundZone) {
        matchedZoneId = foundZone.id;
        matchedZoneName = foundZone.name;
      } else if (deptZones.length > 0) {
        matchedZoneId = deptZones[0].id;
        matchedZoneName = deptZones[0].name;
      }
    }

    // Hard safety invariant from GrievanceCategoryMaster:
    // Any sensitive or identity-hiding case MUST NEVER allow auto-resolution.
    if (isSensitive || identityProtection) {
      autoResolutionAllowed = false;
    }

    // MANDATORY HUMAN REVIEW CHECKS
    let mandatoryHumanReview = false;

    if (isSensitive) {
      mandatoryHumanReview = true;
      humanReviewReasons.push('Sensitive Case: Policy requires human officer handling; autonomous closure prohibited.');
      applicableRules.push('RULE-CLOSURE-GUARD: Sensitive grievances are blocked from automated closure and require Senior Officer audit.');
    }

    if (identityProtection) {
      mandatoryHumanReview = true;
      humanReviewReasons.push('Identity Protection Required: Whistleblower / vulnerable citizen complainant.');
    }

    if (!autoResolutionAllowed) {
      applicableRules.push(
        'RULE-NO-AUTO-CLOSE-ONLY: Policy master disables AI auto-closure; direct officer assignment remains allowed for non-sensitive cases.'
      );
    }

    if (unmappedDepartment) {
      mandatoryHumanReview = true;
      humanReviewReasons.push(
        `Missing app department mapping for '${matchedMaster?.responsible_department_id || intake.suggested_department_code}' (${matchedMaster?.responsible_department || 'Unknown'}); routed safely to human desk queue.`
      );
      applicableRules.push('RULE-UNMAPPED-DEPT-01: Missing department mapping routed to Human Review Queue.');
    }

    // Confidence threshold from /admin/ai gov-store.json with env fallback
    // Recorded for governance visibility; non-sensitive mapped complaints still auto-assign directly.
    const confidenceThreshold = runtimeConfig.confidenceThreshold;
    if (intake.confidence < confidenceThreshold) {
      applicableRules.push(
        `RULE-AI-CONF-NOTE: Low AI confidence (${Math.round(intake.confidence * 100)}% < ${Math.round(confidenceThreshold * 100)}% threshold [${runtimeConfig.confidenceThresholdSource}]); auto-assignment proceeds for non-sensitive cases.`
      );
    }

    if (intake.ai_failed) {
      applicableRules.push(
        `RULE-AI-FALLBACK-NOTE: Live AI unavailable or incompatible${intake.fallback_reason ? `: ${intake.fallback_reason}` : ''}; deterministic routing proceeded for non-sensitive cases.`
      );
    }

    if (intake.public_safety_flag || intake.urgency === 'EMERGENCY' || priority === 'CRITICAL') {
      mandatoryHumanReview = true;
      safetyWarnings.push('CRITICAL: Public Safety Hazard detected. Immediate human intervention required.');
      humanReviewReasons.push('Public Safety Risk: High voltage / open hazard requires priority officer oversight.');
      applicableRules.push('RULE-SAFETY-01: Emergency / public hazard cases flagged for senior supervisor inspection.');
      priority = 'CRITICAL';
    }

    if (intake.legal_or_enforcement_flag) {
      mandatoryHumanReview = true;
      humanReviewReasons.push(
        'Town Planning / Enforcement / Legal matter: Administrative policy prohibits autonomous dispatch.'
      );
      applicableRules.push('RULE-LEGAL-REVIEW: Legal / Town planning disputes must undergo formal desk inquiry.');
    }

    const autoRoutingAllowed = !mandatoryHumanReview && autoResolutionAllowed && intake.confidence >= confidenceThreshold;
    const requiresSeniorApproval =
      isSensitive || identityProtection || intake.urgency === 'EMERGENCY' || intake.public_safety_flag || priority === 'CRITICAL';
    const suggestedStatus = mandatoryHumanReview ? 'HUMAN_REVIEW_REQUIRED' : 'REGISTERED';

    return {
      department_id: deptId,
      department_code: deptCode,
      department_name: deptName,
      responsible_department_id: matchedMaster?.responsible_department_id,
      responsible_department: matchedMaster?.responsible_department,
      default_assignee: matchedMaster?.default_assignee ?? null,
      category_id: matchedMaster?.category_id,
      matched_category: matchedMaster?.category,
      matched_subcategory: matchedMaster?.subcategory,
      zone_id: matchedZoneId,
      zone_name: matchedZoneName,
      sla_days: matchedMaster?.sla_days ?? Math.max(1, Math.ceil(defaultSlaHours / 24)),
      default_sla_hours: defaultSlaHours,
      policy_note: matchedMaster?.policy_note ?? null,
      priority,
      urgency: intake.urgency,
      sensitive_case: isSensitive,
      identity_protection_required: identityProtection,
      auto_resolution_allowed: autoResolutionAllowed,
      requires_senior_approval: Boolean(requiresSeniorApproval),
      auto_routing_allowed: autoRoutingAllowed,
      mandatory_human_review: mandatoryHumanReview,
      mandatory_human_review_reasons: humanReviewReasons,
      suggested_initial_status: suggestedStatus,
      applicable_rules: applicableRules,
      safety_warnings: safetyWarnings,
      primary_rule_id: primaryRuleId,
      match_method: matchMethod,
      confidence_threshold_used: confidenceThreshold,
      confidence_threshold_source: runtimeConfig.confidenceThresholdSource,
      matched_runtime_keywords: matchedRuntimeKeywords,
      unmapped_department: unmappedDepartment,
      data_origin: 'MAHARASHTRA_CIVIC_ARCHIVE',
    };
  }
}
