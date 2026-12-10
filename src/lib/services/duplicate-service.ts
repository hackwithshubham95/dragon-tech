// JanSahayak AI - Agent 04: Duplicate Detection & Root Incident Grouping Engine
// Core Principle:
// "Every citizen's complaint must remain individually identifiable, even when multiple
// complaints refer to the same underlying incident."
// Never silently drops, deletes, or merges citizen complaint records.

import { prisma } from '@/lib/prisma';
import { DETERMINISTIC_RULES_MODEL, recordAiSystemAudit } from './ai-audit';

export type DuplicateConfidenceBand =
  | 'UNLIKELY_DUPLICATE'
  | 'POSSIBLE_RELATIONSHIP'
  | 'STRONG_DUPLICATE_CANDIDATE'
  | 'VERY_STRONG_DUPLICATE_CANDIDATE';

export interface DuplicateThresholds {
  possible: number; // default 0.40
  strong: number; // default 0.65
  veryStrong: number; // default 0.85
}

export interface DuplicateFactorBreakdown {
  semantic_similarity: number; // 0..0.28
  geographic_proximity: number; // 0..0.28
  temporal_proximity: number; // 0..0.12
  category_similarity: number; // 0..0.16
  department_compatibility: number; // 0..0.08
  keyword_similarity: number; // 0..0.08
  distance_km: number | null;
  hours_apart: number;
  ward_only_match: boolean;
  similarity_method: 'GEMINI_EMBEDDING' | 'DETERMINISTIC_TRILINGUAL_NGRAM_FALLBACK';
}

export interface DuplicateMatchItem {
  id: string;
  complaint_id: string;
  category: string;
  location: string;
  status: string;
  department_id: string;
  department_name?: string;
  created_at: Date;
  similarity_score: number;
  confidence_band: DuplicateConfidenceBand;
  factor_breakdown: DuplicateFactorBreakdown;
  explanation: string;
  root_incident_id?: string | null;
  root_incident_code?: string | null;
}

export interface DuplicateDetectionResult {
  has_duplicates: boolean;
  confidence: number;
  confidence_band: DuplicateConfidenceBand;
  thresholds: DuplicateThresholds;
  time_window_days: number;
  similarity_method: 'GEMINI_EMBEDDING' | 'DETERMINISTIC_TRILINGUAL_NGRAM_FALLBACK';
  matched_complaints: DuplicateMatchItem[];
  uncertain_candidates: DuplicateMatchItem[];
  historical_duplicates: Array<{
    grievance_id: string;
    category: string;
    location: string;
    status: string;
    submission_date: Date | null;
    similarity_score: number;
    data_origin: string;
  }>;
  existing_root_incident: {
    id: string;
    incident_code: string;
    title: string;
  } | null;
  recommendation:
    | 'GROUP_UNDER_ROOT_INCIDENT'
    | 'FLAG_AS_POTENTIAL_DUPLICATE'
    | 'RETAIN_SEPARATE_FOR_REVIEW'
    | 'STANDALONE_NEW_CASE';
  explanation: string;
  no_silent_drops_guarantee: string;
}

const DEFAULT_THRESHOLDS: DuplicateThresholds = {
  possible: parseFloat(process.env.DUPLICATE_THRESHOLD_POSSIBLE || '0.40'),
  strong: parseFloat(process.env.DUPLICATE_THRESHOLD_STRONG || '0.65'),
  veryStrong: parseFloat(process.env.DUPLICATE_THRESHOLD_VERY_STRONG || '0.85'),
};

// Trilingual civic concept clusters for deterministic semantic matching
const SEMANTIC_CONCEPT_CLUSTERS: Record<string, string[]> = {
  WASTE_COLLECTION: ['garbage', 'waste', 'trash', 'bin', 'dump', 'litter', 'compactor', 'ghantagadi', 'कचरा', 'घंटागाडी', 'कचराकुंडी', 'साचला', 'कूड़ा', 'कचरा'],
  WATER_LEAK: ['water', 'pipe', 'pipeline', 'leak', 'leakage', 'burst', 'supply', 'पाणी', 'गळती', 'पाईप', 'पाइपलाइन', 'टंचाई', 'जल', 'पानी'],
  DRAINAGE: ['drain', 'drainage', 'gutter', 'sewage', 'wastewater', 'manhole', 'overflow', 'nallah', 'गटार', 'ड्रेनेज', 'सांडपाणी', 'मलनिस्सारण', 'नाला', 'तुंबली'],
  ROAD_POTHOLE: ['road', 'pothole', 'asphalt', 'footpath', 'sidewalk', 'culvert', 'रस्ता', 'खड्डा', 'खड्डे', 'डांबर', 'फूटपाथ', 'सड़क', 'गड्ढा'],
  STREETLIGHT_ELEC: ['streetlight', 'light', 'lamp', 'pole', 'wire', 'spark', 'electric', 'dark', 'पथदिवा', 'दिवा', 'दिवे', 'खांब', 'विजेची', 'तार', 'अंधार', 'बिजली'],
  CORRUPTION_VIGILANCE: ['bribe', 'corruption', 'extortion', 'hafta', 'लाच', 'भ्रष्टाचार', 'हप्ता', 'रिश्वत'],
  SAFETY_HARASSMENT: ['harassment', 'safety', 'women', 'child', 'threat', 'छेडछाड', 'धमकी', 'सुरक्षा'],
};

