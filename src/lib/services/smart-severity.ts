// JanSahayak AI — AI Smart Severity Detection & Image Verification Service
// Uses live multimodal AI models (Google Gemini Vision, Mistral, OpenRouter, Groq/Grok fallbacks)
// to classify civic complaints into exactly 3 levels (CRITICAL | MEDIUM | LOW) from full context,
// and verify uploaded citizen evidence (relevance, visibility, blur, duplicate hash).

import fs from 'fs';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import { getConfiguredFallbackProviders, getConfiguredGeminiKeys } from './ai-intake';
import {
  computePerceptualFingerprint,
  computeSha256,
  parseJpegExifMeta,
} from './evidence-verifier';
import {
  parseAndValidateImagePayload,
  readImageDimensions,
  resolveLocalEvidencePathFromUrl,
} from './image-storage';

export type SmartSeverityLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type SuggestedPriorityLabel = 'IMMEDIATE' | 'STANDARD' | 'ROUTINE';
export type RecommendedDeptCode = 'PWD' | 'WTR' | 'SAN' | 'SWM' | 'ELE' | 'GENERAL';
export type EvidencePolicyMode = 'MANDATORY' | 'RECOMMENDED' | 'NOT_REQUIRED';
export type ImageVerificationStatus = 'VERIFIED' | 'FAILED' | 'MANUAL_REVIEW';

export interface SmartSeverityResult {
  severity: SmartSeverityLevel;
  slaHours: number;
  reason: string;
  confidence: number;
  evidenceRequired: boolean;
  recommendedDepartment: RecommendedDeptCode;
  recommendedDepartmentName: string;
  suggestedPriority: SuggestedPriorityLabel;
  evidencePolicy: EvidencePolicyMode;
  matchedKeywords?: string[];
  provider: string;
  modelUsed: string;
  aiFailed: boolean;
  fallbackReason?: string;
  analyzedAt: string;
}

export interface ImageVerificationResult {
  status: ImageVerificationStatus;
  matchesComplaint: boolean | null;
  issueVisible: boolean | null;
  isBlurry: boolean | null;
  isIrrelevant: boolean | null;
  isDuplicate: boolean;
  duplicateRefs: string[];
  detectedSubject: string;
  confidence: number;
  reason: string;
  sha256: string;
  perceptualHash: string;
  width: number | null;
  height: number | null;
  capturedAt: string | null;
  exifLat: number | null;
  exifLng: number | null;
  provider: string;
  modelUsed: string;
  aiFailed: boolean;
  allowReupload: boolean;
  allowManualReview: boolean;
}

export const DEPT_NAMES: Record<RecommendedDeptCode, string> = {
  PWD: 'Public Works & Roads (PWD)',
  WTR: 'Water Supply Department',
  SAN: 'Sanitation & Drainage Department',
  SWM: 'Solid Waste Management',
  ELE: 'Electrical & Street Lighting',
  GENERAL: 'General Municipal Administration',
};

// Active multimodal-capable Gemini models verified against live /v1beta/models
const LIVE_GEMINI_MODELS = [
  'gemini-flash-latest',
  'gemini-3-flash-preview',
];

function getGeminiCandidateModels(): string[] {
  const configured = (process.env.GEMINI_SEVERITY_MODEL || '').trim();
  const list = configured ? [configured, ...LIVE_GEMINI_MODELS] : [...LIVE_GEMINI_MODELS];
  return Array.from(new Set(list));
}

export const SEVERITY_SLA_HOURS: Record<SmartSeverityLevel, number> = {
  CRITICAL: 4,
  HIGH: 12,
  MEDIUM: 24,
  LOW: 48,
};

function normalizeSeverity(raw: unknown): SmartSeverityLevel | null {
  const v = String(raw || '').trim().toUpperCase();
  if (v === 'CRITICAL' || v === 'EMERGENCY' || v === 'SEVERE') {
    return 'CRITICAL';
  }
  if (v === 'HIGH' || v === 'URGENT' || v === 'IMMEDIATE') {
    return 'HIGH';
  }
  if (v === 'MEDIUM' || v === 'MODERATE' || v === 'STANDARD') {
    return 'MEDIUM';
  }
  if (v === 'LOW' || v === 'MINOR' || v === 'ROUTINE') {
    return 'LOW';
  }
  return null;
}

