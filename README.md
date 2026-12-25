# JanSahayak AI (जनसहाय्यक AI)
**HackFusion 4.0 — Multilingual Agentic Municipal Grievance Redressal Platform**

> **"AI recommends, coordinates, and records; authorised municipal personnel inspect, approve, perform, verify, and close."**

JanSahayak AI is a full-stack Next.js 14 + Prisma (SQLite/PostgreSQL-ready) municipal grievance redressal platform tailored to Maharashtra Nagarpalika Citizen Charters (*नागरी सनद*) in **English (`en`)**, **Marathi (`mr` + Romanised Minglish)**, and **Hindi (`hi`)**.

---

## 1. Architecture Overview

```mermaid
flowchart TD
    subgraph UI["Citizen & Officer Portals (Next.js App Router + React 18)"]
        Portal["Citizen Portal (/, /new, /my, /track, /citizen/* + 10-step ComplaintRoadmapChart)"]
        Chatbot["AiChatbot + FloatingChatbotWidget (EN/MR/HI + Web Speech API)"]
        Admin["Officer & Governance Consoles (/admin/*, /staff/*, /agents, /trace)"]
    end

    subgraph Security["Auth, RBAC & Privacy Guard (src/lib/server-auth.ts, security.ts)"]
        Session["HMAC-SHA256 HttpOnly Cookie + scrypt Passwords + DEMO_MODE Gate"]
        Sanitizer["SecurityGuard (sanitizeCivicText, redactPiiText, maskPii)"]
    end

    subgraph Agents["Multi-Agent Pipeline (src/lib/services/* + Langfuse A2A OTel)"]
        A1["Agent 01: AI Intake (ai-intake.ts / marathi-nlu.ts)"]
        A2["Agent 02: Data-Driven Policy Gate (policy-service.ts)"]
        A3["Agent 03: Dense Vector RAG (rag-service.ts + embedding-service.ts + vector-store.ts)"]
        A4["Agent 04: Duplicate Clustering (duplicate-service.ts -> RootIncident)"]
        A5["Agent 05: Predictive SLA Monitor (sla-risk-service.ts)"]
        A6["Agent 06: Safe Auto-Resolve & Tool Executor (auto-resolve.ts, agent-tool-executor.ts)"]
        Audit["T3 AI_SYSTEM Audit, T10 Explainability & Langfuse OTel Spans (ai-audit.ts, decision-trace.ts, agent-tracer.ts)"]
    end

    subgraph Data["Persistence Layer"]
        DB["SQLite via Prisma ORM (33 Models incl. TextEmbedding & AuditLog)"]
        Store["Runtime Governance JSON (data/gov-store.json)"]
    end

    UI --> Security --> Agents --> Data
```

### Core Safety Invariants
1. **Citizen Confirmation Gate:** AI never commits a complaint to the database before explicit citizen review/confirmation (`CaseOrchestrator.analyzeIntake` -> `confirmAndRegister`).
2. **No Silent Drops:** Every citizen receives and retains their own unique complaint token (`MH-MC-YYYY-NNNNN`), even when linked to a common `RootIncident` cluster.
3. **Never Auto-Close Sensitive or Costed Cases:** Sensitive, identity-hiding, AI-failed, low-confidence, safety/legal, field-work, or `> ₹25,000` cases never auto-resolve and never close without authorised human oversight.
4. **Auto-Resolve Bound (`AUTO_RESOLVE_V1`):** Routine non-field cases that satisfy all 7 eligibility conditions transition strictly to `CITIZEN_NOTIFIED` (awaiting citizen confirmation) with an unverified `ResolutionReport`, and **never** set `CLOSED` directly.
5. **Mandatory Unverified Labelling:** AI summaries, sentiment, priority estimates, SOP notes, and auto-resolutions carry `"AI-generated, not verified"` across English, Marathi, and Hindi.

---

## 2. Routes Inventory

