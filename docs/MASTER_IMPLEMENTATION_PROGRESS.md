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
| **T6** Citizen Confirm or Dispute | `PARTIAL` | **PASS** | `prisma/schema.prisma` (`Complaint.reopen_count`), `src/lib/state-machine.ts` (`RESOLUTION_REPORTED -> REOPENED`, `REOPENED -> HUMAN_REVIEW_REQUIRED`), `src/app/api/feedback/route.ts` (owning-citizen 403 check, dispute reason validation, 409 state-machine enforcement, idempotency, transactional `ComplaintStatusHistory`, `ComplaintEvent`, simulated `Notification`, `AuditLog`, `reopen_count++`, sensitive cases reopen to `HUMAN_REVIEW_REQUIRED`, 48h expedited SLA assumption), `src/components/pages/GrievanceDetailView.tsx` & `src/lib/i18n.tsx` (EN/MR/HI confirm/dispute card + reopen badge). Verified: `tests/test-confirm-dispute-t6.js` (`15 Passed, 0 Failed`) + regression (`317 Passed, 0 Failed`). |
| **T7** Safe Auto-Resolve | `MISSING` | **PASS** | `prisma/schema.prisma` & `prisma/schema.postgresql.prisma` (`Complaint.auto_resolve_verdict_json`), `src/lib/services/auto-resolve.ts` (`evaluateSafeAutoResolve`, `recordAndApplySafeAutoResolve`, `AUTO_RESOLVE_RULE_ID = 'AUTO_RESOLVE_V1'`), `src/lib/state-machine.ts` (`AI_SYSTEM`-only `REGISTERED`/`TRIAGED -> CITIZEN_NOTIFIED` transition with all-7-conditions proof gate; `AI_SYSTEM -> CLOSED` blocked), `src/lib/services/case-orchestrator.ts`, `/api/complaints/register-confirmed`, `/api/grievances`, `src/lib/i18n.tsx` (`aiUnverifiedLabel`). Verified: `tests/test-auto-resolve-t7.js` (`36 Passed, 0 Failed`) + full regression (`353 Passed, 0 Failed` + `17` probes). |
| **T8** Workflow Webhooks | `PARTIAL` | **PASS** | `src/lib/services/agent-tool-executor.ts` (`event` + `idempotency_key` carrying `eventType` in `WH:<id>:<eventType>:...`, `SIMULATED` default), `PUT /api/grievances` (`MANUAL_ROUTED`, `MANUAL_ASSIGNED`, lifecycle status webhooks), `POST /api/complaints/[id]/assign` (`MANUAL_ASSIGNED`), `resolve` (`COMPLAINT_RESOLVED`), `close` (`COMPLAINT_CLOSED`), `status`, `POST /api/feedback` (`COMPLAINT_REOPENED`, `COMPLAINT_CLOSED`), `SlaRiskService.runMonitoringCycle` (`SLA_ESCALATION`), auto-resolve (`AUTO_RESOLVED`). Verified: `tests/test-webhooks-sla-t8.js` (`21 Passed, 0 Failed`, including positive recurring pattern & SLA alert assertions) + full regression (`374 Passed, 0 Failed` + `17` probes). |
| **T10** Explainability (before T9) | `PARTIAL` | **PASS** | `src/lib/services/decision-trace.ts` (`DecisionExplainability`: confidence vs threshold, policy rule ID & reasons, flags, provider mode & model, retrieved case IDs + similarity scores, `AUTO_RESOLVE_V1` condition breakdown, T3 `AI_SYSTEM` audit records, PII redaction in `PUBLIC_MASKED`), `src/lib/services/case-orchestrator.ts` (persists policy rule metadata & scored precedents), `src/components/ExplainabilityPanel.tsx`, `src/app/trace/page.tsx`, `src/app/citizen/complaints/[id]/trace/page.tsx`, `src/components/pages/admin/CaseFileView.tsx`, `src/lib/i18n.tsx`. Verified: `tests/test-explainability-t10.js` (`19 Passed, 0 Failed`) + `next build` (`72/72`) + full regression (`393 Passed, 0 Failed` + `17` probes). |
| **T9** Officer Queue | `PARTIAL` | **PASS** | `src/lib/services/queue-scoring.ts` (`computeOfficerPriorityScore` `= 100*(0.40*sev + 0.35*urg + 0.25*pop)` strictly excluding upvotes/duplicate counts; `computeDeterministicSentiment`), `src/lib/services/ai-intake.ts` (`LIVE_AI_MODEL` vs `DETERMINISTIC_LEXICON` sentiment), `src/lib/services/case-orchestrator.ts`, `src/lib/prisma-mappers.ts`, `src/app/api/grievances/route.ts`, `src/components/cases.tsx` (`CaseRow`), `MasterGridView.tsx`, `CaseFileView.tsx`, `NewGrievanceView.tsx` (removed false upvote priority claim), `src/lib/i18n.tsx` (`aiUnverifiedLabel` + queue metrics). Verified: `tests/test-officer-queue-t9.js` (`16 Passed, 0 Failed`) + full regression (`409 Passed, 0 Failed` + `17` probes). |
| **T11** Accuracy Test | `MISSING` | **PASS** (mock mode; live NOT RUN) | `tests/accuracy-dataset-t11.json` (34 fixed trilingual, Romanised Marathi, off-topic & ambiguous cases), `tests/test-accuracy-t11.js`, `docs/ACCURACY_REPORT.md` (unfiltered metrics: Category 76.5%, Dept 73.5%, Urgency 50.0%, Location 41.2%, Language 91.2%; Clear confidence 0.788 vs Ambiguous 0.483; 0 prompt/lexicon tuning). Verified: `5 Passed, 0 Failed` + full regression (`414 Passed, 0 Failed` + `17` probes). |
| **T12** Routing Coverage | `MISSING` | **PASS** | `src/lib/services/fk-resolver.ts` (`resolveMasterDeptCodeStrict`), `src/lib/services/policy-service.ts` (`unmappedDepartment` hold + `RULE-UNMAPPED-DEPT-01` + warning log), `tests/test-routing-coverage-t12.js` (covers all 30 `GrievanceCategoryMaster` rows + unmapped `D999` safeguard; verifies valid depts or safe human queue, `ELE` 0-officer leave-unassigned check, zero invented officers). Verified: `11 Passed, 0 Failed` + full regression (`425 Passed, 0 Failed` + `17` probes). |
| **T13** Voice and Language | `PARTIAL` | **PASS** (browser check NOT RUN) | `src/components/AiChatbot.tsx` (removed `fallbackVoiceSample`, shows localized `[data-testid="voice-error-banner"]` in EN/MR/HI on unsupported/failed `SpeechRecognition`, `recognition.lang` synced to `en-IN`/`mr-IN`/`hi-IN`), `src/lib/i18n.tsx` (`voiceUnsupportedMsg`, `voiceFailedMsg`, `js_lang` reload persistence + `<html lang>` sync), `scripts/check-i18n-parity.js` (`290` keys checked, `0` missing), `tests/test-voice-lang-t13.js` (`5 Passed, 0 Failed`) + full regression (`430 Passed, 0 Failed` + `17` probes). Live browser UI check marked `NOT RUN` (Chrome DevTools remote debugging unavailable; manual steps listed below). |
| **T14** Deployment Preparation | `PARTIAL` | **PASS** (migrations `NOT IMPLEMENTED`) | `src/app/api/sla-risks/route.ts` (`CRON_SECRET` via `x-cron-secret` or `Authorization: Bearer` using `crypto.timingSafeEqual`, preserving `requireStaff` role auth and blocking cron from staff-only `ACKNOWLEDGE_ALERT`), `.env.example` (`CRON_SECRET`), `docs/DEPLOYMENT.md`. PostgreSQL switch, `gov-store.json` DB migration, and S3/GCS photo storage left cleanly `NOT IMPLEMENTED` until hosting target approval. Verified: `tests/test-deployment-prep-t14.js` (`10 Passed, 0 Failed`) + full regression (`440 Passed, 0 Failed` + `17` probes). |
| **T15** Documentation & Final Integration | `PARTIAL` | **PASS** | Rewrote `README.md`, created `docs/PS_COMPLIANCE_MATRIX.md`, `docs/DEMO_SCRIPT.md`, `docs/OBSERVABILITY_HOOKS.md`, `docs/FINAL_REPORT.md`, `tests/test-final-scenarios.js` (`15 Passed, 0 Failed`), and corrected `CURRENT_PROJECT_STATUS_REPORT.md` (33 models, Dense Vector RAG, exact Agent 04 weights, real test totals `455 Passed + 17 probes`). Final integration passed completely (`tsc` Exit `0`, `next build` `72/72` Exit `0`, all 21 verification scripts Exit `0`; lint unconfigured; live Gemini key & Chrome browser E2E marked `NOT RUN`). |