const CRITICAL_KEYWORD_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'emergency', pattern: /\bemergency\b/i },
  { label: 'danger to life', pattern: /\bdanger\s+to\s+life\b|\blife\s+danger\b|\blife[- ]threatening\b/i },
  { label: 'hospitalized', pattern: /\bhospitali[sz]ed\b|\badmitted\s+to\s+hospital\b/i },
  { label: 'children sick', pattern: /\bchildren\s+sick\b|\bchild(?:ren)?\s+(?:are\s+)?(?:sick|ill|hospitali[sz]ed)\b|\bkids?\s+sick\b/i },
  { label: 'contaminated water', pattern: /\bcontaminated\s+water\b|\bwater\s+contaminat\w*\b|\bpoisoned\s+water\b|\btoxic\s+water\b|दूषित\s+पाणी|दूषित\s+पानी/i },
  { label: 'electric pole fallen', pattern: /\belectric\s+pole\s+fallen\b|\bfallen\s+electric\s+pole\b|\bpole\s+fallen\b|\bfalling\s+pole\b/i },
  { label: 'live wire', pattern: /\blive\s+wire\b|\bexposed\s+(?:electric|wire|cable)\b|\belectrocution\b|\bsparking\s+pole\b|वीज\s+तार|बिजली\s+का\s+तार/i },
  { label: 'sewage overflow in hospital', pattern: /\bsewage\s+overflow\s+(?:in|near|at)\s+hospital\b|\bhospital\s+sewage\s+overflow\b/i },
  { label: 'bridge crack', pattern: /\bbridge\s+crack\w*\b|\bcracked\s+bridge\b/i },
  { label: 'roof collapse', pattern: /\broof\s+collaps\w*\b|\bbuilding\s+collaps\w*\b|\bwall\s+collaps\w*\b/i },
  { label: 'fire', pattern: /\bfire\b|\bshort\s+circuit\s+fire\b|आग\s+लागली|आग\s+लगी/i },
  { label: 'death risk', pattern: /\bdeath\s+risk\b|\bfatal\b|\brisk\s+of\s+death\b/i },
  { label: 'open manhole', pattern: /\b(?:open|missing|uncovered)\s+manhole\b|उघडे\s+मॅनहोल|खुला\s+मैनहोल/i },
  { label: 'road collapse', pattern: /\broad\s+collaps\w*\b|\bsinkhole\b/i },
  { label: 'gas leak', pattern: /\bgas\s+leak\w*\b/i },
  { label: 'pipeline burst', pattern: /\bpipe(?:line)?\s+burst\b|पाईपलाईन\s+फुटली/i },
];

const HIGH_KEYWORD_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'water leakage major', pattern: /\bwater\s+leakage\s+major\b|\bmajor\s+water\s+leak(?:age)?\b|\bbig\s+water\s+leak\b|\bsevere\s+water\s+leak\b/i },
  { label: 'road blocked', pattern: /\broad\s+blocked\b|\bblocked\s+road\b|\btraffic\s+blocked\b/i },
  { label: 'no water supply 2 days', pattern: /\bno\s+water\s+supply\s+(?:for\s+)?(?:2|two|3|three|\d+)\s*days?\b|\bno\s+water\s+(?:for\s+)?(?:2|two|3|three)\s*days?\b/i },
  { label: 'garbage hospital', pattern: /\bgarbage\b[\s\w]{0,20}\bhospital\b|\bhospital\b[\s\w]{0,20}\bgarbage\b/i },
  { label: 'severe water shortage', pattern: /\bsevere\s+water\s+shortage\b|\bcontinuous\s+water\s+leak\b/i },
  { label: 'sewage overflow', pattern: /\bsewage\s+overflow\b|\bdrain\s+overflow\b|\bgutter\s+overflow\b/i },
];

function inferDepartmentFromText(t: string, categoryHint?: string): RecommendedDeptCode {
  const dept = normalizeDept(categoryHint || '');
  if (dept !== 'GENERAL') return dept;
  if (/(wire|shock|electric|pole|light|lamp|दिवे|वीज|बिजली|fire)/i.test(t)) return 'ELE';
  if (/(water|pipe|leak|drinking|contaminated|पाणी|पानी|नळ)/i.test(t)) return 'WTR';
  if (/(manhole|drain|sewage|gutter|flood|गटार|मॅनहोल|नाली)/i.test(t)) return 'SAN';
  if (/(garbage|waste|trash|clean|sweep|कचरा|सफाई)/i.test(t)) return 'SWM';
  if (/(pothole|road|bridge|roof|footpath|रस्ता|खड्डा|सड़क)/i.test(t)) return 'PWD';
  return 'GENERAL';
}

