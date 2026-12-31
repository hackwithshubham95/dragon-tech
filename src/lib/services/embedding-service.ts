// JanSahayak AI - Gemini Dense Embedding Service & History Backfill (T4)
// Supports configurable EMBEDDING_MODEL validated against Google's current official models
// (prefers gemini-embedding-2, also supports gemini-embedding-001; rejects retired text-embedding-004).
// Always masks input text with SecurityGuard BEFORE any external Gemini API call.

import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import {
  computeEmbeddingTextHash,
  defaultVectorStore,
  VectorSourceType,
  VectorStore,
} from './vector-store';

export const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-2';

/**
 * Official Google Gemini Embedding Models (ai.google.dev/gemini-api/docs/models):
 * - gemini-embedding-2 (preferred unified multimodal/text embedding model)
 * - gemini-embedding-001 (official text embedding model)
 */
export const OFFICIAL_EMBEDDING_MODELS: ReadonlySet<string> = new Set([
  'gemini-embedding-2',
  'gemini-embedding-001',
  'gemini-embedding-2-preview',
]);

export const RETIRED_EMBEDDING_MODELS: ReadonlySet<string> = new Set([
  'text-embedding-004',
  'embedding-001',
]);

export interface EmbeddingModelValidationResult {
  valid: boolean;
  status: 'VALID' | 'RETIRED' | 'INVALID';
  model: string;
  reason?: string;
}

export function validateEmbeddingModelConfig(rawModel?: string): EmbeddingModelValidationResult {
  const envVal = rawModel !== undefined ? rawModel : process.env.EMBEDDING_MODEL;
  const model = (envVal || DEFAULT_EMBEDDING_MODEL).trim() || DEFAULT_EMBEDDING_MODEL;

  if (RETIRED_EMBEDDING_MODELS.has(model) || /^text-embedding-004$/i.test(model)) {
    return {
      valid: false,
      status: 'RETIRED',
      model,
      reason: `Configured EMBEDDING_MODEL '${model}' is deprecated/retired on Google Gemini API. Use '${DEFAULT_EMBEDDING_MODEL}' or 'gemini-embedding-001'.`,
    };
  }

  if (!OFFICIAL_EMBEDDING_MODELS.has(model)) {
    return {
      valid: false,
      status: 'INVALID',
      model,
      reason: `Configured EMBEDDING_MODEL '${model}' is not in Google's official supported embedding model list (${Array.from(OFFICIAL_EMBEDDING_MODELS).join(', ')}).`,
    };
  }

  return {
    valid: true,
    status: 'VALID',
    model,
  };
}

export function maskEmbeddingInput(rawText: string): string {
  return SecurityGuard.redactPiiText(SecurityGuard.sanitizeCivicText((rawText || '').slice(0, 1500)));
}

const EMBEDDING_CACHE_MAX = 500;
const EMBEDDING_CACHE_TTL_MS = 15 * 60_000;

const globalForDenseEmbCache = globalThis as unknown as {
  __jansahayakDenseEmbeddingCache?: Map<string, { values: number[]; expiresAt: number }>;
};

const denseEmbCache =
  globalForDenseEmbCache.__jansahayakDenseEmbeddingCache ||
  new Map<string, { values: number[]; expiresAt: number }>();
if (!globalForDenseEmbCache.__jansahayakDenseEmbeddingCache) {
  globalForDenseEmbCache.__jansahayakDenseEmbeddingCache = denseEmbCache;
}

export interface EmbeddingCallResult {
  embedding: number[] | null;
  model: string;
  maskedText: string;
  cached: boolean;
  error?: string;
}