---

## Task Execution Log

- **Section 0 Completed:** Prompt archived to `docs/MASTER_PROMPT.md`, branch `feature/t3-t15` created, `.gitignore` updated for `.env` & `backups/`, `prisma/dev.db` backed up to `backups/dev.db.pre-t3-t15.bak`, read-only T1 & T2 verification executed (`243 Passed, 0 Failed` + `17` probes, `tsc` Exit `0`, `next build` `71/71` Exit `0`). Live Gemini call: `NOT RUN` (no `AIza...` key in `.env`).
- **T3 Completed:** Added `recordAiSystemAudit` (`src/lib/services/ai-audit.ts`), `SecurityGuard.redactPiiText`, additive `AuditLog` columns (`actor_type`, `agent_name`, `model_name`, `confidence`, `reasoning`, `complaint_id`), wired intake/policy/RAG/duplicate/SLA/tool actions, staff-only `GET /api/audit-logs?actor=AI_SYSTEM` & `/api/audit?actor=AI_SYSTEM`, and UI filter in `AuditRTIView.tsx`. Verified via `tests/test-audit-t3.js` (`26 Passed, 0 Failed`) and full regression (`269 Passed, 0 Failed` + `17` probes).
- **T4 Completed:** Replaced retired `text-embedding-004` with `gemini-embedding-2` (configurable `EMBEDDING_MODEL`), added `TextEmbedding` SQLite table + `VectorStore` (`SqliteInProcessVectorStore`) + `backfillHistoricalEmbeddings`, masked inputs via `SecurityGuard`, wired `RagCaseMemoryService` (`DENSE_SQLITE_COSINE` / `SPARSE_FALLBACK` in UI, trace & audit) & shared cached embeddings in `DuplicateService`. Verified via `tests/test-vector-rag-t4.js` (`17 Passed, 0 Failed`) + regression (`286 Passed, 0 Failed` + `17` probes); live Gemini embedding API call marked `NOT RUN` (no `AIza...` key in `.env`).
- **T5 Completed:** Removed fixed sensitive-ID ordering in `PolicyService`, matched unseen categories directly from `GrievanceCategoryMaster` text/embeddings, wired `/admin/ai` `gov-store.json` threshold & blocking keywords into runtime policy with env fallback, and built transactional validated CSV importer (`dataset-importer.ts`, `import-synthetic-dataset.js`, `POST /api/dataset/import`) with dry-run & overwrite guards. Verified via `tests/test-policy-t5.js` (`16 Passed, 0 Failed`) + regression (`302 Passed, 0 Failed` + `17` probes) + `next build`.
- **T6 Completed:** Added `Complaint.reopen_count`, enforced owning-citizen-only (`403`), required dispute reason (`400`), `validateStateTransition` (`409` invalid state), idempotent confirm/dispute, sensitive reopen routing (`-> REOPENED -> HUMAN_REVIEW_REQUIRED` + `HumanReview`), `ComplaintStatusHistory`, `ComplaintEvent`, simulated `Notification`, and `AuditLog`. **SLA Assumption for Reopened Cases:** Reopened cases receive an expedited `48`-hour remediation window from the dispute timestamp (`Date.now() + 48h`). Verified via `tests/test-confirm-dispute-t6.js` (`15 Passed, 0 Failed`) + regression (`317 Passed, 0 Failed` + `17` probes).
- **T7 Completed:** Built safe auto-resolve engine (`src/lib/services/auto-resolve.ts`, `AUTO_RESOLVE_V1`) enforcing all 7 checks (`master_allows_auto_resolution`, `not_sensitive`, `not_identity_hiding`, `no_ai_failure`, `confidence_above_threshold`, `no_cost_field_contractor_approval`, `no_safety_or_legal_flag`), storing every case's verdict in `Complaint.auto_resolve_verdict_json` + T3 `AI_SYSTEM` audit log, creating an unverified `ResolutionReport` (`is_verified: false`, labelled `AI-generated, not verified`) and transitioning only via `AI_SYSTEM` + valid proof gate to `CITIZEN_NOTIFIED` (never `CLOSED`). Verified via `tests/test-auto-resolve-t7.js` (`36 Passed, 0 Failed`) + full regression (`353 Passed, 0 Failed` + `17` probes).
- **T8 Completed:** Wired simulated, idempotent `AgentToolExecutor.toolDispatchWebhook` (`eventType` embedded in `idempotency_key`) across `PUT /api/grievances`, `POST /api/complaints/[id]/assign`, `resolve`, `close`, `status`, `POST /api/feedback` (`COMPLAINT_REOPENED`/`COMPLAINT_CLOSED`), `SlaRiskService.runMonitoringCycle` (`SLA_ESCALATION`), and T7 auto-resolve (`AUTO_RESOLVED`). Added positive SLA pattern & alert monitoring tests in `tests/test-webhooks-sla-t8.js` (`21 Passed, 0 Failed`) + full regression (`374 Passed, 0 Failed` + `17` probes).
- **T10 Completed (before T9):** Extended `DecisionTraceService.getComplaintAuditPackage` with structured `explainability` (confidence & threshold, policy rule ID & reasons, safety/policy flags, retrieved case IDs with scores, `AUTO_RESOLVE_V1` 7-condition verdict, provider mode & model, linked T3 `AI_SYSTEM` audit logs, `"AI-generated, not verified"` badge, and `PUBLIC_MASKED` PII redaction), rendered via `ExplainabilityPanel` on `/trace`, `/citizen/complaints/[id]/trace`, and `CaseFileView`. Verified via `tests/test-explainability-t10.js` (`19 Passed, 0 Failed`), `next build` (`72/72`), and full regression (`393 Passed, 0 Failed` + `17` probes).
- **T9 Completed:** Added transparent Officer Queue priority scoring `100 x (0.40*sev + 0.35*urg + 0.25*pop)` (excluding submission counts & upvotes), labelled sentiment (`LIVE_AI_MODEL` or `DETERMINISTIC_LEXICON`), AI summary, confidence, policy-gate reason, duplicate group, SLA alerts, and `"AI-generated, not verified"` labels across `CaseRow`, `MasterGridView`, and `CaseFileView`, and corrected `NewGrievanceView.tsx`. Verified via `tests/test-officer-queue-t9.js` (`16 Passed, 0 Failed`) + full regression (`409 Passed, 0 Failed` + `17` probes).
- **T11 Completed:** Created fixed 34-case trilingual/Romanised Marathi/ambiguous/off-topic benchmark (`tests/accuracy-dataset-t11.json`) and runner (`tests/test-accuracy-t11.js`) outputting unfiltered metrics and every failure in `docs/ACCURACY_REPORT.md` under `MOCK_FALLBACK` (live Gemini call `NOT RUN`; zero prompt/lexicon tuning). Verified via `tests/test-accuracy-t11.js` (`5 Passed, 0 Failed`) + full regression (`414 Passed, 0 Failed` + `17` probes).
- **T12 Completed:** Verified routing coverage across all 30 `GrievanceCategoryMaster` categories (valid department or `HUMAN_REVIEW_REQUIRED`, zero invented officers including `ELE` with 0 seeded officers) and added strict missing-department safeguard (`resolveMasterDeptCodeStrict`, `RULE-UNMAPPED-DEPT-01`) verified with `D999 -> HUMAN_REVIEW_REQUIRED`. Verified via `tests/test-routing-coverage-t12.js` (`11 Passed, 0 Failed`) + full regression (`425 Passed, 0 Failed` + `17` probes).
- **T13 Completed (Browser Check NOT RUN):** Removed silent `fallbackVoiceSample` voice insertion from `AiChatbot.tsx`, added 3-language unsupported/error voice alerts (`voiceUnsupportedMsg`, `voiceFailedMsg`), kept `SpeechRecognition.lang` (`en-IN`/`mr-IN`/`hi-IN`) & `localStorage` (`js_lang`) reload persistence synced, and created `scripts/check-i18n-parity.js` (`290` keys verified, `0` missing/empty). Browser subagent check failed to connect (`DevToolsActivePort ENOENT` — Chrome remote debugging disabled), so live browser check is marked `NOT RUN` with manual verification steps documented below. Verified via `tests/test-voice-lang-t13.js` (`5 Passed, 0 Failed`) + full regression (`430 Passed, 0 Failed` + `17` probes).
- **T14 Completed:** Added constant-time `CRON_SECRET` scheduler authentication (`x-cron-secret` or `Bearer`) to `POST /api/sla-risks` while keeping existing `requireStaff` RBAC and restricting `ACKNOWLEDGE_ALERT` to authenticated staff sessions, updated `.env.example`, and consolidated hosting prep in `docs/DEPLOYMENT.md` (marking PostgreSQL cutover, `gov-store.json` DB migration, and external photo object storage `NOT IMPLEMENTED` awaiting explicit approval). Verified via `tests/test-deployment-prep-t14.js` (`10 Passed, 0 Failed`) + full regression (`440 Passed, 0 Failed` + `17` probes).
- **T15 & Final Integration Completed:** Rewrote `README.md`, created `docs/PS_COMPLIANCE_MATRIX.md`, `docs/DEMO_SCRIPT.md`, `docs/OBSERVABILITY_HOOKS.md`, `tests/test-final-scenarios.js`, corrected `CURRENT_PROJECT_STATUS_REPORT.md` (33 Prisma models, Dense Vector RAG, Agent 04 weights, verified totals), and generated `docs/FINAL_REPORT.md`. Full integration verified: `tsc --noEmit` (Exit `0`), `next build` (`72/72`, Exit `0`), `scripts/check-i18n-parity.js` (`290` keys, Exit `0`), and all 21 test scripts (`455 Passed, 0 Failed` + `17` endpoint/auth probes).

