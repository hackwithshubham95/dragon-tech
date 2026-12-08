# JanSahayak AI (जनसहाय्यक) — Complete Technical, Multi-Agent & Cloud AI Dossier

> **Purpose of This Document:** A complete, self-contained technical reference for **JanSahayak AI**, written for **Claude AI / Cloud AI engineering assistants** and **cloud deployment / architecture reviews**. It documents every file, agent, database model, API route, security boundary, cloud AI configuration, test suite, and deployment consideration in the repository.

---

## 1. Project Identity & Core Governance Principle

- **Project Name:** JanSahayak AI (`जनसहाय्यक`)
- **Domain:** Multilingual Municipal Grievance Redressal System simulating a Maharashtra Nagarpalika (Urban Local Body) under the **Maharashtra Citizen Charter (*नागरी सनद*)** (HackFusion 4.0).
- **Supported Languages:** English (`en`), Marathi (`mr` / मराठी), Hindi (`hi` / हिन्दी) — text and browser Web Speech API voice input/output.
- **Core Architectural & Governance Principle:**
  > *"AI recommends, coordinates, and records; authorised municipal personnel inspect, approve, perform, verify, and close."*
  - AI **never** replaces municipal officers, **never** imposes fines or determines legal liability, **never** auto-closes sensitive cases, and **never** approves expenditures **> ₹25,000**.

---

## 2. Technology Stack & Repository Inventory

| Category | Verified Details | Source |
|---|---|---|
| **Framework** | Next.js `14.2.18` (App Router), React `18.3.1`, TypeScript `5.6.3` | `package.json`, `tsconfig.json` |
| **UI & Styling** | Tailwind CSS `3.4.15`, `lucide-react`, `clsx`, `tailwind-merge` | `tailwind.config.js`, `src/app/globals.css` |
| **ORM & Database** | Prisma `5.22.0`, SQLite (`prisma/dev.db`), PostgreSQL schema parity | `prisma/schema.prisma`, `prisma/schema.postgresql.prisma` |
| **Scale of Codebase** | `17` App Router pages (`page.tsx`), `26` API route handlers (`route.ts`), `32` Prisma models, `10` backend services (`src/lib/services/*.ts`) | `src/app/`, `src/lib/` |
| **Synthetic Dataset Pack** | `20` departments (`D001–D020`), `30` statutory categories (`C001–C030`), `800` historical cases (`GRV-00001–GRV-00800`) | `data/*.csv`, `prisma/import-synthetic-dataset.js` |

### Complete Directory Structure

```text
jansahayak-ai/
├── data/
│   ├── department_directory.csv         # 20 synthetic departments (D001..D020)
│   ├── grievance_category_master.csv    # 30 statutory categories (C001..C030) - Policy Source of Truth
│   ├── mock_grievance_history.csv       # 800 synthetic historical grievances (GRV-00001..GRV-00800)
│   └── README_dataset_notes.txt
├── prisma/
│   ├── schema.prisma                    # SQLite schema (32 models + indexes)
│   ├── schema.postgresql.prisma         # PostgreSQL production schema (32 models + indexes)
│   ├── migrations/
│   │   ├── 0_init/migration.sql
│   │   └── 1_agentic_04_05_06/migration.sql
│   ├── seed.js                          # Seeds 7 roles, 11 users, 5 depts, 6 zones, 35+ cases, 3 demo scenarios
│   └── import-synthetic-dataset.js      # Imports CSV dataset pack into SQLite
├── src/
│   ├── app/                             # 17 pages + 26 API routes
│   ├── components/                      # Navbar, RoleSwitcherBar, AiChatbot, FloatingChatbotWidget, Timeline, Badges, LanguageSwitcher
│   ├── context/                         # AuthContext, LanguageContext
│   └── lib/
│       ├── auth.ts                      # Demo account definitions & bilingual role labels
│       ├── permissions.ts               # 7 roles x 11 permission actions RBAC matrix
│       ├── prisma.ts                    # PrismaClient singleton
│       ├── security.ts                  # Citizen isolation, PII masking, file validation, prompt injection sanitizer
│       ├── server-auth.ts               # HMAC-SHA256 signed httpOnly session cookie verification
│       ├── state-machine.ts             # 19-state municipal lifecycle & role transition rules
│       └── services/                    # 10 backend AI & workflow service modules
├── test-agentic-04-05-06.js             # 48 tests: Agents 04, 05, 06, 3-citizen E2E & live HTTP RBAC
├── test-production-mvp.js               # 75 tests: Safety rules, >₹25k gates, security, dataset pack
├── test-ai-workflow.js                  # 28 tests: 3 canonical demos, 75% SLA rule, RAG, audit trail
├── test-e2e.js                          # 25 tests: DB counts, 7 roles, state machine, lifecycle
├── test-server.js                       # Boots Next.js and probes 17 endpoints on port 3000
└── run.bat                              # Windows one-click setup and dev launcher
```