### Key UI Pages (`src/app/**/page.tsx`)
- **Citizen Portal:** `/`, `/new`, `/my`, `/track`, `/transparency`, `/notices`, `/profile`, `/g/[id]`, `/citizen/chat`, `/citizen/new`, `/citizen/complaints`, `/citizen/complaints/[id]`, `/citizen/complaints/[id]/trace` (includes trilingual 10-step `ComplaintRoadmapChart` on `/g/[id]`, `/my`, `/track`, and `/citizen/complaints/[id]/trace`), `/citizen/track`, `/citizen/transparency`, `/citizen/notifications`, `/citizen/profile`
- **Staff, Officer & Governance Console:** `/login`, `/admin`, `/admin/desk`, `/admin/clerk`, `/admin/field`, `/admin/estimation`, `/admin/supervisor`, `/admin/ledger`, `/admin/grid`, `/admin/audit`, `/admin/emails`, `/admin/ai`, `/admin/charter`, `/admin/staff`, `/admin/agents-hub`, `/admin/case/[id]` (plus `/staff/*` aliases, `/agents`, `/trace`)

### API Route Handlers (`src/app/api/**/route.ts`)
- **Auth & Identity:** `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, `/api/profiles`, `/api/admin-accounts` (`ADMIN` only), `/api/workforce`
- **AI Intake, Chat & Datasets:** `/api/ai/intake`, `/api/ai/chat`, `/api/ai/agent-workbench`, `/api/dataset`, `/api/dataset/import` (`ADMIN` only, dry-run default)
- **Complaints & 19-State Workflow:** `/api/complaints`, `/api/complaints/[id]`, `/api/complaints/register-confirmed`, `/api/complaints/[id]/assign`, `/api/complaints/[id]/inspect`, `/api/complaints/[id]/approve`, `/api/complaints/[id]/resolve`, `/api/complaints/[id]/close`, `/api/complaints/[id]/status`, `/api/complaints/[id]/trace` (`PUBLIC_MASKED` enforced for non-staff)
- **Governance, Triage & Feedback:** `/api/grievances`, `/api/grievances/history`, `/api/feedback` (Confirm / Dispute & Reopen), `/api/events`, `/api/inspections`, `/api/approvals`, `/api/human-review`, `/api/human-review/[id]/action`, `/api/notifications`, `/api/upload`
- **Intelligence, Audit & Admin:** `/api/duplicates`, `/api/root-incidents`, `/api/sla-risks` (Staff RBAC + `CRON_SECRET` scheduler auth), `/api/sla-rules`, `/api/agent/tools/execute`, `/api/agent/tools/logs`, `/api/audit`, `/api/audit-logs` (`?actor=AI_SYSTEM`), `/api/observability` (Staff RBAC: Langfuse A2A tracer telemetry & recent hops), `/api/admin/emails` (`ADMIN` only: logs, retries, test delivery), `/api/analytics`, `/api/admin/metrics`, `/api/governance`, `/api/categories`, `/api/departments`, `/api/meta`, `/api/ledger`

---

## 3. Database Schema (34 Prisma Models)

Defined in `prisma/schema.prisma` (SQLite default) with PostgreSQL parity in `prisma/schema.postgresql.prisma`:
- **Identity & Municipal Org (6):** `User`, `Role`, `UserRole`, `Department`, `DepartmentZone`, `Officer`
- **Policy, SLA & Governance Config (5):** `ComplaintCategory`, `SlaRule`, `PolicyRule`, `ModelVersion`, `PolicyVersion`
- **Core Redressal Lifecycle (15):** `Complaint` (includes `reopen_count`, `auto_resolve_verdict_json`), `ComplaintEvent`, `ComplaintAssignment`, `ComplaintEvidence`, `ComplaintStatusHistory`, `ComplaintRelation`, `RootIncident`, `InspectionReport`, `WorkOrder`, `ResolutionReport`, `Approval`, `HumanReview`, `Notification`, `EmailNotificationLog` (`email_notification_logs`), `AuditLog` (includes `actor_type`, `agent_name`, `model_name`, `confidence`, `reasoning`, `complaint_id`)
- **Synthetic Master & Historical Dataset Pack (3):** `DepartmentDirectory` (`D001`–`D020`), `GrievanceCategoryMaster` (`C001`–`C030`), `MockGrievanceHistory` (`GRV-00001`–`GRV-00800`)
- **Agentic Execution, Vector RAG & Risk Models (5):** `AgentToolExecutionLog`, `SlaRiskAlert`, `MonitoringRun`, `DuplicateCandidateReview`, `TextEmbedding` (`text_embeddings`)

Auxiliary runtime governance store (`data/gov-store.json` via `src/lib/gov-store.ts`): stores `/admin/ai` `confidence_threshold`, blocking `keywords`, `tiers`, `holidays`, `beats`, `handovers`, `quotes`, `expenditures`, `feedbacks`, `announcements`, and `upvotes` metadata.

---

## 4. Setup & Running Locally

### Prerequisites
- Node.js 20+ and npm

### 1) Install Dependencies & Environment
```bash
npm install
cp .env.example .env
```
Edit `.env` to configure `SESSION_SECRET` (required in production), optional `GEMINI_API_KEY` (`AIza...`), and optional `CRON_SECRET`. **Never commit `.env` or `*.db`.**

### 2) Initialize & Seed SQLite Database
```bash
npx prisma generate
npx prisma db push
node prisma/seed.js
node prisma/import-synthetic-dataset.js --apply
```

#### Database Backups (SQLite WAL Mode)
The SQLite connector enables WAL mode (`PRAGMA journal_mode = WAL`), so recent uncommitted transactions can sit in `-wal` and `-shm` sidecar files alongside `prisma/dev.db`. Always back up `prisma/dev.db` together with `prisma/dev.db-wal` and `prisma/dev.db-shm` (when present), or take backups only after stopping running app/test processes cleanly.

### 3) Optional: Backfill Historical Vector Embeddings
```bash
node scripts/backfill-embeddings.js
```
*(When a valid `AIza...` key is present, embeds the 800 `MockGrievanceHistory` rows into `text_embeddings` using PII-masked text; idempotent & resumable.)*

### 4) Start Development or Production Server
```bash
npm run dev
# or production:
npm run build
npm run start
```

---

## 5. Environment Variables Reference

| Variable | Default / Required | Description |
|---|---|---|
| `DATABASE_URL` | `file:./dev.db` | Prisma SQLite path (or PostgreSQL URI when switched to `schema.postgresql.prisma`). |
| `SESSION_SECRET` | Required in prod | HMAC-SHA256 signing secret for `jansahayak_session`. App refuses fallback secrets in `NODE_ENV=production`. |
| `DEMO_MODE` | `"false"` | Enables/disables auto-citizen login, one-click role switching, and demo credential hints (`true` for local demos only). |
| `CRON_SECRET` | Optional (prod cron) | Shared secret accepted on `POST /api/sla-risks` (`x-cron-secret` or `Bearer`) to run `SCHEDULED` SLA monitoring. |
| `GEMINI_API_KEY` | Optional (`AIza...`) | Google Gemini key for live extraction & embeddings. If missing/invalid, app logs visibly and uses `MockAiProvider` / `SPARSE_FALLBACK`. |
| `GEMINI_MODEL` | `gemini-3.6-flash` | Validated against official Google Gemini model list; retired/invalid models fail visibly. |
| `EMBEDDING_MODEL` | `gemini-embedding-2` | Validated embedding model (`text-embedding-004` rejected as retired). |
| `AI_CONFIDENCE_THRESHOLD` | `0.75` | Fallback confidence threshold when `/admin/ai` `gov-store.json` setting is absent (`0.85` active in current `gov-store.json`). |
| `JUDGE_EMAIL` / `JUDGE_PASSWORD` / `JUDGE_ROLE` | Optional | Evaluator account bootstrap from environment variables (or JSON via `JUDGE_ACCOUNTS_JSON`). |
| `N8N_WEBHOOK_URL` / `ZAPIER_WEBHOOK_URL` / `WEBHOOK_SECRET` | Unset (simulated) | Leave unset to keep webhooks strictly `SIMULATED`. |
| `EMAIL_MODE` | `"simulated"` | Delivery mode (`"simulated"` default, never opens a network socket; `"real"` enables SMTP). |
| `SMTP_HOST` | Empty in `.env.example` | Outbound SMTP server hostname used when `EMAIL_MODE="real"`. |
| `SMTP_PORT` | Empty in `.env.example` | Outbound SMTP port (e.g., `587` STARTTLS or `465` TLS). |
| `SMTP_USER` | Empty in `.env.example` | SMTP authentication username (kept strictly server-side in `.env`). |
| `SMTP_PASS` | Empty in `.env.example` | SMTP password or app password (kept strictly server-side in `.env`). |
| `EMAIL_FROM` | Empty in `.env.example` | Sender display name and email address for outgoing messages. |
| `ADMIN_NOTIFICATION_EMAIL` | Empty in `.env.example` | Main municipal administrator inbox notified on new complaints and CC'd on officer assignments/backlog summaries. |
| `APP_BASE_URL` | Empty in `.env.example` | Base origin used to build citizen (`/g/[id]`) and staff (`/admin/case/[id]`) dashboard links in emails. |
| `EMAIL_MAX_PER_DAY` | Empty (default `400`) | Daily maximum real emails sent across all classes when `EMAIL_MODE="real"`. |
| `EMAIL_MAX_CITIZEN_PER_DAY` | Empty (default `250`) | Daily maximum combined citizen + registration real emails, reserving capacity for staff alerts. |
| `EMAIL_MAX_CITIZEN_PER_HOUR` | Empty (default `60`) | Hourly cap on citizen receipt/status real emails. |
| `EMAIL_MAX_REGISTRATION_PER_HOUR` | Empty (default `10`) | Hourly cap on citizen signup confirmation real emails. |
| `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | Optional (`.env` only) | Langfuse OpenTelemetry exporter credentials (`pk-lf-...` / `sk-lf-...`). Leave empty in `.env.example`; never commit real keys. |
| `LANGFUSE_BASE_URL` | `https://cloud.langfuse.com` | Langfuse collector endpoint read by `src/instrumentation.ts` and `src/lib/observability/agent-tracer.ts`. |

