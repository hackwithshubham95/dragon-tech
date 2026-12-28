# JanSahayak AI — Full Verification Report (Report Only)

- **Generated:** 2026-12-27
- **Repository:** `d:\hackfusion`
- **Mode:** Strictly read-only / report-only. No source code, tests, config, or database files were modified, and no processes were killed.
- **Email Safety:** `EMAIL_MODE=simulated` was forced via shell environment variable for all test runs. No email, SMS, or WhatsApp message was sent.
- **Secret Handling:** `.env` was never read, printed, or edited. Runtime mode facts in Step 4 were checked via Next.js `@next/env` emitting only mode names / booleans / counts.

---

## Executive Summary Table

| Step | Result | Status |
|---|---|---|
| **Step 1 — Git & Secrets** | Branch `main`, HEAD `33f64d4`; **`.env` IS tracked in git** (`git ls-files .env` → `.env`); `.gitignore:21` contains `.env` (ineffective while tracked); 4 modified files + 1 untracked PDF | **FAIL** (`.env` tracked) |
| **Step 2.1 — `npx tsc --noEmit`** | Exit code `0`, `0` TypeScript errors | **PASS** |
| **Step 2.2 — `npx next build`** | Exit code `1`; `PageNotFoundError: Cannot find module for page: /api/audit` during `Collecting page data` (pre-existing `next dev` PIDs `10616`/`5272`/`26200` sharing `.next`) | **FAIL** |
| **Step 2.3 — i18n Key Parity (EN/MR/HI)** | `scripts/check-i18n-parity.js` exit code `0`; `316` keys verified across EN / MR / HI, `0` missing/empty | **PASS** |
| **Step 3 — Full Test Run (`EMAIL_MODE=simulated`)** | **33/39 scripts passed**, **6/39 failed**; **799 passed assertions**, **7 failed** (6 real failures — `test-server.js` summary line double-counted). Helper `tests/test-db-helper.js` skipped. | **FAIL** |
| **Step 4 — Live-Behaviour Facts** | AI: `MOCK_FALLBACK` (`AI_KEY_CONFIGURED=YES`, `AI_KEY_VALID_FORMAT=NO`, `GEMINI_MODEL_SET=NO`); Default `EMAIL_MODE`: `real`; Langfuse: `YES`; Trace buffer: fills `0 → 5` hops in-process; DB: `SQLITE (file:./dev.db)` (`Complaint=42`, `Department=5`, `Officer=3`, `EmailNotificationLog=41`) | **INFO / WARN** |
| **Step 5 — Coverage Gaps** | **5 of 6** listed scenarios have **NO** automated test; **1 of 6** (double-click assign duplicate) **IS** tested and passes (concurrency part) | **FAIL** (5 gaps) |

---

## Step 1 — Git and Secrets

1. **Branch:** `main`
2. **HEAD Commit:** `33f64d4d60854f02e468ee421c52ab4b5e704158` (`33f64d4 chore: add Langfuse configuration to shared .env`)
3. **`git status --short`:**
   ```text
    M .env
    M src/app/citizen/complaints/[id]/trace/page.tsx
    M src/app/page.tsx
    M src/lib/marathi-nlu.ts
   ?? JanSahayak_AI_Full_Technical_Report_2026.pdf
   ```
   *(Note: `docs/VERIFICATION_REPORT.md` was written after this check as the sole authorized output file.)*
4. **`git ls-files .env`:** **YES** — `.env` IS tracked (`git ls-files .env` returned `.env`).
5. **`git log --oneline -- .env` (commits that touched `.env`, contents not read):**
   - `33f64d4 chore: add Langfuse configuration to shared .env`
   - `1273f4d fix: configure Gmail SMTP settings and strip quotes in EMAIL_FROM`
   - `18d8ed8 chore: add .env configuration for team`
   - `6fd1657 P0: untrack .env from git index (keep ignored local copy)`
   - `2205dcb chore: update env template`
   - `f3c35db feat: JanSahayak AI - Maharashtra Municipal Grievance Redressal System MVP`
