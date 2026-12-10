# JanSahayak AI — Observability Hooks & Masking Reference (For External Telemetry / Langfuse Integration)

> **Scope Note:** Langfuse SDK instrumentation is handled separately and is **not** installed in this codebase. Every AI agent step and PII-masking helper is exposed as a clearly named function below so telemetry wrappers/hooks can wrap inputs and outputs cleanly without modifying business logic.

---

## 1. Orchestration & Agent Step Entrypoints

| Pipeline Stage | Agent / Module | Exact File Path | Exported Function / Method | Notes / Audit Action Written |
|---|---|---|---|---|
| **Stage 1 Orchestration** | Intake + Policy + RAG + Dup Pre-Analysis | `src/lib/services/case-orchestrator.ts` | `CaseOrchestrator.analyzeIntake(input)` | Orchestrates Agents 01–04 pre-confirmation; logs `AI_INTAKE_EXTRACT` (`INTAKE_AGENT`). |
| **Stage 2 Orchestration** | Confirmed Registration & Tool Pipeline | `src/lib/services/case-orchestrator.ts` | `CaseOrchestrator.confirmAndRegister(params, context)` | Runs Policy, Duplicate linking, `AI_SYSTEM` audits, `AUTO_RESOLVE_V1`, Agent 06 & Agent 05. |
| **Agent 01: AI Intake (Router)** | Provider Selection & Mode Check | `src/lib/services/ai-intake.ts` | `getAiIntakeAdapter()`, `getAiProviderStatus()`, `validateGeminiModelConfig()` | Selects `RealAiProvider` (`GEMINI_LIVE`) or `MockAiProvider` (`MOCK_FALLBACK`). |
| **Agent 01: Live Gemini** | Structured Extraction + Sentiment | `src/lib/services/ai-intake.ts` | `RealAiProvider.prototype.extractGrievance(input)` | Calls Gemini `:generateContent` with `sanitizeCivicText` / masked input; returns `sentiment_source: 'LIVE_AI_MODEL'`. |
| **Agent 01: Mock / Fallback** | Deterministic Trilingual Extractor | `src/lib/services/ai-intake.ts` | `MockAiProvider.prototype.extractGrievance(input)` | Uses `classifyCivicGrievance` (`src/lib/marathi-nlu.ts`) + deterministic sentiment. |
| **Agent 02: Policy Gate** | Runtime Master Evaluation | `src/lib/services/policy-service.ts` | `PolicyService.evaluateFromMaster(intake, targetCategoryId?, options?)` | Reads `GrievanceCategoryMaster` + `readRuntimeGovernanceConfig()`; logs `AI_POLICY_EVALUATE`. |
| **Embeddings (T4)** | Dense Embedding Generator & Masker | `src/lib/services/embedding-service.ts` | `generateDenseEmbedding(text, options?)`, `maskEmbeddingInput(text)`, `backfillHistoricalEmbeddings()` | Validates `EMBEDDING_MODEL` (`gemini-embedding-2`); redacts PII before HTTP call. |
| **Vector Store (T4)** | SQLite Cosine Vector Search | `src/lib/services/vector-store.ts` | `SqliteInProcessVectorStore.prototype.upsertEmbeddings`, `.queryNearest` | Queries `TextEmbedding` (`text_embeddings`); returns cosine similarities. |
| **Agent 03: Vector RAG** | Precedent Retrieval & SOP Synthesis | `src/lib/services/rag-service.ts` | `RagCaseMemoryService.searchSimilarCases(query)`, `.synthesizeFieldSop(...)` | Returns `DENSE_SQLITE_COSINE` or `SPARSE_FALLBACK` results; logs `AI_RAG_RETRIEVAL`. |
| **Agent 04: Duplicate Detector** | 6-Factor Similarity & Root Clustering | `src/lib/services/duplicate-service.ts` | `DuplicateService.detectDuplicates(input)`, `.linkToRootIncident(params)` | Preserves unique tokens; logs `AI_DUPLICATE_CHECK` (`DUPLICATE_AGENT`). |
| **Agent 05: SLA Monitor** | Breach Prediction & Pattern Detection | `src/lib/services/sla-risk-service.ts` | `SlaRiskService.analyzeComplaintSla(...)`, `.detectRecurringPatterns()`, `.runMonitoringCycle(...)` | Records `MonitoringRun`, `SlaRiskAlert`, `SLA_PROACTIVE_ALERT` audit + `SLA_ESCALATION` webhook. |
| **Safe Auto-Resolve (T7)** | 7-Condition Eligibility Evaluator | `src/lib/services/auto-resolve.ts` | `evaluateSafeAutoResolve(params)`, `recordAndApplySafeAutoResolve(params)` | Evaluates `AUTO_RESOLVE_V1`; logs `AUTO_RESOLVE_EVALUATION` (`AUTO_RESOLVE_AGENT`). |
| **Agent 06: Tool Executor** | Autonomous State, Assign, Webhook, Notify | `src/lib/services/agent-tool-executor.ts` | `toolUpdateDatabaseState`, `toolAutonomousAssignment`, `toolDispatchWebhook`, `toolSendMultichannelNotification`, `executeAutonomousBackendPipeline` | Persists `AgentToolExecutionLog` & `AI_SYSTEM` audit records (`TOOL_*`). |
| **Queue Priority & Sentiment (T9)** | Deterministic Priority & Sentiment | `src/lib/services/queue-scoring.ts` | `computeOfficerPriorityScore(input)`, `computeDeterministicSentiment(text, urgency, sensitive)` | Computes `100 x (0.40*sev + 0.35*urg + 0.25*pop)` excluding upvotes/duplicates. |
| **T3 Unified AI Audit** | `AI_SYSTEM` Audit Helper | `src/lib/services/ai-audit.ts` | `recordAiSystemAudit(input)`, `resolveHonestAuditModel(model, isDet)` | Enforces `actor_type: 'AI_SYSTEM'` + `SecurityGuard.redactPiiText` on reasoning. |
| **T10 Explainability Trace** | Structured Audit Package | `src/lib/services/decision-trace.ts` | `DecisionTraceService.getComplaintAuditPackage(id, viewMode)` | Builds `decision_trace` & `explainability`, enforcing `PUBLIC_MASKED` redaction for non-staff. |