---

## 5B. Email notifications

Implemented via SMTP (`nodemailer`) across `src/lib/services/email-service.ts`, `src/lib/services/email-templates.ts`, `prisma/schema.prisma` (`EmailNotificationLog`), `src/app/api/admin/emails/route.ts`, `src/app/api/admin/officer-contacts/route.ts`, `src/app/api/officer-contacts/verify/route.ts`, and `src/components/pages/admin/EmailLogsView.tsx` (`/admin/emails`).

### Modes & Delivery Pipeline
- **Simulated by default (`EMAIL_MODE=simulated`):** Never opens an external network connection or SMTP socket; renders full templates, checks idempotency keys, and persists `EmailNotificationLog` rows with `status="SIMULATED"` and `provider="simulated"`.
- **Real SMTP delivery (`EMAIL_MODE=real`):** Dispatches via server-side `nodemailer` transport with `SENT` recorded only after SMTP acceptance and a returned message ID. Independent post-commit notifications run inside `try/catch` via `Promise.allSettled` so email latency/errors never roll back a saved complaint, assignment, status change, verification, or signup.

### Events & Recipients

| Notification Type | Trigger | Recipient & CC Rules |
|---|---|---|
| `NEW_COMPLAINT` | Complaint saved (`/api/grievances`, `/api/complaints` non-draft, `CaseOrchestrator.confirmAndRegister`) | `ADMIN_NOTIFICATION_EMAIL` (no CC) |
| `NEW_COMPLAINT_OFFICER` | Complaint saved (skipped if `ASSIGN_OFFICER` / `ASSIGN_DEPARTMENT` already sent in same request) | Verified assigned officer or verified department officer only (else sets `needs_officer=true` & logs `SKIPPED_NO_OFFICER`) |
| `COMPLAINT_RECEIVED_CITIZEN` | Complaint saved (localized EN/MR/HI via `Complaint.language`) | Filing citizen's registered email only (no CC/BCC; invalid/synthetic logged as `SKIPPED_NO_RECIPIENT`) |
| `ASSIGN_OFFICER` / `ASSIGN_DEPARTMENT` | `POST /api/complaints/[id]/assign`, `PUT /api/grievances`, `toolAutonomousAssignment` | Verified assigned officer or verified department officer, with `ADMIN_NOTIFICATION_EMAIL` in `CC` |
| `COMPLAINT_STATUS_CITIZEN` | Visible citizen status changes (`ESCALATED` > `INFO_REQUESTED` > terminal/reopened > `ASSIGNED_DEPARTMENT` > `IN_PROGRESS`; max 1 per request) | Filing citizen's registered email only (no CC/BCC) |
| `REGISTRATION_CITIZEN` | Citizen self-registration via `POST /api/auth/login` (`register` action) | Registering citizen's own address only (no CC/BCC; no duplicates for existing accounts) |
| `OFFICER_VERIFY` | Admin configures/updates department or officer email in `/admin/emails` | Pending configured officer address (`24h` SHA-256 hashed single-use link) |
| `OFFICER_BACKLOG_SUMMARY` | Verification link clicked when open `needs_officer=true` complaints are waiting | Newly verified officer (`ADMIN_NOTIFICATION_EMAIL` in `CC`); lists up to `25` open items (`+ "and N more"`) and clears `needs_officer` |