---

## New Marathi & Hindi UI Strings (For Human Review)

### T6 Strings (`src/lib/i18n.tsx`)
- `disputeTitle`: MR `निराकरणाची पुष्टी करा किंवा आक्षेप नोंदवा` | HI `समाधान की पुष्टि करें या आपत्ति दर्ज करें`
- `disputeReasonLabel`: MR `तक्रार पुन्हा उघडायची असल्यास कारण आवश्यक` | HI `पुनः खोलने के लिए कारण आवश्यक है`
- `disputeReasonRequired`: MR `प्रकरण पुन्हा उघडण्यासाठी कृपया कारण नमूद करा (किमान ३ अक्षरे).` | HI `मामला पुनः खोलने के लिए कृपया कारण दर्ज करें (कम से कम 3 अक्षर)।`
- `reopenedCountLabel`: MR `पुन्हा उघडले` | HI `पुनः खोला गया`
- `timesSuffix`: MR `वेळा` | HI `बार`
- `sensitiveReopenNote`: MR `संवेदनशील तक्रारींवरील आक्षेप स्वयंचलितपणे मानवी पुनरावलोकनाकडे पाठवले जातात.` | HI `संवेदनशील मामलों की आपत्तियाँ स्वतः मानव समीक्षा के लिए भेजी जाती हैं।`

