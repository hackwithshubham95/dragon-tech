# JanSahayak AI — Master Implementation Progress (T2–T15)

**Branch:** `feature/t3-t15`  
**Database Backup:** `backups/dev.db.pre-t3-t15.bak` (git-ignored)  
**Environment AI Key Status:** `GEMINI_API_KEY` has `NON_AIZA_PREFIX` (`live call NOT RUN`; explicit `mock` mode and mocked-HTTP Gemini tests verified).

---

## Regression Baseline (Recorded Before T3)

| Check / Suite | Result | Details |
|---|---|---|
| TypeScript (`tsc --noEmit`) | PASS | Exit `0` |
| Next.js Production Build (`next build`) | PASS | `71/71` routes, Exit `0` |
| `test-task1-real-ai.js` | PASS | `31 Passed, 0 Failed` |
| `test-security-t1.js` | PASS | `24 Passed, 0 Failed` |
| `test-e2e.js` | PASS | `25 Passed, 0 Failed` |
| `test-ai-workflow.js` | PASS | `28 Passed, 0 Failed` |
| `test-production-mvp.js` | PASS | `75 Passed, 0 Failed` |
| `test-agentic-04-05-06.js` | PASS | `48 Passed, 0 Failed` |
| `test-marathi-chat.js` | PASS | `12 Passed, 0 Failed` |
| `test-server.js` | PASS | `ALL 17 ENDPOINTS & AUTH GATES PROBED SUCCESSFULLY!` |
| **Total Test Assertions Baseline** | **243 Passed, 0 Failed** | **+ 17 live endpoint/auth probes** |

*Rule:* Counts may only go up across T3–T15.

---

## Task Status Matrix (T2–T15)