6. **Does `.gitignore` contain `.env`?** **YES** — `.gitignore:21` contains `.env` and `.gitignore:22` contains `.env*.local`. However, git ignores `.gitignore` rules for files already tracked in the index (re-added in `18d8ed8`).

---

## Step 2 — Static Checks

1. **`npx tsc --noEmit`:** Exit code `0`, `0` errors.
2. **`npx next build`:** **FAIL** (`BUILD_EXIT=1`). Number of compiled routes not emitted because build aborted during `Collecting page data`. Exact error:
   ```text
   PageNotFoundError: Cannot find module for page: /api/audit
       at getPagePath (D:\hackfusion\node_modules\next\dist\server\require.js:94:15)
       at requirePage (D:\hackfusion\node_modules\next\dist\server\require.js:99:22)
       ...
     code: 'ENOENT'
   > Build error occurred
   Error: Failed to collect page data for /api/audit
   ```
   *Context:* Three Node processes from an existing `npm run dev` / `next dev` session were already running (PIDs `10616`, `5272`, `26200`) sharing `.next`. Per rules, no process was killed.
3. **i18n Key Parity (`node scripts/check-i18n-parity.js`):** Exit code `0` — `✅ i18n Parity Check PASSED across EN / MR / HI (316 keys verified, 0 missing/empty).`

---

## Step 3 — Full Test Run (`EMAIL_MODE=simulated`)

### Unified Runner (`scripts/run-all-tests.js`) Inspection
- `scripts/run-all-tests.js` runs `tsc --noEmit`, `scripts/check-i18n-parity.js`, all root `test-*.js` (except `test-server.js`), `test-server.js` (as a probe on `PORT=3101`), and all `tests/test-*.js` sequentially, rebuilding `.next` via `next build` before `next start` suites.
- **Script skipped by `scripts/run-all-tests.js`:** `tests/test-db-helper.js` (shared helper library, not a test suite).
- To preserve exact per-script logs, exit codes, and timings without colliding with the running `next dev` server via repeated `next build` calls, all **39** runnable scripts were executed sequentially one by one under `EMAIL_MODE=simulated` (with `PORT=3101` for `test-server.js`).
- **Real SMTP safety check:** No test references `smtp.gmail.com` or connects to a live mail host; tests using `EMAIL_MODE=real` point strictly to `smtp.test.invalid` or a loopback fake SMTP server on `127.0.0.1`.

### Per-Script Test Table (All 39 Runnable Scripts + 1 Skipped Helper)