const GENERIC_LOCATION_TOKENS = new Set([
  'ward', 'area', 'near', 'opp', 'opposite', 'behind', 'front', 'road', 'street', 'lane',
  'nagar', 'chowk', 'city', 'municipal', 'nanded', 'maharashtra', 'exact', 'landmark',
  'not', 'specified', 'bus', 'stop', 'station', 'gate', 'market', 'corner', 'main',
  'प्रभाग', 'वार्ड', 'जवळ', 'समोर', 'मागे', 'रस्ता', 'गल्ली', 'चौक',
]);

function normalizeText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^\w\s\u0900-\u097F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text: string): string[] {
  return normalizeText(text)
    .split(' ')
    .filter((t) => t.length > 2);
}

function charNgrams(text: string, n = 3): Set<string> {
  const clean = normalizeText(text).replace(/\s+/g, '_');
  const grams = new Set<string>();
  if (clean.length < n) {
    if (clean) grams.add(clean);
    return grams;
  }
  for (let i = 0; i <= clean.length - n; i++) {
    grams.add(clean.slice(i, i + n));
  }
  return grams;
}

function jaccardSet(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  a.forEach((item) => {
    if (b.has(item)) intersection++;
  });
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function extractConcepts(text: string): Set<string> {
  const lower = (text || '').toLowerCase();
  const matched = new Set<string>();
  for (const [concept, keywords] of Object.entries(SEMANTIC_CONCEPT_CLUSTERS)) {
    if (keywords.some((kw) => lower.includes(kw))) {
      matched.add(concept);
    }
  }
  return matched;
}

function normalizeIndicDigitsDup(text: string): string {
  return (text || '').replace(/[०-९]/g, (ch) => String(ch.charCodeAt(0) - 0x0966));
}

function extractWardToken(location: string): string | null {
  const normalized = normalizeIndicDigitsDup(location || '');
  const m = normalized.match(/(?:ward|prabhag|प्रभाग|वार्ड)\s*(?:no\.?|क्र\.?)?\s*(\d+)/i);
  return m ? `WARD-${m[1]}` : null;
}

function isMissingLocation(location: string): boolean {
  const lower = (location || '').trim().toLowerCase();
  return (
    !lower ||
    lower.includes('not specified') ||
    lower.includes('unknown') ||
    lower === 'ward area' ||
    lower === 'nanded ward area' ||
    lower === 'municipal ward area'
  );
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? Math.max(0, Math.min(1, dot / denom)) : 0;
}

const EMBEDDING_CACHE_MAX = 300;
const EMBEDDING_CACHE_TTL_MS = 15 * 60_000;

const globalForEmbeddings = globalThis as unknown as {
  __jansahayakEmbeddingCache?: Map<string, { values: number[]; expiresAt: number }>;
};

const embeddingCache =
  globalForEmbeddings.__jansahayakEmbeddingCache || new Map<string, { values: number[]; expiresAt: number }>();
if (!globalForEmbeddings.__jansahayakEmbeddingCache) {
  globalForEmbeddings.__jansahayakEmbeddingCache = embeddingCache;
}

/**
 * Optional Gemini text-embedding lookup if a real Google AIza... key is configured
 * and ENABLE_EMBEDDINGS=true. Falls back transparently to deterministic similarity.
 */
async function tryFetchEmbedding(text: string): Promise<number[] | null> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.EMBEDDING_API_KEY;
  if (
    process.env.ENABLE_EMBEDDINGS !== 'true' ||
    !apiKey ||
    !apiKey.startsWith('AIza')
  ) {
    return null;
  }

  const normalizedKey = text.slice(0, 1000).trim().toLowerCase();
  const cached = embeddingCache.get(normalizedKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.values;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: 'models/text-embedding-004',
          content: { parts: [{ text: text.slice(0, 1000) }] },
        }),
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const values = Array.isArray(data?.embedding?.values) ? data.embedding.values : null;
    if (values) {
      if (embeddingCache.size >= EMBEDDING_CACHE_MAX) {
        const firstKey = embeddingCache.keys().next().value;
        if (firstKey) embeddingCache.delete(firstKey);
      }
      embeddingCache.set(normalizedKey, { values, expiresAt: Date.now() + EMBEDDING_CACHE_TTL_MS });
    }
    return values;
  } catch {
    return null;
  }
}