| Task | Initial Status | Current Status | File Evidence & Notes |
|---|---|---|---|
| **T2** Real AI Provider | `ALREADY IMPLEMENTED` | **PASS** (live call NOT RUN) | `src/lib/services/ai-intake.ts` (`validateGeminiModelConfig`, `OFFICIAL_GEMINI_MODELS`, `RETIRED_GEMINI_MODELS`, `getAiProviderStatus`, `RealAiProvider`, `MockAiProvider`), `src/app/api/ai/intake/route.ts`, `src/app/api/ai/chat/route.ts`, `src/app/api/ai/agent-workbench/route.ts`, `src/components/AiChatbot.tsx`, `src/app/agents/page.tsx`, `src/app/staff/agents-hub/page.tsx`. Verified via `test-task1-real-ai.js` (31/31) and `test-security-t1.js` (24/24). Explicit `mock` mode (`ai_failed=false`) runs without forcing `HUMAN_REVIEW_REQUIRED`; genuine failures (`ai_failed=true`) route to `HUMAN_REVIEW_REQUIRED`. No `AIza...` key in `.env`, so live Google Gemini API call marked `NOT RUN`. |
| **T3** AI_SYSTEM Audit | `MISSING` | **PASS** | `src/lib/services/ai-audit.ts` (`recordAiSystemAudit`, `resolveHonestAuditModel`, `sanitizeAuditReasoning`), `src/lib/security.ts` (`redactPiiText`), additive `AuditLog` columns in `prisma/schema.prisma` & `prisma/schema.postgresql.prisma`, wired across `case-orchestrator.ts`, `rag-service.ts`, `duplicate-service.ts`, `sla-risk-service.ts`, `agent-tool-executor.ts`, `GET /api/audit-logs?actor=AI_SYSTEM`, `GET /api/audit?actor=AI_SYSTEM`, and `AuditRTIView.tsx` filter. Verified: `tests/test-audit-t3.js` (`26 Passed, 0 Failed`) + full regression gate (`269 Passed, 0 Failed` + `17` probes). |
| **T4** Dense Vector RAG | `PARTIAL` (sparse only) | **PASS** (live key NOT RUN; mocked HTTP verified) | `prisma/schema.prisma` (`TextEmbedding` `text_embeddings`), `src/lib/services/vector-store.ts` (`VectorStore`, `SqliteInProcessVectorStore`), `src/lib/services/embedding-service.ts` (`EMBEDDING_MODEL`=`gemini-embedding-2`/`001`, retired `text-embedding-004` rejected, PII masking, `backfillHistoricalEmbeddings`), `scripts/backfill-embeddings.js`, `rag-service.ts`, `duplicate-service.ts` (`text-embedding-004` removed, shared embedding + SQLite cache), `decision-trace.ts`, `/api/ai/agent-workbench`, `/api/ai/intake`, `/agents`, `/citizen/complaints/[id]/trace` (`DENSE_SQLITE_COSINE` vs `SPARSE_FALLBACK` badges). Verified: `tests/test-vector-rag-t4.js` (`17 Passed, 0 Failed`) + full regression (`286 Passed, 0 Failed`). |
| **T5** Data-Driven Policy | `PARTIAL` | **PASS** | `src/lib/services/policy-service.ts` (removed fixed sensitive-ID ordering; matches `GrievanceCategoryMaster` by `category`/`subcategory`/`policy_note` text, optional dense embeddings, keyword hints; derives sensitive/identity/SLA/auto-resolve/dept strictly from master row; wires `/admin/ai` `gov-store.json` `confidence_threshold` & blocking keywords with env fallback), `src/lib/services/dataset-importer.ts`, `prisma/import-synthetic-dataset.js`, `POST /api/dataset/import` (admin-only, dry-run default, overwrite guard, header/ID/FK validation, transactional). Verified: `tests/test-policy-t5.js` (`16 Passed, 0 Failed`) + full regression (`302 Passed, 0 Failed`) + `next build` (`72/72`). |
| **T6** Citizen Confirm or Dispute | `PARTIAL` | **PENDING** | `src/app/api/feedback/route.ts` directly sets `CLOSED` or `REOPENED` without `validateStateTransition`, `ComplaintStatusHistory`, `Notification`, `AuditLog`, reopen counter, or sensitive-reopen-to-human-review. `GrievanceDetailView.tsx` has basic confirm/reopen card lacking reason requirement & reopen counter/labels. |
| **T7** Safe Auto-Resolve | `MISSING` | **PENDING** | No automated safe auto-resolve path enforcing all eligibility checks, stored proof (`AUTO_RESOLVE_V1`), unverified resolution record, non-`CLOSED` resolved state, and per-case condition verdicts in T3 audit log. |
| **T8** Workflow Webhooks | `PARTIAL` | **PENDING** | `AgentToolExecutor.toolDispatchWebhook` exists in `agent-tool-executor.ts`, called on registration/pipeline. Missing dispatch on `PUT /api/grievances`, `POST /api/complaints/[id]/assign`, `resolve`, `close`, SLA escalation, reopen (T6), and auto-resolve (T7). SLA tests lack positive recurring pattern & alert test cases. |
| **T10** Explainability (before T9) | `PARTIAL` | **PENDING** | `decision-trace.ts`, `/api/complaints/[id]/trace`, `/trace`, `/citizen/complaints/[id]/trace` exist with PII masking (`PUBLIC_MASKED`). Missing confidence+threshold comparison, policy rule ID+reason, flags, retrieved case IDs+scores, auto-resolve condition breakdown, provider mode, and `CaseFileView.tsx` explainability section. |
| **T9** Officer Queue | `PARTIAL` | **PENDING** | `GrievanceDeskView.tsx`, `SupervisionView.tsx`, `MasterGridView.tsx`, `CaseFileView.tsx` omit AI summary, sentiment, confidence, policy-gate reason, duplicate group badge, SLA alert indicator, Priority = `100*(0.40*sev + 0.35*urg + 0.25*pop)` with inputs, and `"AI-generated, not verified"` labels. `NewGrievanceView.tsx:357` wrongly claims upvotes raise priority. |
| **T11** Accuracy Test | `MISSING` | **PENDING** | No 30+ trilingual/Romanised Marathi synthetic evaluation set or `docs/ACCURACY_REPORT.md`. |
| **T12** Routing Coverage | `MISSING` | **PENDING** | No automated test iterating every `GrievanceCategoryMaster` row to verify valid department or safe human queue fallback without inventing officers. |
| **T13** Voice and Language | `PARTIAL` | **PENDING** | `AiChatbot.tsx:508` silently inserts `fallbackVoiceSample` on unsupported/failed `SpeechRecognition` instead of showing a 3-language error message. Missing translation key parity check script across EN/MR/HI. |
| **T14** Deployment Preparation | `PARTIAL` | **PENDING** | `prisma/schema.postgresql.prisma` exists. `POST /api/sla-risks` lacks `CRON_SECRET` scheduler auth. Deployment guide needs consolidation (without running DB migration or moving `gov-store.json` / base64 photos). |
| **T15** Documentation | `PARTIAL` | **PENDING** | Existing `README.md` & `CURRENT_PROJECT_STATUS_REPORT.md` have stale model/RAG/test counts and Agent 04 weights. Missing `docs/PS_COMPLIANCE_MATRIX.md`, `docs/DEMO_SCRIPT.md`, `docs/OBSERVABILITY_HOOKS.md`, `docs/FINAL_REPORT.md`. |

