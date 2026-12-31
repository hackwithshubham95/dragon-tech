// JanSahayak AI - Intake Agent & Adapters
// Extracts structured grievance data from text, voice transcript, language, and photo metadata.
// Supports both a real AI provider (Google Gemini REST API) and deterministic MockAiProvider fallback.

import { classifyCivicGrievance } from '@/lib/marathi-nlu';
import { SecurityGuard } from '@/lib/security';
import { computeDeterministicSentiment, normalizeSentimentValue } from './queue-scoring';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';

/**
 * Official Google Gemini API supported models (verified against ai.google.dev/gemini-api/docs/models).
 * Configurable via GEMINI_MODEL environment variable.
 */
export const OFFICIAL_GEMINI_MODELS: ReadonlySet<string> = new Set([
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.6-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3-flash',
  'gemini-3-pro',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
]);

/**
 * Retired / deprecated Gemini models that must fail visibly rather than silently.
 */
export const RETIRED_GEMINI_MODELS: ReadonlySet<string> = new Set([
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
]);

export interface GeminiModelValidationResult {
  valid: boolean;
  status: 'VALID' | 'RETIRED' | 'INVALID';
  model: string;
  reason?: string;
}

export function validateGeminiModelConfig(rawModel?: string): GeminiModelValidationResult {
  const envVal = rawModel !== undefined ? rawModel : process.env.GEMINI_MODEL;
  const model = (envVal || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;

  if (RETIRED_GEMINI_MODELS.has(model) || /^gemini-(1\.|2\.0|2\.5-flash)/i.test(model)) {
    return {
      valid: false,
      status: 'RETIRED',
      model,
      reason: `Configured GEMINI_MODEL '${model}' is deprecated/retired on Google Gemini API. Switch to an active official model such as '${DEFAULT_GEMINI_MODEL}', 'gemini-3.8-flash', or 'gemini-4-hydrogen'.`,
    };
  }

  if (!OFFICIAL_GEMINI_MODELS.has(model)) {
    return {
      valid: false,
      status: 'INVALID',
      model,
      reason: `Configured GEMINI_MODEL '${model}' is not in Google's official supported Gemini model list (${Array.from(OFFICIAL_GEMINI_MODELS).slice(0, 5).join(', ')}, ...).`,
    };
  }

  return {
    valid: true,
    status: 'VALID',
    model,
  };
}

const MODELS_LIST_CACHE_TTL_MS = 5 * 60_000;
const globalForModelsCache = globalThis as unknown as {
  __jansahayakGeminiModelsCache?: { models: string[]; expiresAt: number };
};

export async function verifyGeminiModelWithGoogleApi(
  apiKey: string,
  model: string
): Promise<{ verified: boolean; source: 'GOOGLE_MODELS_API' | 'LOCAL_REGISTRY'; officialModels?: string[]; reason?: string }> {
  const staticCheck = validateGeminiModelConfig(model);
  if (!staticCheck.valid) {
    return { verified: false, source: 'LOCAL_REGISTRY', reason: staticCheck.reason };
  }

  if (!apiKey || (!apiKey.startsWith('AIza') && !apiKey.startsWith('AQ.'))) {
    return { verified: true, source: 'LOCAL_REGISTRY' };
  }

  const now = Date.now();
  const cached = globalForModelsCache.__jansahayakGeminiModelsCache;
  if (cached && cached.expiresAt > now) {
    const found = cached.models.includes(model) || cached.models.includes(`models/${model}`);
    return found
      ? { verified: true, source: 'GOOGLE_MODELS_API', officialModels: cached.models }
      : {
          verified: false,
          source: 'GOOGLE_MODELS_API',
          officialModels: cached.models,
          reason: `Model '${model}' was not returned by Google's /v1beta/models endpoint.`,
        };
  }

  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) {
        return {
          verified: false,
          source: 'GOOGLE_MODELS_API',
          reason: `Google Models API returned HTTP ${res.status} while verifying '${model}'.`,
        };
      }
      const data = await res.json();
      const models: string[] = Array.isArray(data?.models)
        ? data.models.map((m: any) => String(m?.name || '').replace(/^models\//, '')).filter(Boolean)
        : [];
      globalForModelsCache.__jansahayakGeminiModelsCache = {
        models,
        expiresAt: now + MODELS_LIST_CACHE_TTL_MS,
      };
      const found = models.includes(model);
      return found
        ? { verified: true, source: 'GOOGLE_MODELS_API', officialModels: models }
        : {
            verified: false,
            source: 'GOOGLE_MODELS_API',
            officialModels: models,
            reason: `Configured GEMINI_MODEL '${model}' is missing from Google's live /v1beta/models list.`,
          };
    } finally {
      clearTimeout(tid);
    }
  } catch (err: any) {
    return {
      verified: staticCheck.valid,
      source: 'LOCAL_REGISTRY',
      reason: `Could not reach Google Models API (${err?.message || 'network unavailable'}); verified against official static registry.`,
    };
  }
}