### Privacy Rules
- **Citizen Email Redaction:** Citizen emails never include complaint descriptions, internal staff notes, or officer names, and never use CC or BCC; citizen addresses are excluded from admin and officer emails.
- **Sensitive & Identity-Hiding Cases:** Both `NEW_COMPLAINT`, `NEW_COMPLAINT_OFFICER`, `ASSIGN_*`, and citizen emails omit complaint descriptions and citizen PII for sensitive/identity-hiding cases; citizen and backlog emails also omit category and department names and use neutral wording without `"confidential"`.
- **Synthetic / Demo Address Suppression:** Non-routable addresses (`.invalid`, `.local`, `.test`, `.example`, `@jansahayak.gov.in`) never open external SMTP connections and record `SKIPPED_NO_RECIPIENT` (citizen) or `SIMULATED`. Seeded `Department.contact_email` and `User.email` on officers are never trusted until admin-configured and token-verified.

### Caps, Timeouts, Retries & Admin Console
- **Send Caps (`EMAIL_MODE=real` only):** Counts `SENT` rows plus in-flight `<2m` `PENDING` rows against `EMAIL_MAX_PER_DAY` (`400`), `EMAIL_MAX_CITIZEN_PER_DAY` (`250`, reserving staff budget), `EMAIL_MAX_CITIZEN_PER_HOUR` (`60`), and `EMAIL_MAX_REGISTRATION_PER_HOUR` (`10`). Overflow is logged `FAILED` with a scrubbed reason and stays retryable once the window passes. `SIMULATED` mode ignores caps.
- **SMTP Timeouts:** Configured with `connectionTimeout`, `greetingTimeout`, and `socketTimeout` (~10s each) so stalled SMTP servers fail cleanly and record sanitized `FAILED` logs without credentials.
- **Admin Console (`/admin/emails`) & Retry:** Restricted strictly to `ADMIN` (`401`/`403` otherwise). Displays delivery logs filterable by status/event type/search, cap-usage counters, verified department/officer contact settings (with staff-login warning when an email has no staff `User`), manual `"Send now"` for `needs_officer` cases, and idempotent `POST /api/admin/emails` retries (`retryEmailByLogId`).