export function detectKeywordSeverity(
  fullText: string,
  categoryHint?: string
): {
  severity: SmartSeverityLevel;
  matchedKeywords: string[];
  department: RecommendedDeptCode;
} {
  const t = `${fullText} ${categoryHint || ''}`.toLowerCase();
  const criticalHits = CRITICAL_KEYWORD_PATTERNS.filter((k) => k.pattern.test(t)).map((k) => k.label);
  const highHits = HIGH_KEYWORD_PATTERNS.filter((k) => k.pattern.test(t)).map((k) => k.label);
  const department = inferDepartmentFromText(t, categoryHint);

  if (criticalHits.length > 0) {
    return { severity: 'CRITICAL', matchedKeywords: Array.from(new Set(criticalHits)), department };
  }
  if (highHits.length > 0) {
    return { severity: 'HIGH', matchedKeywords: Array.from(new Set(highHits)), department };
  }
  return { severity: 'LOW', matchedKeywords: [], department };
}

function severityRank(s: SmartSeverityLevel): number {
  return s === 'CRITICAL' ? 4 : s === 'HIGH' ? 3 : s === 'MEDIUM' ? 2 : 1;
}

function normalizeDept(raw: unknown): RecommendedDeptCode {
  const v = String(raw || '').trim().toUpperCase();
  if (v.includes('PWD') || v.includes('ROAD') || v.includes('POTHOLE')) return 'PWD';
  if (v.includes('WTR') || v.includes('WATER') || v.includes('PIPE')) return 'WTR';
  if (v.includes('SWM') || v.includes('GARBAGE') || v.includes('WASTE')) return 'SWM';
  if (v.includes('SAN') || v.includes('DRAIN') || v.includes('SEWER') || v.includes('MANHOLE')) return 'SAN';
  if (v.includes('ELE') || v.includes('LIGHT') || v.includes('WIRE') || v.includes('POWER')) return 'ELE';
  return 'GENERAL';
}

function parseJsonStrict(rawText: string): any {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function buildResultFromSeverity(
  severity: SmartSeverityLevel,
  partial: {
    reason: string;
    confidence: number;
    recommendedDepartment: RecommendedDeptCode;
    provider: string;
    modelUsed: string;
    aiFailed: boolean;
    fallbackReason?: string;
    matchedKeywords?: string[];
    hasPhoto?: boolean;
  }
): SmartSeverityResult {
  const slaHours = SEVERITY_SLA_HOURS[severity] ?? 48;
  const evidenceRequired = severity === 'CRITICAL';
  const evidencePolicy: EvidencePolicyMode =
    severity === 'CRITICAL'
      ? 'MANDATORY'
      : severity === 'HIGH' || severity === 'MEDIUM'
        ? 'RECOMMENDED'
        : 'NOT_REQUIRED';
  const suggestedPriority: SuggestedPriorityLabel =
    severity === 'CRITICAL' ? 'IMMEDIATE' : severity === 'HIGH' || severity === 'MEDIUM' ? 'STANDARD' : 'ROUTINE';

  const baseConf = Number(partial.confidence) || 0.72;
  const boostedConf = partial.hasPhoto ? Math.min(0.97, baseConf + 0.12) : baseConf;
  const confidence = Math.max(0.1, Math.min(0.99, boostedConf));

  const reasonBase = partial.reason.trim() || `Classified as ${severity} based on complaint context.`;
  const reason =
    partial.hasPhoto && !/photo/i.test(reasonBase)
      ? `${reasonBase} (Photo evidence attached — confidence boosted.)`
      : reasonBase;

  return {
    severity,
    slaHours,
    reason,
    confidence: Number(confidence.toFixed(2)),
    evidenceRequired,
    recommendedDepartment: partial.recommendedDepartment,
    recommendedDepartmentName: DEPT_NAMES[partial.recommendedDepartment] || DEPT_NAMES.GENERAL,
    suggestedPriority,
    evidencePolicy,
    ...(partial.matchedKeywords && partial.matchedKeywords.length > 0
      ? { matchedKeywords: partial.matchedKeywords }
      : {}),
    provider: partial.provider,
    modelUsed: partial.modelUsed,
    aiFailed: partial.aiFailed,
    ...(partial.fallbackReason ? { fallbackReason: partial.fallbackReason } : {}),
    analyzedAt: new Date().toISOString(),
  };
}

function hammingDistanceHex(a: string, b: string): number {
  if (!a || !b || a.length !== b.length) return 64;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    const x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    dist += ((x >> 3) & 1) + ((x >> 2) & 1) + ((x >> 1) & 1) + (x & 1);
  }
  return dist;
}