| # | Script | Status | Passed/Total | Time | Exit |
|---:|---|---|---:|---:|---:|
| 1 | `test-agentic-04-05-06.js` | PASS | 48/48 | 30.16s | 0 |
| 2 | `test-ai-workflow.js` | PASS | 28/28 | 0.25s | 0 |
| 3 | `test-e2e.js` | PASS | 25/25 | 0.27s | 0 |
| 4 | `test-marathi-chat.js` | PASS | 12/12 | 19.34s | 0 |
| 5 | `test-production-mvp.js` | PASS | 75/75 | 0.35s | 0 |
| 6 | `test-security-t1.js` | PASS | 26/26 | 27.54s | 0 |
| 7 | `test-task1-real-ai.js` | **FAIL** | 30/31 | 49.12s | 1 |
| 8 | `test-server.js` | **FAIL** | 20/22* | 35.09s | 1 |
| 9 | `tests/test-accuracy-t11.js` | PASS | 5/5 | 5.43s | 0 |
| 10 | `tests/test-assign-idempotency.js` | **FAIL** | 12/13 | 28.09s | 1 |
| 11 | `tests/test-audit-t3.js` | PASS | 26/26 | 23.37s | 0 |
| 12 | `tests/test-auto-resolve-t7.js` | PASS | 36/36 | 6.98s | 0 |
| 13 | `tests/test-chatbot-history-48h.js` | PASS | 7/7 | 5.67s | 0 |
| 14 | `tests/test-confirm-dispute-t6.js` | PASS | 15/15 | 21.63s | 0 |
| 15 | `tests/test-deployment-prep-t14.js` | PASS | 10/10 | 25.89s | 0 |
| 16 | `tests/test-email-caps.js` | PASS | 17/17 | 18.08s | 0 |
| 17 | `tests/test-email-citizen-events.js` | PASS | 9/9 | 19.73s | 0 |
| 18 | `tests/test-email-citizen-received.js` | PASS | 12/12 | 15.55s | 0 |
| 19 | `tests/test-email-citizen-status.js` | PASS | 11/11 | 19.01s | 0 |
| 20 | `tests/test-email-concurrency.js` | **FAIL** | 3/4 | 21.93s | 1 |
| 21 | `tests/test-email-facility.js` | PASS | 18/18 | 25.05s | 0 |
| 22 | `tests/test-email-new-complaint-officer.js` | PASS | 15/15 | 27.79s | 0 |
| 23 | `tests/test-email-notifications.js` | PASS | 21/21 | 28.00s | 0 |
| 24 | `tests/test-email-officer-backlog.js` | PASS | 8/8 | 20.63s | 0 |
| 25 | `tests/test-email-orchestrator-resilience.js` | **FAIL** | 3/4 | 21.98s | 1 |
| 26 | `tests/test-email-registration.js` | PASS | 10/10 | 14.24s | 0 |
| 27 | `tests/test-email-repair-t2.js` | PASS | 13/13 | 15.81s | 0 |
| 28 | `tests/test-explainability-t10.js` | PASS | 19/19 | 16.18s | 0 |
| 29 | `tests/test-final-scenarios.js` | PASS | 15/15 | 22.35s | 0 |
| 30 | `tests/test-human-review-visibility.js` | PASS | 20/20 | 26.24s | 0 |
| 31 | `tests/test-live-tracking-line.js` | PASS | 39/39 | 0.95s | 0 |
| 32 | `tests/test-officer-queue-t9.js` | PASS | 16/16 | 19.97s | 0 |
| 33 | `tests/test-orchestrator-safety.js` | PASS | 89/89 | 9.79s | 0 |
| 34 | `tests/test-p4-roadmap-privacy.js` | PASS | 17/17 | 0.11s | 0 |
| 35 | `tests/test-policy-t5.js` | PASS | 16/16 | 19.37s | 0 |
| 36 | `tests/test-routing-coverage-t12.js` | PASS | 11/11 | 12.04s | 0 |
| 37 | `tests/test-vector-rag-t4.js` | **FAIL** | 16/17 | 5.59s | 1 |
| 38 | `tests/test-voice-lang-t13.js` | PASS | 5/5 | 0.54s | 0 |
| 39 | `tests/test-webhooks-sla-t8.js` | PASS | 21/21 | 28.83s | 0 |
| — | `tests/test-db-helper.js` | SKIPPED (helper) | — | — | — |

*\*`test-server.js` ran 21 endpoint checks: **20 passed**, **1 failed** (`Home Citizen Portal (/): Request timeout`). The runner regex matched both the failure line and the summary line `❌ 1 endpoints failed.`, reporting `20/22`.*

### Grand Totals & Comparison vs. Baseline (759 Passing Across 36 Scripts)
- **Suites (38):** `Passed=779`, `Failed=5`
- **Probes (1 — `test-server.js`):** `Passed=20`, `Failed=2` (`1` actual endpoint failure, `1` summary line double-count)
- **Grand Total (39 runnable scripts):** **`Passed=799`, `Failed=7`** (`6` actual failed checks across `6` scripts); `33/39` scripts passed.
- **Comparison vs. baseline (`759` passing across `36` scripts):**
  - Passing assertions **increased by +40** (`799` vs `759`), and runnable scripts **increased by +3** (`39` vs `36`).
  - **Pass rate DROPPED from clean baseline** (`33/39` green vs `36/36`), with **6 failing scripts** listed below (2 blocked by missing clean `.next` production build, 2 hit `next dev`/SSR failures, and 2 real functional assertions to investigate).

### Exact Failure Details (No Fixes Applied)

