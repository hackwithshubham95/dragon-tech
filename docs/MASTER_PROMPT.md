ROLE
You are the lead engineer on my EXISTING project, JanSahayak AI (HackFusion 4.0,
Next.js 14, Prisma, SQLite). Complete tasks T3 to T15 sequentially and
autonomously, testing after every task. Do not rebuild. Improve and complete.
Status: T0 (baseline) done. T1 (security) done. T2 (real AI provider) is under
testing and is NOT assumed complete.

SECTION 0: SETUP (no feature work yet)
a) Save this entire prompt verbatim to docs/MASTER_PROMPT.md. Before every task,
   and after any interruption, re-read that task's section, the progress file
   and "git log --oneline -20".
b) Run git status. Create branch feature/t3-t15 from the current state. Commit
   after each passing task ("T3: ..."). Never push, force-push, rebase,
   reset --hard or clean. Never commit .env, *.db, backups or secrets.
c) Read the official problem statement and project status report if present
   (docs/ or repo root), prisma/schema.prisma, src/lib, src/app/api, src/components
   and all test scripts.
d) Back up prisma/dev.db to backups/ (git-ignored) before the first schema change.
e) Create docs/MASTER_IMPLEMENTATION_PROGRESS.md with a matrix for T2 to T15
   (initial status: already implemented / partial / missing, with file evidence).
f) Verify T1 and T2 read-only: run tsc, next build and every existing test script,
   plus the T1 negative security tests. Record the pass counts as the REGRESSION
   BASELINE; counts may only go up.
   T2 acceptance: GEMINI_MODEL is validated against Google's model list; the UI and
   logs show live, mock or fallback; a genuine AI failure routes to human review;
   one real live Gemini call succeeds if a valid key is configured. If no valid
   key exists, mark "live call NOT RUN", make sure the explicit mock mode works
   without forcing human review, and continue.
   If T1 or any other T2 criterion fails, STOP and report.

GLOBAL RULES
1. Implement only what is missing or incomplete. Reuse working code. If something
   is already correct, leave it and record "already correct".
2. Preserve T0 to T2 behaviour, T1 security (authentication, role checks, masking,
   DEMO_MODE, password hashing), UI design and the three languages.
3. No new dependency and no new test framework without asking. No destructive
   migration. Database changes must be additive. Back up first.
4. New tests use a separate test database (DATABASE_URL override with a copy of the
   seed data). They must never write to prisma/dev.db. Existing tests stay as they
   are. Never weaken, skip or delete a test or change an expected value to pass.
5. No secrets in code, logs, reports or commits. Synthetic data only.
6. Notifications and webhooks stay SIMULATED by default. Never contact the
   department directory's mock emails, phones or webhooks. No real email, SMS or
   WhatsApp.
7. Never silently replace a real AI integration with a mock. Label real, simulated
   and fallback modes in the UI, logs and reports.
8. Safety, never break: never auto-reject a grievance; never decide legal
   liability; never auto-close or auto-resolve a sensitive or identity-hiding case;
   keep the ₹25,000 and every approval gate; no AI-generated SQL; each citizen keeps
   their own token, and nothing is silently merged or dropped.
9. AI outputs shown to people (summaries, sentiment, scores, risk, SOP, resolution
   text) carry the label "AI-generated, not verified" in English, Marathi and Hindi.
10. All new visible text goes through the existing i18n in English, Marathi and
    Hindi. List new Marathi and Hindi strings in the progress file for human review.
11. Langfuse is built by a teammate and is not in this code. Do NOT add it. Do not
    break existing masking. Keep agent steps as clearly named functions.
12. Complaint text sent to any external AI service (including embeddings) must be
    masked with the existing sanitiser first.

PER-TASK LOOP
Understand, inspect existing code, implement only the gap, run the task's tests,
fix, rerun, then run the REGRESSION GATE: tsc, all existing test scripts (counts
not below baseline), the T1 negative tests. Run "next build" after T5, T10 and T15.
Maximum 3 fix attempts per failure; then mark the task PARTIAL or BLOCKED with the
root cause and move on. A task is PASS only when every acceptance criterion has
evidence (command output, file and line, or a browser observation). Update the
progress file, commit, continue to the next task without asking me.

TASKS (this order)

T3. AI_SYSTEM AUDIT
- One helper records every AI or agent action: actor "AI_SYSTEM", model,
  confidence, timestamp, reasoning, complaint link. Reuse AuditLog; add columns or
  structured metadata additively if needed. Deterministic steps use an honest model
  name such as "deterministic-rules-vN", never a Gemini name.