---

## 3. Cloud AI, LLM Integration & Fallback Architecture

### A. Cloud AI Intake Provider (`src/lib/services/ai-intake.ts`)
- **`getAiIntakeAdapter()`** inspects `GEMINI_API_KEY` or `AI_PROVIDER_KEY`:
  - **Cloud AI Mode (`RealAiProvider`):** Activated when the key starts with `AIza` (Google Gemini API key format). Calls:
    `POST https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=...`
    with `responseMimeType: "application/json"`, `temperature: 0.2`, and an `8000ms` `AbortController` timeout.
  - **Deterministic Offline Fallback (`MockAiProvider`):** Activated automatically when no key is set, when the key format is incompatible (e.g., `.env` currently holds a Groq-prefixed `gsk_...` key), or when the Cloud API times out/errors. Uses trilingual Marathi/Hindi/English regex and civic keyword heuristics.
- **Current `.env` Finding:** `.env` contains `GEMINI_API_KEY="gsk_..."` (Groq format). `getAiIntakeAdapter()` detects the non-`AIza` prefix, logs a single configuration notice, and fails fast to `MockAiProvider` instead of wasting 8 seconds per request on a failing Gemini API call.

### B. Cloud Embeddings & Similarity Fallback (`src/lib/services/duplicate-service.ts`)
- **Optional Cloud Embeddings:** `tryFetchEmbedding()` calls Google's `text-embedding-004:embedContent` (`3500ms` timeout) **only** when `ENABLE_EMBEDDINGS=true` and `GEMINI_API_KEY` / `EMBEDDING_API_KEY` starts with `AIza`.
- **Honest Deterministic Fallback:** Otherwise uses `DETERMINISTIC_TRILINGUAL_NGRAM_FALLBACK` (trilingual civic concept clusters + character 3-gram Jaccard similarity) and explicitly records the `similarity_method` in `DuplicateFactorBreakdown` without pretending keyword matching is an embedding model.

### C. Cloud Migration Checklist (Local Sandbox → Production Cloud)
| Area | Current Local/Demo Behavior | Required for Cloud Production |
|---|---|---|
| **LLM / Embeddings** | `.env` has `gsk_...`; falls back to `MockAiProvider` & deterministic n-gram fallback | Set valid Google `AIza...` `GEMINI_API_KEY` (and `ENABLE_EMBEDDINGS=true` for embeddings), or add an explicit Groq OpenAI-compatible adapter |
| **Database** | SQLite (`prisma/dev.db`) | Copy `prisma/schema.postgresql.prisma` → `prisma/schema.prisma`, set PostgreSQL `DATABASE_URL`, run Prisma migrations |
| **Authentication** | HMAC-signed `httpOnly` `jansahayak_session` cookie + passwordless `RoleSwitcherBar` & `demo123` | Remove `RoleSwitcherBar` and role-only login bypass; enforce bcrypt/Argon2 password hashes or OIDC/SSO |
| **Webhooks & Notifications** | Simulated `SIMULATED` mode when `N8N_WEBHOOK_URL` / `ZAPIER_WEBHOOK_URL` / SMS creds are absent | Set `N8N_WEBHOOK_URL`, `ZAPIER_WEBHOOK_URL`, `WEBHOOK_SECRET`, and wire Twilio/Gupshup/SMTP inside `toolSendMultichannelNotification` |
| **SLA Cron Scheduler** | In-process `setInterval` (`ensurePeriodicMonitoringStarted()`, default `300000ms`) | In serverless environments (Vercel, Cloud Run scale-to-zero), set `DISABLE_SLA_SCHEDULER=true` and trigger `POST /api/sla-risks` via Cloud Scheduler / EventBridge / GitHub Cron |

---

## 4. Multi-Agent System Architecture (Agents 01–06)

### End-to-End Unified Pipeline (`CaseOrchestrator` in `src/lib/services/case-orchestrator.ts`)

