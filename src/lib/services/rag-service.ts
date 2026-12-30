// JanSahayak AI - RAG Case Memory Service
// Retrieves top 3 similar historical grievance cases with past resolutions, resolution times,
// and similarity scores to assist municipal officers with precedent and decision context.
// NOTE: Historical cases are supporting evidence only; system never blindly copies past decisions.

import { prisma } from '@/lib/prisma';
import { DETERMINISTIC_RULES_MODEL, recordAiSystemAudit } from './ai-audit';
import {
  generateDenseEmbedding,
  maskEmbeddingInput,
  validateEmbeddingModelConfig,
} from './embedding-service';
import { defaultVectorStore, VectorStore } from './vector-store';

const RAG_ARCHIVE_CACHE_TTL_MS = 5 * 60_000;

const TRILINGUAL_CONCEPT_REGEXES: Array<{ tag: string; regex: RegExp }> = [
  { tag: 'WATER_LEAK', regex: /pipe|pipeline|leak|burst|पाइप|पाईप|गळती|गळत|रिसाव|फुटल|फूट/i },
  { tag: 'WATER_CONTAM', regex: /contaminated|dirty water|polluted water|दूषित|गढूळ|गंदा पानी|मटमैला|पिवळे पाणी|दुर्गंधी.*पाणी|बदबूदार.*पानी/i },
  { tag: 'WATER_SUPPLY', regex: /water supply|no water|irregular water|low pressure|पाणीपुरवठा|जलापूर्ति|पाणी येत नाही|नळाला पाणी|पानी नहीं|टंचाई|किल्लत/i },
  { tag: 'DRAINAGE', regex: /drain|drainage|sewage|gutter|manhole|गटार|गटारे|गटर|नाली|सांडपाणी|गंदा पानी|चेंबर|नाला|तुंब|जाम|मैनहोल/i },
  { tag: 'WASTE', regex: /waste|garbage|trash|dumping|compactor|कचरा|कूड़ा|घंटागाडी|कचरा गाड़ी|डम्पिंग|कचराकुंडी/i },
  { tag: 'ROADS', regex: /road|pothole|asphalt|footpath|रस्ता|रस्ते|सड़क|खड्डा|खड्डे|गड्ढा|गड्ढे|फूटपाथ|फुटपाथ/i },
  { tag: 'STREETLIGHT', regex: /streetlight|lamp|dark street|पथदिवा|पथदिवे|स्ट्रीट लाइट|दिवा|दिवे|बत्ती|काळोख|अंधेरा/i },
  { tag: 'ELECTRIC_HAZARD', regex: /exposed wire|spark|shock|electric|विजेची तार|बिजली|शॉक|ठिणग्या|चिंगारी|करंट|खांब|खंभा|खंभे/i },
  { tag: 'HEALTH_SANITATION', regex: /toilet|urinal|dispensary|phc|mosquito|शौचालय|दवाखाना|अस्पताल|आरोग्य|डास|मच्छर/i },
  { tag: 'CORRUPTION_SENSITIVE', regex: /bribe|corruption|harassment|threat|लाच|भ्रष्टाचार|रिश्वत|घूस|छेडछाड|धमकी/i },
];

function extractConceptTags(text: string): Set<string> {
  const tags = new Set<string>();
  for (const entry of TRILINGUAL_CONCEPT_REGEXES) {
    if (entry.regex.test(text)) tags.add(entry.tag);
  }
  return tags;
}

function tokenizeCivicText(text: string): Set<string> {
  const tokens = (text || '')
    .toLowerCase()
    .replace(/[^\w\s\u0900-\u097F]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);
  return new Set(tokens);
}

/**
 * Builds an L2-normalized sparse embedding vector combining word tokens,
 * character trigrams, and cross-lingual civic concept dimensions for Vector RAG.
 */
function buildNormalizedSparseVector(
  text: string,
  tokens: Set<string>,
  concepts: Set<string>
): Map<string, number> {
  const vec = new Map<string, number>();
  const addWeight = (dim: string, weight: number) => {
    vec.set(dim, (vec.get(dim) || 0) + weight);
  };

  tokens.forEach((tok) => {
    addWeight(`w:${tok}`, 1.0);
  });

  concepts.forEach((tag) => {
    addWeight(`c:${tag}`, 2.5);
  });

  const clean = (text || '').toLowerCase().replace(/[^a-z0-9\u0900-\u097F]/g, '');
  const maxChars = Math.min(clean.length, 240);
  for (let i = 0; i <= maxChars - 3; i++) {
    addWeight(`g:${clean.slice(i, i + 3)}`, 0.35);
  }

  let normSq = 0;
  vec.forEach((val) => {
    normSq += val * val;
  });
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    vec.forEach((val, key) => {
      vec.set(key, val / norm);
    });
  }
  return vec;
}

function sparseCosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  smaller.forEach((val, key) => {
    const other = larger.get(key);
    if (other !== undefined) {
      dot += val * other;
    }
  });
  return Math.max(0, Math.min(1, dot));
}

interface IndexedArchiveCase {
  grievance_id: string;
  category_id: string | null;
  complaint_text: string;
  category: string;
  subcategory: string | null;
  itemCategory: string;
  itemSubcat: string;
  itemLoc: string;
  itemLocality: string;
  locationZone: string;
  previous_resolution: string;
  resolutionHours: number;
  tokenSet: Set<string>;
  conceptTags: Set<string>;
  sparseVec: Map<string, number>;
}

const globalForRag = globalThis as unknown as {
  __jansahayakRagIndex?: { items: IndexedArchiveCase[]; expiresAt: number };
};

export interface RetrievedHistoricalCase {
  case_id: string;
  category: string;
  location_zone: string;
  original_issue: string;
  previous_resolution: string;
  previous_resolution_time_hours: number;
  similarity_score: number;
  relevance_reason: string;
  matched_text_excerpt?: string;
  retrieval_mode?: 'DENSE_SQLITE_COSINE' | 'SPARSE_FALLBACK';
  vector_store_backend?: 'SQLITE_IN_PROCESS_COSINE' | 'IN_MEMORY_SPARSE_FALLBACK';
  embedding_model?: string;
  fallback_reason?: string | null;
  data_origin?: string;
  similarity_breakdown?: {
    category_match_pct: number;
    locality_match_pct: number;
    keyword_overlap_pct: number;
    vector_cosine_pct?: number;
    total_match_pct: number;
  };
}

export interface SynthesizedSopRecommendation {
  recommended_action: string;
  recommended_equipment: string;
  recommended_materials: string;
  estimated_duration_hours: number;
  estimated_cost_inr: number;
  approval_gate_warning: boolean;
  approval_gate_reason?: string;
  panchnama_required: boolean;
}

/**
 * Curated repository of historical municipal grievance precedents
 * representing realistic Maharashtra Nagarpalika resolved cases.
 */