---

## Task Execution Log

- **Section 0 Completed:** Prompt archived to `docs/MASTER_PROMPT.md`, branch `feature/t3-t15` created, `.gitignore` updated for `.env` & `backups/`, `prisma/dev.db` backed up to `backups/dev.db.pre-t3-t15.bak`, read-only T1 & T2 verification executed (`243 Passed, 0 Failed` + `17` probes, `tsc` Exit `0`, `next build` `71/71` Exit `0`). Live Gemini call: `NOT RUN` (no `AIza...` key in `.env`).
- **T3 Completed:** Added `recordAiSystemAudit` (`src/lib/services/ai-audit.ts`), `SecurityGuard.redactPiiText`, additive `AuditLog` columns (`actor_type`, `agent_name`, `model_name`, `confidence`, `reasoning`, `complaint_id`), wired intake/policy/RAG/duplicate/SLA/tool actions, staff-only `GET /api/audit-logs?actor=AI_SYSTEM` & `/api/audit?actor=AI_SYSTEM`, and UI filter in `AuditRTIView.tsx`. Verified via `tests/test-audit-t3.js` (`26 Passed, 0 Failed`) and full regression (`269 Passed, 0 Failed` + `17` probes).
- **T4 Completed:** Replaced retired `text-embedding-004` with `gemini-embedding-2` (configurable `EMBEDDING_MODEL`), added `TextEmbedding` SQLite table + `VectorStore` (`SqliteInProcessVectorStore`) + `backfillHistoricalEmbeddings`, masked inputs via `SecurityGuard`, wired `RagCaseMemoryService` (`DENSE_SQLITE_COSINE` / `SPARSE_FALLBACK` in UI, trace & audit) & shared cached embeddings in `DuplicateService`. Verified via `tests/test-vector-rag-t4.js` (`17 Passed, 0 Failed`) + regression (`286 Passed, 0 Failed` + `17` probes); live Gemini embedding API call marked `NOT RUN` (no `AIza...` key in `.env`).
- **T5 Completed:** Removed fixed sensitive-ID ordering in `PolicyService`, matched unseen categories directly from `GrievanceCategoryMaster` text/embeddings, wired `/admin/ai` `gov-store.json` threshold & blocking keywords into runtime policy with env fallback, and built transactional validated CSV importer (`dataset-importer.ts`, `import-synthetic-dataset.js`, `POST /api/dataset/import`) with dry-run & overwrite guards. Verified via `tests/test-policy-t5.js` (`16 Passed, 0 Failed`) + regression (`302 Passed, 0 Failed` + `17` probes) + `next build`.

---

## New Marathi & Hindi UI Strings (For Human Review)

*(Populated as tasks T3–T15 add new visible i18n strings)*