- Call it from: intake, policy decision, RAG retrieval, duplicate decision, SLA alert,
  tool actions (assignment, webhook, notification) and, later, auto-resolve. Later
  tasks must use this helper. No personal data in the reasoning text.
- Staff-only query: GET /api/audit-logs?actor=AI_SYSTEM; show an AI_SYSTEM filter
  in the audit page.
- Tests: one record per agent in the required shape; non-staff blocked.

T4. DENSE VECTOR RAG
- Replace text-embedding-004 everywhere. Embedding model is configurable
  (EMBEDDING_MODEL), validated against Google's current model list; prefer
  gemini-embedding-2 if available.
- Add an additive embeddings table and a VectorStore interface. Default store:
  persistent embeddings in SQLite with in-process cosine search, labelled honestly
  as such everywhere. Do not add pgvector or any vector database without asking.
- Idempotent, resumable, rate-limited backfill of the 800 history rows; masked inputs.
- Retrieval returns top-k with similarity scores and a rationale (which text matched).
- Keep the sparse search only as a labelled fallback (SPARSE_FALLBACK) shown in the
  UI, trace and audit. Duplicate detection uses the same embeddings, cached.
- Past cases stay supporting evidence only.
- Without a valid key: build and test with mocked HTTP, mark live verification NOT RUN,
  continue.
- Tests: ranking, fallback, masking, idempotent backfill, failure handling.

T5. DATA-DRIVEN POLICY
- Sensitive, identity-hiding, auto-resolution flags, department, SLA come only from
  GrievanceCategoryMaster rows. Remove the fixed sensitive-ID ordering.
- Category matching must still work for categories not in the hardcoded keyword table:
  fall back to matching the master's own category and subcategory text (and
  embeddings if available). Keep existing keywords only as hints.
- Wire /admin/ai settings (confidence threshold, sensitive keywords) into the runtime
  policy, with the environment value as the fallback. No database migration of
  gov-store.json.
- Add a validated dataset import (script, and an admin-only API if small): header and
  ID checks, foreign-key checks, dry-run by default, transactional, no overwrite
  without an explicit flag.
- Tests on the test database with a differently structured master (changed IDs and
  names, different flags). Behaviour must follow the data.

T6. CITIZEN CONFIRM OR DISPUTE
- Owning citizen only. Confirm moves toward CLOSED only along valid state-machine
  transitions. A dispute (reason required) moves to REOPENED through
  validateStateTransition and writes ComplaintStatusHistory, ComplaintEvent, a
  simulated Notification and an AuditLog. Sensitive cases reopen to human review.
- Record the reopen count. State your SLA assumption for reopened cases in the report.
- Idempotent; invalid state returns 409; other citizens get 403.
- UI in three languages (extend the existing confirm/reopen card).
- Tests: confirm, dispute, wrong owner, wrong state, history rows written.

T7. SAFE AUTO-RESOLVE
- Eligible only if ALL: master allows auto-resolution; not sensitive; not
  identity-hiding; no AI failure; confidence above the threshold; no estimated cost,
  field work, contractor or approval need; no safety or legal flag.
- Action: record a resolution text taken from the master or a retrieved precedent,
  labelled unverified, and move the case to a resolved state awaiting citizen
  confirmation. The AI never sets CLOSED. Any new state-machine path is allowed only
  for actor AI_SYSTEM with a stored eligibility proof; document it.
- For EVERY registered case, store the verdict with each condition pass or fail
  (rule ID, for example AUTO_RESOLVE_V1), approved or rejected, in the audit log (T3).
- Tests (use the explicit mock mode): a routine case resolves; sensitive, low
  confidence, costed and non-permitted cases never do; sensitive can never close.

T8. WORKFLOW WEBHOOKS
- Dispatch through the existing toolDispatchWebhook on: manual routing or assignment
  (PUT /api/grievances, assign route), resolve, close, SLA escalation, reopen
  (T6) and auto-resolve (T7). Event type is part of the idempotency key. Simulated
  and labelled by default.
- Tests: one log entry for each event. Add POSITIVE SLA tests: seeded data that
  produces at least one recurring pattern and one alert (the current tests only
  assert zero).

T10. EXPLAINABILITY (before T9)
- Every decision stores and shows: confidence and threshold, the exact policy rule
  ID and reason, flags, retrieved case IDs with scores, the auto-resolve verdict
  with each condition (T7), and the provider mode. Reuse the decision trace and T3
  data. Masked for non-staff.