1. **`test-task1-real-ai.js` (30/31, exit `1`)**
   - **Test name:** `UI pages /citizen/new, /citizen/chat, /agents render HTTP 200`
   - **Error message:** `❌ FAIL: UI pages /citizen/new, /citizen/chat, /agents render HTTP 200` (`test-task1-real-ai.js:400`)
   - **Suspected cause:** One or more of the three SSR pages failed to return HTTP 200 (the test checks all three combined in `Promise.all` without printing individual status codes), likely due to stale/conflicting `.next` artifacts while `next dev` PIDs `10616`/`5272`/`26200` were running concurrently.
2. **`test-server.js` (20/21 real endpoints, exit `1`)**
   - **Test name:** `Home Citizen Portal (/)`
   - **Error message:** `❌ [ERR] Home Citizen Portal (/): Request timeout`
   - **Suspected cause:** `src/app/page.tsx` now exports `dynamic = 'force-dynamic'` and performs server-side `cookies()` + `redirect('/login')`. On a cold `next dev` compile on port `3101` (competing with the already-running `next dev`), `/` exceeded `checkUrl`'s `8000ms` timeout.
3. **`tests/test-assign-idempotency.js` (12/13, exit `1`)**
   - **Test name:** `Missing officer_id POST /assign returns 400`
   - **Error message:** `❌ FAIL: Missing officer_id POST /assign returns 400 [got=500]` (`tests/test-assign-idempotency.js:369`)
   - **Suspected cause:** Server stderr was not printed by the test harness, so the exact thrown exception is unverified. `src/app/api/complaints/[id]/assign/route.ts:22-27` parses `req.json()` and checks `if (!officer_id) return 400`; lines `252-255` wrap the entire handler in a `catch` returning HTTP `500`. Needs reproduction with server stderr logged.
4. **`tests/test-email-concurrency.js` (3/4, exit `1`)**
   - **Test name:** `Isolated Next.js production server ready on port 3093`
   - **Error message:** `FATAL: Error: connect ECONNREFUSED 127.0.0.1:3093`
   - **Suspected cause:** Script spawns `next start`, which requires a valid `.next` production build. Because `npx next build` failed (`ENOENT` on `/api/audit`) with `next dev` holding `.next`, the production server never became ready.
5. **`tests/test-email-orchestrator-resilience.js` (3/4, exit `1`)**
   - **Test name:** `Isolated Next.js production server ready on port 3092`
   - **Error message:** `FATAL: Error: connect ECONNREFUSED 127.0.0.1:3092`
   - **Suspected cause:** Same as #4 — spawns `next start` against an invalid/dev `.next` directory.
6. **`tests/test-vector-rag-t4.js` (16/17, exit `1`)**
   - **Test name:** `DuplicateService persisted cached COMPLAINT embeddings in SQLite`
   - **Error message:** `❌ FAIL: DuplicateService persisted cached COMPLAINT embeddings in SQLite (0)` (`tests/test-vector-rag-t4.js:203`)
   - **Suspected cause:** `tryFetchComplaintEmbedding` in `src/lib/services/duplicate-service.ts:206-215` sets `persist: Boolean(complaintId)`. The incoming query in `detectDuplicates(...)` has no `complaintId`, and zero `COMPLAINT`-source embeddings were persisted during the call (likely no matching open SWM candidate complaints with IDs were embedded/persisted in the isolated temp DB).

---

## Step 4 — Live-Behaviour Facts (No Secrets)

1. **AI Provider Mode:** **`MOCK_FALLBACK`** (`AI_KEY_CONFIGURED=YES`, `AI_KEY_VALID_FORMAT=NO` — does not match `AIza...` format; `GEMINI_MODEL_SET=NO`).
2. **Default `EMAIL_MODE`:** **`real`** (when `EMAIL_MODE` is not overridden in the shell).
3. **Langfuse Configured:** **`YES`** (both public and secret keys present in runtime config).
   - **Does the local trace buffer fill during a test run?** **YES** — verified in an isolated `CaseOrchestrator.analyzeIntake()` run (with `EMAIL_MODE=simulated` and Langfuse keys removed for that check): `recentHopsCount` rose from **`0` → `5`** (`["CaseOrchestrator_IntakePipeline","Agent03_CaseMemoryRAG","Agent04_DuplicateClustering","Agent02_PolicyGatekeeper","Agent01_ConversationalIntake"]`). Note: `recentHops` (`src/lib/observability/agent-tracer.ts`) is an in-memory per-process ring buffer (max 60 hops), so it resets on server restart and is not shared across separate Node processes.
