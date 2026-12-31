// JanSahayak AI - VectorStore Interface & Persistent SQLite In-Process Cosine Store (T4)
// NOTE: Default store persists dense vectors in SQLite (`text_embeddings`) and computes
// exact cosine similarity in-process (explicitly labelled as SQLITE_IN_PROCESS_COSINE, not pgvector).

import crypto from 'crypto';
import { prisma } from '@/lib/prisma';

export type VectorSourceType = 'HISTORY' | 'COMPLAINT';

export interface VectorRecord {
  sourceType: VectorSourceType;
  sourceId: string;
  model: string;
  dimensions: number;
  embedding: number[];
  maskedText: string;
  categoryId?: string | null;
}

export interface VectorSearchHit {
  sourceId: string;
  similarity: number;
  model: string;
  storeBackend: 'SQLITE_IN_PROCESS_COSINE';
  maskedText: string;
  categoryId?: string | null;
}

export interface VectorStore {
  readonly backendName: 'SQLITE_IN_PROCESS_COSINE';
  readonly description: string;
  upsertEmbedding(record: VectorRecord): Promise<void>;
  getEmbeddingByHash(sourceType: VectorSourceType, sourceId: string, model: string, textHash: string): Promise<number[] | null>;
  countEmbeddings(sourceType: VectorSourceType, model?: string): Promise<number>;
  searchSimilar(
    queryVector: number[],
    options: {
      sourceType: VectorSourceType;
      model?: string;
      topK: number;
      minScore?: number;
    }
  ): Promise<VectorSearchHit[]>;
  invalidateCache(): void;
}

export function cosineSimilarityDense(a: number[], b: number[]): number {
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

export function computeEmbeddingTextHash(model: string, maskedText: string): string {
  return crypto.createHash('sha256').update(`${model}:${maskedText}`).digest('hex');
}

interface CachedHistoryVector {
  sourceId: string;
  model: string;
  embedding: number[];
  maskedText: string;
  categoryId: string | null;
}

const VECTOR_CACHE_TTL_MS = 5 * 60_000;
const globalForVectorStore = globalThis as unknown as {
  __jansahayakSqliteVectorCache?: {
    key: string;
    rows: CachedHistoryVector[];
    expiresAt: number;
  };
};

export class SqliteInProcessVectorStore implements VectorStore {
  readonly backendName = 'SQLITE_IN_PROCESS_COSINE' as const;
  readonly description = 'Persistent embeddings in SQLite (text_embeddings) with in-process cosine similarity search';

  invalidateCache(): void {
    globalForVectorStore.__jansahayakSqliteVectorCache = undefined;
  }

  async upsertEmbedding(record: VectorRecord): Promise<void> {
    const textHash = computeEmbeddingTextHash(record.model, record.maskedText);
    await prisma.textEmbedding.upsert({
      where: {
        source_type_source_id_model_name: {
          source_type: record.sourceType,
          source_id: record.sourceId,
          model_name: record.model,
        },
      },
      update: {
        dimensions: record.dimensions,
        vector_json: JSON.stringify(record.embedding),
        masked_text: record.maskedText,
        text_hash: textHash,
        category_id: record.categoryId || null,
      },
      create: {
        source_type: record.sourceType,
        source_id: record.sourceId,
        model_name: record.model,
        dimensions: record.dimensions,
        vector_json: JSON.stringify(record.embedding),
        masked_text: record.maskedText,
        text_hash: textHash,
        category_id: record.categoryId || null,
      },
    });
    if (record.sourceType === 'HISTORY') {
      this.invalidateCache();
    }
  }

  async getEmbeddingByHash(
    sourceType: VectorSourceType,
    sourceId: string,
    model: string,
    textHash: string
  ): Promise<number[] | null> {
    const existing = await prisma.textEmbedding.findUnique({
      where: {
        source_type_source_id_model_name: {
          source_type: sourceType,
          source_id: sourceId,
          model_name: model,
        },
      },
      select: { text_hash: true, vector_json: true },
    });
    if (!existing || existing.text_hash !== textHash) return null;
    try {
      const parsed = JSON.parse(existing.vector_json);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  async countEmbeddings(sourceType: VectorSourceType, model?: string): Promise<number> {
    return await prisma.textEmbedding.count({
      where: {
        source_type: sourceType,
        ...(model ? { model_name: model } : {}),
      },
    });
  }

  async searchSimilar(
    queryVector: number[],
    options: {
      sourceType: VectorSourceType;
      model?: string;
      topK: number;
      minScore?: number;
    }
  ): Promise<VectorSearchHit[]> {
    const { sourceType, model, topK, minScore = 0 } = options;
    const cacheKey = `${sourceType}:${model || 'ANY'}`;
    const now = Date.now();
    const cached = globalForVectorStore.__jansahayakSqliteVectorCache;

    let rows: CachedHistoryVector[];
    if (sourceType === 'HISTORY' && cached && cached.key === cacheKey && cached.expiresAt > now) {
      rows = cached.rows;
    } else {
      const dbRows = await prisma.textEmbedding.findMany({
        where: {
          source_type: sourceType,
          ...(model ? { model_name: model } : {}),
        },
        select: {
          source_id: true,
          model_name: true,
          vector_json: true,
          masked_text: true,
          category_id: true,
        },
      });
      rows = [];
      for (const r of dbRows) {
        try {
          const vec = JSON.parse(r.vector_json);
          if (Array.isArray(vec) && vec.length > 0) {
            rows.push({
              sourceId: r.source_id,
              model: r.model_name,
              embedding: vec,
              maskedText: r.masked_text,
              categoryId: r.category_id,
            });
          }
        } catch {}
      }
      if (sourceType === 'HISTORY' && rows.length > 0) {
        globalForVectorStore.__jansahayakSqliteVectorCache = {
          key: cacheKey,
          rows,
          expiresAt: now + VECTOR_CACHE_TTL_MS,
        };
      }
    }

    const scored: VectorSearchHit[] = [];
    for (const r of rows) {
      const sim = cosineSimilarityDense(queryVector, r.embedding);
      if (sim >= minScore) {
        scored.push({
          sourceId: r.sourceId,
          similarity: parseFloat(sim.toFixed(4)),
          model: r.model,
          storeBackend: this.backendName,
          maskedText: r.maskedText,
          categoryId: r.categoryId,
        });
      }
    }

    scored.sort((a, b) => b.similarity - a.similarity);
    return scored.slice(0, topK);
  }
}

export const defaultVectorStore = new SqliteInProcessVectorStore();