export async function generateDenseEmbedding(
  rawText: string,
  options?: {
    sourceType?: VectorSourceType;
    sourceId?: string;
    categoryId?: string | null;
    isProtected?: boolean;
    persist?: boolean;
    vectorStore?: VectorStore;
  }
): Promise<EmbeddingCallResult> {
  if (options?.isProtected || SecurityGuard.isProtectedComplaintText(rawText)) {
    const validation = validateEmbeddingModelConfig(process.env.EMBEDDING_MODEL);
    return {
      embedding: null,
      model: validation.model,
      maskedText: '[REDACTED - PROTECTED]',
      cached: false,
      error: 'Skipped external embedding for protected/sensitive complaint text.',
    };
  }
  const maskedText = maskEmbeddingInput(rawText);
  const validation = validateEmbeddingModelConfig(process.env.EMBEDDING_MODEL);
  if (!validation.valid) {
    console.error(`[EMBEDDING_MODEL ERROR] ${validation.reason}`);
    return {
      embedding: null,
      model: validation.model,
      maskedText,
      cached: false,
      error: validation.reason,
    };
  }

  const model = validation.model;
  const textHash = computeEmbeddingTextHash(model, maskedText);
  const store = options?.vectorStore || defaultVectorStore;

  if (!maskedText) {
    return { embedding: null, model, maskedText: '', cached: false, error: 'Empty embedding input' };
  }

  // 1. Check persistent SQLite VectorStore cache when sourceId is provided
  if (options?.sourceType && options?.sourceId) {
    try {
      const persisted = await store.getEmbeddingByHash(options.sourceType, options.sourceId, model, textHash);
      if (persisted && persisted.length > 0) {
        return { embedding: persisted, model, maskedText, cached: true };
      }
    } catch {}
  }

  // 2. Check in-memory TTL cache
  const memHit = denseEmbCache.get(textHash);
  if (memHit && memHit.expiresAt > Date.now()) {
    return { embedding: memHit.values, model, maskedText, cached: true };
  }

  // 3. Call Google Gemini :embedContent API with automatic fallback across configured AIza... keys
  if (process.env.ENABLE_EMBEDDINGS === 'false') {
    return { embedding: null, model, maskedText, cached: false, error: 'Embeddings disabled by ENABLE_EMBEDDINGS=false' };
  }
  const rawKeyCandidates = [
    process.env.GEMINI_API_KEY || '',
    process.env.GEMINI_API_KEY_2 || '',
    process.env.GEMINI_API_KEY_3 || '',
    process.env.EMBEDDING_API_KEY || '',
    ...((process.env.GEMINI_API_KEYS || '').split(',')),
  ];
  const validKeys = Array.from(
    new Set(
      rawKeyCandidates
        .map((k) => k.trim())
        .filter((k) => k && k !== 'mock' && (k.startsWith('AIza') || k.startsWith('AQ.')))
    )
  );
  if (validKeys.length === 0) {
    return {
      embedding: null,
      model,
      maskedText,
      cached: false,
      error: 'No valid Google AIza... API key configured for dense embeddings',
    };
  }

  let lastErrMsg = `Gemini Embedding API (${model}) failed across all configured keys`;
  for (let i = 0; i < validKeys.length; i++) {
    const apiKey = validKeys[i];
    const hasNextKey = i < validKeys.length - 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: `models/${model}`,
            content: { parts: [{ text: maskedText }] },
          }),
        }
      );
      clearTimeout(timer);

      if (!res.ok) {
        lastErrMsg = `Gemini Embedding API (${model}) returned HTTP ${res.status}`;
        if (hasNextKey) {
          console.warn(`[EMBEDDING_API FALLBACK] Key #${i + 1}/${validKeys.length} failed (${lastErrMsg}). Trying next key...`);
        } else {
          console.error(`[EMBEDDING_API ERROR] ${lastErrMsg}`);
        }
        continue;
      }

      const data = await res.json();
      const values = Array.isArray(data?.embedding?.values) ? (data.embedding.values as number[]) : null;
      if (!values || values.length === 0) {
        lastErrMsg = `Gemini Embedding API (${model}) returned empty vector payload`;
        if (hasNextKey) {
          console.warn(`[EMBEDDING_API FALLBACK] Key #${i + 1}/${validKeys.length} returned empty payload. Trying next key...`);
        }
        continue;
      }

      if (denseEmbCache.size >= EMBEDDING_CACHE_MAX) {
        const firstKey = denseEmbCache.keys().next().value;
        if (firstKey) denseEmbCache.delete(firstKey);
      }
      denseEmbCache.set(textHash, { values, expiresAt: Date.now() + EMBEDDING_CACHE_TTL_MS });

      if (options?.persist && options?.sourceType && options?.sourceId) {
        await store.upsertEmbedding({
          sourceType: options.sourceType,
          sourceId: options.sourceId,
          model,
          dimensions: values.length,
          embedding: values,
          maskedText,
          categoryId: options.categoryId || null,
        });
      }

      return { embedding: values, model, maskedText, cached: false };
    } catch (err: any) {
      lastErrMsg = `Gemini Embedding request failed: ${err?.message || 'network error'}`;
      if (hasNextKey) {
        console.warn(`[EMBEDDING_API FALLBACK] Key #${i + 1}/${validKeys.length} threw error. Trying next key...`);
      } else {
        console.error(`[EMBEDDING_API ERROR] ${lastErrMsg}`);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  return { embedding: null, model, maskedText, cached: false, error: lastErrMsg };
}

export interface BackfillResult {
  model: string;
  total_scanned: number;
  embedded_count: number;
  skipped_existing: number;
  failed_count: number;
  last_processed_id: string | null;
  errors: Array<{ grievance_id: string; error: string }>;
}

/**
 * Idempotent, resumable, rate-limited backfill of historical archive rows into SQLite VectorStore.
 * Masks every row with SecurityGuard before sending externally or storing `masked_text`.
 */
export async function backfillHistoricalEmbeddings(options?: {
  limit?: number;
  batchSize?: number;
  delayMs?: number;
  resumeAfterId?: string;
  vectorStore?: VectorStore;
}): Promise<BackfillResult> {
  const validation = validateEmbeddingModelConfig(process.env.EMBEDDING_MODEL);
  const store = options?.vectorStore || defaultVectorStore;
  const limit = options?.limit ?? 800;
  const batchSize = Math.max(1, options?.batchSize ?? 20);
  const delayMs = Math.max(0, options?.delayMs ?? 120);

  if (!validation.valid) {
    return {
      model: validation.model,
      total_scanned: 0,
      embedded_count: 0,
      skipped_existing: 0,
      failed_count: 1,
      last_processed_id: null,
      errors: [{ grievance_id: 'CONFIG', error: validation.reason || 'Invalid EMBEDDING_MODEL' }],
    };
  }

  const rows = await prisma.mockGrievanceHistory.findMany({
    where: options?.resumeAfterId ? { grievance_id: { gt: options.resumeAfterId } } : undefined,
    orderBy: { grievance_id: 'asc' },
    take: limit,
    select: {
      grievance_id: true,
      category_id: true,
      category: true,
      subcategory: true,
      complaint_text: true,
      broad_location_taluka: true,
      broad_location_locality: true,
    },
  });

  const model = validation.model;
  let embedded = 0;
  let skipped = 0;
  let failed = 0;
  let lastProcessedId: string | null = null;
  const errors: Array<{ grievance_id: string; error: string }> = [];

  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    let madeExternalCall = false;

    for (const row of batch) {
      lastProcessedId = row.grievance_id;
      const loc = [row.broad_location_taluka, row.broad_location_locality].filter(Boolean).join(', ');
      const rawSource = `${row.category}${row.subcategory ? ` (${row.subcategory})` : ''}: ${row.complaint_text}${loc ? ` | Location: ${loc}` : ''}`;
      const maskedText = maskEmbeddingInput(rawSource);
      const textHash = computeEmbeddingTextHash(model, maskedText);

      const existing = await store.getEmbeddingByHash('HISTORY', row.grievance_id, model, textHash);
      if (existing && existing.length > 0) {
        skipped++;
        continue;
      }

      madeExternalCall = true;
      const res = await generateDenseEmbedding(rawSource, {
        sourceType: 'HISTORY',
        sourceId: row.grievance_id,
        categoryId: row.category_id,
        persist: true,
        vectorStore: store,
      });

      if (res.embedding && res.embedding.length > 0) {
        embedded++;
      } else {
        failed++;
        errors.push({
          grievance_id: row.grievance_id,
          error: res.error || 'Unknown embedding failure',
        });
      }
    }

    if (madeExternalCall && delayMs > 0 && i + batchSize < rows.length) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  return {
    model,
    total_scanned: rows.length,
    embedded_count: embedded,
    skipped_existing: skipped,
    failed_count: failed,
    last_processed_id: lastProcessedId,
    errors: errors.slice(0, 20),
  };
}