---

## 2. PII Masking & Prompt-Sanitization Helpers (`src/lib/security.ts`)

Always pass user-supplied complaint text or metadata through these `SecurityGuard` helpers before transmitting spans/prompts to external observability systems (such as Langfuse) or external AI APIs:

1. **`SecurityGuard.redactPiiText(input: string): string`** (`src/lib/security.ts:157`)
   - Masks emails (`[REDACTED_EMAIL]`), Indian phone numbers (`[REDACTED_PHONE]`), 12-digit ID/Aadhaar-like numbers (`[REDACTED_ID]`), and PAN numbers (`[REDACTED_PAN]`).
   - Also invoked automatically by `recordAiSystemAudit` (`src/lib/services/ai-audit.ts`), `maskEmbeddingInput` (`src/lib/services/embedding-service.ts`), and `DecisionTraceService` (`PUBLIC_MASKED` view).
2. **`SecurityGuard.maskPii({ name?, phone?, email?, location? })`** (`src/lib/security.ts:71`)
   - Produces anonymized field masks (`R**** P****`, `******3210`, `c*****@domain`).
3. **`SecurityGuard.sanitizeCivicText(input: string): string`** (`src/lib/security.ts:145`)
   - Strips HTML tags and redacts common prompt-injection phrases (`system prompt`, `ignore previous instructions`, `drop table`, `exec(`).

### Recommended Teammate Wrapping Pattern (Non-Invasive)
- Wrap `CaseOrchestrator.analyzeIntake` and `CaseOrchestrator.confirmAndRegister` as root parent spans using masked input via `SecurityGuard.redactPiiText(rawText)`.
- Attach child spans around `extractGrievance`, `evaluateFromMaster`, `searchSimilarCases`, `detectDuplicates`, `evaluateSafeAutoResolve`, and `toolDispatchWebhook`, recording `provider_mode`, `model_used`, `confidence`, and `policy_rule_id` metadata without raw citizen contact details.