### T7 Strings (`src/lib/i18n.tsx`)
- `aiUnverifiedLabel`: MR `AI-निर्मित, अद्याप पडताळलेले नाही` | HI `AI-जनित, सत्यापित नहीं`

### T10 Strings (`src/lib/i18n.tsx`)
- `explainabilityTitle`: MR `AI निर्णय स्पष्टीकरण` | HI `AI निर्णय स्पष्टीकरण`
- `confidenceVsThreshold`: MR `विश्वास पातळी व मर्यादा` | HI `विश्वास स्तर बनाम सीमा`
- `policyRuleLabel`: MR `धोरण नियम व कारण` | HI `नीति नियम एवं कारण`
- `flagsLabel`: MR `सुरक्षा व धोरण ध्वज` | HI `सुरक्षा एवं नीति संकेत`
- `retrievedPrecedentsLabel`: MR `मागील संदर्भ प्रकरणे` | HI `पिछले संदर्भ मामले`
- `autoResolveVerdictLabel`: MR `स्वयं-निराकरण पात्रता निर्णय` | HI `स्वतः समाधान पात्रता निर्णय`
- `providerModeLabel`: MR `AI प्रदाता पद्धत` | HI `AI प्रदाता मोड`
- `aiAuditRecordsLabel`: MR `AI_SYSTEM लेखापरीक्षण नोंदी` | HI `AI_SYSTEM ऑडिट रिकॉर्ड`
- `conditionPassedLabel`: MR `पात्र` | HI `उत्तीर्ण`
- `conditionBlockedLabel`: MR `प्रतिबंधित` | HI `अवरुद्ध`
- `viewFullTraceLabel`: MR `संपूर्ण निर्णय ट्रेस पहा` | HI `पूर्ण निर्णय ट्रेस देखें`
- `publicMaskedNotice`: MR `सार्वजनिक गोपनीय दृश्य: वैयक्तिक माहिती झाकलेली आहे.` | HI `सार्वजनिक गोपनीय दृश्य: व्यक्तिगत जानकारी छिपाई गई है।`