### Known Limitations
- Citizens cannot reply directly to an `INFO_REQUESTED` notification inside the app (no reply/document-upload form is wired on `/g/[id]`; the email instructs checking the complaint page without promising a reply box).
- `REGISTRATION_CITIZEN` confirms account creation rather than verifying email ownership, and citizen signup does not enforce an HTTP rate limit beyond `EMAIL_MAX_REGISTRATION_PER_HOUR`.
- Synthetic and demo email addresses (including `@jansahayak.gov.in` test citizens) are intentionally skipped (`SKIPPED_NO_RECIPIENT`).
- Under sequential repeat `POST /api/complaints/[id]/assign` requests for the same officer after the first completes, the bumped `updated_at` creates a new `ComplaintAssignment` row and sends a new `ASSIGN_OFFICER` email (concurrent double-clicks within the same pre-update timestamp are deduplicated).

---

## 6. Real vs. Simulated Modes & Known Limitations

| Capability | Current Behaviour | Notes / Limitations |
|---|---|---|
| **LLM Extraction & Chat** | `MOCK_FALLBACK` (`MockAiProvider`) offline; `GEMINI_LIVE` when `.env` holds a valid `AIza...` key | `.env` holds a non-`AIza` key, so live Google Gemini API calls remain `NOT RUN`. T11 accuracy numbers in `tmp/accuracy-report.mock.md` (and `docs/ACCURACY_REPORT.md` when run live) reflect **MOCK** results unless run with a live key. |
| **Vector RAG & Duplicate Semantic Factor** | Dense SQLite Cosine store (`DENSE_SQLITE_COSINE` via `gemini-embedding-2`) with labelled `SPARSE_FALLBACK` | Requires `AIza...` key to generate live dense embeddings; currently `text_embeddings` has `0` seeded rows and runs `SPARSE_FALLBACK` offline (mocked HTTP cosine verified in `test-vector-rag-t4.js`). |
| **Langfuse A2A Observability & Roadmap UI** | OpenTelemetry (`src/instrumentation.ts`, `agent-tracer.ts`) + PII redaction across all cases (`SecurityGuard.redactPiiText`) + 10-step trilingual `ComplaintRoadmapChart` | Live trace emission is `NOT RUN` while `LANGFUSE_PUBLIC_KEY`/`LANGFUSE_SECRET_KEY` are empty in `.env`; see `docs/PUBLIC_TRACES.md`. `GET /api/observability` requires staff login (`401`/`403` enforced). |
| **Notifications & Webhooks** | `Notification` table (`WHATSAPP`/`EMAIL` rows from `toolSendMultichannelNotification`) & webhooks (`AgentToolExecutionLog` `is_simulated=true`) stay `SIMULATED`; transactional email runs via Nodemailer SMTP (`EMAIL_MODE=simulated` default / `real`) | Without `EMAIL_MODE="real"` and valid SMTP env settings, transactional emails record `SIMULATED`. Synthetic contacts (`@jansahayak.gov.in`, `.invalid`, `.test`, `.example`) never send live mail. No SMS/WhatsApp external gateway configured. |
| **Voice Input** | Browser `SpeechRecognition` / `webkitSpeechRecognition` (`en-IN`, `mr-IN`, `hi-IN`) | No server-side audio transcription fallback. Unsupported browsers or denied mic show clear EN/MR/HI alert banner (`voiceUnsupportedMsg` / `voiceFailedMsg`). |
| **Storage & Database Cutover** | SQLite (`prisma/dev.db`), `data/gov-store.json`, inline base64 photo `file_url` | PostgreSQL migration, `gov-store.json` DB migration, and S3/GCS photo storage are documented in `docs/DEPLOYMENT.md` and marked `NOT IMPLEMENTED` awaiting hosting approval. |
| **Linting** | Not configured (`next lint` has no `.eslintrc` config) | Run `node .\node_modules\typescript\bin\tsc --noEmit` for strict static type verification. |

