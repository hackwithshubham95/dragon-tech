// JanSahayak AI - Intake Agent & Adapters
// Extracts structured grievance data from text, voice transcript, language, and photo metadata.
// Supports both a real AI provider (via environment variables) and a deterministic mock AI provider for local development.

import { classifyCivicGrievance } from '@/lib/marathi-nlu';

export interface IntakeInput {
  text: string;
  voiceTranscript?: string;
  language?: string;
  strictLanguage?: boolean;
  location?: string;
  photoMetadata?: {
    hasPhoto?: boolean;
    photoUrl?: string;
    caption?: string;
  };
}

export interface AiIntakeResult {
  category: string;
  subcategory: string;
  description: string;
  location_text: string;
  urgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
  affected_population: string;
  missing_details: string[];
  language: string;
  sensitive: boolean;
  confidence: number;
  public_safety_flag?: boolean;
  legal_or_enforcement_flag?: boolean;
  suggested_department_code: 'SWM' | 'SAN' | 'WTR' | 'PWD' | 'ELE';
  clarification_questions?: string[];
  provider_mode: 'GEMINI_LIVE' | 'MOCK_FALLBACK';
  is_mock: boolean;
  model_used: string;
  ai_failed: boolean;
  fallback_reason?: string;
}

export interface AiIntakeAdapter {
  extractGrievance(input: IntakeInput): Promise<AiIntakeResult>;
}

/**
 * Deterministic Mock AI Provider for reliable, offline, local development.
 * Understands Marathi, Hindi, and English civic terms, sensitive keywords, and missing field detection.
 */
export class MockAiProvider implements AiIntakeAdapter {
  async extractGrievance(input: IntakeInput): Promise<AiIntakeResult> {
    const raw = (input.voiceTranscript || input.text || '').trim();
    const classified = classifyCivicGrievance(raw, input.location, input.language);

    const {
      detectedLang,
      deptCode,
      category,
      subcategory,
      urgency,
      affectedPopulation,
      sensitive,
      public_safety_flag,
      legal_or_enforcement_flag,
      matchedCivicKeyword,
      locationText,
      hasWardNumber,
      hasLandmark,
    } = classified;

    const resolvedLang: 'en' | 'mr' | 'hi' =
      input.strictLanguage && (input.language === 'en' || input.language === 'mr' || input.language === 'hi')
        ? input.language
        : detectedLang;

    // Missing Details Detection (Never invent missing information)
    const missingDetails: string[] = [];
    const clarificationQuestions: string[] = [];

    if (!hasWardNumber) {
      missingDetails.push(
        resolvedLang === 'mr'
          ? 'प्रभाग / वॉर्ड क्रमांक नमूद नाही'
          : resolvedLang === 'hi'
          ? 'वार्ड / प्रभाग क्रमांक दर्ज नहीं है'
          : 'Ward / Prabhag number is missing'
      );
      clarificationQuestions.push(
        resolvedLang === 'mr'
          ? 'कृपया आपला प्रभाग / वॉर्ड क्रमांक नमूद करा (उदा. प्रभाग क्र. ३).'
          : resolvedLang === 'hi'
          ? 'कृपया अपना प्रभाग / वार्ड क्रमांक बताएं (जैसे वार्ड क्र. 3)।'
          : 'Please specify your Ward / Prabhag number (e.g. Ward 3).'
      );
    }

    if (!hasLandmark) {
      missingDetails.push(
        resolvedLang === 'mr'
          ? 'जवळचा मुख्य लँडमार्क / खुणेचे ठिकाण नमूद नाही'
          : resolvedLang === 'hi'
          ? 'निकटतम मुख्य पहचान (लैण्डमार्क) दर्ज नहीं है'
          : 'Specific landmark is missing'
      );
      clarificationQuestions.push(
        resolvedLang === 'mr'
          ? 'तक्रार स्थळाचा जवळचा मुख्य लँडमार्क किंवा खुणेचे ठिकाण सांगा.'
          : resolvedLang === 'hi'
          ? 'कृपया शिकायत स्थल के पास की कोई मुख्य पहचान (लैण्डमार्क) बताएं।'
          : 'Please provide a nearby landmark or crossroad to help field staff locate the issue.'
      );
    }

    if (!input.photoMetadata?.hasPhoto && !input.photoMetadata?.photoUrl) {
      missingDetails.push(
        resolvedLang === 'mr'
          ? 'प्रत्यक्ष स्थळाचा फोटो जोडणे शिफारसित आहे'
          : resolvedLang === 'hi'
          ? 'स्थल की वास्तविक फोटो जोड़ने की अनुशंसा है'
          : 'Ground photo evidence is recommended'
      );
      clarificationQuestions.push(
        resolvedLang === 'mr'
          ? 'त्वरित कार्यवाहीसाठी स्थळाचा फोटो जोडल्यास अधिक उपयुक्त ठरेल.'
          : resolvedLang === 'hi'
          ? 'त्वरित कार्रवाई के लिए स्थल की फोटो जोड़ना उपयोगी होगा।'
          : 'Attaching a ground photo will expedite field engineer inspection.'
      );
    }

    // Confidence Scoring (explicitly lowered if no recognizable civic symptom was matched)
    let confidence = matchedCivicKeyword ? 0.92 : 0.62;
    if (raw.length < 25) confidence -= 0.25;
    if (missingDetails.length > 1) confidence -= 0.12;
    if (/illegal|bribe|encroachment|अतिक्रमण|लाच/i.test(raw)) confidence -= 0.05;
    confidence = Math.max(0.45, Math.min(0.98, parseFloat(confidence.toFixed(2))));

    // Clean description
    const description = raw.length > 0 ? raw : `Grievance regarding ${category} at ${locationText}`;

    return {
      category,
      subcategory,
      description,
      location_text: locationText,
      urgency,
      affected_population: affectedPopulation,
      missing_details: missingDetails,
      language: resolvedLang,
      sensitive,
      confidence,
      public_safety_flag,
      legal_or_enforcement_flag,
      suggested_department_code: deptCode,
      clarification_questions: clarificationQuestions,
      provider_mode: 'MOCK_FALLBACK',
      is_mock: true,
      model_used: 'mock-deterministic-v1',
      ai_failed: false,
    };
  }
}