const HISTORICAL_PRECEDENTS: Array<{
  case_id: string;
  category: string;
  department_code: string;
  location_zone: string;
  keywords: string[];
  original_issue: string;
  previous_resolution: string;
  previous_resolution_time_hours: number;
}> = [
    {
      case_id: 'MH-MC-2025-00109',
      category: 'Garbage not collected',
      department_code: 'SWM',
      location_zone: 'Ward 1 (Shivaji Nagar)',
      keywords: ['garbage', 'कचरा', 'घंटागाडी', 'lane', 'street', 'collection', 'waste'],
      original_issue: 'Door to door waste collection vehicle skipped street for 3 consecutive days.',
      previous_resolution: 'Dispatched secondary compactor vehicle MH-20-AQ-4412. Area swept and lime powder spread. Driver re-routed.',
      previous_resolution_time_hours: 14.5,
    },
    {
      case_id: 'MH-MC-2025-00144',
      category: 'Overflowing garbage bin',
      department_code: 'SWM',
      location_zone: 'Ward 2 (Kranti Chowk)',
      keywords: ['overflowing', 'bin', 'कचराकुंडी', 'साचला', 'market', 'चौक', 'stray animals'],
      original_issue: 'Community bin near market overflowing on roadway with cattle scattering waste.',
      previous_resolution: 'Dumper placer truck cleared 2.4 MT accumulated waste. Bin washed with detergent and disinfectant.',
      previous_resolution_time_hours: 8.0,
    },
    {
      case_id: 'MH-MC-2025-00215',
      category: 'Illegal garbage dumping',
      department_code: 'SWM',
      location_zone: 'Ward 5 (MIDC Industrial Area)',
      keywords: ['illegal', 'dumping', 'अवैध कचरा', 'commercial', 'debris', 'बायोमेडिकल', 'कचरा'],
      original_issue: 'Unidentified commercial trucks dumping commercial packaging and industrial scrap in open municipal plot.',
      previous_resolution: 'Sanitary Inspector conducted site panchnama. Commercial waste removed with JCB. Notice issued to surrounding vendors. Signboard installed.',
      previous_resolution_time_hours: 36.0,
    },
    {
      case_id: 'MH-MC-2025-00318',
      category: 'Water pipeline leakage',
      department_code: 'WTR',
      location_zone: 'Ward 4 (Railway Station Road)',
      keywords: ['water', 'leakage', 'पाणी', 'गळती', 'pipeline', 'pipe', 'burst', 'रस्त्यावर पाणी'],
      original_issue: 'Cast iron potable water distribution pipe ruptured, causing severe street flooding and low water pressure.',
      previous_resolution: 'Feeder valve isolated. PWD road cut made; replaced 4m cracked CI pipe with 150mm DI pipe and collar clamp. Supply restored.',
      previous_resolution_time_hours: 12.0,
    },
    {
      case_id: 'MH-MC-2025-00389',
      category: 'No water supply',
      department_code: 'WTR',
      location_zone: 'Ward 3 (Cidco Colony)',
      keywords: ['no water', 'पाणी नाही', 'टंचाई', 'low pressure', 'booster', 'flow'],
      original_issue: 'No municipal water received for 48 hours in elevated residential pockets.',
      previous_resolution: 'Discovered air lock in secondary distribution manifold. Bleed valves opened, booster pump re-primed, and emergency 10,000L municipal tankers deployed.',
      previous_resolution_time_hours: 9.5,
    },
    {
      case_id: 'MH-MC-2025-00442',
      category: 'Drain blockage',
      department_code: 'SAN',
      location_zone: 'Ward 1 (Old City Bazaar)',
      keywords: ['drain', 'blockage', 'गटार', 'तुंबले', 'plastic', 'stormwater', 'nallah'],
      original_issue: 'Underground masonry stormwater gutter jammed with silt and single-use plastic waste.',
      previous_resolution: 'Sanitation squad deployed vacuum suction jetting machine. 120 meters of drain de-silted and cleared.',
      previous_resolution_time_hours: 18.0,
    },
    {
      case_id: 'MH-MC-2025-00499',
      category: 'Wastewater overflow',
      department_code: 'SAN',
      location_zone: 'Ward 6 (Garkheda Parisar)',
      keywords: ['wastewater', 'sewage', 'मलनिस्सारण', 'manhole', 'overflow', 'दुर्गंधी'],
      original_issue: 'Sewage overflowing through public manhole covers onto primary school entrance.',
      previous_resolution: 'Emergency jetting unit removed cloth debris obstruction. Manhole replaced with heavy-duty ductile iron cover and chlorinated.',
      previous_resolution_time_hours: 6.5,
    },
    {
      case_id: 'MH-MC-2025-00512',
      category: 'Road damage or pothole',
      department_code: 'PWD',
      location_zone: 'Ward 5 (Bypass Highway)',
      keywords: ['road', 'pothole', 'रस्ता', 'खड्डा', 'accident', 'डांबर', 'tar'],
      original_issue: 'Deep 3-foot pothole cluster formed after monsoon downpour, causing vehicular skidding.',
      previous_resolution: 'Cold-mix asphalt patch work carried out. Compacted using mechanical vibratory roller. Reflector cones placed.',
      previous_resolution_time_hours: 28.0,
    },
    {
      case_id: 'MH-MC-2025-00620',
      category: 'Streetlight not working',
      department_code: 'ELE',
      location_zone: 'Ward 3 (Shivaji Nagar Sector B)',
      keywords: ['streetlight', 'light', 'दिवे', 'अंधार', 'bulb', 'fused', 'led'],
      original_issue: 'Cluster of 5 streetlamps non-functional, leaving entire residential street in dark.',
      previous_resolution: 'Replaced faulty 70W LED fixtures, repaired burnt junction fuse, and recalibrated automatic timer panel.',
      previous_resolution_time_hours: 16.0,
    },
    {
      case_id: 'MH-MC-2025-00677',
      category: 'Dangerous or leaning pole',
      department_code: 'ELE',
      location_zone: 'Ward 6 (Zilla Parishad Road)',
      keywords: ['pole', 'leaning', 'खांब', 'झुकला', 'electric', 'wire', 'sparks', 'धोका'],
      original_issue: 'Electric pole tilted 30 degrees after truck collision with sagging live conductors.',
      previous_resolution: 'Power shutdown coordinated with MSEDCL. Pole straightened and re-concreted at base with stay-wire tensioners. Line re-sagged.',
      previous_resolution_time_hours: 4.5,
    },
  ];