/**
 * Collects configured Gemini API keys in priority order (never logs or exposes key values).
 * Supports primary GEMINI_API_KEY plus fallback slots GEMINI_API_KEY_2, GEMINI_API_KEY_3,
 * legacy AI_PROVIDER_KEY / EMBEDDING_API_KEY, and optional comma-separated GEMINI_API_KEYS.
 */
export function getConfiguredGeminiKeys(options?: { includeEmbeddingAlias?: boolean }): {
  allKeys: string[];
  validKeys: string[];
} {
  const rawCandidates: string[] = [
    process.env.GEMINI_API_KEY || '',
    process.env.GEMINI_API_KEY_2 || '',
    process.env.GEMINI_API_KEY_3 || '',
    process.env.AI_PROVIDER_KEY || '',
    ...(options?.includeEmbeddingAlias ? [process.env.EMBEDDING_API_KEY || ''] : []),
    ...((process.env.GEMINI_API_KEYS || '').split(',')),
  ];

  const seen = new Set<string>();
  const allKeys: string[] = [];
  for (const candidate of rawCandidates) {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed === 'mock' || seen.has(trimmed)) continue;
    seen.add(trimmed);
    allKeys.push(trimmed);
  }

  const validKeys = allKeys.filter((k) => k.startsWith('AIza') || k.startsWith('AQ.'));
  return { allKeys, validKeys };
}

export interface OpenAiCompatibleProvider {
  name: 'mistral' | 'openrouter' | 'groq' | 'grok';
  endpoint: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
}

/**
 * Collects configured OpenAI-compatible fallback AI providers (Mistral, OpenRouter, Groq, xAI Grok).
 * Auto-detects Groq keys (`gsk_...`) vs xAI Grok keys (`xai-...`) even if placed in GROK_API_KEY.
 * Never logs or exposes any key value.
 */