const INTAKE_CACHE_TTL_MS = 30_000;
const INTAKE_CACHE_MAX_SIZE = 100;

type IntakeCacheEntry = { result: AiIntakeResult; expiresAt: number };

const globalForIntakeCache = globalThis as unknown as {
  __jansahayakIntakeCache?: Map<string, IntakeCacheEntry>;
};

const intakeLiveCache: Map<string, IntakeCacheEntry> =
  globalForIntakeCache.__jansahayakIntakeCache || new Map<string, IntakeCacheEntry>();
if (!globalForIntakeCache.__jansahayakIntakeCache) {
  globalForIntakeCache.__jansahayakIntakeCache = intakeLiveCache;
}

function normalizeUrgency(rawUrgency: unknown): AiIntakeResult['urgency'] {
  const val = String(rawUrgency || '').trim().toUpperCase();
  if (val === 'EMERGENCY' || val === 'CRITICAL' || val === 'URGENT' || val === 'IMMEDIATE') {
    return 'EMERGENCY';
  }
  if (val === 'HIGH' || val === 'MEDIUM' || val === 'LOW') {
    return val;
  }
  return 'MEDIUM';
}

const VALID_DEPT_CODES: ReadonlySet<AiIntakeResult['suggested_department_code']> = new Set([
  'SWM',
  'SAN',
  'WTR',
  'PWD',
  'ELE',
]);

function normalizeDeptCode(rawCode: unknown): AiIntakeResult['suggested_department_code'] {
  const cleaned = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (VALID_DEPT_CODES.has(cleaned as AiIntakeResult['suggested_department_code'])) {
    return cleaned as AiIntakeResult['suggested_department_code'];
  }
  if (cleaned === 'DRN' || cleaned === 'HLT' || cleaned === 'SEW') return 'SAN';
  if (cleaned === 'RDS' || cleaned === 'INF') return 'PWD';
  if (cleaned === 'WAT' || cleaned === 'DRINKING') return 'WTR';
  if (cleaned === 'PWR' || cleaned === 'ELC') return 'ELE';
  return 'SWM';
}