- Show it on the trace page and the case view. Tests for approved and rejected cases.

T9. OFFICER QUEUE
- Show: AI summary, sentiment, confidence, policy-gate reason, duplicate group, SLA
  alerts, priority score. All AI values carry the unverified label.
- Sentiment: from the live model when available, otherwise a labelled deterministic
  method.
- Priority = 100 x (0.40 x severity + 0.35 x urgency + 0.25 x affected-population
  factor), each normalised 0 to 1, with the inputs shown. Submission count and
  upvotes are NOT inputs. Remove or correct the UI text saying upvotes raise priority.
- Tests: two cases with different severity and population score differently; adding
  duplicates does not raise the score.

T11. ACCURACY TEST
- 30 or more synthetic messy complaints in Marathi, Hindi, English and mixed
  (including Romanised Marathi), covering different categories and a few ambiguous or
  off-topic ones. Save under tests/ with expected labels fixed BEFORE running.
- Run live if a key exists, otherwise on mock, clearly labelled. Report category,
  department, urgency, location and language accuracy, confidence behaviour, and every
  failure in docs/ACCURACY_REPORT.md. Do not tune prompts or lexicons to this set or
  change expected labels afterwards.

T12. ROUTING COVERAGE
- One complaint per category in the test database. Each must reach a valid
  department, or a human queue with a clear reason. Never invent an officer. Check the
  mapping between the master's department IDs and the app's departments; if a mapping
  is missing, route safely to a human queue and log it.

T13. VOICE AND LANGUAGE
- Remove the silent insertion of the sample voice text. When speech recognition is
  unsupported or fails, show a clear message in three languages.
- Recognition language follows the UI language. Language choice persists across reload.
- Add a script that fails if any translation key is missing in English, Marathi or Hindi.
- Browser checks with Antigravity's browser tool if available: voice flow, language
  switch, desktop and mobile width. If unavailable, mark NOT RUN and list manual steps.

T14. DEPLOYMENT PREPARATION (prepare only)
- Allow an external scheduler to call the SLA monitoring endpoint using a
  CRON_SECRET header, keeping existing role checks.
- Document hosting steps (PostgreSQL, storage, environment variables, DEMO_MODE off).
- Do NOT migrate the database, move gov-store.json or change photo storage. Mark those
  NOT IMPLEMENTED unless I approve.

T15. DOCUMENTATION
- Rewrite README: architecture, routes, models, setup, environment variables, real
  versus simulated modes, limitations, correct test counts.
- docs/PS_COMPLIANCE_MATRIX.md: official requirements to code, tests and evidence.
- docs/DEMO_SCRIPT.md for: (1) routine case auto-resolved, (2) sensitive case held for
  human review, (3) duplicates and SLA escalation, (4) dispute reopens the case.
- docs/OBSERVABILITY_HOOKS.md: list agent step functions and the masking helper for my
  teammate.
- Correct the status report: model count, RAG wording, test totals, Agent 04 weights,
  done and pending items.

FINAL INTEGRATION (after T15)
Run: tsc, next build, every existing test script, every new test, the T1 negative
tests, and test-final-scenarios.js (new, on the test database) covering the three
mandatory scenarios plus the dispute loop. Run the AI provider, RAG, multilingual and
voice checks that are possible. Report the real commands, outputs and exit codes. If
lint is not configured, say so and do not add it. Save the report to
docs/FINAL_REPORT.md.

STOP AND ASK ME ONLY IF
- a required credential is missing and no safe alternative exists (otherwise mark
  BLOCKED and continue with independent tasks);
- a destructive database operation seems necessary;
- you find a critical security hole outside the current task's scope;
- an ambiguity could cause data loss or a security problem;
- a critical failure cannot be resolved safely after 3 attempts.
Mark dependent tasks BLOCKED-BY and never fake a pass. If interrupted, resume from
docs/MASTER_IMPLEMENTATION_PROGRESS.md and git history. Never repeat a destructive
operation.

FINAL REPORT (chat and docs/FINAL_REPORT.md)
1 overall status, 2 T3 to T15 each as COMPLETED / PARTIAL / BLOCKED /
NOT IMPLEMENTED, 3 features added, 4 existing code reused, 5 files changed,
6 schema changes, 7 AI modes actually used (live, mock, fallback), 8 test commands and
real results, 9 TypeScript and build results, 10 browser evidence or NOT RUN,
11 security results, 12 remaining bugs, 13 items needing credentials or deployment
settings, 14 production readiness (the build passing is not enough), 15 final git status.

START WITH SECTION 0 NOW.
