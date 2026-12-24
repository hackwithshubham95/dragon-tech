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
| `EMAIL_ENABLED` | `"false"` | Set `"true"` to enable live Resend transactional email delivery; otherwise recorded honestly as `SIMULATED`. |
| `EMAIL_PROVIDER` | `"resend"` | Transactional email transport (`resend` HTTPS API via server-side `fetch`). |
| `RESEND_API_KEY` | Optional (`re_...`) | Secret Resend API key (kept strictly in server `.env`, never exposed to client UI or logs). |
| `EMAIL_FROM` | `JanSahayak AI <onboarding@resend.dev>` | Verified sender address (`onboarding@resend.dev` for Resend sandbox; custom verified domain for production). |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Base URL embedded in citizen complaint confirmation/dispute links (`/g/[id]`) and officer console links (`/admin/case/[id]`). |
| `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | Optional (`.env` only) | Langfuse OpenTelemetry exporter credentials (`pk-lf-...` / `sk-lf-...`). Leave empty in `.env.example`; never commit real keys. |
| `LANGFUSE_BASE_URL` | `https://cloud.langfuse.com` | Langfuse collector endpoint read by `src/instrumentation.ts` and `src/lib/observability/agent-tracer.ts`. |

---

## 5B. Email Notification Facility Architecture & Setup

Implemented across `src/lib/services/email-service.ts`, `src/lib/services/email-templates.ts`, `prisma/schema.prisma` (`EmailNotificationLog`), `src/app/api/admin/emails/route.ts`, `src/app/api/notifications/route.ts`, and `src/components/pages/admin/EmailLogsView.tsx` (`/admin/emails`).

### Supported Notification Types
1. **`REGISTRATION_CONFIRMATION`** (`case-orchestrator.ts`, `/api/complaints`, `/api/grievances`): Confirms registration to the submitting citizen with complaint token, category, submission date, and current status.
2. **`STATUS_UPDATE`** (`/api/complaints/[id]/status`, `close`, `approve`, `inspect`, `/api/human-review/[id]/action`, `/api/feedback`, `PUT /api/grievances`, `toolUpdateDatabaseState`): Sends `previousStatus -> updatedStatus` updates and concise explanation to the owning citizen.
3. **`OFFICER_ASSIGNMENT`** (`/api/complaints/[id]/assign`, `PUT /api/grievances`, `toolAutonomousAssignment`): Notifies the assigned officer with complaint token, category, priority, department, and direct link to `/admin/case/[id]`.
4. **`RESOLUTION_NOTIFICATION`** (`/api/complaints/[id]/resolve`, `src/lib/services/auto-resolve.ts`, `PUT /api/grievances`): Sends resolution summary, timestamp, unverified-AI notice where applicable, and citizen Confirm/Dispute link (`/g/[id]`).

### Delivery, Reliability & Security Controls
- **Provider Delivery & Honest Status:** Sends server-side HTTPS POST requests to `https://api.resend.com/emails` only when `EMAIL_ENABLED="true"` and `RESEND_API_KEY` is configured for a real routable address. `SENT` is recorded only upon receiving a Resend provider message `id`. Non-routable demo/synthetic addresses (`.invalid`, `.local`, `.test`, `.example`, `@jansahayak.gov.in`) and disabled environments record `SIMULATED` without external network traffic.
- **Deduplication & Retries:** Enforces unique `idempotency_key` deduplication (plus same-key reuse for `retryEmailByLogId`) so retries increment `attempt_count` without creating duplicate `EmailNotificationLog` rows.
- **Safety & Privacy:** All HTML templates escape user-provided content (`escapeHtml`), sensitive cases (`is_sensitive` / `is_identity_hiding`) redact grievance descriptions/attachments in email bodies, `sanitizeEmailError` redacts `re_...` API tokens, `Bearer` headers, and PII before persistence, and delivery failures never throw out of complaint submission or status-update APIs.
- **Access Control (RBAC):** System-wide email logs, delivery retries (`POST /api/admin/emails`), and `/admin/emails` are strictly restricted to `ADMIN` role (`401`/`403` for all others). Citizens and officers reading `/api/notifications` receive only `emailLogs` matching their own `recipient_user_id`.

### Local & Production Setup Instructions
1. **Local Safe Testing (No External Emails Sent):** Leave `EMAIL_ENABLED="false"` in `.env`. All 4 lifecycle triggers render templates, enforce validation/idempotency, and log `SIMULATED` rows inspectable under `/admin/emails`. Run the automated mock-provider suite: `node tests/test-email-facility.js`.
2. **Real Sandbox Verification (Resend):** Create a Resend API key (`re_...`), set `EMAIL_ENABLED="true"`, `RESEND_API_KEY="re_..."`, `EMAIL_FROM="JanSahayak AI <onboarding@resend.dev>"`, and send a test email from `/admin/emails` (or `POST /api/admin/emails`) to your Resend-verified recipient address.
3. **Production Deployment:** Verify a dedicated municipal sending domain (SPF/DKIM/DMARC records) in Resend, update `EMAIL_FROM` to your verified domain address, set `NEXT_PUBLIC_APP_URL` to your HTTPS production domain, and inject `RESEND_API_KEY` solely via platform secret management.

### Known Email Limitations
- Resend sandbox (`onboarding@resend.dev`) only permits delivery to the Resend account owner's verified email until a custom sending domain is verified.
- Live external delivery has not been executed in this repository environment because no `RESEND_API_KEY` is stored in `.env`; email sending was verified with mocked HTTPS Resend responses in `tests/test-email-facility.js`.
- Retries are bounded and triggered manually by admins (`POST /api/admin/emails`) rather than an automated background dead-letter queue worker.