### T9 Strings (`src/lib/i18n.tsx`)
- `aiSummaryLabel`: MR `AI सारांश` | HI `AI सारांश`
- `sentimentLabel`: MR `भावना विश्लेषण` | HI `भावना`
- `confidenceLabel`: MR `विश्वास पातळी` | HI `विश्वास`
- `policyGateLabel`: MR `धोरण नियम` | HI `नीति गेट`
- `duplicateGroupLabel`: MR `डुप्लिकेट गट` | HI `डुप्लिकेट समूह`
- `slaAlertLabel`: MR `SLA सूचना` | HI `SLA चेतावनी`
- `priorityScoreLabel`: MR `प्राधान्य गुण` | HI `प्राथमिकता अंक`
- `duplicatesNoBoostNote`: MR `तक्रार संख्या व अपव्होट्स ग्राह्य नाहीत` | HI `शिकायत संख्या व अपवोट शामिल नहीं`
- `sentimentLiveLabel`: MR `थेट AI मॉडेल` | HI `लाइव AI मॉडल`
- `sentimentDeterministicLabel`: MR `नियम-आधारित शब्दकोश` | HI `नियम-आधारित शब्दकोश`

### T13 Strings (`src/lib/i18n.tsx` & `src/components/AiChatbot.tsx`)
- `voiceUnsupportedMsg`: MR `या ब्राउझरमध्ये व्हॉइस इनपुट उपलब्ध नाही. कृपया आपली तक्रार मराठी, हिंदी किंवा इंग्रजीत टाइप करा.` | HI `इस ब्राउज़र में वॉइस इनपुट समर्थित नहीं है। कृपया अपनी शिकायत हिंदी, मराठी या अंग्रेज़ी में टाइप करें।`
- `voiceFailedMsg`: MR `व्हॉइस ओळख अयशस्वी झाली किंवा मायक्रोफोनची परवानगी नाकारली गेली. कृपया मायक्रोफोन तपासा किंवा टाइप करा.` | HI `आवाज़ पहचान विफल रही या माइक्रोफ़ोन अनुमति अस्वीकृत हुई। कृपया माइक अनुमति जांचें या टाइप करें।`

### T13 Manual Browser Verification Steps (Live Check Marked NOT RUN)
1. Start `npm run dev` and open `http://localhost:3000` at desktop (`1280x800`) width — confirm English default UI.
2. Switch language to Marathi (`मराठी`), refresh the browser (`F5`), and verify Marathi persists across reload (`localStorage.getItem('js_lang') === 'mr'`).
3. Open the bottom-right AI Chatbot and click the microphone button with `SpeechRecognition` unsupported (e.g., Firefox) or mic permission denied — confirm zero sample text is inserted and the `[data-testid="voice-error-banner"]` displays clearly in Marathi, Hindi, and English.
4. Repeat in mobile viewport (`390x844`) via DevTools Device Toolbar to confirm responsive header, language switcher, and chatbot drawer layout.
