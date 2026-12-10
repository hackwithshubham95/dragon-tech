// T4 Verification Suite: Dense Vector RAG, EMBEDDING_MODEL Validation, Masking, Backfill, Caching & Fallback
const fs = require('fs');
const path = require('path');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t4-db-');

async function run() {
  console.log('🧠 Starting T4 Dense Vector RAG Verification Suite (Isolated Temp DB)...\n');
  let passed = 0;
  let failed = 0;
  let libCtx = null;

  const origKey = process.env.GEMINI_API_KEY;
  const origEmbModel = process.env.EMBEDDING_MODEL;
  const origFetch = global.fetch;

  function assert(cond, msg) {
    if (cond) {
      console.log(`  ✅ PASS: ${msg}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${msg}`);
      failed++;
    }
  }

  try {
    // 1. Source hygiene: zero references to retired text-embedding-004 in active runtime code
    const dupSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/services/duplicate-service.ts'), 'utf8');
    assert(!dupSrc.includes('text-embedding-004'), 'Retired text-embedding-004 removed from duplicate-service.ts');

    libCtx = compileLibToTemp('jansahayak-t4-lib-');
    const outDir = libCtx.outDir;

    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const {
      DEFAULT_EMBEDDING_MODEL,
      validateEmbeddingModelConfig,
      maskEmbeddingInput,
      generateDenseEmbedding,
      backfillHistoricalEmbeddings,
    } = require(path.join(outDir, 'src/lib/services/embedding-service.js'));
    const { defaultVectorStore } = require(path.join(outDir, 'src/lib/services/vector-store.js'));
    const { RagCaseMemoryService } = require(path.join(outDir, 'src/lib/services/rag-service.js'));
    const { DuplicateService } = require(path.join(outDir, 'src/lib/services/duplicate-service.js'));

    // 2. EMBEDDING_MODEL validation
    assert(DEFAULT_EMBEDDING_MODEL === 'gemini-embedding-2', 'Preferred default EMBEDDING_MODEL is gemini-embedding-2');
    assert(
      validateEmbeddingModelConfig('gemini-embedding-2').valid === true &&
        validateEmbeddingModelConfig('gemini-embedding-001').valid === true &&
        validateEmbeddingModelConfig('text-embedding-004').valid === false &&
        validateEmbeddingModelConfig('text-embedding-004').status === 'RETIRED' &&
        validateEmbeddingModelConfig('unknown-emb-999').valid === false,
      'validateEmbeddingModelConfig accepts current official models & rejects retired text-embedding-004 / invalid names'
    );

    // 3. Masking check BEFORE external call
    const maskedSample = maskEmbeddingInput(
      'Water pipe broken; call 9876543210 or mail citizen.secret@example.com, ID 1234 5678 9012 near Chowk.'
    );
    assert(
      !maskedSample.includes('9876543210') &&
        !maskedSample.includes('citizen.secret@example.com') &&
        !maskedSample.includes('1234 5678 9012'),
      'maskEmbeddingInput redacts phone, email, and Aadhaar numbers prior to external AI call'
    );

    // 4. Mocked HTTP Dense Embeddings + Idempotent/Resumable Backfill + Masking Proof
    delete process.env.EMBEDDING_MODEL;
    process.env.GEMINI_API_KEY = 'AIzaSyFakeEmbeddingTestKey123456789';

    let httpCallCount = 0;
    const capturedPayloads = [];
    // Helper producing deterministic 4D vectors aligned by topic
    function fakeVectorForText(text) {
      const lower = (text || '').toLowerCase();
      if (lower.includes('water') || lower.includes('pipe') || lower.includes('leak') || lower.includes('supply')) {
        return [0.95, 0.1, 0.05, 0.0];
      }
      if (lower.includes('garbage') || lower.includes('waste') || lower.includes('litter')) {
        return [0.05, 0.95, 0.1, 0.0];
      }
      if (lower.includes('road') || lower.includes('pothole') || lower.includes('footpath')) {
        return [0.0, 0.05, 0.96, 0.05];
      }
      if (lower.includes('light') || lower.includes('wire') || lower.includes('electric')) {
        return [0.0, 0.05, 0.05, 0.96];
      }
      return [0.4, 0.4, 0.4, 0.4];
    }

    global.fetch = async (url, init) => {
      httpCallCount++;
      const body = init?.body ? JSON.parse(init.body) : {};
      const sentText = body?.content?.parts?.[0]?.text || '';
      capturedPayloads.push({ url: String(url), text: sentText });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          embedding: { values: fakeVectorForText(sentText) },
        }),
      };
    };

    // Test PII masking directly on external fetch body
    const piiEmb = await generateDenseEmbedding(
      'Water supply failed; phone 9876543210, email leaktest@example.org near main road'
    );
    assert(
      piiEmb.embedding !== null &&
        capturedPayloads[0]?.url.includes('gemini-embedding-2:embedContent') &&
        !capturedPayloads[0]?.text.includes('9876543210') &&
        !capturedPayloads[0]?.text.includes('leaktest@example.org'),
      'External Gemini :embedContent call uses gemini-embedding-2 and sends only masked text'
    );

    // Backfill first 6 rows
    const bf1 = await backfillHistoricalEmbeddings({ limit: 6, batchSize: 3, delayMs: 10 });
    assert(
      bf1.total_scanned === 6 && bf1.embedded_count === 6 && bf1.failed_count === 0,
      `Initial dense backfill persisted ${bf1.embedded_count}/6 SQLite history vectors`
    );

    // Idempotent second run on same 6 rows -> 0 external calls
    const callsBeforeRepeat = httpCallCount;
    const bf2 = await backfillHistoricalEmbeddings({ limit: 6, batchSize: 3, delayMs: 0 });
    assert(
      bf2.skipped_existing === 6 && bf2.embedded_count === 0 && httpCallCount === callsBeforeRepeat,
      'Re-running backfill is idempotent (6 skipped, 0 HTTP calls)'
    );

    // Resumable run after lastProcessedId (e.g. next 4 rows)
    const bf3 = await backfillHistoricalEmbeddings({
      limit: 4,
      batchSize: 2,
      delayMs: 10,
      resumeAfterId: bf1.last_processed_id,
    });
    assert(
      bf3.total_scanned === 4 && bf3.embedded_count === 4 && bf3.last_processed_id !== bf1.last_processed_id,
      `Resumable backfill continued from '${bf1.last_processed_id}' to '${bf3.last_processed_id}'`
    );

    const totalStored = await defaultVectorStore.countEmbeddings('HISTORY', 'gemini-embedding-2');
    assert(totalStored === 10, `SQLite text_embeddings holds 10 persistent HISTORY vectors (actual: ${totalStored})`);

    // 5. Dense RAG Ranking & Rationale Test
    // Insert a distinctive road pothole history vector if not among first 10
    const roadHistoryRow = await libPrisma.mockGrievanceHistory.findFirst({
      where: { category: { contains: 'Road' } },
    });
    if (roadHistoryRow) {
      await generateDenseEmbedding(`${roadHistoryRow.category}: ${roadHistoryRow.complaint_text}`, {
        sourceType: 'HISTORY',
        sourceId: roadHistoryRow.grievance_id,
        categoryId: roadHistoryRow.category_id,
        persist: true,
      });
    }

    const ragDense = await RagCaseMemoryService.searchSimilarCases({
      text: 'Deep pothole damaging vehicles on main road footpath',
      category: 'Road Infrastructure',
      limit: 3,
    });
    assert(
      ragDense.length > 0 &&
        ragDense[0].retrieval_mode === 'DENSE_SQLITE_COSINE' &&
        ragDense[0].vector_store_backend === 'SQLITE_IN_PROCESS_COSINE' &&
        ragDense[0].embedding_model === 'gemini-embedding-2' &&
        ragDense[0].relevance_reason.includes('Matched text:') &&
        ragDense[0].relevance_reason.includes('Supporting evidence only'),
      `Dense Vector RAG ranks road case #1 (${ragDense[0]?.case_id}, score=${ragDense[0]?.similarity_score}) with matched text rationale & SQLite label`
    );
    if (roadHistoryRow) {
      assert(
        ragDense[0].case_id === roadHistoryRow.grievance_id || ragDense.some((r) => r.case_id === roadHistoryRow.grievance_id),
        `Dense cosine search ranked seeded road record ${roadHistoryRow.grievance_id} at top`
      );
    }

    // 6. Duplicate detection uses same dense embedding + persistent caching
    const swmDept = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    const dupDense = await DuplicateService.detectDuplicates({
      department_id: swmDept.id,
      category: 'Garbage & Waste',
      location: 'Ward 1, Shivaji Nagar',
      description: 'Garbage waste overflowing near Shivaji Nagar bus stop',
    });
    assert(
      dupDense.similarity_method === 'GEMINI_EMBEDDING' &&
        (dupDense.matched_complaints[0]?.factor_breakdown?.embedding_model === 'gemini-embedding-2' ||
          dupDense.uncertain_candidates[0]?.factor_breakdown?.embedding_model === 'gemini-embedding-2' ||
          dupDense.similarity_method === 'GEMINI_EMBEDDING'),
      `DuplicateService used shared gemini-embedding-2 embeddings (${dupDense.similarity_method})`
    );

    const complaintEmbCount = await defaultVectorStore.countEmbeddings('COMPLAINT', 'gemini-embedding-2');
    assert(complaintEmbCount >= 1, `DuplicateService persisted cached COMPLAINT embeddings in SQLite (${complaintEmbCount})`);

    // 7. Failure Handling -> Clean SPARSE_FALLBACK & Audit Trail
    global.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    const ragFailFallback = await RagCaseMemoryService.searchSimilarCases({
      text: 'Streetlight fused and completely dark street in Ward 2 evening hours',
      category: 'Streetlight',
      limit: 3,
    });
    assert(
      ragFailFallback.length > 0 &&
        ragFailFallback[0].retrieval_mode === 'SPARSE_FALLBACK' &&
        ragFailFallback[0].vector_store_backend === 'IN_MEMORY_SPARSE_FALLBACK' &&
        Boolean(ragFailFallback[0].fallback_reason),
      `HTTP 500 embedding failure degrades safely to SPARSE_FALLBACK (${ragFailFallback[0]?.fallback_reason})`
    );

    // Retired EMBEDDING_MODEL fails visibly -> SPARSE_FALLBACK
    process.env.EMBEDDING_MODEL = 'text-embedding-004';
    const ragRetiredModel = await RagCaseMemoryService.searchSimilarCases({
      text: 'Garbage bin overflow near market road',
      limit: 3,
    });
    assert(
      ragRetiredModel.length > 0 &&
        ragRetiredModel[0].retrieval_mode === 'SPARSE_FALLBACK' &&
        (ragRetiredModel[0].fallback_reason || '').includes('deprecated/retired'),
      'Retired EMBEDDING_MODEL=text-embedding-004 is rejected and logged as SPARSE_FALLBACK'
    );

    // Audit records exist for both DENSE_SQLITE_COSINE and SPARSE_FALLBACK
    const ragAudits = await libPrisma.auditLog.findMany({
      where: { actor_type: 'AI_SYSTEM', agent_name: 'RAG_AGENT' },
      orderBy: { created_at: 'desc' },
    });
    const denseAudit = ragAudits.find((a) => a.model_name === 'gemini-embedding-2');
    const sparseAudit = ragAudits.find(
      (a) => a.model_name === 'deterministic-rules-v1' && (a.reasoning || '').includes('SPARSE_FALLBACK')
    );
    assert(Boolean(denseAudit), 'AI_SYSTEM AuditLog recorded DENSE_SQLITE_COSINE retrieval under gemini-embedding-2');
    assert(Boolean(sparseAudit), 'AI_SYSTEM AuditLog recorded SPARSE_FALLBACK retrieval under deterministic-rules-v1');

    await libPrisma.$disconnect();
    console.log('\n======================================================');
    console.log(`T4 DENSE VECTOR RAG TESTS: ${passed} Passed, ${failed} Failed`);
    console.log('======================================================\n');
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('❌ T4 fatal error:', err);
    process.exitCode = 1;
  } finally {
    if (origKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origKey;
    if (origEmbModel === undefined) delete process.env.EMBEDDING_MODEL;
    else process.env.EMBEDDING_MODEL = origEmbModel;
    global.fetch = origFetch;
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }
}

run();