export class RagCaseMemoryService {
  /**
   * Searches for the top 3 similar historical grievance cases.
   * Leverages the 800-record HackFusion synthetic dataset (mock_grievance_history table)
   * preserved with original grievance IDs (GRV-00001..GRV-00800) and labeled SYNTHETIC_DEMO.
   * Falls back to curated ULB historical precedents if database table is unavailable.
   * NOTE: Historical cases are supporting evidence only; system never blindly copies past decisions.
   */
  static async searchSimilarCases(query: {
    text: string;
    category?: string;
    categoryId?: string;
    location?: string;
    limit?: number;
    complaintId?: string;
    complaintToken?: string;
    isProtected?: boolean;
    skipAudit?: boolean;
    vectorStore?: VectorStore;
  }): Promise<RetrievedHistoricalCase[]> {
    const {
      text,
      category,
      categoryId,
      location,
      limit = 3,
      complaintId,
      complaintToken,
      isProtected,
      skipAudit,
      vectorStore = defaultVectorStore,
    } = query;
    const lowerText = (text || '').toLowerCase();
    const lowerCategory = (category || '').toLowerCase();
    const lowerLoc = (location || '').toLowerCase();
    const targetCatId = (categoryId || '').toUpperCase();

    const queryTokens = tokenizeCivicText(lowerText);
    const queryConcepts = extractConceptTags(`${text || ''} ${category || ''}`);
    const queryVec = buildNormalizedSparseVector(`${category || ''} ${text || ''}`, queryTokens, queryConcepts);

    // -----------------------------------------------------------------------
    // 1. DENSE VECTOR SEARCH PATH (Persistent SQLite + In-Process Cosine)
    // -----------------------------------------------------------------------
    const embValidation = validateEmbeddingModelConfig(process.env.EMBEDDING_MODEL);
    let fallbackReason: string | null = embValidation.valid ? null : embValidation.reason || 'Invalid EMBEDDING_MODEL';

    if (embValidation.valid) {
      try {
        const denseQueryInput = maskEmbeddingInput(`${category || ''} ${text || ''} ${location || ''}`);
        const embeddedCount = await vectorStore.countEmbeddings('HISTORY', embValidation.model);
        if (embeddedCount > 0) {
          const queryEmb = await generateDenseEmbedding(denseQueryInput, { vectorStore, isProtected });
          if (queryEmb.embedding && queryEmb.embedding.length > 0) {
            const denseHits = await vectorStore.searchSimilar(queryEmb.embedding, {
              sourceType: 'HISTORY',
              model: embValidation.model,
              topK: Math.max(limit * 3, 10),
            });

            if (denseHits.length > 0) {
              const hitIds = denseHits.map((h) => h.sourceId);
              const matchedDbRows = await prisma.mockGrievanceHistory.findMany({
                where: { grievance_id: { in: hitIds } },
              });
              const rowById = new Map(matchedDbRows.map((r) => [r.grievance_id, r]));
              const denseResults: RetrievedHistoricalCase[] = [];

              for (const hit of denseHits) {
                const row = rowById.get(hit.sourceId);
                if (!row) continue;
                let resolutionHours = 24;
                if (row.submission_date && row.resolution_date) {
                  resolutionHours = Math.max(
                    1,
                    Math.round((row.resolution_date.getTime() - row.submission_date.getTime()) / (1000 * 3600))
                  );
                } else if (row.sla_days) {
                  resolutionHours = row.sla_days * 24;
                }
                const locationZone =
                  [row.broad_location_taluka, row.broad_location_locality].filter(Boolean).join(' - ') ||
                  'Maharashtra Municipal Area';
                const excerpt = hit.maskedText.slice(0, 120);
                const cosinePct = Math.round(hit.similarity * 100);
                const catBoost = targetCatId && row.category_id === targetCatId ? 0.08 : 0;
                const finalScore = parseFloat(Math.min(0.99, Math.max(0.1, hit.similarity + catBoost)).toFixed(2));

                denseResults.push({
                  case_id: row.grievance_id,
                  category: row.category + (row.subcategory ? ` (${row.subcategory})` : ''),
                  location_zone: locationZone,
                  original_issue: row.complaint_text,
                  previous_resolution:
                    row.resolution_text ||
                    (row.status === 'Resolved'
                      ? 'Standard field resolution executed by municipal department crew.'
                      : 'Under active field inspection by municipal department.'),
                  previous_resolution_time_hours: resolutionHours,
                  similarity_score: finalScore,
                  matched_text_excerpt: excerpt,
                  retrieval_mode: 'DENSE_SQLITE_COSINE',
                  vector_store_backend: 'SQLITE_IN_PROCESS_COSINE',
                  embedding_model: embValidation.model,
                  fallback_reason: null,
                  similarity_breakdown: {
                    category_match_pct: targetCatId && row.category_id === targetCatId ? 100 : 0,
                    locality_match_pct: lowerLoc && locationZone.toLowerCase().includes(lowerLoc) ? 100 : 0,
                    keyword_overlap_pct: 0,
                    vector_cosine_pct: cosinePct,
                    total_match_pct: Math.round(finalScore * 100),
                  },
                  relevance_reason: `Dense embedding match (${cosinePct}% cosine via ${embValidation.model} on SQLite in-process VectorStore). Matched text: "${excerpt}${hit.maskedText.length > 120 ? '...' : ''}". Supporting evidence only.`,
                  data_origin: 'MAHARASHTRA_CIVIC_ARCHIVE',
                });
              }

              denseResults.sort((a, b) => b.similarity_score - a.similarity_score);
              const topDense = denseResults.slice(0, limit);
              if (topDense.length > 0) {
                if (!skipAudit) {
                  await recordAiSystemAudit({
                    action: 'AI_RAG_RETRIEVAL',
                    agent: 'RAG_AGENT',
                    model: embValidation.model,
                    deterministic: false,
                    confidence: topDense[0]?.similarity_score ?? 0,
                    complaintId: complaintId || null,
                    complaintToken: complaintToken || null,
                    isProtected: Boolean(isProtected),
                    reasoning: `Retrieved ${topDense.length} dense vector precedents (${topDense.map((c) => `${c.case_id}:${c.similarity_score}`).join(', ')}) via SQLite in-process cosine search (DENSE_SQLITE_COSINE). Supporting evidence only.`,
                    metadata: {
                      category: category || null,
                      matched_case_ids: topDense.map((c) => c.case_id),
                      retrieval_mode: 'DENSE_SQLITE_COSINE',
                      vector_store_backend: 'SQLITE_IN_PROCESS_COSINE',
                      embedding_model: embValidation.model,
                    },
                  });
                }
                return topDense;
              }
            }
          } else {
            fallbackReason = queryEmb.error || 'Dense embedding generation unavailable';
          }
        } else {
          fallbackReason = `SQLite text_embeddings store has 0 vectors for model '${embValidation.model}'`;
        }
      } catch (denseErr: any) {
        fallbackReason = `Dense vector search error: ${denseErr?.message || 'unknown'}`;
      }
    }

    try {
      const now = Date.now();
      let indexedItems = globalForRag.__jansahayakRagIndex && globalForRag.__jansahayakRagIndex.expiresAt > now
        ? globalForRag.__jansahayakRagIndex.items
        : null;

      if (!indexedItems) {
        // Query and pre-index the 800 synthetic historical records in mock_grievance_history once per 5m TTL
        const dbHistory = await prisma.mockGrievanceHistory.findMany({
          take: 800,
          select: {
            grievance_id: true,
            category_id: true,
            complaint_text: true,
            category: true,
            subcategory: true,
            broad_location_taluka: true,
            broad_location_locality: true,
            submission_date: true,
            resolution_date: true,
            status: true,
            resolution_text: true,
            sla_days: true,
            data_origin: true,
          },
        });

        if (dbHistory && dbHistory.length > 0) {
          indexedItems = dbHistory.map((item) => {
            const itemCategory = (item.category || '').toLowerCase();
            const itemSubcat = (item.subcategory || '').toLowerCase();
            const itemLoc = [item.broad_location_taluka, item.broad_location_locality]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            const itemLocality = (item.broad_location_locality || '').toLowerCase();
            const itemText = item.complaint_text || '';

            let resolutionHours = 24;
            if (item.submission_date && item.resolution_date) {
              resolutionHours = Math.max(
                1,
                Math.round((item.resolution_date.getTime() - item.submission_date.getTime()) / (1000 * 3600))
              );
            } else if (item.sla_days) {
              resolutionHours = item.sla_days * 24;
            }

            const locationZone =
              [item.broad_location_taluka, item.broad_location_locality].filter(Boolean).join(' - ') ||
              'Maharashtra Municipal Area';

            const previous_resolution =
              item.resolution_text ||
              (item.status === 'Resolved'
                ? 'Standard field resolution executed by municipal department crew.'
                : 'Under active field inspection by municipal department.');

            const combinedSource = `${item.category} ${item.subcategory || ''} ${itemText}`;
            const tokenSet = tokenizeCivicText(combinedSource);
            const conceptTags = extractConceptTags(combinedSource);
            return {
              grievance_id: item.grievance_id,
              category_id: item.category_id,
              complaint_text: itemText,
              category: item.category,
              subcategory: item.subcategory,
              itemCategory,
              itemSubcat,
              itemLoc,
              itemLocality,
              locationZone,
              previous_resolution,
              resolutionHours,
              tokenSet,
              conceptTags,
              sparseVec: buildNormalizedSparseVector(combinedSource, tokenSet, conceptTags),
            };
          });

          globalForRag.__jansahayakRagIndex = {
            items: indexedItems,
            expiresAt: now + RAG_ARCHIVE_CACHE_TTL_MS,
          };
        }
      }

      if (indexedItems && indexedItems.length > 0) {
        const scoredDbCases = indexedItems.map((item) => {
          let catScore = 0;
          let locScore = 0;
          let kwScore = 0;

          // 1. Category exact match by Category ID or text
          if (targetCatId && item.category_id === targetCatId) {
            catScore = 0.5;
          } else if (lowerCategory) {
            if (item.itemCategory === lowerCategory || item.itemSubcat === lowerCategory) {
              catScore = 0.45;
            } else if (item.itemCategory.includes(lowerCategory) || lowerCategory.includes(item.itemCategory)) {
              catScore = 0.25;
            }
          }

          // 2. Location / Taluka overlap
          if (lowerLoc && (item.itemLoc.includes(lowerLoc) || (item.itemLocality && lowerLoc.includes(item.itemLocality)))) {
            locScore = 0.2;
          }

          // 3. Vector RAG Cosine Similarity + O(K) token/concept overlap (Marathi/Hindi/Minglish <-> English archive)
          let overlap = 0;
          queryTokens.forEach((t) => {
            if (item.tokenSet.has(t)) overlap++;
          });
          let conceptOverlap = 0;
          queryConcepts.forEach((tag) => {
            if (item.conceptTags.has(tag)) conceptOverlap++;
          });
          const vecSim = sparseCosineSimilarity(queryVec, item.sparseVec);

          if (overlap > 0 || conceptOverlap > 0 || vecSim > 0.05) {
            kwScore = Math.min(0.32, overlap * 0.05 + conceptOverlap * 0.1 + vecSim * 0.25);
          }

          const score = catScore + locScore + kwScore;
          const finalScore = parseFloat(Math.min(0.98, Math.max(0.35, score)).toFixed(2));

          const matchedWords: string[] = [];
          queryTokens.forEach((t) => {
            if (item.tokenSet.has(t)) matchedWords.push(t);
          });
          const matchedConceptNames: string[] = [];
          queryConcepts.forEach((tag) => {
            if (item.conceptTags.has(tag)) matchedConceptNames.push(tag);
          });
          const textExcerpt = maskEmbeddingInput(item.complaint_text).slice(0, 110);
          const matchSummary = [
            matchedConceptNames.length ? `concepts=[${matchedConceptNames.slice(0, 3).join(',')}]` : '',
            matchedWords.length ? `terms=[${matchedWords.slice(0, 4).join(',')}]` : '',
          ]
            .filter(Boolean)
            .join(', ');

          return {
            case_id: item.grievance_id,
            category: item.category + (item.subcategory ? ` (${item.subcategory})` : ''),
            location_zone: item.locationZone,
            original_issue: item.complaint_text,
            previous_resolution: item.previous_resolution,
            previous_resolution_time_hours: item.resolutionHours,
            similarity_score: finalScore,
            matched_text_excerpt: textExcerpt,
            retrieval_mode: 'SPARSE_FALLBACK' as const,
            vector_store_backend: 'IN_MEMORY_SPARSE_FALLBACK' as const,
            embedding_model: 'deterministic-sparse-v1',
            fallback_reason: fallbackReason || 'SPARSE_FALLBACK active',
            similarity_breakdown: {
              category_match_pct: Math.round(catScore * 100),
              locality_match_pct: Math.round(locScore * 100),
              keyword_overlap_pct: Math.round(kwScore * 100),
              vector_cosine_pct: Math.round(vecSim * 100),
              total_match_pct: Math.round(finalScore * 100),
            },
            relevance_reason: `SPARSE_FALLBACK match in ${item.locationZone} for '${item.category}'${matchSummary ? ` (${matchSummary})` : ''}. Text: "${textExcerpt}${item.complaint_text.length > 110 ? '...' : ''}". Supporting evidence only.`,
            data_origin: 'MAHARASHTRA_CIVIC_ARCHIVE',
          };
        });

        scoredDbCases.sort((a, b) => b.similarity_score - a.similarity_score);
        const topResults = scoredDbCases.slice(0, limit);
        if (!skipAudit) {
          await recordAiSystemAudit({
            action: 'AI_RAG_RETRIEVAL',
            agent: 'RAG_AGENT',
            model: DETERMINISTIC_RULES_MODEL,
            deterministic: true,
            confidence: topResults[0]?.similarity_score ?? 0,
            complaintId: complaintId || null,
            complaintToken: complaintToken || null,
            isProtected: Boolean(isProtected),
            reasoning: `SPARSE_FALLBACK (${fallbackReason || 'sparse mode'}): retrieved ${topResults.length} historical precedents (${topResults.map((c) => `${c.case_id}:${c.similarity_score}`).join(', ')}) as supporting evidence only.`,
            metadata: {
              category: category || null,
              matched_case_ids: topResults.map((c) => c.case_id),
              retrieval_mode: 'SPARSE_FALLBACK',
              vector_store_backend: 'IN_MEMORY_SPARSE_FALLBACK',
              fallback_reason: fallbackReason,
            },
          });
        }
        return topResults;
      }
    } catch (dbErr) {
      console.warn('Unable to read mockGrievanceHistory from DB, falling back to static precedents:', dbErr);
    }

    // Fallback: evaluate against curated static precedents
    const scoredCases = HISTORICAL_PRECEDENTS.map((item) => {
      let score = 0;

      // 1. Category exact match
      if (lowerCategory && item.category.toLowerCase() === lowerCategory) {
        score += 0.45;
      } else if (lowerCategory && item.category.toLowerCase().includes(lowerCategory)) {
        score += 0.25;
      }

      // 2. Keyword overlap in complaint text
      let matchedKeywords = 0;
      for (const kw of item.keywords) {
        if (lowerText.includes(kw.toLowerCase())) {
          matchedKeywords++;
          score += 0.12;
        }
      }

      // 3. Location / Zone similarity
      if (lowerLoc && item.location_zone.toLowerCase().includes(lowerLoc)) {
        score += 0.2;
      }

      // 4. Token overlap with original issue
      const issueTokens = new Set(item.original_issue.toLowerCase().split(/\s+/));
      let overlap = 0;
      queryTokens.forEach((t) => {
        if (issueTokens.has(t)) overlap++;
      });
      score += Math.min(0.2, overlap * 0.04);

      // Normalize between 0.35 and 0.98
      const finalScore = parseFloat(Math.min(0.98, Math.max(0.35, score)).toFixed(2));

      return {
        case_id: item.case_id,
        category: item.category,
        location_zone: item.location_zone,
        original_issue: item.original_issue,
        previous_resolution: item.previous_resolution,
        previous_resolution_time_hours: item.previous_resolution_time_hours,
        similarity_score: finalScore,
        matched_text_excerpt: item.original_issue.slice(0, 110),
        retrieval_mode: 'SPARSE_FALLBACK' as const,
        vector_store_backend: 'IN_MEMORY_SPARSE_FALLBACK' as const,
        embedding_model: 'deterministic-sparse-v1',
        fallback_reason: fallbackReason || 'SPARSE_FALLBACK (static precedents)',
        relevance_reason: `SPARSE_FALLBACK match on category '${item.category}' (${matchedKeywords} civic terms) in ${item.location_zone}. Supporting evidence only.`,
        data_origin: 'MAHARASHTRA_CIVIC_ARCHIVE',
      };
    });

    // Sort descending by similarity score
    scoredCases.sort((a, b) => b.similarity_score - a.similarity_score);
    const fallbackTop = scoredCases.slice(0, limit);
    if (!skipAudit) {
      await recordAiSystemAudit({
        action: 'AI_RAG_RETRIEVAL',
        agent: 'RAG_AGENT',
        model: DETERMINISTIC_RULES_MODEL,
        deterministic: true,
        confidence: fallbackTop[0]?.similarity_score ?? 0,
        complaintId: complaintId || null,
        complaintToken: complaintToken || null,
        isProtected: Boolean(isProtected),
        reasoning: `Retrieved ${fallbackTop.length} curated static precedents (${fallbackTop.map((c) => `${c.case_id}:${c.similarity_score}`).join(', ')}) via sparse fallback as supporting evidence only.`,
        metadata: {
          category: category || null,
          matched_case_ids: fallbackTop.map((c) => c.case_id),
          retrieval_mode: 'SPARSE_FALLBACK',
        },
      });
    }
    return fallbackTop;
  }