/**
 * Real AI Provider using Gemini or OpenAI format when API key is provided in environment variables.
 * Gracefully falls back to MockAiProvider if unavailable or error occurs.
 */
export class RealAiProvider implements AiIntakeAdapter {
  private apiKey: string;
  private mockFallback: MockAiProvider;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    this.mockFallback = new MockAiProvider();
  }

  async extractGrievance(input: IntakeInput): Promise<AiIntakeResult> {
    const raw = (input.voiceTranscript || input.text || '').trim();
    if (!raw) {
      return await this.mockFallback.extractGrievance(input);
    }

    const model = (process.env.GEMINI_MODEL || 'gemini-3.6-flash').trim() || 'gemini-3.6-flash';
    const explicitLang = input.language === 'en' || input.language === 'mr' || input.language === 'hi' ? input.language : null;
    const cacheKey = `${model}::${raw.toLowerCase()}::${(input.location || '').trim().toLowerCase()}::${explicitLang || 'auto'}::${input.strictLanguage ? 'strict' : 'flex'}::${input.photoMetadata?.hasPhoto ? '1' : '0'}`;
    const cached = intakeLiveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.result };
    }

    const targetLangLabel =
      explicitLang === 'mr' ? 'Marathi (मराठी)' : explicitLang === 'hi' ? 'Hindi (हिंदी)' : 'English';

    try {
      const languageInstruction = explicitLang
        ? `STRICT RESPONSE LANGUAGE: Write description, category, subcategory, missing_details, clarification_questions, and affected_population in ${targetLangLabel} ("${explicitLang}") so it matches the citizen portal's active language setting.`
        : `Write missing_details & clarification_questions in the citizen's language (warm, natural Marathi when language is "mr").`;

      const systemPrompt = `You are the JanSahayak AI Municipal Intake Agent for Maharashtra Nagarpalikas.
Extract structured civic grievance details in JSON from the citizen input.
You fluently understand formal & colloquial Marathi (मराठी, plural/inflected forms like नळ/खड्डे/दिवे/गटारे/रस्ते), Romanized Marathi (Minglish like "amchya gallit pani nahi"), Hindi, and English.
${languageInstruction}
Return ONLY valid JSON with keys:
{
  "category": string (e.g. Roads and Infrastructure, Water Supply, Sanitation and Waste, Street Lighting and Electricity, Drainage and Flooding, Public Health Services, etc.),
  "subcategory": string,
  "description": string (summarized issue in target language),
  "location_text": string,
  "urgency": "LOW" | "MEDIUM" | "HIGH" | "EMERGENCY",
  "affected_population": string,
  "missing_details": string[],
  "clarification_questions": string[],
  "language": "mr" | "hi" | "en",
  "sensitive": boolean (true for corruption, illegal dumping, harassment, child/women safety, threats, unauthorized encroachment),
  "confidence": number between 0.50 and 0.99,
  "public_safety_flag": boolean,
  "legal_or_enforcement_flag": boolean,
  "suggested_department_code": string (e.g. SWM, SAN, WTR, PWD, ELE or D001..D020)
}`;

      const userContent = `Citizen Grievance Input: "${raw}"
Provided Location: "${input.location || 'Not provided'}"
Preferred Response Language: "${explicitLang || 'auto'}"${input.strictLanguage ? ' (strict)' : ''}
Has Photo: ${input.photoMetadata?.hasPhoto ? 'Yes' : 'No'}`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000); // 8s timeout
      let fallbackReason = 'Gemini response was empty or invalid.';

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${this.apiKey}`;
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: `${systemPrompt}\n\n${userContent}` }],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.2,
            },
          }),
        });

        clearTimeout(timeoutId);

        if (response.ok) {
          const data = await response.json();
          const textOutput = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (textOutput) {
            const parsed = JSON.parse(textOutput);
            const rawConf = typeof parsed.confidence === 'number' ? parsed.confidence : 0.92;
            const confidence = Math.max(0, Math.min(1, rawConf));
            const liveResult: AiIntakeResult = {
              category: parsed.category || 'General Civic Grievance',
              subcategory: parsed.subcategory || 'General Issue',
              description: parsed.description || raw,
              location_text: parsed.location_text || input.location || 'Location Not Specified',
              urgency: normalizeUrgency(parsed.urgency),
              affected_population: parsed.affected_population || 'Local residents',
              missing_details: Array.isArray(parsed.missing_details) ? parsed.missing_details : [],
              language: input.strictLanguage && explicitLang ? explicitLang : parsed.language || explicitLang || 'en',
              sensitive: Boolean(parsed.sensitive),
              confidence,
              public_safety_flag: Boolean(parsed.public_safety_flag),
              legal_or_enforcement_flag: Boolean(parsed.legal_or_enforcement_flag),
              suggested_department_code: normalizeDeptCode(parsed.suggested_department_code),
              clarification_questions: Array.isArray(parsed.clarification_questions) ? parsed.clarification_questions : [],
              provider_mode: 'GEMINI_LIVE',
              is_mock: false,
              model_used: model,
              ai_failed: false,
            };
            if (intakeLiveCache.size >= INTAKE_CACHE_MAX_SIZE) {
              const firstKey = intakeLiveCache.keys().next().value;
              if (firstKey) intakeLiveCache.delete(firstKey);
            }
            intakeLiveCache.set(cacheKey, { result: liveResult, expiresAt: Date.now() + INTAKE_CACHE_TTL_MS });
            return { ...liveResult };
          }
          fallbackReason = `Gemini model '${model}' returned an empty candidate payload.`;
        } else {
          fallbackReason = `Gemini API (${model}) returned HTTP ${response.status}.`;
        }
        console.warn(`${fallbackReason} Using deterministic fallback.`);
      } finally {
        clearTimeout(timeoutId);
      }

      const fallback = await this.mockFallback.extractGrievance(input);
      return {
        ...fallback,
        provider_mode: 'MOCK_FALLBACK',
        is_mock: true,
        model_used: `mock-deterministic-v1 (fallback from ${model})`,
        ai_failed: true,
        fallback_reason: fallbackReason,
      };
    } catch (err: any) {
      const reason = `Live Gemini call failed or timed out: ${err?.message || 'unknown error'}`;
      console.warn(reason, 'Using deterministic fallback.');
      const fallback = await this.mockFallback.extractGrievance(input);
      return {
        ...fallback,
        provider_mode: 'MOCK_FALLBACK',
        is_mock: true,
        model_used: 'mock-deterministic-v1 (error fallback)',
        ai_failed: true,
        fallback_reason: reason,
      };
    }
  }
}

let warnedIncompatibleKey = false;

/**
 * Factory to retrieve the active AI Intake Adapter based on environment configuration.
 * Validates Google Gemini key format ('AIza...') before instantiating RealAiProvider
 * so incompatible keys (e.g. Groq 'gsk_...') fail fast to MockAiProvider cleanly
 * and flag the case for human review.
 */
export function getAiIntakeAdapter(): AiIntakeAdapter {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.AI_PROVIDER_KEY || '').trim();
  if (apiKey && apiKey !== 'mock') {
    if (apiKey.startsWith('AIza')) {
      return new RealAiProvider(apiKey);
    }
    if (!warnedIncompatibleKey) {
      warnedIncompatibleKey = true;
      console.warn(
        'AI Intake configuration notice: GEMINI_API_KEY does not match Google Gemini format (AIza...). Using deterministic MockAiProvider fallback.'
      );
    }
    const fallbackMock = new MockAiProvider();
    return {
      async extractGrievance(input: IntakeInput): Promise<AiIntakeResult> {
        const res = await fallbackMock.extractGrievance(input);
        return {
          ...res,
          provider_mode: 'MOCK_FALLBACK',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: true,
          fallback_reason: 'Configured GEMINI_API_KEY is incompatible with Google Gemini API; routed via Mock AI & flagged for human review.',
        };
      },
    };
  }
  return new MockAiProvider();
}