1. **Stage 1 (`analyzeIntake` — Read-Only Draft Analysis):**
   `Citizen Input (Text/Voice/Photo)` → **Agent 01** (NLU Extraction) → **Agent 02** (Policy & Category Master Gate) → **Agent 03** (RAG Top-3 Historical Precedents) → **Agent 04** (Duplicate & Proximity Pre-Scan) → **Citizen Confirmation Card** *(never writes to DB until citizen confirms)*.
2. **Stage 2 (`confirmAndRegister` — Transactional Execution):**
   Citizen confirms/edits → **Agent 02** re-evaluates policy → **Agent 04** runs server-side multi-factor duplicate detection → `ControlledToolActions.createComplaint` preserves individual citizen token → **Agent 04** links `RootIncident` if strong match (or stores `DuplicateCandidateReview` for uncertain matches) → creates `HumanReview` task if required → **Agent 06** executes DB triage (`REGISTERED -> TRIAGED`), workload-balanced officer assignment (`-> ASSIGNED`), webhook dispatch, and multichannel notifications → **Agent 05** evaluates predictive SLA risk and triggers proactive alert if `predicted_breach` is true.

### Detailed Agent Specifications

| Agent | File | Responsibilities & Guardrails |
|---|---|---|
| **Agent 01: Intake & NLU** | `src/lib/services/ai-intake.ts` | Extracts `category`, `subcategory`, `description`, `location_text`, `urgency`, `affected_population`, `missing_details`, `clarification_questions`, `language` (`mr`/`hi`/`en`), `confidence` (`0.45–0.98`), `sensitive`, `public_safety_flag`, `legal_or_enforcement_flag`. Never invents missing ward/landmark details. |
| **Agent 02: Safety & Policy Gate** | `src/lib/services/policy-service.ts` | Reads `GrievanceCategoryMaster` (`C001–C030`) as runtime source of truth (never hardcodes sensitive categories). Routes to `HUMAN_REVIEW_REQUIRED` if `sensitive`, `identity_hiding`, `!auto_resolution_allowed`, `confidence < 0.75` (`0.85` slider in `/agents`), `EMERGENCY`/`CRITICAL`, or `legal_or_enforcement_flag`. |
| **Agent 03: Case Memory RAG** | `src/lib/services/rag-service.ts` | Searches 800 `MockGrievanceHistory` rows (or 10 fallback precedents) using category (`0.50`), locality (`0.20`), and token overlap (`0.30`) to return Top 3 precedents + `synthesizeFieldSop()` (equipment, materials, duration, estimated cost ₹, *panchnama* flag, >₹25k warning). Supporting evidence only. |
| **Agent 04: Duplicate Intelligence** | `src/lib/services/duplicate-service.ts` | 6-factor score (`0.00–1.00`): Semantic (`0.28`), Geographic (`0.28`, Haversine GPS + locality/landmark with ward-only & ward-mismatch guards), Temporal (`0.12`, 14-day default window), Category (`0.16`), Dept Compatibility (`0.08`), Keywords (`0.08`). Bands: `<0.40` Unlikely; `0.40–0.64` Possible (`DuplicateCandidateReview`); `0.65–0.84` Strong; `0.85–1.00` Very Strong (`RootIncident`). **No Silent Drops** + concurrency-safe `$transaction`. |
| **Agent 05: Predictive SLA Monitor** | `src/lib/services/sla-risk-service.ts` | Preserves rule tiers (`LOW <50%`, `MEDIUM 50–74.9%`, `HIGH >=75%`, `BREACHED >100%`). Computes historical avg/P75 hours (`>=3` resolved samples required, else `"Insufficient historical data"`), operational bottleneck signals, duplicate-aware recurring patterns (`REPEATED_INCIDENT` vs `CHRONIC_INFRASTRUCTURE_PROBLEM`), deduplicated `SlaRiskAlert`s (`alert_key`), and `MonitoringRun` logs. |
| **Agent 06: Autonomous Execution** | `src/lib/services/agent-tool-executor.ts` & `tool-actions.ts` | 4 autonomous tools (`tool_update_database_state`, `tool_autonomous_assignment`, `tool_dispatch_webhook`, `tool_send_multichannel_notification`) persisted in `AgentToolExecutionLog` + 15 vetted mutation actions in `ControlledToolActions`. Enforces RBAC, state machine, human-review & sensitive-closure guards, atomic lowest-caseload assignment (never invents officers), idempotency keys, webhook retries/timeouts, and PII-safe trilingual templates. |