async function prefetchCandidateEmbeddings(
  texts: string[],
  concurrency = 6
): Promise<Map<string, number[] | null>> {
  const results = new Map<string, number[] | null>();
  const unique = Array.from(new Set(texts)).slice(0, 24);
  for (let i = 0; i < unique.length; i += concurrency) {
    const batch = unique.slice(i, i + concurrency);
    const batchResults = await Promise.all(batch.map((t) => tryFetchEmbedding(t)));
    batch.forEach((t, idx) => results.set(t, batchResults[idx]));
  }
  return results;
}

export class DuplicateService {
  static classifyConfidenceBand(
    score: number,
    thresholds: DuplicateThresholds = DEFAULT_THRESHOLDS
  ): DuplicateConfidenceBand {
    if (score >= thresholds.veryStrong) return 'VERY_STRONG_DUPLICATE_CANDIDATE';
    if (score >= thresholds.strong) return 'STRONG_DUPLICATE_CANDIDATE';
    if (score >= thresholds.possible) return 'POSSIBLE_RELATIONSHIP';
    return 'UNLIKELY_DUPLICATE';
  }

  static areDepartmentsCompatible(deptA: string, deptB: string, codeA?: string, codeB?: string): number {
    if (deptA && deptB && deptA === deptB) return 1.0;
    const pair = [codeA, codeB].sort().join(':');
    if (pair === 'SAN:SWM' || pair === 'PWD:WTR' || pair === 'D002:D003') return 0.5;
    return 0;
  }