  /**
   * Helper to log retrieved historical cases into the complaint audit event stream.
   */
  /**
   * AI Precedent Synthesis: Synthesizes a concrete municipal Standard Operating Procedure (SOP),
   * required field equipment, chemical/material scope, and cost prediction based on historical precedents.
   */
  static synthesizeFieldSop(
    precedents: RetrievedHistoricalCase[],
    category: string,
    isSensitive: boolean
  ): SynthesizedSopRecommendation {
    const catLower = (category || '').toLowerCase();

    // Default synthesis
    let action = 'Deploy ward field squad for immediate physical verification and resolution.';
    let equipment = 'Ward maintenance utility vehicle & standard municipal toolkit';
    let materials = 'Standard municipal maintenance consumables';
    let durationHours = 24;
    let costInr = 8500;
    let approvalWarning = false;
    let approvalReason: string | undefined = undefined;
    let panchnama = isSensitive;

    if (catLower.includes('waste') || catLower.includes('garbage') || catLower.includes('कचरा')) {
      action = 'Dispatch secondary compactor vehicle to cleared accumulated waste; sweep area and apply disinfectant powder.';
      equipment = 'Secondary Compactor 4.5 MT (MH-20-AQ-4412) / Dumper Placer Truck';
      materials = 'Hydrated lime powder disinfectant (कळीचा चुना) & Bleaching powder';
      durationHours = 14.5;
      costInr = 6500;
    } else if (
      catLower.includes('contaminated') ||
      catLower.includes('water quality') ||
      catLower.includes('dirty water') ||
      catLower.includes('दूषित') ||
      catLower.includes('गढूळ')
    ) {
      action = 'Collect water sample for OT & bacteriological testing; shock-chlorinate ward overhead tank and flush contaminated dead-end line.';
      equipment = 'Portable Orthotolidine (OT) water quality testing kit & mobile chlorination dosing unit';
      materials = 'Sodium hypochlorite / chlorine tablets & sterile sample collection vials';
      durationHours = 10.0;
      costInr = 9500;
    } else if (catLower.includes('water') || catLower.includes('leak') || catLower.includes('पाणी') || catLower.includes('गळती')) {
      action = 'Isolate feeder valve manifold; excavate utility trench; replace damaged pipe segment with ductile iron sleeve collar.';
      equipment = 'Feeder isolation valve key, JCB mini-excavator, hydraulic pipe cutter';
      materials = '150mm Ductile Iron (DI) split collar clamp, EPDM rubber gaskets, M20 bolts';
      durationHours = 12.0;
      costInr = 28500;
      approvalWarning = true;
      approvalReason = 'Estimated repair expenditure exceeds ₹25,000 field delegation limit. Requires Senior Officer Sanction.';
    } else if (catLower.includes('road') || catLower.includes('pothole') || catLower.includes('खड्डा') || catLower.includes('रस्ता')) {
      action = 'Cut square edges around pothole cluster; clear debris; fill with hot/cold asphalt mix and compact with mechanical vibratory roller.';
      equipment = 'Pavement cutter, pneumatic compactor, mechanical vibratory road roller';
      materials = 'Cold-mix polymer bitumen patch emulsion & Grade-2 crushed aggregate';
      durationHours = 28.0;
      costInr = 22000;
    } else if (catLower.includes('electric') || catLower.includes('wire') || catLower.includes('pole') || catLower.includes('light') || catLower.includes('दिवा') || catLower.includes('खांब')) {
      action = 'Coordinate MSEDCL feeder shutdown; straighten structure; replace burnt junction fuse/fixture; re-tension sagging line.';
      equipment = 'Hydraulic cherry-picker ladder truck, high-voltage insulated line tester';
      materials = '70W/120W Philips LED street fixture, porcelain insulator, 10mm stay wire';
      durationHours = 8.0;
      costInr = 7500;
    } else if (
      catLower.includes('drain') ||
      catLower.includes('sewage') ||
      catLower.includes('गटार') ||
      catLower.includes('मलनिस्सारण') ||
      catLower.includes('सांडपाणी') ||
      catLower.includes('चेंबर')
    ) {
      action = 'Deploy vacuum suction jetting machine unit to desilt blocked storm drain; clear single-use plastic and replace broken manhole cover.';
      equipment = 'High-pressure vacuum suction jetting machine unit (6000L)';
      materials = 'Heavy-duty Ductile Iron (DI) manhole cover with frame & chlorination tablets';
      durationHours = 16.0;
      costInr = 12500;
    }

    if (isSensitive) {
      panchnama = true;
      approvalWarning = true;
      approvalReason = 'Mandatory Whistleblower & Vigilance Protection: Physical site Panchnama required by Junior Engineer with Senior Officer closure sign-off.';
    }

    // Use actual precedent average if precedents exist
    if (precedents && precedents.length > 0) {
      const avgHours = precedents.reduce((a, b) => a + b.previous_resolution_time_hours, 0) / precedents.length;
      durationHours = parseFloat(avgHours.toFixed(1));
    }

    return {
      recommended_action: action,
      recommended_equipment: equipment,
      recommended_materials: materials,
      estimated_duration_hours: durationHours,
      estimated_cost_inr: costInr,
      approval_gate_warning: approvalWarning,
      approval_gate_reason: approvalReason,
      panchnama_required: panchnama,
    };
  }
}