/**
 * Keyword-based fallback used when external AI services are unreachable, timed out, or disabled.
 * Always marks aiFailed: true so the admin dashboard and audit trail clearly surface degraded AI status.
 * Outputs exact matched keywords so citizens & officers see why CRITICAL/HIGH was triggered.
 */
function contextualFallbackSeverity(
  fullText: string,
  categoryHint: string | undefined,
  fallbackReason: string,
  hasPhoto = false
): SmartSeverityResult {
  const kw = detectKeywordSeverity(fullText, categoryHint);

  if (kw.severity === 'CRITICAL') {
    const conf = Math.min(0.9, 0.74 + Math.min(0.12, (kw.matchedKeywords.length - 1) * 0.06));
    return buildResultFromSeverity('CRITICAL', {
      reason: `Detected CRITICAL due to keywords: ${kw.matchedKeywords.join(', ')}. SLA set to 4 hours; photo evidence is mandatory.`,
      confidence: conf,
      recommendedDepartment: kw.department,
      provider: 'keyword-fallback',
      modelUsed: 'keyword-safety-rules-v2',
      aiFailed: true,
      fallbackReason,
      matchedKeywords: kw.matchedKeywords,
      hasPhoto,
    });
  }

  if (kw.severity === 'HIGH') {
    const conf = Math.min(0.86, 0.68 + Math.min(0.1, (kw.matchedKeywords.length - 1) * 0.06));
    return buildResultFromSeverity('HIGH', {
      reason: `Detected HIGH due to keywords: ${kw.matchedKeywords.join(', ')}. SLA set to 12 hours; photo evidence recommended.`,
      confidence: conf,
      recommendedDepartment: kw.department,
      provider: 'keyword-fallback',
      modelUsed: 'keyword-safety-rules-v2',
      aiFailed: true,
      fallbackReason,
      matchedKeywords: kw.matchedKeywords,
      hasPhoto,
    });
  }

  return buildResultFromSeverity('LOW', {
    reason: 'No critical or high-risk keywords detected — classified as LOW (SLA 48 hours). Officer can override if needed.',
    confidence: hasPhoto ? 0.62 : 0.55,
    recommendedDepartment: kw.department,
    provider: 'keyword-fallback',
    modelUsed: 'keyword-safety-rules-v2',
    aiFailed: true,
    fallbackReason,
    matchedKeywords: [],
    hasPhoto,
  });
}

// ============================================================================
// 1. Contextual AI Severity Classification (CRITICAL | HIGH | MEDIUM | LOW)
// ============================================================================