---

## 7. Automated Verification & Test Suites

All test scripts copy `prisma/dev.db` to an isolated temporary directory (`tests/test-db-helper.js`) and never mutate development data. Run the full ordered suite (including automatic `next build` sequencing around `next start` / `next dev`) via `npm run test:all` (`node scripts/run-all-tests.js`):
- **Type Check & Production Build:** `tsc --noEmit` (`Exit 0`), `next build` (`69/69` routes, `Exit 0`)
- **i18n Parity Check:** `node scripts/check-i18n-parity.js` (`316` keys verified across EN/MR/HI, `0` missing/empty)
- **Root Regression Suites (`7` suites — `245 Passed, 0 Failed` + `test-server.js` `17` endpoints / `21` probes on `PORT=3101`):**
  - `test-task1-real-ai.js` (`31 Passed`), `test-security-t1.js` (`26 Passed`), `test-e2e.js` (`25 Passed`), `test-ai-workflow.js` (`28 Passed`), `test-production-mvp.js` (`75 Passed`), `test-agentic-04-05-06.js` (`48 Passed`), `test-marathi-chat.js` (`12 Passed`), `test-server.js` (`17` endpoints / `21` probes)
- **Feature Verification Suites (`15` suites — `236 Passed, 0 Failed`):**
  - `tests/test-audit-t3.js` (`26 Passed`), `tests/test-vector-rag-t4.js` (`17 Passed`, mocked HTTP), `tests/test-policy-t5.js` (`16 Passed`), `tests/test-confirm-dispute-t6.js` (`15 Passed`), `tests/test-auto-resolve-t7.js` (`36 Passed`), `tests/test-webhooks-sla-t8.js` (`21 Passed`), `tests/test-officer-queue-t9.js` (`16 Passed`), `tests/test-explainability-t10.js` (`19 Passed`), `tests/test-accuracy-t11.js` (`5 Passed` + 34-case **MOCK** benchmark — live Gemini `NOT RUN`), `tests/test-routing-coverage-t12.js` (`11 Passed` across 30 categories + unmapped dept guard), `tests/test-voice-lang-t13.js` (`5 Passed`), `tests/test-deployment-prep-t14.js` (`10 Passed`), `tests/test-final-scenarios.js` (`15 Passed`), `tests/test-p4-roadmap-privacy.js` (`17 Passed`), `tests/test-chatbot-history-48h.js` (`7 Passed`)