export function getConfiguredFallbackProviders(): OpenAiCompatibleProvider[] {
  const providers: OpenAiCompatibleProvider[] = [];
  const seenKeys = new Set<string>();

  const pushProvider = (p: OpenAiCompatibleProvider) => {
    const key = (p.apiKey || '').trim();
    if (!key || key === 'mock' || seenKeys.has(key)) return;
    seenKeys.add(key);
    providers.push({ ...p, apiKey: key });
  };

  const mistralKey = (process.env.MISTRAL_API_KEY || '').trim();
  if (mistralKey) {
    pushProvider({
      name: 'mistral',
      endpoint: 'https://api.mistral.ai/v1/chat/completions',
      apiKey: mistralKey,
      model: (process.env.MISTRAL_MODEL || 'mistral-small-latest').trim() || 'mistral-small-latest',
    });
  }

  const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
  if (openRouterKey) {
    pushProvider({
      name: 'openrouter',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: openRouterKey,
      model: (process.env.OPENROUTER_MODEL || 'openrouter/auto').trim() || 'openrouter/auto',
      extraHeaders: {
        'HTTP-Referer': process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
        'X-Title': 'JanSahayak AI',
      },
    });
  }

  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (groqKey) {
    pushProvider({
      name: 'groq',
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: groqKey,
      model: (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim() || 'llama-3.3-70b-versatile',
    });
  }

  const xaiOrGrokKey = (process.env.XAI_API_KEY || process.env.GROK_API_KEY || '').trim();
  if (xaiOrGrokKey) {
    if (xaiOrGrokKey.startsWith('gsk_')) {
      // User pasted a Groq key into GROK_API_KEY — route automatically to Groq endpoint
      pushProvider({
        name: 'groq',
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: xaiOrGrokKey,
        model: (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim() || 'llama-3.3-70b-versatile',
      });
    } else {
      pushProvider({
        name: 'grok',
        endpoint: 'https://api.x.ai/v1/chat/completions',
        apiKey: xaiOrGrokKey,
        model: (process.env.GROK_MODEL || 'grok-3-mini').trim() || 'grok-3-mini',
      });
    }
  }

  return providers;
}

export function getAiProviderStatus() {
  const { allKeys, validKeys } = getConfiguredGeminiKeys();
  const fallbackProviders = getConfiguredFallbackProviders();
  const modelValidation = validateGeminiModelConfig(process.env.GEMINI_MODEL);
  const geminiLiveReady = validKeys.length > 0 && modelValidation.valid;
  const anyFallbackReady = fallbackProviders.length > 0;
  const hasKey = allKeys.length > 0 || anyFallbackReady;
  const keyValidFormat = validKeys.length > 0 || anyFallbackReady;
  const activeMode: 'GEMINI_LIVE' | 'MOCK_FALLBACK' =
    geminiLiveReady || anyFallbackReady ? 'GEMINI_LIVE' : 'MOCK_FALLBACK';

  const configuredProviderNames: string[] = [
    ...(validKeys.length > 0 ? [`gemini(${validKeys.length})`] : []),
    ...fallbackProviders.map((p) => p.name),
  ];

  let statusReason: string | null = null;
  if (!geminiLiveReady && !anyFallbackReady) {
    if (!modelValidation.valid) {
      statusReason = modelValidation.reason || 'Invalid GEMINI_MODEL configured.';
    } else if (hasKey && !keyValidFormat) {
      statusReason = 'Configured GEMINI_API_KEY does not match Google Gemini key format (AIza...).';
    } else {
      statusReason = 'Mock mode active (no live AI API key configured).';
    }
  }

  return {
    provider_mode: activeMode,
    is_mock: activeMode === 'MOCK_FALLBACK',
    configured_model: modelValidation.model,
    model_valid: modelValidation.valid,
    model_status: modelValidation.status,
    key_configured: hasKey,
    key_valid_format: keyValidFormat,
    configured_keys_count: allKeys.length + fallbackProviders.length,
    valid_keys_count: validKeys.length + fallbackProviders.length,
    configured_providers: configuredProviderNames,
    active_provider:
      activeMode === 'GEMINI_LIVE'
        ? `RealAiProvider (${configuredProviderNames.join(' → ')})`
        : 'MockAiProvider (Deterministic Fallback)',
    status_reason: statusReason,
    supported_models: Array.from(OFFICIAL_GEMINI_MODELS),
  };
}

export interface IntakeInput {
  text: string;
  voiceTranscript?: string;
  language?: string;
  strictLanguage?: boolean;
  location?: string;
  isProtected?: boolean;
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
  sentiment?: string;
  sentiment_source?: 'LIVE_AI_MODEL' | 'DETERMINISTIC_LEXICON';
  public_safety_flag?: boolean;
  legal_or_enforcement_flag?: boolean;
  suggested_department_code: 'SWM' | 'SAN' | 'WTR' | 'PWD' | 'ELE' | 'GENERAL';
  clarification_questions?: string[];
  provider_mode: 'GEMINI_LIVE' | 'MOCK_FALLBACK';
  provider_name?: 'gemini' | 'mistral' | 'openrouter' | 'groq' | 'grok' | 'mock';
  is_mock: boolean;
  model_used: string;
  ai_failed: boolean;
  model_invalid?: boolean;
  fallback_reason?: string;
}

export interface AiIntakeAdapter {
  extractGrievance(input: IntakeInput): Promise<AiIntakeResult>;
}

function logAiProviderOutcome(result: AiIntakeResult) {
  const prefix = result.ai_failed || result.model_invalid ? '[AI_PROVIDER_WARN]' : '[AI_PROVIDER]';
  const msg = `${prefix} provider=${result.provider_mode} is_mock=${result.is_mock} model=${result.model_used} confidence=${result.confidence} ai_failed=${result.ai_failed}${result.model_invalid ? ' model_invalid=true' : ''}${result.fallback_reason ? ` reason="${result.fallback_reason}"` : ''}`;
  if (result.ai_failed || result.model_invalid) {
    console.warn(msg);
  } else {
    console.info(msg);
  }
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

    let confidence = matchedCivicKeyword ? 0.92 : 0.62;
    if (raw.length < 25) confidence -= 0.25;
    if (missingDetails.length > 1) confidence -= 0.12;
    if (/illegal|bribe|encroachment|अतिक्रमण|लाच/i.test(raw)) confidence -= 0.05;
    confidence = Math.max(0.45, Math.min(0.98, parseFloat(confidence.toFixed(2))));

    const description = raw.length > 0 ? raw : `Grievance regarding ${category} at ${locationText}`;
    const detSentiment = computeDeterministicSentiment(raw, urgency, sensitive);

    const result: AiIntakeResult = {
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
      sentiment: detSentiment.sentiment,
      sentiment_source: detSentiment.sentiment_source,
      public_safety_flag,
      legal_or_enforcement_flag,
      suggested_department_code: deptCode,
      clarification_questions: clarificationQuestions,
      provider_mode: 'MOCK_FALLBACK',
      is_mock: true,
      model_used: 'mock-deterministic-v1',
      ai_failed: false,
      model_invalid: false,
    };
    return result;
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
  'GENERAL',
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
  if (cleaned === 'GEN' || cleaned === 'OTHER' || cleaned === 'MISC') return 'GENERAL';
  return 'GENERAL';
}

/**
 * Real AI Provider using Google Gemini API when valid API key & official model ID are configured.
 * Fails visibly (never silently) on invalid model or API failure and routes to HUMAN_REVIEW_REQUIRED.
 */
export class RealAiProvider implements AiIntakeAdapter {
  private apiKeys: string[];
  private fallbackProviders: OpenAiCompatibleProvider[];
  private mockFallback: MockAiProvider;

  constructor(apiKeyOrKeys: string | string[], fallbackProviders: OpenAiCompatibleProvider[] = []) {
    const list = Array.isArray(apiKeyOrKeys) ? apiKeyOrKeys : [apiKeyOrKeys];
    this.apiKeys = list.map((k) => (k || '').trim()).filter(Boolean);
    this.fallbackProviders = fallbackProviders;
    this.mockFallback = new MockAiProvider();
  }

  private parseJsonOutput(textOutput: string): any {
    const cleaned = textOutput
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    return JSON.parse(cleaned);
  }

  private buildLiveResult(
    parsed: any,
    raw: string,
    input: IntakeInput,
    explicitLang: string | null,
    providerName: 'gemini' | 'mistral' | 'openrouter' | 'groq' | 'grok',
    modelUsed: string
  ): AiIntakeResult {
    const rawConf = typeof parsed.confidence === 'number' ? parsed.confidence : 0.92;
    const confidence = Math.max(0, Math.min(1, rawConf));
    const liveSentiment = normalizeSentimentValue(parsed.sentiment);
    const fallbackSentiment = computeDeterministicSentiment(
      raw,
      normalizeUrgency(parsed.urgency),
      Boolean(parsed.sensitive)
    );
    return {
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
      sentiment: liveSentiment || fallbackSentiment.sentiment,
      sentiment_source: liveSentiment ? 'LIVE_AI_MODEL' : fallbackSentiment.sentiment_source,
      public_safety_flag: Boolean(parsed.public_safety_flag),
      legal_or_enforcement_flag: Boolean(parsed.legal_or_enforcement_flag),
      suggested_department_code: normalizeDeptCode(parsed.suggested_department_code),
      clarification_questions: Array.isArray(parsed.clarification_questions) ? parsed.clarification_questions : [],
      provider_mode: 'GEMINI_LIVE',
      provider_name: providerName,
      is_mock: false,
      model_used: modelUsed,
      ai_failed: false,
      model_invalid: false,
    };
  }

  async extractGrievance(input: IntakeInput): Promise<AiIntakeResult> {
    const raw = (input.voiceTranscript || input.text || '').trim();
    if (!raw) {
      const emptyRes = await this.mockFallback.extractGrievance(input);
      logAiProviderOutcome(emptyRes);
      return emptyRes;
    }

    // Privacy Shield: NEVER send sensitive or identity-protected complaint text to any external AI provider.
    if (input.isProtected || SecurityGuard.isProtectedComplaintText(raw)) {
      const localRes = await this.mockFallback.extractGrievance(input);
      const shieldedRes: AiIntakeResult = {
        ...localRes,
        sensitive: true,
        provider_mode: 'MOCK_FALLBACK',
        provider_name: 'mock',
        is_mock: true,
        model_used: 'local-privacy-shield-mock',
        ai_failed: false,
        model_invalid: false,
        fallback_reason: 'Protected/sensitive complaint processed locally; external AI bypassed.',
      };
      logAiProviderOutcome(shieldedRes);
      return shieldedRes;
    }

    const modelValidation = validateGeminiModelConfig(process.env.GEMINI_MODEL);
    const model = modelValidation.model;
    const hasGeminiToTry = this.apiKeys.length > 0 && modelValidation.valid;

    if (!modelValidation.valid && this.fallbackProviders.length === 0) {
      console.error(`[AI PROVIDER ERROR] ${modelValidation.reason}`);
      const fallback = await this.mockFallback.extractGrievance(input);
      const invalidModelRes: AiIntakeResult = {
        ...fallback,
        provider_mode: 'MOCK_FALLBACK',
        provider_name: 'mock',
        is_mock: true,
        model_used: `mock-deterministic-v1 (invalid GEMINI_MODEL: ${model})`,
        ai_failed: true,
        model_invalid: true,
        fallback_reason: modelValidation.reason,
      };
      logAiProviderOutcome(invalidModelRes);
      return invalidModelRes;
    }

    const explicitLang =
      input.language === 'en' || input.language === 'mr' || input.language === 'hi' ? input.language : null;
    const cacheKey = `${model}::${raw.toLowerCase()}::${(input.location || '').trim().toLowerCase()}::${explicitLang || 'auto'}::${input.strictLanguage ? 'strict' : 'flex'}::${input.photoMetadata?.hasPhoto ? '1' : '0'}`;
    const cached = intakeLiveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const hit = { ...cached.result };
      logAiProviderOutcome(hit);
      return hit;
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
  "sentiment": "DISTRESS_URGENT" | "FRUSTRATED_NEGATIVE" | "NEUTRAL_REPORTING" | "CONSTRUCTIVE_POSITIVE",
  "public_safety_flag": boolean,
  "legal_or_enforcement_flag": boolean,
  "suggested_department_code": string (e.g. SWM, SAN, WTR, PWD, ELE or D001..D020)
}`;

      const userContent = `Citizen Grievance Input: "${raw}"
Provided Location: "${input.location || 'Not provided'}"
Preferred Response Language: "${explicitLang || 'auto'}"${input.strictLanguage ? ' (strict)' : ''}
Has Photo: ${input.photoMetadata?.hasPhoto ? 'Yes' : 'No'}`;

      let fallbackReason = !modelValidation.valid
        ? modelValidation.reason || 'Invalid GEMINI_MODEL configured.'
        : 'AI response was empty or invalid.';
      let modelInvalidFromApi = !modelValidation.valid;
      let lastErrorIsCatch = false;
      const totalAttempts = (hasGeminiToTry ? this.apiKeys.length : 0) + this.fallbackProviders.length;
      let attemptIdx = 0;

      // Phase 1: Try all configured Google Gemini keys in order
      if (hasGeminiToTry) {
        for (let i = 0; i < this.apiKeys.length; i++) {
          attemptIdx++;
          const currentKey = this.apiKeys[i];
          const hasMoreAttempts = attemptIdx < totalAttempts;
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 8000);
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${currentKey}`;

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
                const parsed = this.parseJsonOutput(textOutput);
                const liveResult = this.buildLiveResult(parsed, raw, input, explicitLang, 'gemini', model);
                if (intakeLiveCache.size >= INTAKE_CACHE_MAX_SIZE) {
                  const firstKey = intakeLiveCache.keys().next().value;
                  if (firstKey) intakeLiveCache.delete(firstKey);
                }
                intakeLiveCache.set(cacheKey, { result: liveResult, expiresAt: Date.now() + INTAKE_CACHE_TTL_MS });
                logAiProviderOutcome(liveResult);
                return { ...liveResult };
              }
              modelInvalidFromApi = false;
              lastErrorIsCatch = false;
              fallbackReason = `Gemini model '${model}' returned an empty candidate payload.`;
            } else {
              modelInvalidFromApi = response.status === 404 || response.status === 400;
              lastErrorIsCatch = false;
              fallbackReason = `Gemini API (${model}) returned HTTP ${response.status}${modelInvalidFromApi ? ' — verify configured GEMINI_MODEL against official Google models.' : '.'}`;
            }

            if (hasMoreAttempts) {
              console.warn(`[AI PROVIDER FALLBACK] Attempt ${attemptIdx}/${totalAttempts} (gemini) failed (${fallbackReason}). Trying next configured provider/key...`);
            } else {
              console.error(`[AI PROVIDER ERROR] ${fallbackReason} Using deterministic MockAiProvider fallback.`);
            }
          } catch (err: any) {
            lastErrorIsCatch = true;
            modelInvalidFromApi = false;
            fallbackReason = `Live Gemini call failed or timed out: ${err?.message || 'unknown error'}`;
            if (hasMoreAttempts) {
              console.warn(`[AI PROVIDER FALLBACK] Attempt ${attemptIdx}/${totalAttempts} (gemini) threw error (${err?.message || 'unknown error'}). Trying next configured provider/key...`);
            } else {
              console.error(`[AI PROVIDER ERROR] ${fallbackReason} Using deterministic MockAiProvider fallback.`);
            }
          } finally {
            clearTimeout(timeoutId);
          }
        }
      }

      // Phase 2: Try OpenAI-compatible fallback providers (Mistral → OpenRouter → Groq / xAI Grok)
      for (let i = 0; i < this.fallbackProviders.length; i++) {
        attemptIdx++;
        const fp = this.fallbackProviders[i];
        const hasMoreAttempts = attemptIdx < totalAttempts;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        try {
          const response = await fetch(fp.endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${fp.apiKey}`,
              ...(fp.extraHeaders || {}),
            },
            signal: controller.signal,
            body: JSON.stringify({
              model: fp.model,
              temperature: 0.2,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userContent },
              ],
            }),
          });

          clearTimeout(timeoutId);

          if (response.ok) {
            const data = await response.json();
            const textOutput = data?.choices?.[0]?.message?.content;
            if (typeof textOutput === 'string' && textOutput.trim()) {
              const parsed = this.parseJsonOutput(textOutput);
              const modelLabel = `${fp.name}/${fp.model}`;
              const liveResult = this.buildLiveResult(parsed, raw, input, explicitLang, fp.name, modelLabel);
              if (intakeLiveCache.size >= INTAKE_CACHE_MAX_SIZE) {
                const firstKey = intakeLiveCache.keys().next().value;
                if (firstKey) intakeLiveCache.delete(firstKey);
              }
              intakeLiveCache.set(cacheKey, { result: liveResult, expiresAt: Date.now() + INTAKE_CACHE_TTL_MS });
              logAiProviderOutcome(liveResult);
              return { ...liveResult };
            }
            modelInvalidFromApi = false;
            lastErrorIsCatch = false;
            fallbackReason = `${fp.name} (${fp.model}) returned an empty message payload.`;
          } else {
            modelInvalidFromApi = false;
            lastErrorIsCatch = false;
            fallbackReason = `${fp.name} API (${fp.model}) returned HTTP ${response.status}.`;
          }

          if (hasMoreAttempts) {
            console.warn(`[AI PROVIDER FALLBACK] Attempt ${attemptIdx}/${totalAttempts} (${fp.name}) failed (${fallbackReason}). Trying next configured provider...`);
          } else {
            console.error(`[AI PROVIDER ERROR] ${fallbackReason} Using deterministic MockAiProvider fallback.`);
          }
        } catch (err: any) {
          lastErrorIsCatch = true;
          modelInvalidFromApi = false;
          fallbackReason = `Live ${fp.name} call failed or timed out: ${err?.message || 'unknown error'}`;
          if (hasMoreAttempts) {
            console.warn(`[AI PROVIDER FALLBACK] Attempt ${attemptIdx}/${totalAttempts} (${fp.name}) threw error (${err?.message || 'unknown error'}). Trying next configured provider...`);
          } else {
            console.error(`[AI PROVIDER ERROR] ${fallbackReason} Using deterministic MockAiProvider fallback.`);
          }
        } finally {
          clearTimeout(timeoutId);
        }
      }

      const fallback = await this.mockFallback.extractGrievance(input);
      const errRes: AiIntakeResult = {
        ...fallback,
        provider_mode: 'MOCK_FALLBACK',
        provider_name: 'mock',
        is_mock: true,
        model_used: lastErrorIsCatch
          ? 'mock-deterministic-v1 (error fallback)'
          : `mock-deterministic-v1 (fallback from ${model})`,
        ai_failed: true,
        model_invalid: modelInvalidFromApi,
        fallback_reason: fallbackReason,
      };
      logAiProviderOutcome(errRes);
      return errRes;
    } catch (err: any) {
      const reason = `Live Gemini call failed or timed out: ${err?.message || 'unknown error'}`;
      console.error(`[AI PROVIDER ERROR] ${reason} Using deterministic MockAiProvider fallback.`);
      const fallback = await this.mockFallback.extractGrievance(input);
      const catchRes: AiIntakeResult = {
        ...fallback,
        provider_mode: 'MOCK_FALLBACK',
        is_mock: true,
        model_used: 'mock-deterministic-v1 (error fallback)',
        ai_failed: true,
        model_invalid: false,
        fallback_reason: reason,
      };
      logAiProviderOutcome(catchRes);
      return catchRes;
    }
  }
}

let warnedIncompatibleKey = false;

/**
 * Factory to retrieve the active AI Intake Adapter based on environment configuration.
 * Validates configured GEMINI_MODEL and Google Gemini key format ('AIza...') visibly.
 */
export function getAiIntakeAdapter(): AiIntakeAdapter {
  const modelValidation = validateGeminiModelConfig(process.env.GEMINI_MODEL);
  const { allKeys, validKeys } = getConfiguredGeminiKeys();
  const fallbackProviders = getConfiguredFallbackProviders();

  if (!modelValidation.valid && fallbackProviders.length === 0) {
    console.error(`[AI PROVIDER ERROR] ${modelValidation.reason}`);
    const fallbackMock = new MockAiProvider();
    return {
      async extractGrievance(input: IntakeInput): Promise<AiIntakeResult> {
        const res = await fallbackMock.extractGrievance(input);
        const invalidRes: AiIntakeResult = {
          ...res,
          provider_mode: 'MOCK_FALLBACK',
          provider_name: 'mock',
          is_mock: true,
          model_used: `mock-deterministic-v1 (invalid GEMINI_MODEL: ${modelValidation.model})`,
          ai_failed: true,
          model_invalid: true,
          fallback_reason: modelValidation.reason,
        };
        logAiProviderOutcome(invalidRes);
        return invalidRes;
      },
    };
  }

  if (validKeys.length > 0 || fallbackProviders.length > 0) {
    return new RealAiProvider(modelValidation.valid ? validKeys : [], fallbackProviders);
  }
  if (allKeys.length > 0) {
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
        const incompatRes: AiIntakeResult = {
          ...res,
          provider_mode: 'MOCK_FALLBACK',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: true,
          model_invalid: false,
          fallback_reason:
            'Configured GEMINI_API_KEY is incompatible with Google Gemini API; routed via Mock AI & flagged for human review.',
        };
        logAiProviderOutcome(incompatRes);
        return incompatRes;
      },
    };
  }

  const offlineMock = new MockAiProvider();
  return {
    async extractGrievance(input: IntakeInput): Promise<AiIntakeResult> {
      const res = await offlineMock.extractGrievance(input);
      logAiProviderOutcome(res);
      return res;
    },
  };
}