---

## 6. Real vs. Simulated Modes & Known Limitations

| Capability | Current Behaviour | Notes / Limitations |
|---|---|---|
| **LLM Extraction & Chat** | `MOCK_FALLBACK` (`MockAiProvider`) offline; `GEMINI_LIVE` when `.env` holds a valid `AIza...` key | `.env` holds a non-`AIza` key, so live Google Gemini API calls remain `NOT RUN`. T11 accuracy numbers in `docs/ACCURACY_REPORT.md` are **MOCK** results (`MockAiProvider`), never live AI accuracy. |
| **Vector RAG & Duplicate Semantic Factor** | Dense SQLite Cosine store (`DENSE_SQLITE_COSINE` via `gemini-embedding-2`) with labelled `SPARSE_FALLBACK` | Requires `AIza...` key to generate live dense embeddings; currently `text_embeddings` has `0` seeded rows and runs `SPARSE_FALLBACK` offline (mocked HTTP cosine verified in `test-vector-rag-t4.js`). |
| **Langfuse A2A Observability & Roadmap UI** | OpenTelemetry (`src/instrumentation.ts`, `agent-tracer.ts`) + PII redaction across all cases (`SecurityGuard.redactPiiText`) + 10-step trilingual `ComplaintRoadmapChart` | Live trace emission is `NOT RUN` while `LANGFUSE_PUBLIC_KEY`/`LANGFUSE_SECRET_KEY` are empty in `.env`; see `docs/PUBLIC_TRACES.md`. `GET /api/observability` requires staff login (`401`/`403` enforced). |
| **Notifications & Webhooks** | `SIMULATED` by default (`Notification` SQLite rows & `AgentToolExecutionLog` `is_simulated=true`); Transactional Emails via Resend HTTPS API when `EMAIL_ENABLED="true"` & `RESEND_API_KEY` is set | Without `EMAIL_ENABLED="true"` and a valid `RESEND_API_KEY`, emails record `SIMULATED`. Synthetic department contacts (`@example.invalid` / `@jansahayak.gov.in`) never trigger external emails or webhooks. No SMS/WhatsApp external gateway configured. |
| **Voice Input** | Browser `SpeechRecognition` / `webkitSpeechRecognition` (`en-IN`, `mr-IN`, `hi-IN`) | No server-side audio transcription fallback. Unsupported browsers or denied mic show clear EN/MR/HI alert banner (`voiceUnsupportedMsg` / `voiceFailedMsg`). |
| **Storage & Database Cutover** | SQLite (`prisma/dev.db`), `data/gov-store.json`, inline base64 photo `file_url` | PostgreSQL migration, `gov-store.json` DB migration, and S3/GCS photo storage are documented in `docs/DEPLOYMENT.md` and marked `NOT IMPLEMENTED` awaiting hosting approval. |
| **Linting** | Not configured (`next lint` has no `.eslintrc` config) | Run `node .\node_modules\typescript\bin\tsc --noEmit` for strict static type verification. |

---

## 7. Automated Verification & Test Suites

All 23 test scripts copy `prisma/dev.db` to a temporary directory (`tests/test-db-helper.js`) and never mutate development data:
- **Type Check & Production Build:** `tsc --noEmit` (`Exit 0`), `next build` (`73/73` pages, `Exit 0`)
- **i18n Parity Check:** `node scripts/check-i18n-parity.js` (`293` keys verified across EN/MR/HI, `0` missing/empty)
- **Root Regression Suites (8 scripts — `245 Passed + 17 Probes`):**
  - `test-task1-real-ai.js` (`31 Passed`), `test-security-t1.js` (`26 Passed`), `test-e2e.js` (`25 Passed`), `test-ai-workflow.js` (`28 Passed`), `test-production-mvp.js` (`75 Passed`), `test-agentic-04-05-06.js` (`48 Passed`), `test-marathi-chat.js` (`12 Passed`), `test-server.js` (`17` endpoint & auth gate probes)
- **Feature & Verification Suites (15 scripts — `251 Passed`):**
  - `tests/test-audit-t3.js` (`26 Passed`), `tests/test-vector-rag-t4.js` (`17 Passed`, mocked HTTP), `tests/test-policy-t5.js` (`16 Passed`), `tests/test-confirm-dispute-t6.js` (`15 Passed`), `tests/test-auto-resolve-t7.js` (`36 Passed`), `tests/test-webhooks-sla-t8.js` (`21 Passed`), `tests/test-officer-queue-t9.js` (`16 Passed`), `tests/test-explainability-t10.js` (`19 Passed`), `tests/test-accuracy-t11.js` (`5 Passed` + 34-case **MOCK** benchmark in `docs/ACCURACY_REPORT.md` — live Gemini `NOT RUN`), `tests/test-routing-coverage-t12.js` (`11 Passed` across 30 categories + unmapped dept guard), `tests/test-voice-lang-t13.js` (`5 Passed`), `tests/test-deployment-prep-t14.js` (`10 Passed`), `tests/test-final-scenarios.js` (`15 Passed`), `tests/test-email-facility.js` (`22 Passed`, mocked Resend HTTP), `tests/test-p4-roadmap-privacy.js` (`17 Passed`)
- **Combined Verified Total:** **496 Passed, 0 Failed + 17 live endpoint/auth probes** *(AI extraction, accuracy, embeddings, and Resend email delivery ran under **MOCK / SIMULATED** modes; live Gemini, live Langfuse traces, and interactive Chrome browser QA remain `NOT RUN` — see `docs/MANUAL_QA_CHECKLIST.md`)*.