- **Live Tracking, Email Repair & Safety Suites (`16` suites — `311 Passed, 0 Failed`):**
  - `tests/test-live-tracking-line.js` (`39 Passed`), `tests/test-email-facility.js` (`18 Passed`, fake SMTP), `tests/test-email-notifications.js` (`21 Passed`), `tests/test-email-new-complaint-officer.js` (`15 Passed`), `tests/test-email-repair-t2.js` (`13 Passed`), `tests/test-email-citizen-received.js` (`12 Passed`), `tests/test-email-citizen-status.js` (`11 Passed`), `tests/test-email-citizen-events.js` (`9 Passed`), `tests/test-email-registration.js` (`10 Passed`), `tests/test-email-officer-backlog.js` (`8 Passed`), `tests/test-email-caps.js` (`17 Passed`), `tests/test-email-concurrency.js` (`11 Passed`, `next start`), `tests/test-email-orchestrator-resilience.js` (`5 Passed`, `next start`), `tests/test-orchestrator-safety.js` (`89 Passed`), `tests/test-human-review-visibility.js` (`20 Passed`), `tests/test-assign-idempotency.js` (`13 Passed`)
- **Combined Verified Total:** **792 Passed, 0 Failed across 38 suites + 17 live endpoint/auth probes (21 assertions)** *(AI extraction, accuracy, embeddings, and SMTP email delivery ran under **MOCK / SIMULATED / loopback fake-SMTP** modes; live Gemini, live Langfuse traces, and live external SMTP delivery remain `NOT RUN`)*.