---

## 5. Database Schema (32 Prisma Models)

Defined identically across `prisma/schema.prisma` (SQLite) and `prisma/schema.postgresql.prisma` (PostgreSQL):

1. **Identity & Organization (6):** `User`, `Role`, `UserRole`, `Department` (`SWM`, `SAN`, `WTR`, `PWD`, `ELE`), `DepartmentZone` (6 wards), `Officer` (3 seeded field officers across SWM, WTR, PWD).
2. **Grievance Lifecycle & Field Execution (13):** `Complaint`, `ComplaintEvent`, `ComplaintAssignment`, `ComplaintEvidence`, `ComplaintStatusHistory`, `ComplaintRelation`, `RootIncident`, `InspectionReport`, `WorkOrder`, `ResolutionReport`, `Approval`, `HumanReview`, `Notification`.
3. **Policy, SLA & Audit Governance (6):** `ComplaintCategory`, `SlaRule`, `PolicyRule`, `AuditLog`, `ModelVersion`, `PolicyVersion`.
4. **HackFusion Synthetic Dataset Pack (3):** `DepartmentDirectory` (20), `GrievanceCategoryMaster` (30), `MockGrievanceHistory` (800).
5. **Agentic 04/05/06 Persistence (4 — added in `1_agentic_04_05_06`):** `AgentToolExecutionLog`, `SlaRiskAlert`, `MonitoringRun`, `DuplicateCandidateReview`.

---

## 6. 19-State Machine & Statutory Approval Gates

`src/lib/state-machine.ts` enforces strict legal transitions across **19 states**:
- **Core Flow:** `DRAFT` → `REGISTERED` → `TRIAGED` → `ASSIGNED` → `INSPECTION_PENDING` → `ACTION_PLANNED` → (`APPROVAL_PENDING` if gated) → `WORK_ASSIGNED` → `VERIFICATION_PENDING` → `RESOLUTION_REPORTED` → `CITIZEN_NOTIFIED` → `CLOSED`.
- **Exception / Hold States:** `HUMAN_REVIEW_REQUIRED`, `ESCALATED`, `WAITING_FOR_CITIZEN_INFORMATION`, `WAITING_FOR_EXTERNAL_AGENCY`, `DUPLICATE_RELATED`, `REOPENED`, `CANCELLED_WITH_REASON`.
- **Prohibited Skips:** `DRAFT → CLOSED` and `TRIAGED → CLOSED` are strictly rejected.
- **Approval Gates (`/api/complaints/[id]/inspect`):** Automatically transitions to `APPROVAL_PENDING` when estimated cost **> ₹25,000**, or the complaint/scope involves a contractor, road reconstruction, bridge/flyover, streetlight installation, water tank repair, or sensitive/town-planning enforcement.
- **Executive Decisions (`/api/complaints/[id]/approve`):** `APPROVED` (issues `WorkOrder` → `WORK_ASSIGNED`), `RETURNED_FOR_CORRECTION` (`→ INSPECTION_PENDING`), or `REJECTED` (`→ ACTION_PLANNED`).
- **Sensitive Closure Guard (`/api/complaints/[id]/close`):** Sensitive cases can **only** be closed by `SENIOR_OFFICER` or `ADMIN`.

---

## 7. Security, Privacy & RBAC Reference

- **Signed Sessions (`src/lib/server-auth.ts`):** `POST /api/auth/login` issues an HMAC-SHA256 signed `httpOnly` cookie (`jansahayak_session`). All privileged POST endpoints verify `getAuthenticatedUser(req)` on the server and ignore spoofable `x-user-role` headers.
- **Citizen Isolation (`src/lib/security.ts`):** Citizens can view only their own complaints (`citizen_id === sessionUser.id`); unauthenticated `GET /api/complaints` excludes `sensitive_flag: true` complaints.
- **PII Masking (`SecurityGuard.maskPii`):** Dynamically masks names (`R**** P****`), phones (`+9198*** **01`), and emails (`c****@jansahayak.gov.in`) in `PUBLIC_MASKED` decision traces and sensitive notifications.
- **Upload & Prompt Guards:** `validateEvidenceFile()` restricts uploads to JPG/PNG/WebP `<= 5MB` with `http:`/`https:` URLs; `sanitizeCivicText()` strips HTML tags and redacts prompt/SQL injection patterns.