  /**
   * Multi-factor duplicate detection across active complaints in configurable window
   * plus supporting evidence from 800-record historical dataset.
   */
  static async detectDuplicates(params: {
    department_id: string;
    category: string;
    location: string;
    description: string;
    latitude?: number | null;
    longitude?: number | null;
    referenceDate?: Date;
    currentComplaintId?: string;
    timeWindowDays?: number;
    thresholds?: Partial<DuplicateThresholds>;
    skipAudit?: boolean;
  }): Promise<DuplicateDetectionResult> {
    const {
      department_id,
      category,
      location,
      description,
      latitude = null,
      longitude = null,
      referenceDate = new Date(),
      currentComplaintId,
      timeWindowDays = parseInt(process.env.DUPLICATE_WINDOW_DAYS || '14', 10),
      thresholds: customThresholds,
    } = params;

    const thresholds: DuplicateThresholds = {
      ...DEFAULT_THRESHOLDS,
      ...customThresholds,
    };

    const cutoff = new Date(referenceDate.getTime() - timeWindowDays * 24 * 60 * 60 * 1000);

    // Fetch active candidates, target department, historical archive matches, and optional target embedding concurrently
    const [candidates, targetDept, histCandidates, targetEmbedding] = await Promise.all([
      prisma.complaint.findMany({
        where: {
          created_at: { gte: cutoff },
          status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] },
          ...(currentComplaintId ? { id: { not: currentComplaintId } } : {}),
        },
        include: {
          root_incident: true,
          department: { select: { id: true, name: true, code: true } },
        },
        orderBy: { created_at: 'desc' },
        take: 150,
      }),
      prisma.department.findUnique({
        where: { id: department_id },
        select: { id: true, code: true, name: true },
      }),
      prisma.mockGrievanceHistory
        .findMany({
          where: {
            OR: [{ category: { contains: category } }, { subcategory: { contains: category } }],
          },
          take: 60,
        })
        .catch((hErr) => {
          console.warn('Could not query mock_grievance_history for duplicates:', hErr);
          return [];
        }),
      tryFetchEmbedding(`${category}: ${description}`),
    ]);

    const targetNormText = normalizeText(`${category} ${description}`);
    const targetTokens = new Set(tokenize(`${description} ${category}`));
    const targetNgrams = charNgrams(`${category} ${description}`);
    const targetConcepts = extractConcepts(`${category} ${description}`);
    const targetWard = extractWardToken(location);
    const targetLocTokens = new Set(
      tokenize(location).filter((t) => !GENERIC_LOCATION_TOKENS.has(t))
    );
    const targetLocMissing = isMissingLocation(location);

    const similarityMethod: DuplicateDetectionResult['similarity_method'] = targetEmbedding
      ? 'GEMINI_EMBEDDING'
      : 'DETERMINISTIC_TRILINGUAL_NGRAM_FALLBACK';

    // Pre-fetch embeddings in bounded batches (concurrency=6) only for same-department/category candidates
    const candEmbeddingMap = targetEmbedding
      ? await prefetchCandidateEmbeddings(
          candidates
            .filter(
              (c) =>
                c.department_id === department_id ||
                c.category.toLowerCase().includes(category.toLowerCase()) ||
                category.toLowerCase().includes(c.category.toLowerCase())
            )
            .map((c) => `${c.category}: ${c.description}`)
        )
      : new Map<string, number[] | null>();

    const strongMatches: DuplicateMatchItem[] = [];
    const uncertainCandidates: DuplicateMatchItem[] = [];
    let linkedRootIncident: DuplicateDetectionResult['existing_root_incident'] = null;

    for (const cand of candidates) {
      const candText = `${cand.description} ${cand.original_text}`;
      const candNormText = normalizeText(`${cand.category} ${cand.description}`);

      // 1. Semantic similarity (0 .. 0.28)
      let semanticRaw = 0;
      if (targetEmbedding) {
        const candEmb = candEmbeddingMap.get(`${cand.category}: ${cand.description}`);
        if (candEmb) {
          semanticRaw = cosineSimilarity(targetEmbedding, candEmb);
        }
      }
      if (semanticRaw === 0) {
        const conceptOverlap = jaccardSet(targetConcepts, extractConcepts(`${cand.category} ${candText}`));
        const ngramOverlap = jaccardSet(targetNgrams, charNgrams(`${cand.category} ${cand.description}`));
        semanticRaw = Math.min(1, conceptOverlap * 0.55 + ngramOverlap * 0.65);
      }
      if (targetNormText && candNormText && targetNormText === candNormText) {
        semanticRaw = 1.0;
      }
      const semanticScore = parseFloat((semanticRaw * 0.28).toFixed(3));

      // 2. Geographic proximity (0 .. 0.28) — Ward-only guard enforced!
      let geoScore = 0;
      let distanceKm: number | null = null;
      let wardOnlyMatch = false;
      const candLocMissing = isMissingLocation(cand.location);

      if (!targetLocMissing && !candLocMissing) {
        if (
          latitude !== null &&
          longitude !== null &&
          cand.latitude !== null &&
          cand.longitude !== null
        ) {
          distanceKm = parseFloat(haversineKm(latitude, longitude, cand.latitude, cand.longitude).toFixed(3));
          if (distanceKm <= 0.15) geoScore = 0.28;
          else if (distanceKm <= 0.5) geoScore = 0.22;
          else if (distanceKm <= 1.5) geoScore = 0.13;
          else if (distanceKm <= 3.0) geoScore = 0.05;
        }

        if (geoScore === 0) {
          const candWard = extractWardToken(cand.location);
          const candLocTokens = new Set(
            tokenize(cand.location).filter((t) => !GENERIC_LOCATION_TOKENS.has(t))
          );

          if (normalizeText(cand.location) === normalizeText(location)) {
            geoScore = 0.28;
          } else if (targetWard && candWard && targetWard !== candWard) {
            // Explicitly different municipal wards without GPS proximity -> cannot be same spot
            geoScore = 0;
          } else {
            const locOverlap = jaccardSet(targetLocTokens, candLocTokens);
            if (locOverlap > 0) {
              geoScore = Math.min(0.26, 0.12 + locOverlap * 0.18);
            } else if (targetWard && candWard && targetWard === candWard) {
              // Ward-only match without specific locality/street/coordinate overlap:
              // explicitly capped so same ward alone never makes unrelated cases duplicates
              geoScore = 0.05;
              wardOnlyMatch = true;
            }
          }
        }
      }
      geoScore = parseFloat(geoScore.toFixed(3));

      // 3. Temporal proximity (0 .. 0.12)
      const hoursApart = Math.abs(referenceDate.getTime() - new Date(cand.created_at).getTime()) / (1000 * 3600);
      let temporalScore = 0;
      if (hoursApart <= 24) temporalScore = 0.12;
      else if (hoursApart <= 72) temporalScore = 0.09;
      else if (hoursApart <= 168) temporalScore = 0.06;
      else if (hoursApart <= timeWindowDays * 24) temporalScore = 0.03;

      // 4. Category similarity (0 .. 0.16)
      let categoryScore = 0;
      const catA = normalizeText(category);
      const catB = normalizeText(cand.category);
      if (catA && catB) {
        if (catA === catB) {
          categoryScore = 0.16;
        } else if (catA.includes(catB) || catB.includes(catA)) {
          categoryScore = 0.10;
        } else {
          const catConceptOverlap = jaccardSet(extractConcepts(catA), extractConcepts(catB));
          categoryScore = parseFloat((catConceptOverlap * 0.12).toFixed(3));
        }
      }

      // 5. Department compatibility (0 .. 0.08)
      const deptCompat = this.areDepartmentsCompatible(
        department_id,
        cand.department_id,
        targetDept?.code,
        cand.department?.code
      );
      const deptScore = parseFloat((deptCompat * 0.08).toFixed(3));

      // 6. Description & keyword overlap (0 .. 0.08)
      const candTokens = new Set(tokenize(`${candText} ${cand.category}`));
      const kwOverlap = jaccardSet(targetTokens, candTokens);
      const keywordScore = parseFloat((kwOverlap * 0.08).toFixed(3));

      let totalScore =
        semanticScore + geoScore + temporalScore + categoryScore + deptScore + keywordScore;

      // Guardrail: If category is completely unrelated (0) AND semantic similarity is low (<0.08),
      // cap total score below strong threshold so unrelated civic issues in same street don't cluster.
      if (categoryScore === 0 && semanticScore < 0.08) {
        totalScore = Math.min(totalScore, thresholds.possible - 0.02);
      }
      // Guardrail: If ONLY ward matched (no landmark/locality/coordinate overlap) and text isn't identical,
      // prevent false duplicate clustering across an entire ward.
      if (wardOnlyMatch && semanticRaw < 0.85) {
        totalScore = Math.min(totalScore, thresholds.strong - 0.05);
      }
      // Guardrail: If BOTH complaints specify non-missing locations and have ZERO geographic overlap
      // (different ward and different locality/coordinates), do not auto-cluster as strong duplicates.
      if (!targetLocMissing && !candLocMissing && geoScore === 0) {
        totalScore = Math.min(totalScore, thresholds.strong - 0.08);
      }

      const finalScore = parseFloat(Math.min(1.0, Math.max(0, totalScore)).toFixed(2));
      const band = this.classifyConfidenceBand(finalScore, thresholds);

      const breakdown: DuplicateFactorBreakdown = {
        semantic_similarity: semanticScore,
        geographic_proximity: geoScore,
        temporal_proximity: temporalScore,
        category_similarity: categoryScore,
        department_compatibility: deptScore,
        keyword_similarity: keywordScore,
        distance_km: distanceKm,
        hours_apart: parseFloat(hoursApart.toFixed(1)),
        ward_only_match: wardOnlyMatch,
        similarity_method: similarityMethod,
      };

      const explanation = this.buildExplanation(finalScore, band, breakdown, cand.complaint_id);

      const matchItem: DuplicateMatchItem = {
        id: cand.id,
        complaint_id: cand.complaint_id,
        category: cand.category,
        location: cand.location,
        status: cand.status,
        department_id: cand.department_id,
        department_name: cand.department?.name,
        created_at: cand.created_at,
        similarity_score: finalScore,
        confidence_band: band,
        factor_breakdown: breakdown,
        explanation,
        root_incident_id: cand.root_incident_id,
        root_incident_code: cand.root_incident?.incident_code || null,
      };

      if (finalScore >= thresholds.strong) {
        strongMatches.push(matchItem);
        if (cand.root_incident && !linkedRootIncident) {
          linkedRootIncident = {
            id: cand.root_incident.id,
            incident_code: cand.root_incident.incident_code,
            title: cand.root_incident.title,
          };
        }
      } else if (finalScore >= thresholds.possible) {
        uncertainCandidates.push(matchItem);
      }
    }

    strongMatches.sort((a, b) => b.similarity_score - a.similarity_score);
    uncertainCandidates.sort((a, b) => b.similarity_score - a.similarity_score);

    // Historical supporting evidence from pre-fetched 800-row mock_grievance_history
    const historicalDuplicates: DuplicateDetectionResult['historical_duplicates'] = [];
    for (const hist of histCandidates) {
      const histLoc = `${hist.broad_location_taluka || ''} ${hist.broad_location_locality || ''}`;
      const hLocOverlap = targetLocMissing
        ? 0
        : jaccardSet(targetLocTokens, new Set(tokenize(histLoc)));
      const hKwOverlap = jaccardSet(targetTokens, new Set(tokenize(hist.complaint_text || '')));
      const hScore = Math.min(1.0, 0.42 + hLocOverlap * 0.35 + hKwOverlap * 0.23);

      if (hScore >= 0.55) {
        historicalDuplicates.push({
          grievance_id: hist.grievance_id,
          category: hist.category,
          location:
            [hist.broad_location_taluka, hist.broad_location_locality].filter(Boolean).join(' - ') ||
            'Municipal Area',
          status: hist.status,
          submission_date: hist.submission_date,
          similarity_score: parseFloat(hScore.toFixed(2)),
          data_origin: hist.data_origin || 'SYNTHETIC_DEMO',
        });
      }
    }
    historicalDuplicates.sort((a, b) => b.similarity_score - a.similarity_score);

    const topMatch = strongMatches[0] || uncertainCandidates[0];
    const maxScore = topMatch ? topMatch.similarity_score : 0;
    const overallBand = this.classifyConfidenceBand(maxScore, thresholds);

    let recommendation: DuplicateDetectionResult['recommendation'] = 'STANDALONE_NEW_CASE';
    if (maxScore >= thresholds.veryStrong || strongMatches.length >= 2) {
      recommendation = 'GROUP_UNDER_ROOT_INCIDENT';
    } else if (strongMatches.length > 0) {
      recommendation = 'FLAG_AS_POTENTIAL_DUPLICATE';
    } else if (uncertainCandidates.length > 0) {
      recommendation = 'RETAIN_SEPARATE_FOR_REVIEW';
    }

    const explanation = topMatch
      ? topMatch.explanation
      : `No active duplicate complaints found within ${timeWindowDays}-day window (thresholds: possible≥${thresholds.possible}, strong≥${thresholds.strong}, veryStrong≥${thresholds.veryStrong}).`;

    const result: DuplicateDetectionResult = {
      has_duplicates: strongMatches.length > 0,
      confidence: maxScore,
      confidence_band: overallBand,
      thresholds,
      time_window_days: timeWindowDays,
      similarity_method: similarityMethod,
      matched_complaints: strongMatches,
      uncertain_candidates: uncertainCandidates,
      historical_duplicates: historicalDuplicates.slice(0, 5),
      existing_root_incident: linkedRootIncident,
      recommendation,
      explanation,
      no_silent_drops_guarantee:
        'No Silent Drops Guaranteed: Every citizen keeps an independent tracking token and receives individual status updates.',
    };

    if (!params.skipAudit) {
      await recordAiSystemAudit({
        action: 'AI_DUPLICATE_CHECK',
        agent: 'DUPLICATE_AGENT',
        model: similarityMethod === 'GEMINI_EMBEDDING' ? 'text-embedding' : DETERMINISTIC_RULES_MODEL,
        deterministic: similarityMethod !== 'GEMINI_EMBEDDING',
        confidence: maxScore,
        complaintId: currentComplaintId || null,
        reasoning: `Duplicate check (${recommendation}, method=${similarityMethod}): ${explanation}`,
        metadata: {
          similarity_method: similarityMethod,
          recommendation,
          matched_count: strongMatches.length,
          uncertain_count: uncertainCandidates.length,
        },
      });
    }

    return result;
  }

  private static buildExplanation(
    score: number,
    band: DuplicateConfidenceBand,
    b: DuplicateFactorBreakdown,
    candidateToken: string
  ): string {
    const parts: string[] = [];
    if (b.category_similarity >= 0.12) parts.push('matching category');
    if (b.semantic_similarity >= 0.15) parts.push('high semantic overlap');
    if (b.distance_km !== null) parts.push(`${b.distance_km} km apart`);
    else if (b.geographic_proximity >= 0.2) parts.push('same locality/landmark');
    else if (b.ward_only_match) parts.push('same ward only (location unconfirmed)');
    if (b.temporal_proximity >= 0.09) parts.push(`reported ${b.hours_apart}h apart`);
    if (b.department_compatibility >= 0.08) parts.push('same department');

    const pct = Math.round(score * 100);
    return `${pct}% match (${band}) with #${candidateToken}: ${parts.join(', ') || 'partial token similarity'}.`;
  }

  /**
   * Concurrency-safe RootIncident creation/reuse & DuplicateCandidateReview persistence.
   * Preserves every individual complaint record, status, and notification.
   */
  static async linkToRootIncident(params: {
    complaintId: string;
    departmentId: string;
    zoneId?: string | null;
    category: string;
    location: string;
    matchedComplaintIds: string[];
    actorId?: string;
    detectionResult?: DuplicateDetectionResult;
  }) {
    const {
      complaintId,
      departmentId,
      zoneId,
      category,
      location,
      matchedComplaintIds,
      actorId,
      detectionResult,
    } = params;

    const allInvolvedIds = Array.from(new Set([complaintId, ...matchedComplaintIds]));
    const normalizedTitle = `Clustered Incident: ${category} at ${location}`;

    // Retry loop protects against concurrent RootIncident creation collisions
    let rootIncident: any = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        rootIncident = await prisma.$transaction(async (tx) => {
          // 1. Check if any involved complaint is already linked to a RootIncident
          const existing = await tx.rootIncident.findFirst({
            where: {
              OR: [
                { complaints: { some: { id: { in: allInvolvedIds } } } },
                {
                  department_id: departmentId,
                  status: 'ACTIVE',
                  title: normalizedTitle,
                },
              ],
            },
          });

          let incident = existing;
          if (!incident) {
            const totalIncidents = await tx.rootIncident.count();
            const codeNumber = (1000 + totalIncidents + 1 + attempt).toString();
            const incidentCode = `INC-${codeNumber}`;

            incident = await tx.rootIncident.create({
              data: {
                incident_code: incidentCode,
                title: normalizedTitle,
                description: `Grouped civic event across multiple citizen reports in ${location}. Individual complaint tokens preserved.`,
                department_id: departmentId,
                zone_id: zoneId || null,
                status: 'ACTIVE',
              },
            });
          }

          // 2. Link current complaint without overwriting or deleting its own record/status
          await tx.complaint.update({
            where: { id: complaintId },
            data: { root_incident_id: incident.id },
          });

          // 3. Link matched complaints that do not yet belong to a root incident
          if (matchedComplaintIds.length > 0) {
            await tx.complaint.updateMany({
              where: { id: { in: matchedComplaintIds }, root_incident_id: null },
              data: { root_incident_id: incident.id },
            });

            for (const matchedId of matchedComplaintIds) {
              if (matchedId === complaintId) continue;
              const existingRel = await tx.complaintRelation.findFirst({
                where: {
                  OR: [
                    { parent_complaint_id: matchedId, related_complaint_id: complaintId },
                    { parent_complaint_id: complaintId, related_complaint_id: matchedId },
                  ],
                },
              });

              if (!existingRel) {
                await tx.complaintRelation.create({
                  data: {
                    parent_complaint_id: matchedId,
                    related_complaint_id: complaintId,
                    relation_type: 'DUPLICATE',
                  },
                });
              }

              const matchMeta = detectionResult?.matched_complaints.find((m) => m.id === matchedId);
              await tx.duplicateCandidateReview.upsert({
                where: {
                  source_complaint_id_candidate_complaint_id: {
                    source_complaint_id: complaintId,
                    candidate_complaint_id: matchedId,
                  },
                },
                update: {
                  root_incident_id: incident.id,
                  similarity_score: matchMeta?.similarity_score ?? detectionResult?.confidence ?? 0.85,
                  confidence_band: matchMeta?.confidence_band ?? 'STRONG_DUPLICATE_CANDIDATE',
                  status: 'CONFIRMED_DUPLICATE',
                },
                create: {
                  source_complaint_id: complaintId,
                  candidate_complaint_id: matchedId,
                  root_incident_id: incident.id,
                  similarity_score: matchMeta?.similarity_score ?? detectionResult?.confidence ?? 0.85,
                  confidence_band: matchMeta?.confidence_band ?? 'STRONG_DUPLICATE_CANDIDATE',
                  factor_breakdown_json: matchMeta
                    ? JSON.stringify(matchMeta.factor_breakdown)
                    : null,
                  explanation:
                    matchMeta?.explanation ||
                    `Auto-clustered under Root Incident #${incident.incident_code}.`,
                  status: 'CONFIRMED_DUPLICATE',
                },
              });
            }
          }

          return incident;
        });
        break;
      } catch (err: any) {
        if (err?.code === 'P2002' && attempt < 2) {
          continue; // Retry if concurrent incident_code collided
        }
        throw err;
      }
    }

    // Record audit event outside transaction
    if (rootIncident) {
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaintId,
          event_type: 'ROOT_INCIDENT_LINKED',
          actor_id: actorId || null,
          actor_role: 'AGENT_04_DUPLICATE_ENGINE',
          payload_json: JSON.stringify({
            root_incident_id: rootIncident.id,
            root_incident_code: rootIncident.incident_code,
            linked_count: matchedComplaintIds.length + 1,
          }),
          description: `Linked to Root Incident #${rootIncident.incident_code} (${matchedComplaintIds.length} related complaints in area). Individual citizen complaint token preserved.`,
        },
      });
    }

    return rootIncident;
  }

  /**
   * Persists uncertain duplicate matches (0.40 - 0.84) for authorized staff review
   * without merging or altering the citizen complaints.
   */
  static async recordUncertainCandidatesForReview(params: {
    complaintId: string;
    candidates: DuplicateMatchItem[];
  }) {
    const { complaintId, candidates } = params;
    for (const cand of candidates.slice(0, 5)) {
      if (cand.id === complaintId) continue;
      await prisma.duplicateCandidateReview.upsert({
        where: {
          source_complaint_id_candidate_complaint_id: {
            source_complaint_id: complaintId,
            candidate_complaint_id: cand.id,
          },
        },
        update: {
          similarity_score: cand.similarity_score,
          confidence_band: cand.confidence_band,
          factor_breakdown_json: JSON.stringify(cand.factor_breakdown),
          explanation: cand.explanation,
        },
        create: {
          source_complaint_id: complaintId,
          candidate_complaint_id: cand.id,
          root_incident_id: cand.root_incident_id || null,
          similarity_score: cand.similarity_score,
          confidence_band: cand.confidence_band,
          factor_breakdown_json: JSON.stringify(cand.factor_breakdown),
          explanation: cand.explanation,
          status: 'PENDING_REVIEW',
        },
      });
    }
  }

  /**
   * Authorized staff decision on an uncertain duplicate candidate pair.
   */
  static async reviewDuplicateCandidate(params: {
    reviewId: string;
    decision: 'CONFIRMED_DUPLICATE' | 'MARKED_SEPARATE';
    reviewerId: string;
    notes?: string;
  }) {
    const { reviewId, decision, reviewerId, notes } = params;
    const review = await prisma.duplicateCandidateReview.findUnique({
      where: { id: reviewId },
      include: { source_complaint: true, candidate_complaint: true },
    });
    if (!review) {
      throw new Error('Duplicate candidate review record not found');
    }

    let rootIncident = null;
    if (decision === 'CONFIRMED_DUPLICATE') {
      rootIncident = await this.linkToRootIncident({
        complaintId: review.source_complaint_id,
        departmentId: review.source_complaint.department_id,
        zoneId: review.source_complaint.zone_id,
        category: review.source_complaint.category,
        location: review.source_complaint.location,
        matchedComplaintIds: [review.candidate_complaint_id],
        actorId: reviewerId,
      });
    }

    const updated = await prisma.duplicateCandidateReview.update({
      where: { id: reviewId },
      data: {
        status: decision,
        root_incident_id: rootIncident?.id || review.root_incident_id,
        reviewed_by_id: reviewerId,
        review_notes: notes || `Reviewed as ${decision}`,
        reviewed_at: new Date(),
      },
    });

    await prisma.auditLog.create({
      data: {
        user_id: reviewerId,
        action: `DUPLICATE_REVIEW_${decision}`,
        entity_type: 'DuplicateCandidateReview',
        entity_id: reviewId,
        new_values: JSON.stringify({
          source: review.source_complaint.complaint_id,
          candidate: review.candidate_complaint.complaint_id,
          root_incident_code: rootIncident?.incident_code || null,
          notes,
        }),
      },
    });

    return { review: updated, rootIncident };
  }

  /**
   * Cascades a status & resolution update on a RootIncident to ALL linked complaints individually.
   * Zero silent drops: every citizen retains their tracking token and receives personal alerts.
   */
  static async cascadeUpdateRootIncident(params: {
    rootIncidentId: string;
    incidentStatus?: string;
    updateMessage: string;
    actorId?: string;
  }) {
    const { rootIncidentId, incidentStatus, updateMessage, actorId } = params;

    const rootIncident = await prisma.rootIncident.findUnique({
      where: { id: rootIncidentId },
      include: {
        complaints: {
          include: { citizen: true, department: true },
        },
      },
    });

    if (!rootIncident) {
      throw new Error(`Root incident ${rootIncidentId} not found.`);
    }

    if (incidentStatus) {
      await prisma.rootIncident.update({
        where: { id: rootIncident.id },
        data: { status: incidentStatus },
      });
    }

    const notifiedTokens: string[] = [];

    for (const complaint of rootIncident.complaints) {
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          actor_id: actorId || null,
          event_type: 'ROOT_INCIDENT_CLUSTER_UPDATE',
          actor_role: 'DUPLICATE_CLUSTERING_AGENT',
          description: `[Cluster ${rootIncident.incident_code}] Individual update for #${complaint.complaint_id}: ${updateMessage}`,
          payload_json: JSON.stringify({
            root_incident_code: rootIncident.incident_code,
            preserved_token: complaint.complaint_id,
            incident_status: incidentStatus || rootIncident.status,
          }),
        },
      });

      await prisma.notification.create({
        data: {
          user_id: complaint.citizen_id,
          complaint_id: complaint.id,
          title: `Cluster Update for #${complaint.complaint_id} (${rootIncident.incident_code})`,
          message: updateMessage,
          channel: 'WEB',
          delivery_status: 'DELIVERED',
        },
      });

      notifiedTokens.push(complaint.complaint_id);
    }

    return {
      incident: rootIncident,
      updatedCount: notifiedTokens.length,
      notifiedTokens,
      notificationsDispatched: notifiedTokens.length,
      guarantee: 'NO_SILENT_DROPS: All linked citizen tracking numbers retained and notified individually.',
    };
  }
}