4. **Database in Use & Row Counts (unchanged before and after Step 3 tests):**
   - **Database:** `SQLITE (file:./dev.db)`
   - **`Complaint`:** `42`
   - **`Department`:** `5` (`ELE`, `PWD`, `SAN`, `SWM`, `WTR` — all `is_active: true`)
   - **`Officer`:** `3`
   - **`EmailNotificationLog`:** `41`

---

## Step 5 — Coverage Gaps

| Scenario | Automated Test Exists? | Evidence |
|---|---|---|
| `DELETE /api/sla-rules` without login | **NO** | `test-security-t1.js:297-298,354-355` tests only `GET` and `POST /api/sla-rules`. Route handler `src/app/api/sla-rules/route.ts:111-121` has **no auth check**. |
| `auditor` role being read-only | **NO** | Zero matches in `tests/*.js` or root `test-*.js`. `READ_ONLY_ROLES = ['auditor']` exists only in UI config (`src/lib/roles.ts:251,269`); `AUDITOR` is absent from `VALID_ROLES` (`src/lib/server-auth.ts:32-40`). |
| `clerk` / `field` seeing sensitive cases unmasked | **NO** | No test asserts sensitive-case blocking or PII masking for `CFC_CLERK` or `FIELD_OFFICER` on list endpoints. `GET /api/complaints/[id]` (`src/app/api/complaints/[id]/route.ts:94`) restricts `sensitive_flag` to `['SENIOR_OFFICER', 'ADMIN', 'DEPARTMENT_SUPERVISOR']` (+ owner), while `GET /api/complaints` (`src/app/api/complaints/route.ts:44-122`) and `GET /api/grievances` (`src/app/api/grievances/route.ts:93-157`) return unmasked rows to any authenticated staff role. |
| `GET /api/analytics` and `POST /api/ai/intake` without login | **NO** | Zero test hits for `/api/analytics`. `test-task1-real-ai.js:341-358` calls `POST /api/ai/intake` unauthenticated expecting `200`/`400` (not `401`). Both handlers (`src/app/api/analytics/route.ts:8`, `src/app/api/ai/intake/route.ts:39`) lack auth checks. |
| All 20 departments receiving an assignment target | **NO** | Only `5` active Prisma departments exist (`ELE`, `PWD`, `SAN`, `SWM`, `WTR`). `tests/test-routing-coverage-t12.js` maps 30 categories onto those 5 DB departments via `fk-resolver.ts`, not 20 separate assignable DB records. |
| Double-click assign duplicate | **YES (passing concurrency)** | `tests/test-assign-idempotency.js` verifies both sequential repeat (`unchanged=true`, 0 extra rows/emails) and 5 concurrent identical `POST /api/complaints/[id]/assign` calls (1 winner + 4 `unchanged=true`, 1 row, 1 email, 2 `IN_APP` notifications) — **both passed**. *(Negative check #5 `missing officer_id -> 400` failed with `got=500`.)* |

---

## Top 10 Risks (Ranked)

1. **CRITICAL — `.env` is tracked in git (and modified locally)**
   - **Evidence:** `git ls-files .env` → `.env`; `git log --oneline -- .env` shows re-commits `18d8ed8`, `1273f4d`, `33f64d4` after untracking in `6fd1657`. `.gitignore:21` lists `.env`, which does not untrack committed files. `git status --short` shows ` M .env`.
2. **HIGH — Unauthenticated `DELETE /api/sla-rules` allows anonymous deletion of SLA holidays**
   - **Evidence:** `src/app/api/sla-rules/route.ts:111-121` lacks `requirePermission` / `requireStaff`; `test-security-t1.js:297-298,354-355` omits `DELETE`.
3. **HIGH — Unauthenticated `POST /api/ai/intake` and `GET /api/analytics`**
   - **Evidence:** `src/app/api/ai/intake/route.ts:39` (invokes `CaseOrchestrator.analyzeIntake()` and writes `AI_SYSTEM` audit logs without auth) and `src/app/api/analytics/route.ts:8` (no auth; reads all complaints including `citizen: { id, name, phone }` internally before aggregating).
4. **HIGH — `auditor` read-only enforcement is UI-only**
   - **Evidence:** `READ_ONLY_ROLES = ['auditor']` referenced solely at `src/lib/roles.ts:251,269`; `AUDITOR` is missing from `VALID_ROLES` (`src/lib/server-auth.ts:32-40`) and `ROLE_PERMISSIONS` (`src/lib/permissions.ts:25-72`).
5. **HIGH — Sensitive cases & citizen PII exposed to `CFC_CLERK` / `FIELD_OFFICER` / `GRIEVANCE_DESK_OPERATOR` on list APIs**
   - **Evidence:** `src/app/api/complaints/route.ts:44-122` and `src/app/api/grievances/route.ts:93-157` skip `sensitive_flag` filtering and masking for all staff roles, contradicting the detail-endpoint restriction at `src/app/api/complaints/[id]/route.ts:94`.
6. **HIGH — Production build fails (`ENOENT` on `/api/audit`) while `next dev` runs, breaking `next start` test suites**
   - **Evidence:** `npx next build` exit `1` (`PageNotFoundError: Cannot find module for page: /api/audit`); `tests/test-email-concurrency.js` and `tests/test-email-orchestrator-resilience.js` failed with `ECONNREFUSED` on ports `3093`/`3092`.
7. **HIGH — Live AI is inactive (`MOCK_FALLBACK`) while default `EMAIL_MODE` is `real`**
   - **Evidence:** Step 4 output: `AI_PROVIDER_MODE=MOCK_FALLBACK` (`AI_KEY_VALID_FORMAT=NO`, `GEMINI_MODEL_SET=NO`) and `EMAIL_MODE_DEFAULT=real`. Demo testers may inadvertently trigger real Gmail SMTP sends while assuming Gemini AI is active.
8. **MEDIUM — Only 5 of 20 directory departments exist as assignable Prisma records**
   - **Evidence:** Step 4 DB query: `ACTIVE_DEPARTMENTS` has `5` rows (`ELE`, `PWD`, `SAN`, `SWM`, `WTR`) vs `20` rows in `data/department_directory.csv` (`D001–D020`).
9. **MEDIUM — Unresolved real failures in 4 additional scripts**
   - **Evidence:** `tests/test-assign-idempotency.js` (`missing officer_id` → `500`, expected `400`); `tests/test-vector-rag-t4.js` (`COMPLAINT` embeddings persisted = `0`); `test-server.js` (`/` timeout >8s on `next dev`); `test-task1-real-ai.js` (SSR pages `/citizen/new`, `/citizen/chat`, `/agents` non-200).
10. **LOW — Uncommitted local edits, single-file SQLite, and volatile per-process trace buffer**
    - **Evidence:** `git status --short` lists uncommitted edits to `.env`, `src/app/citizen/complaints/[id]/trace/page.tsx`, `src/app/page.tsx`, and `src/lib/marathi-nlu.ts`. `DATABASE_URL` is `file:./dev.db` (single local SQLite file). `recentHops` in `src/lib/observability/agent-tracer.ts` is an in-memory 60-hop ring buffer (not shared across processes).

---

## Final Verdict

**NOT READY for demo** — `.env` is tracked in git, `npx next build` fails (`ENOENT` on `/api/audit` with `next dev` holding `.next`), `AI_PROVIDER_MODE` is `MOCK_FALLBACK` (invalid key format / unset model) while default `EMAIL_MODE` is `real`, 6 of 39 test scripts failed (including `missing officer_id` returning `500` and `COMPLAINT` embeddings persisting `0` rows), and critical auth gaps remain (`DELETE /api/sla-rules`, `GET /api/analytics`, `POST /api/ai/intake`, UI-only `auditor`, and unmasked sensitive cases on list APIs for junior staff).