export async function classifyComplaintSeverity(input: {
  text: string;
  title?: string;
  description?: string;
  location?: string;
  category?: string;
  language?: string;
  hasPhoto?: boolean;
  photoCount?: number;
  _simulateAiFailure?: boolean; // Server-side test hook only
}): Promise<SmartSeverityResult> {
  const hasPhoto = Boolean(input.hasPhoto || (input.photoCount && input.photoCount > 0));
  const combined = [input.title, input.description, input.text]
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .join('\n')
    .trim();

  if (!combined) {
    return buildResultFromSeverity('LOW', {
      reason: 'Empty complaint text received; please describe the civic issue for accurate severity classification.',
      confidence: 0.3,
      recommendedDepartment: normalizeDept(input.category),
      provider: 'keyword-fallback',
      modelUsed: 'empty-input',
      aiFailed: true,
      fallbackReason: 'Missing complaint text',
      hasPhoto,
    });
  }

  const keywordCheck = detectKeywordSeverity(combined, input.category);

  if (input._simulateAiFailure) {
    return contextualFallbackSeverity(combined, input.category, 'Simulated AI outage for verification test', hasPhoto);
  }

  // Privacy Shield: never transmit whistleblower / protected complaints to external LLM APIs
  if (SecurityGuard.isProtectedComplaintText(combined)) {
    return buildResultFromSeverity('CRITICAL', {
      reason: 'Protected/sensitive complaint processed locally without external AI transmission. Flagged for authorised manual review.',
      confidence: 0.78,
      recommendedDepartment: 'GENERAL',
      provider: 'local_privacy_shield',
      modelUsed: 'privacy-shield-local',
      aiFailed: false,
      hasPhoto,
    });
  }

  const applyKeywordSafetyFloor = (
    aiSeverity: SmartSeverityLevel,
    aiReason: string,
    aiConfidence: number,
    aiDept: RecommendedDeptCode,
    provider: string,
    modelUsed: string
  ): SmartSeverityResult => {
    if (severityRank(keywordCheck.severity) > severityRank(aiSeverity) && keywordCheck.matchedKeywords.length > 0) {
      return buildResultFromSeverity(keywordCheck.severity, {
        reason: `Detected ${keywordCheck.severity} due to keywords: ${keywordCheck.matchedKeywords.join(', ')}. SLA set to ${SEVERITY_SLA_HOURS[keywordCheck.severity]} hours.`,
        confidence: Math.max(aiConfidence, keywordCheck.severity === 'CRITICAL' ? 0.8 : 0.72),
        recommendedDepartment: aiDept !== 'GENERAL' ? aiDept : keywordCheck.department,
        provider,
        modelUsed,
        aiFailed: false,
        matchedKeywords: keywordCheck.matchedKeywords,
        hasPhoto,
      });
    }
    return buildResultFromSeverity(aiSeverity, {
      reason: aiReason,
      confidence: aiConfidence,
      recommendedDepartment: aiDept,
      provider,
      modelUsed,
      aiFailed: false,
      matchedKeywords: keywordCheck.matchedKeywords,
      hasPhoto,
    });
  };

  const prompt = `You are the municipal grievance severity triage AI for JanSahayak AI (Maharashtra Nagarpalika).
Analyse the FULL CONTEXT of the citizen's complaint (English, Marathi, Hindi, or Romanized Marathi/Hindi).
Classify it into EXACTLY ONE of these four severity levels based on real-world danger, urgency, public impact, and safety context:

- "CRITICAL" (SLA 4 hours): emergency, danger to life, hospitalized, children sick, contaminated water, electric pole fallen, live wire, sewage overflow in hospital, bridge crack, roof collapse, fire, death risk, open manholes, pipeline bursts, or immediate threat to life/safety.
- "HIGH" (SLA 12 hours): major water leakage, road blocked, no water supply 2+ days, garbage near hospital, severe service disruption.
- "MEDIUM" (SLA 24 hours): moderate drainage blockages, garbage overflow, damaged roads/potholes, broken streetlights.
- "LOW" (SLA 48 hours): minor cleanliness issues, routine sweeping/trimming requests, cosmetic maintenance, non-urgent requests.

Return ONLY strict JSON:
{
  "severity": "CRITICAL" | "HIGH" | "MEDIUM" | "LOW",
  "reason": "1-2 concise sentences explaining the contextual reasoning",
  "confidence": 0.0 to 1.0,
  "evidenceRequired": true if CRITICAL else false,
  "recommendedDepartment": "PWD" | "WTR" | "SAN" | "SWM" | "ELE" | "GENERAL",
  "suggestedPriority": "IMMEDIATE" | "STANDARD" | "ROUTINE"
}

Complaint Details:
- Title/Text: "${combined.slice(0, 1500)}"
- Category hint: "${input.category || 'not specified'}"
- Location: "${input.location || 'not specified'}"
- Language: "${input.language || 'auto'}"
- Photo attached: ${hasPhoto ? 'yes' : 'no'}`;

  const errors: string[] = [];

  // Phase 1: Try live Google Gemini models across configured keys
  const { validKeys } = getConfiguredGeminiKeys();
  const geminiModels = getGeminiCandidateModels();

  for (const key of validKeys) {
    for (const model of geminiModels) {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${key}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.1,
              },
            }),
          }
        );
        clearTimeout(tid);
        if (!res.ok) {
          errors.push(`gemini:${model} HTTP ${res.status}`);
          if (res.status === 429 || res.status === 401 || res.status === 403) break; // Try next key
          continue;
        }
        const data = await res.json();
        const textOut = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!textOut) {
          errors.push(`gemini:${model} empty payload`);
          continue;
        }
        const parsed = parseJsonStrict(textOut);
        const severity = normalizeSeverity(parsed.severity || parsed.suggestedPriority);
        if (!severity) {
          errors.push(`gemini:${model} invalid severity '${parsed.severity}'`);
          continue;
        }
        return applyKeywordSafetyFloor(
          severity,
          String(parsed.reason || `Contextual AI classified this issue as ${severity}.`),
          typeof parsed.confidence === 'number' ? parsed.confidence : 0.88,
          normalizeDept(parsed.recommendedDepartment || input.category),
          'gemini',
          model
        );
      } catch (e: any) {
        clearTimeout(tid);
        errors.push(`gemini:${model} ${e?.name === 'AbortError' ? 'timeout' : e?.message || 'error'}`);
      }
    }
  }

  // Phase 2: Try OpenAI-compatible fallback providers (Mistral, OpenRouter, Groq, Grok)
  const fallbacks = getConfiguredFallbackProviders();
  for (const fp of fallbacks) {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(fp.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fp.apiKey}`,
          ...(fp.extraHeaders || {}),
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: fp.model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'Return ONLY valid JSON matching the requested schema.' },
            { role: 'user', content: prompt },
          ],
        }),
      });
      clearTimeout(tid);
      if (!res.ok) {
        errors.push(`${fp.name} HTTP ${res.status}`);
        continue;
      }
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content) {
        errors.push(`${fp.name} empty content`);
        continue;
      }
      const parsed = parseJsonStrict(content);
      const severity = normalizeSeverity(parsed.severity || parsed.suggestedPriority);
      if (!severity) {
        errors.push(`${fp.name} invalid severity`);
        continue;
      }
      return applyKeywordSafetyFloor(
        severity,
        String(parsed.reason || `Contextual AI classified this issue as ${severity}.`),
        typeof parsed.confidence === 'number' ? parsed.confidence : 0.85,
        normalizeDept(parsed.recommendedDepartment || input.category),
        fp.name,
        fp.model
      );
    } catch (e: any) {
      clearTimeout(tid);
      errors.push(`${fp.name} ${e?.name === 'AbortError' ? 'timeout' : e?.message || 'error'}`);
    }
  }

  return contextualFallbackSeverity(combined, input.category, errors.join('; ') || 'No live AI provider configured', hasPhoto);
}

// ============================================================================
// 2. AI Multimodal Image Verification + Duplicate Detection
// ============================================================================

async function loadImageBufferForVerification(input: {
  fileUrl?: string | null;
  fileBase64?: string | null;
  contentType?: string | null;
}): Promise<{ buffer: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' }> {
  if (input.fileBase64) {
    const parsed = parseAndValidateImagePayload(input.fileBase64, input.contentType || undefined);
    return { buffer: parsed.buffer, mime: parsed.detected.mime };
  }
  const url = String(input.fileUrl || '').trim();
  if (!url) {
    throw new Error('No image URL or payload supplied for verification.');
  }
  if (url.startsWith('data:')) {
    const parsed = parseAndValidateImagePayload(url, input.contentType || undefined);
    return { buffer: parsed.buffer, mime: parsed.detected.mime };
  }
  const localPath = resolveLocalEvidencePathFromUrl(url);
  if (localPath) {
    const buffer = fs.readFileSync(localPath);
    const ext = localPath.toLowerCase();
    const mime = ext.endsWith('.png')
      ? 'image/png'
      : ext.endsWith('.webp')
      ? 'image/webp'
      : 'image/jpeg';
    return { buffer, mime };
  }
  if (/^https:\/\//i.test(url)) {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`Could not fetch remote image (HTTP ${res.status}).`);
      const arr = await res.arrayBuffer();
      const buffer = Buffer.from(arr);
      const ct = (res.headers.get('content-type') || 'image/jpeg').toLowerCase();
      const mime = ct.includes('png') ? 'image/png' : ct.includes('webp') ? 'image/webp' : 'image/jpeg';
      return { buffer, mime };
    } finally {
      clearTimeout(tid);
    }
  }
  throw new Error('Unsupported evidence URL for verification.');
}

export async function verifyComplaintImage(input: {
  fileUrl?: string | null;
  fileBase64?: string | null;
  contentType?: string | null;
  complaintText: string;
  category?: string;
  severity?: SmartSeverityLevel;
  excludeComplaintId?: string;
  _simulateAiFailure?: boolean;
}): Promise<ImageVerificationResult> {
  const { buffer, mime } = await loadImageBufferForVerification(input);
  const sha256 = computeSha256(buffer);
  const perceptualHash = computePerceptualFingerprint(buffer);
  const dims = readImageDimensions(buffer, mime);
  const exif = mime === 'image/jpeg' ? parseJpegExifMeta(buffer) : { capturedAt: null, lat: null, lng: null };

  // 1. Exact & perceptual duplicate checks against PostgreSQL complaint_evidence
  let isDuplicate = false;
  const duplicateRefs: string[] = [];
  try {
    const exactMatches = await prisma.complaintEvidence.findMany({
      where: {
        sha256_hash: sha256,
        ...(input.excludeComplaintId ? { NOT: { complaint_id: input.excludeComplaintId } } : {}),
      },
      include: { complaint: { select: { complaint_id: true } } },
      take: 5,
    });
    if (exactMatches.length > 0) {
      isDuplicate = true;
      for (const m of exactMatches) {
        if (m.complaint?.complaint_id) duplicateRefs.push(m.complaint.complaint_id);
      }
    } else {
      const hashed = await prisma.complaintEvidence.findMany({
        where: {
          perceptual_hash: { not: null },
          ...(input.excludeComplaintId ? { NOT: { complaint_id: input.excludeComplaintId } } : {}),
        },
        select: { perceptual_hash: true, complaint: { select: { complaint_id: true } } },
        take: 120,
      });
      for (const h of hashed) {
        if (h.perceptual_hash && hammingDistanceHex(perceptualHash, h.perceptual_hash) <= 6) {
          isDuplicate = true;
          if (h.complaint?.complaint_id) duplicateRefs.push(`${h.complaint.complaint_id} (near-duplicate)`);
          break;
        }
      }
    }
  } catch (dbErr) {
    console.warn('[verifyComplaintImage] Duplicate lookup notice:', dbErr);
  }

  // Tiny / unreadable resolution heuristic (still lets Vision AI inspect unless unusable)
  const lowResolution = Boolean(
    dims.width !== null && dims.height !== null && (dims.width < 120 || dims.height < 120)
  );

  if (input._simulateAiFailure) {
    return {
      status: isDuplicate ? 'FAILED' : 'MANUAL_REVIEW',
      matchesComplaint: null,
      issueVisible: null,
      isBlurry: lowResolution ? true : null,
      isIrrelevant: null,
      isDuplicate,
      duplicateRefs,
      detectedSubject: 'AI Vision service unavailable',
      confidence: 0,
      reason: isDuplicate
        ? `Duplicate image detected (matches ${duplicateRefs.join(', ')}). AI Vision service was unavailable.`
        : 'AI Vision service temporarily unavailable — image saved and queued for manual officer verification.',
      sha256,
      perceptualHash,
      width: dims.width,
      height: dims.height,
      capturedAt: exif.capturedAt,
      exifLat: exif.lat,
      exifLng: exif.lng,
      provider: 'fallback',
      modelUsed: 'vision-unavailable',
      aiFailed: true,
      allowReupload: true,
      allowManualReview: true,
    };
  }

  // 2. Call Google Gemini Multimodal Vision API
  const visionPrompt = `You are a civic complaint evidence verification AI for JanSahayak AI (Maharashtra Nagarpalika).
Inspect the uploaded image and compare it carefully against the citizen's reported complaint.

Reported Complaint: "${(input.complaintText || '').slice(0, 1000)}"
Category: "${input.category || 'general civic issue'}"
Severity: "${input.severity || 'MEDIUM'}"

Check all four criteria honestly:
1. Does the image match the reported complaint context?
2. Is the reported civic issue clearly visible?
3. Is the image blurry, pitch dark, heavily distorted, or unreadable?
4. Is the image irrelevant (e.g., selfie, meme, screenshot of text, food, animal unrelated to complaint, solid color, blank page)?

Return ONLY valid JSON:
{
  "matchesComplaint": true/false,
  "issueVisible": true/false,
  "isBlurry": true/false,
  "isIrrelevant": true/false,
  "detectedSubject": "short 3-8 word description of what is actually in the photo",
  "confidence": 0.0 to 1.0,
  "reason": "1 concise sentence explaining the verification outcome"
}`;

  const base64Image = buffer.toString('base64');
  const { validKeys } = getConfiguredGeminiKeys();
  const geminiModels = getGeminiCandidateModels();
  const errors: string[] = [];

  let visionOut: any = null;
  let usedProvider = 'fallback';
  let usedModel = 'none';

  for (const key of validKeys) {
    for (const model of geminiModels) {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 14000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${key}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    { text: visionPrompt },
                    {
                      inline_data: {
                        mime_type: mime,
                        data: base64Image,
                      },
                    },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.1,
              },
            }),
          }
        );
        clearTimeout(tid);
        if (!res.ok) {
          errors.push(`gemini-vision:${model} HTTP ${res.status}`);
          if (res.status === 429 || res.status === 401 || res.status === 403) break;
          continue;
        }
        const data = await res.json();
        const textOut = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!textOut) {
          errors.push(`gemini-vision:${model} empty response`);
          continue;
        }
        visionOut = parseJsonStrict(textOut);
        usedProvider = 'gemini';
        usedModel = model;
        break;
      } catch (e: any) {
        clearTimeout(tid);
        errors.push(`gemini-vision:${model} ${e?.name === 'AbortError' ? 'timeout' : e?.message || 'error'}`);
      }
    }
    if (visionOut) break;
  }

  if (!visionOut) {
    // Phase 2: Try OpenRouter Vision fallback (supports image_url data URL)
    const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
    if (openRouterKey && openRouterKey !== 'mock') {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 14000);
      try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openRouterKey}`,
            'HTTP-Referer': process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
            'X-Title': 'JanSahayak AI',
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: (process.env.OPENROUTER_MODEL || 'openrouter/auto').trim() || 'openrouter/auto',
            temperature: 0.1,
            response_format: { type: 'json_object' },
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: visionPrompt },
                  {
                    type: 'image_url',
                    image_url: { url: `data:${mime};base64,${base64Image}` },
                  },
                ],
              },
            ],
          }),
        });
        clearTimeout(tid);
        if (res.ok) {
          const data = await res.json();
          const content = data?.choices?.[0]?.message?.content;
          if (content) {
            visionOut = parseJsonStrict(content);
            usedProvider = 'openrouter';
            usedModel = data?.model || 'openrouter/auto';
          }
        } else {
          errors.push(`openrouter-vision HTTP ${res.status}`);
        }
      } catch (e: any) {
        clearTimeout(tid);
        errors.push(`openrouter-vision ${e?.name === 'AbortError' ? 'timeout' : e?.message || 'error'}`);
      }
    }
  }

  if (!visionOut) {
    return {
      status: isDuplicate ? 'FAILED' : 'MANUAL_REVIEW',
      matchesComplaint: null,
      issueVisible: null,
      isBlurry: lowResolution ? true : null,
      isIrrelevant: null,
      isDuplicate,
      duplicateRefs,
      detectedSubject: 'Could not inspect via Vision AI',
      confidence: 0,
      reason: isDuplicate
        ? `Duplicate photo detected (matches ${duplicateRefs.join(', ')}). Please upload a fresh photo or request manual review.`
        : `Vision AI unavailable (${errors.slice(0, 2).join('; ') || 'no vision key'}). Image stored safely for manual officer verification.`,
      sha256,
      perceptualHash,
      width: dims.width,
      height: dims.height,
      capturedAt: exif.capturedAt,
      exifLat: exif.lat,
      exifLng: exif.lng,
      provider: 'fallback',
      modelUsed: 'vision-unavailable',
      aiFailed: true,
      allowReupload: true,
      allowManualReview: true,
    };
  }

  const matchesComplaint = Boolean(visionOut.matchesComplaint);
  const issueVisible = Boolean(visionOut.issueVisible);
  const isBlurry = Boolean(visionOut.isBlurry) || lowResolution;
  const isIrrelevant = Boolean(visionOut.isIrrelevant);
  const detectedSubject = String(visionOut.detectedSubject || 'Uploaded photo').slice(0, 140);
  const confidence = Math.max(0.1, Math.min(0.99, Number(visionOut.confidence) || 0.78));

  const failureReasons: string[] = [];
  if (isDuplicate) failureReasons.push(`Appears duplicated (matches ${duplicateRefs.join(', ')})`);
  if (isIrrelevant) failureReasons.push(`Irrelevant image (${detectedSubject})`);
  if (!matchesComplaint) failureReasons.push('Image does not match the reported complaint');
  if (!issueVisible) failureReasons.push('Reported issue is not clearly visible');
  if (isBlurry) failureReasons.push(lowResolution ? `Resolution too low (${dims.width}×${dims.height})` : 'Image is too blurry or dark');

  const status: ImageVerificationStatus =
    failureReasons.length > 0 ? 'FAILED' : confidence < 0.55 ? 'MANUAL_REVIEW' : 'VERIFIED';

  return {
    status,
    matchesComplaint,
    issueVisible,
    isBlurry,
    isIrrelevant,
    isDuplicate,
    duplicateRefs,
    detectedSubject,
    confidence: Number(confidence.toFixed(2)),
    reason:
      failureReasons.length > 0
        ? failureReasons.join('. ') + '.'
        : String(visionOut.reason || 'Image verified: matches complaint and issue is clearly visible.'),
    sha256,
    perceptualHash,
    width: dims.width,
    height: dims.height,
    capturedAt: exif.capturedAt,
    exifLat: exif.lat,
    exifLng: exif.lng,
    provider: usedProvider,
    modelUsed: usedModel,
    aiFailed: false,
    allowReupload: status !== 'VERIFIED',
    allowManualReview: status !== 'VERIFIED',
  };
}