---

## 8. Frontend Pages (17) & API Endpoints (26)

### Frontend Pages (`src/app/`)
- **Public & Auth:** `/` (Portal, KPIs, token lookup), `/login` (Citizen & Staff/Admin login)
- **Citizen:** `/citizen/chat` (Voice/Text chatbot + global floating widget), `/citizen/new` (2-stage intake & confirmation), `/citizen/complaints`, `/citizen/complaints/[id]` (Detail + 8-step timeline), `/citizen/complaints/[id]/trace` (`OFFICER`/`ADMIN`/`PUBLIC_MASKED` trace + JSON export), `/citizen/notifications`
- **Staff & Observability:** `/staff/grievance-desk`, `/staff/supervisor`, `/staff/field-officer`, `/staff/senior-officer`, `/staff/admin`, `/staff/agentic-tools` (Unified Agent 04 + 05 + 06 Console preserving Card 06 UI), `/staff/incidents/[id]` (Root Incident cluster view), `/agents` (Agent 2 & 3 Command Studio), `/trace` (Global Trace Hub)

### API Endpoints (`src/app/api/`)
- **Auth:** `POST /api/auth/login`, `GET /api/auth/me`
- **AI & Tools:** `POST /api/ai/intake`, `POST /api/ai/chat`, `POST /api/ai/agent-workbench`, `POST /api/agent/tools/execute`, `GET /api/agent/tools/logs`
- **Duplicate & SLA Intelligence:** `GET/POST /api/duplicates`, `GET /api/root-incidents`, `GET/POST /api/sla-risks`
- **Complaints:** `GET/POST /api/complaints`, `POST /api/complaints/register-confirmed`, `GET/PATCH /api/complaints/[id]`, `POST /api/complaints/[id]/{assign,inspect,approve,resolve,close,status}`, `GET /api/complaints/[id]/trace`
- **Review & Metadata:** `GET /api/human-review`, `POST /api/human-review/[id]/action`, `GET /api/admin/metrics`, `GET /api/departments`, `GET/PATCH /api/notifications`, `GET /api/dataset`

---

## 9. Verified Test & Build Status

| Verification Command | Observed Result | Notes |
|---|---|---|
| `node .\node_modules\typescript\bin\tsc --noEmit` | **0 errors** | Clean strict TypeScript build check |
| `node test-agentic-04-05-06.js` | **48 Passed, 0 Failed** | Covers 12 Agent 04, 12 Agent 05, 12 Agent 06 tests, 3-citizen E2E integration, and live HTTP RBAC/closure |
| `node test-production-mvp.js` | **75 Passed, 0 Failed** | Safety rules, field workflow, >₹25k approval gates, security/privacy, trace format, 800-row dataset |
| `node test-ai-workflow.js` | **28 Passed, 0 Failed** | 3 canonical demos (`DEMO-01`, `DEMO-02`, `INC-1001`), sensitive closure guard, 75% SLA rule, RAG |
| `node test-e2e.js` | **25 Passed, 0 Failed** | DB schema counts, 7 role accounts, state machine transitions, full lifecycle |
| Live SSR + API Probe (port `3098` & `3097`) | **14/14 `200 OK`** | All staff pages, `/agents`, `/trace`, and `/api/duplicates`, `/api/sla-risks`, `/api/agent/tools/logs` verified |

---

## 10. Demo Accounts & Local Commands

**Demo Accounts (Password for all: `demo123`):**
- `citizen@jansahayak.gov.in` (`CITIZEN`)
- `cfc@jansahayak.gov.in` (`CFC_CLERK`)
- `grievance@jansahayak.gov.in` (`GRIEVANCE_DESK_OPERATOR`)
- `supervisor.swm@jansahayak.gov.in` (`DEPARTMENT_SUPERVISOR`)
- `field.swm@jansahayak.gov.in` (`FIELD_OFFICER`)
- `senior@jansahayak.gov.in` (`SENIOR_OFFICER`)
- `admin@jansahayak.gov.in` (`ADMIN`)

**Setup & Execution:**
```powershell
npm install
node .\node_modules\prisma\build\index.js db push
node prisma/seed.js
npm run dev
```
*(Note: On this Windows machine, PowerShell execution policy blocks `npx.ps1`, so invoke Prisma/TypeScript binaries via `node .\node_modules\...` or run `run.bat` via `cmd`.)*
