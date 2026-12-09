# JanSahayak AI (`jansahayak-ai`) — Complete Technical Status Report

**Generated:** 2026-12-09 (Workspace Inspection Snapshot)  
**Repository / Workspace:** `d:\Hackfusion 04\jansahayak-ai` (`https://github.com/hackwithshubham95/jansahayak-ai`)  
**Target Municipality Persona:** Shivneri Nagarpalika / Maharashtra Urban Local Bodies (*Maharashtra Right to Public Services Act / नागरी सनद*)

> [!NOTE]
> This report documents **strictly what is present in the codebase as of this inspection**. Implemented features, partially implemented or dual-path subsystems, simulated/mock integrations, security gaps, and pending production work are explicitly separated so an incoming engineer or AI assistant (e.g., Claude) can resume development safely without guessing.

---

## 1. Project Overview and Problem Statement

**JanSahayak AI** is a full-stack, multilingual, multi-agent municipal grievance redressal platform built for HackFusion 4.0.

**Problem Addressed:** Traditional municipal portals rely on rigid submit-and-wait forms, single-language inputs, manual department routing, reactive SLA handling (only after deadlines breach), and silent duplicate queues.

**Implemented Solution Direction:**
- **Conversational + Voice Intake:** Citizens can submit informal grievances in **English (`en`)**, **Marathi (`mr` + Romanized Minglish)**, or **Hindi (`hi`)** via Web Speech API dictation or free text, reviewed at a Citizen Confirmation Gate before database registration.
- **Six-Agent Pipeline + Human Oversight:**
  - *Agent 01:* Multilingual Intake & NLU Extraction
  - *Agent 02:* Statutory Policy, Sensitivity & Safety Gate (`GrievanceCategoryMaster` C001–C030)
  - *Agent 03:* Historical Case Memory (Hybrid Vector RAG across 800 archive cases) & SOP Synthesis
  - *Agent 04:* Semantic & Geospatial Duplicate Detection + `RootIncident` Clustering
  - *Agent 05:* Predictive SLA Intelligence & Proactive Escalation Monitor
  - *Agent 06:* Autonomous Backend Tool Execution (State transitions, load-balanced officer assignment, webhooks, notifications)
- **Core Architectural Principle:** *"AI recommends, coordinates, and records; authorised municipal personnel inspect, approve, perform, verify, and close."* High-risk, sensitive, low-confidence, and `> ₹25,000` expenditure cases enforce human approval gates.

---

## 2. Current Development Stage and Completion Status

- **Stage:** **Feature-Complete Functional Prototype / Hackathon MVP (Merged State)** — end-to-end citizen & officer workflows work locally with SQLite + JSON backing store and deterministic AI fallback.
- **Git Context:** Currently sits on merged branch commits integrating multi-agent AI upgrades (`marathi-nlu.ts`, Agents 01–06 caching/N+1/vector RAG, `FloatingChatbotWidget` + `i18n` sync) with a comprehensive new UI Governance Console (`/admin/*`, `CitizenShell`, `AdminShell`, `gov-store.json`).
- **Build Health:** `npx tsc --noEmit` (`node .\node_modules\typescript\bin\tsc --noEmit`) exits `0`; production `next build` succeeds across all 71 static/dynamic Next.js routes.

| Area | Status | Notes |
|---|---|---|
| Core 19-State Workflow & DB Schema | Implemented | Enforced in `src/lib/state-machine.ts` and Prisma (`prisma/schema.prisma`) |
| Multilingual Chatbot & Voice UI | Implemented | Synced to `useI18n()` (`en` default, `mr`, `hi`) + Web Speech API |
| Agents 01–06 Core Services | Implemented (Hybrid Live/Mock) | Live Gemini path works with `AIza...` key; deterministic fallback otherwise |
| Governance Console (`/admin/*`, `gov-store.json`) | Implemented UI + File Persistence | Auxiliary store uses local `data/gov-store.json`; many API routes lack RBAC guards |
| External Gateways (SMTP/SMS/WhatsApp/S3) | Simulated / Placeholder | No external mail/messaging SDK or cloud object storage wired |
| Production Hardening (Auth, PostgreSQL, Tests) | Pending | Demo passwords (`demo123`), unhashed defaults, and partial route auth |

---

## 3. Complete Technology Stack

Verified from `package.json`, `tailwind.config.js`, `next.config.js`, and `.env.example`:

- **Framework:** Next.js `14.2.35` (App Router, SSR + API Route Handlers; `package.json` specifies `^14.2.18`, `reactStrictMode: true` in `next.config.js`)
- **UI Runtime:** React `^18.3.1`, React DOM `^18.3.1`, TypeScript `^5.6.3`
- **Styling & Icons:** Tailwind CSS `^3.4.15`, PostCSS `^10.4.49`, Autoprefixer `^10.4.20`, `clsx` `^2.1.1`, `tailwind-merge` `^2.5.5`, `lucide-react` `^0.460.0`
- **ORM & Database:** Prisma `^5.22.0` (`@prisma/client` `^5.22.0`), SQLite (`prisma/dev.db`) default; PostgreSQL schema blueprint at `prisma/schema.postgresql.prisma`
- **Auxiliary Local Persistence:** Node `fs` JSON store (`data/gov-store.json` via `src/lib/gov-store.ts`)
- **AI / NLU:**
  - Google Gemini REST API (`generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, default `GEMINI_MODEL="gemini-3.6-flash"`)
  - Optional Gemini `text-embedding-004` embeddings (`ENABLE_EMBEDDINGS=true`)
  - Deterministic offline trilingual NLU lexicon (`src/lib/marathi-nlu.ts`) + sparse vector cosine similarity (`src/lib/services/rag-service.ts`)
- **Browser APIs:** `window.SpeechRecognition` / `webkitSpeechRecognition` (voice dictation in `en-IN`, `mr-IN`, `hi-IN`), `window.speechSynthesis` (optional TTS)
- **Authentication / Crypto:** Native Node `crypto` HMAC-SHA256 signed `HttpOnly` cookie sessions (`src/lib/server-auth.ts`)
- **Verification Tooling:** Custom Node.js HTTP/Prisma/TS-compiled test scripts (`test-e2e.js`, `test-ai-workflow.js`, `test-production-mvp.js`, `test-agentic-04-05-06.js`, `test-task1-real-ai.js`, `test-marathi-chat.js`, `test-server.js`) — no Jest/Playwright/Vitest runner configured in `package.json`.

---

## 4. All Implemented Features and Functionalities

### Citizen & Public Portal
- **Home & Portal Hub (`src/components/pages/CitizenHomeView.tsx`, `/`):** KPI statistics, quick actions, 24x7 helpline notices, active announcements.
- **Voice & Multilingual Grievance Intake:**
  - Conversational AI Chatbot (`src/components/AiChatbot.tsx`, `/citizen/chat`, plus global `src/components/FloatingChatbotWidget.tsx`) with live speech-to-text, optional TTS, interactive Confirmation Gate Card, inline draft editing, token tracking card, and quick prompt chips.
  - Standard Grievance Form (`src/components/pages/NewGrievanceView.tsx` mounted at `/new` and `/citizen/new`; legacy AI-assisted form also retained in `src/app/citizen/new/page.tsx`? Note: `/citizen/new` was updated in `33f8d26`/`59b8557` to render `NewGrievanceView`).
- **Complaint Tracking, My Grievances, Transparency & Notices:**
  - `/my` & `/citizen/complaints` (`MyGrievancesView.tsx`), `/track` & `/citizen/track` (`TrackTokenView.tsx`), `/g/[id]` & `/citizen/complaints/[id]` (`GrievanceDetailView.tsx`), `/transparency` & `/citizen/transparency` (`TransparencyView.tsx`), `/notices` & `/citizen/notifications` (`NoticesView.tsx`), `/profile` & `/citizen/profile` (`CitizenProfileView.tsx`).
- **Public Decision Trace (`src/app/trace/page.tsx`, `src/app/citizen/complaints/[id]/trace/page.tsx`):** PII-masked AI confidence scores, policy rule checks, RAG precedents, and workflow audit events.

### Staff, Officer & Governance Ecosystem
- **Legacy / Agentic Workspaces:** `/agents` (Agent 01–03 interactive Chain-of-Thought Workbench with confidence threshold slider), `/staff/agentic-tools` (Agents 04–06 console + execution logs), `/staff/incidents/[id]` (Root Incident cluster view).
- **New Governance Console (`/admin/*` & aliased `/staff/*`):**
  - Command Center (`/admin`, `/staff/admin`), Agents Hub (`/admin/agents-hub`, `/staff/agents-hub` — inspect all 6 agents + 800-row dataset explorer), AI Governance (`/admin/ai`, `/staff/ai`), Citizen Charter SLAs & Escalation Tiers (`/admin/charter`), Clerk Inward Desk (`/admin/clerk`), Grievance Desk (`/admin/desk`, `/staff/grievance-desk`), Field Inspection (`/admin/field`, `/staff/field-officer`), Cost Estimation (`/admin/estimation`), Department Supervisor (`/admin/supervisor`, `/staff/supervisor`), Senior Sanctions Ledger (`/admin/ledger`, `/staff/senior-officer`), Master Case Grid (`/admin/grid`), Audit & RTI Export (`/admin/audit`), Staff RBAC & Beat Allocation (`/admin/staff`), Individual Case File (`/admin/case/[id]`).

---

## 5. Frontend and Backend Architecture

```mermaid
flowchart TD
    subgraph Client ["Next.js App Router Frontend (React 18 + Tailwind CSS)"]
        RootLayout["src/app/layout.tsx\nI18nProvider -> AuthProvider -> MetaProvider -> GovProvider"]
        FloatingBot["FloatingChatbotWidget\n(Fixed bottom-right FAB -> AiChatbot)"]
        CitizenUI["CitizenShell Pages\n(/, /new, /my, /track, /citizen/chat, /transparency)"]
        AdminUI["AdminShell & Agent Consoles\n(/admin/*, /staff/*, /agents, /trace)"]
    end

    subgraph API ["Next.js Route Handlers (src/app/api/*)"]
        AuthAPI["Auth & Session\n/api/auth/login, /api/auth/me"]
        AiAPI["AI Endpoints\n/api/ai/chat, /api/ai/intake, /api/ai/agent-workbench"]
        CaseAPI["Core Workflow (HMAC Auth Guarded)\n/api/complaints/*, /api/human-review/[id]/action, /api/agent/tools/execute"]
        GovAPI["Governance & Console APIs\n/api/grievances, /api/governance, /api/approvals, /api/inspections, /api/admin-accounts"]
    end

    subgraph Services ["Backend Service Layer (src/lib/services/*)"]
        Orchestrator["CaseOrchestrator"]
        A1["Agent 01: ai-intake.ts + marathi-nlu.ts"]
        A2["Agent 02: policy-service.ts"]
        A3["Agent 03: rag-service.ts (Vector Hybrid RAG)"]
        A4["Agent 04: duplicate-service.ts"]
        A5["Agent 05: sla-risk-service.ts"]
        A6["Agent 06: agent-tool-executor.ts + tool-actions.ts"]
        Sec["SecurityGuard + ServerAuth + 19-State Machine"]
    end

    subgraph Data ["Persistence & External APIs"]
        SQLite["Prisma ORM -> SQLite (prisma/dev.db)\n27 Models incl. 800-row Civic Archive"]
        JsonStore["Local JSON Store\ndata/gov-store.json"]
        Gemini["Google Gemini API\n(Optional: live key required)"]
        Webhook["n8n / Slack Webhook\n(Simulated unless env URL set)"]
    end

    RootLayout --> FloatingBot
    RootLayout --> CitizenUI
    RootLayout --> AdminUI
    FloatingBot --> AiAPI
    CitizenUI --> GovAPI
    CitizenUI --> CaseAPI
    AdminUI --> GovAPI
    AdminUI --> CaseAPI
    AiAPI --> Orchestrator
    Orchestrator --> A1
    Orchestrator --> A2
    Orchestrator --> A3
    Orchestrator --> A4
    Orchestrator --> A5
    Orchestrator --> A6
    A1 --> Gemini
    A6 --> Webhook
    CaseAPI --> Sec
    Services --> SQLite
    GovAPI --> SQLite
    GovAPI --> JsonStore
```

### Architectural Observations
- **Provider Stack (`src/app/layout.tsx`):** Wraps all pages in `I18nProvider` (`@/lib/i18n`, single active translation system stored at `js_lang`), `LanguageProvider` (legacy unused context), `AuthProvider`, `MetaProvider`, and `GovProvider`, followed by `FloatingChatbotWidget`.
- **Two Parallel API Surfaces:**
  1. Original **Core Workflow APIs** (`/api/complaints/*`, `/api/agent/*`, `/api/ai/*`, `/api/human-review/*`, `/api/duplicates`, `/api/sla-risks`) backed strictly by Prisma/SQLite + `getAuthenticatedUser()` + `ControlledToolActions`.
  2. Newer **Governance Console APIs** (`/api/grievances`, `/api/analytics`, `/api/governance`, `/api/ledger`, `/api/approvals`, `/api/inspections`, `/api/workforce`, `/api/sla-rules`, `/api/feedback`, `/api/audit-logs`, `/api/meta`, `/api/admin-accounts`) added in commits `33f8d26` / `7973669`, using `src/lib/prisma-mappers.ts` to map Prisma records into UI view-models AND reading/writing supplementary state in `data/gov-store.json`.

---

## 6. Database Structure and Integrations

### Prisma Schema (`prisma/schema.prisma` — SQLite; `prisma/schema.postgresql.prisma` — PostgreSQL)
Contains **27 models** organized into 4 groups:

1. **Identity & Municipal Org (6 models):** `User`, `Role`, `UserRole`, `Department` (`SWM`, `SAN`, `WTR`, `PWD`, `ELE`), `DepartmentZone`, `Officer`
2. **Policy, SLA & Versioning (4 models):** `ComplaintCategory`, `SlaRule`, `PolicyRule`, `ModelVersion`, `PolicyVersion` *(5 total config/policy tables including `PolicyVersion`)*
3. **Core Redressal Lifecycle (11 models):** `Complaint` (indexed on `[department_id, status, created_at]`, `[root_incident_id]`, `[sla_deadline]`), `ComplaintEvent`, `ComplaintAssignment`, `ComplaintEvidence`, `ComplaintStatusHistory`, `ComplaintRelation`, `RootIncident`, `InspectionReport`, `WorkOrder`, `ResolutionReport`, `Approval`, `HumanReview`, `Notification`, `AuditLog`
4. **HackFusion Synthetic Dataset Pack (3 models):**
   - `DepartmentDirectory` (`D001`–`D020`, `20` records from `data/department_directory.csv`, flagged `data_origin: "SYNTHETIC_DEMO"`, `is_real_contact: false`)
   - `GrievanceCategoryMaster` (`C001`–`C030`, `30` statutory policy categories from `data/grievance_category_master.csv`)
   - `MockGrievanceHistory` (`GRV-00001`–`GRV-00800`, `800` synthetic historical cases from `data/mock_grievance_history.csv`)
5. **Agentic Execution & Risk Tracking (4 models, added in `prisma/migrations/1_agentic_04_05_06/migration.sql`):**
   - `AgentToolExecutionLog` (unique `idempotency_key`, `is_simulated` flag)
   - `SlaRiskAlert` (unique `alert_key` preventing duplicate escalation alerts)
   - `MonitoringRun` (`SCHEDULED` | `MANUAL` | `POST_REGISTRATION`)
   - `DuplicateCandidateReview` (unique `[source_complaint_id, candidate_complaint_id]`)

### Secondary JSON Store (`data/gov-store.json` via `src/lib/gov-store.ts`)
Stores non-Prisma UI governance data: escalation `tiers`, municipal `holidays` (`pauses_sla`), `ai_settings`, `rag_documents` metadata, sensitive `keywords`, officer `beats`, duty `handovers`, contractor `quotes`, `expenditures`, citizen `feedbacks`, `announcements`, and `upvotes`.

---

## 7. AI Agents, Workflows, Models, and RAG Implementation

### Master Orchestration Flow (`src/lib/services/case-orchestrator.ts`)

```mermaid
sequenceDiagram
    actor Citizen
    participant UI as Chatbot / Intake Form
    participant A1 as Agent 01 Intake (Gemini / Marathi NLU)
    participant A2 as Agent 02 Policy Master Gate
    participant A3 as Agent 03 Vector Hybrid RAG
    participant A4 as Agent 04 Duplicate Detector
    participant DB as SQLite (Prisma)
    participant A6 as Agent 06 Tool Executor
    participant A5 as Agent 05 SLA Monitor

    Citizen->>UI: Voice or Text Grievance (EN / MR / HI)
    UI->>A1: analyzeIntake(text, language, strictLanguage)
    A1-->>A2: Structured Extraction (dept, category, urgency, confidence)
    A2-->>A3: Policy Rules & Category ID (C001..C030)
    par Parallel Pre-Analysis
        A3->>A3: Sparse Vector Cosine + Concept Match (800 History Rows)
        A4->>DB: Active Complaints + Ward/GPS/Concept Similarity
    end
    A3-->>UI: Top 3 Precedents + Synthesized SOP
    A4-->>UI: Duplicate Confidence Band
    Note over Citizen,UI: Citizen Confirmation Gate (No DB write before confirmation)
    Citizen->>UI: Confirm & Register
    UI->>DB: Persist Complaint (REGISTERED or HUMAN_REVIEW_REQUIRED)
    DB->>A4: Link RootIncident / Record DuplicateCandidateReview
    alt Routine Case (Not Human Review)
        DB->>A6: Triaged -> Auto-Assign Officer (Least Loaded)
        par Concurrent Dispatch
            A6->>A6: Simulated/Live Webhook (idempotent)
            A6->>DB: Multichannel Notification Records (simulated WhatsApp/Email)
        end
    else Sensitive / Low Confidence / AI Failed
        DB->>DB: Create HumanReview Task + Block Auto-Close
    end
    DB->>A5: Compare Elapsed vs SLA + 800-Row P75 Benchmark -> Alert if Predicted Breach
```

### Detailed Agent Breakdown

| Agent | File(s) | Model / Algorithm | Latency / Caching Optimizations | Safety Guardrails |
|---|---|---|---|---|
| **01: Intake & NLU** | `ai-intake.ts`, `marathi-nlu.ts` | Live: Google Gemini REST (`GEMINI_MODEL`, default `gemini-3.6-flash`, JSON mode, `temp=0.2`, `8s` timeout). Fallback: Regex + lexicon `MockAiProvider` (`en`, `mr`, Minglish, `hi`) | 30s TTL in-memory cache (`intakeLiveCache`, max 100 entries); strict normalization (`normalizeUrgency`, `normalizeDeptCode`) | Never saves without citizen confirmation; API errors/bad keys/timeouts set `ai_failed=true` -> forces human review |
| **02: Policy & Safety Gate** | `policy-service.ts` | Runtime evaluation against `GrievanceCategoryMaster` (`C001`–`C030`) & `DepartmentZone`; specificity-scored matching after prioritizing sensitive categories | 60s TTL `globalThis` cache for master categories + departments fetched via `Promise.all`; Indic numeral (`०-९`) normalization | Sensitive (`C010`, `C017`, `C018`, `C026`, `C030`), `!auto_resolution_allowed`, `ai_failed`, `<0.75` confidence, safety/legal flags route to `HUMAN_REVIEW_REQUIRED` |
| **03: Vector Case Memory RAG** | `rag-service.ts` | L2-normalized sparse vectors (word tokens + char 3-grams + trilingual civic concepts) cosine similarity + category/locality match against 800 `MockGrievanceHistory` rows (`vector_cosine_pct`); SOP & cost synthesis (`synthesizeFieldSop`) | 5m TTL in-memory pre-indexed archive (`globalForRag`) avoiding per-request 800-row SQLite reads | Explicit non-copy disclaimer; marks `> ₹25,000` repairs (`C003` water pipe break `₹28,500`) as Senior Officer sanction required |
| **04: Duplicate & Root Clustering** | `duplicate-service.ts` | 5-factor scoring (Semantic `0.28`, Haversine/Ward Geo `0.28`, Temporal Window `0.16`, Category `0.18`, Dept Compat `0.10`); optional Gemini `text-embedding-004` (`ENABLE_EMBEDDINGS=true`) | 15m TTL `embeddingCache` (max 300), concurrency-6 batch prefetch (max 24 compatible candidates), parallel DB queries | Ward-only cross-ward guard prevents false merges; preserves **every** citizen complaint token while linking to shared `RootIncident` |
| **05: Predictive SLA Monitor** | `sla-risk-service.ts` | Rule tiers (`LOW <50%`, `MEDIUM 50-74.9%`, `HIGH >=75%`, `BREACHED >100%`) + `PREDICTED_BREACH` before 75% using 800-row P75/avg benchmarks & recurring ward patterns | 5m TTL cache for `buildHistoricalBenchmarkMap()`; batch pre-fetch of `alert_key`s & supervisor pool in `runMonitoringCycle` | Idempotent alerts via unique `alert_key`; missing history handled cleanly without inventing averages |
| **06: Tool Executor** | `agent-tool-executor.ts`, `tool-actions.ts` | Validates state transitions (`state-machine.ts`), picks least-loaded available officer, dispatches webhook + notifications concurrently | Single `user.findMany` fallback lookup; `Promise.all` for independent webhook + notification dispatch | Blocks auto-assignment if `HUMAN_REVIEW_REQUIRED`; never invents missing officers; enforces `idempotency_key` & labels `is_simulated` |

---

## 8. Authentication and Role Management

- **7 Defined Municipal Roles (`src/lib/permissions.ts`, `src/lib/auth.ts`):**
  1. `CITIZEN`
  2. `CFC_CLERK` (Inward Counter)
  3. `GRIEVANCE_DESK_OPERATOR`
  4. `DEPARTMENT_SUPERVISOR`
  5. `FIELD_OFFICER`
  6. `SENIOR_OFFICER` (Addl. Municipal Commissioner — required for `> ₹25,000` sanctions & sensitive closures)
  7. `ADMIN`
- **Role Aliasing (`src/lib/roles.ts`, `src/lib/prisma-mappers.ts`):** Maps new Governance UI designations (`ward_clerk`, `grievance_desk`, `junior_engineer`, `dept_supervisor`, `senior_officer`, `it_admin`, `commissioner` read-only mode) onto the 7 canonical roles.
- **Session Mechanism (`src/lib/server-auth.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/me/route.ts`):**
  - Issues HMAC-SHA256 signed cookie `jansahayak_session` (`HttpOnly: true`, `SameSite: lax`, 7-day expiry) plus UI hydration cookie `jansahayak_user`.
  - Unauthenticated arrivals on `/api/auth/me` automatically receive the seeded `CITIZEN` demo cookie (`citizen@jansahayak.gov.in`).
  - Demo logins accept `demo123`, `demo1234`, `admin123`, or `user.password_hash` plaintext match (`login/route.ts`).
  - `RoleSwitcherBar.tsx` enables 1-click role switching via `/api/auth/login` for demo/evaluation.

---

## 9. API Endpoints and Third-Party Integrations

### Inventory of All 44 API Route Handlers (`src/app/api/**/route.ts`)

| Category | Endpoints | Server Auth (`getAuthenticatedUser`) | Persistence / Behavior |
|---|---|---|---|
| **Auth** | `/api/auth/login`, `/api/auth/me` | `me`: Yes (`CITIZEN` auto-session) | Prisma + HMAC signed cookies |
| **AI & Agents** | `/api/ai/intake`, `/api/ai/chat`, `/api/ai/agent-workbench` | **No** | Calls `CaseOrchestrator` / `AgentToolExecutor` |
| | `/api/agent/tools/execute` | **Yes** (Blocks unauth & `CITIZEN`) | Runs Agent 06 pipeline & logs to `AgentToolExecutionLog` |
| | `/api/agent/tools/logs` | **No** | Reads `AgentToolExecutionLog` + stats |
| **Core Workflow** | `/api/complaints`, `/api/complaints/register-confirmed`, `/api/complaints/[id]`, `approve`, `assign`, `close`, `inspect`, `resolve`, `status` | **Yes** (`SecurityGuard` role + citizen isolation checks) | Prisma transactional workflow + `ControlledToolActions` |
| | `/api/complaints/[id]/trace` | **No** (Defaults `?view=OFFICER` if omitted) | `DecisionTraceService` |
| **Duplicate / SLA / Review** | `/api/duplicates`, `/api/sla-risks` | **Yes** | Agents 04 & 05 (`RootIncident`, `SlaRiskAlert`, `MonitoringRun`) |
| | `/api/human-review/[id]/action` | **Yes** | Desk/Senior review overrides |
| | `/api/human-review`, `/api/root-incidents` | **No** | Read endpoints |
| **Governance Console APIs** | `/api/admin/metrics`, `/api/admin-accounts`, `/api/analytics`, `/api/approvals`, `/api/audit`, `/api/audit-logs`, `/api/categories`, `/api/dataset`, `/api/departments`, `/api/events`, `/api/feedback`, `/api/governance`, `/api/grievances`, `/api/grievances/history`, `/api/inspections`, `/api/ledger`, `/api/meta`, `/api/notifications`, `/api/profiles`, `/api/sla-rules`, `/api/upload`, `/api/workforce` | **No** (Unchecked on server; relies on client UI guards only) | Mix of Prisma queries and `data/gov-store.json` mutations |

### External / Third-Party Integration Status
- **Google Gemini API:** Live HTTP integration implemented (`ai-intake.ts`, `duplicate-service.ts`), activates when `GEMINI_API_KEY` starts with `AIza...`. Disabled (`""`) in `.env.example`.
- **n8n / Slack Webhooks:** Real HMAC-signed `POST` runs only if `N8N_WEBHOOK_URL` / `WEBHOOK_TARGET_URL` env vars exist; otherwise logs deterministic `MOCK_WEBHOOK_DISPATCHED` (`simulated: true`).
- **SMTP / SMS / WhatsApp / Cloud Storage:** **None wired.** No nodemailer, Twilio, Meta WhatsApp Cloud, or S3/GCS SDK in `package.json`.

---

## 10. Email and Notification Systems

- **Primary Notification Service (`src/lib/services/notification-service.ts`):**
  - `NotificationService.sendNotification()` creates persistent `Notification` rows in SQLite (`channel: IN_APP | SMS | EMAIL`, `delivery_status: "DELIVERED"`, bilingual EN/MR text).
  - SMS dispatch is **simulated** via `console.log("[MOCK SMS GATEWAY] ...")`.
  - `triggerMockDepartmentWebhook()` logs synthetic `MOCK-WEBHOOK-DXXX` audit events with `is_operational: false`.
- **Agent 06 Multichannel Dispatcher (`src/lib/services/agent-tool-executor.ts`):**
  - `toolSendMultichannelNotification()` creates `Notification` rows per channel (`WHATSAPP`, `EMAIL`), masks PII (`R**** P****`), deduplicates via `idempotency_key`, and records `deliveryStatus: "SIMULATED_DELIVERED"` / `isSimulated: true`.
- **Notifications API (`src/app/api/notifications/route.ts`):** `GET` fetches notifications (filterable by `?user_id=...`); `PATCH` marks individual or all user notifications read — **currently lacks session auth verification**.

---

## 11. Current UI/UX Implementation

- **Visual Design System (`src/app/globals.css`, `tailwind.config.js`):**
  - Custom Warm Institutional Charter palette: Parchment `#F7F3EA` (`paper`), `#FDFBF6` (`paper-2`), Civic Teal `#0D5C56` (`brand`), Forest Night `#0E2320` (`night`), Saffron Gold `#DF8A1C` (`accent`), Ok Green `#2F7D4F` (`ok`), Danger `#B4321F`.
  - Typography via Google Fonts in `layout.tsx`: `Fraunces` (display), `Mukta` + `Tiro Devanagari Marathi` (sans/Devanagari), `IBM Plex Mono` (tokens/audit).
- **Navigation Shells:**
  - `CitizenShell.tsx`: Sticky header navigation (`Home`, `New Grievance`, `AI Chat`, `My Grievances`, `Track`, `Transparency`, `Notices`) + `LanguageSwitcher`.
  - `AdminShell.tsx`: Dark sidebar (`bg-night`), role badge, `readOnly` commissioner mode indicator, `AccessGate` per module, `LanguageSwitcher`.
- **Unified Language & Chatbot Sync:**
  - Website switcher (`LanguageSwitcher.tsx`) + `useI18n()` (`src/lib/i18n.tsx`) persists `'en' | 'mr' | 'hi'` to `localStorage` (`js_lang`), defaulting to `'en'`.
  - Both `FloatingChatbotWidget.tsx` (mounted globally in `layout.tsx`) and `AiChatbot.tsx` read `useI18n().lang` directly — synced welcome message, quick replies, chips, placeholders, Confirmation Gate cards, errors, and backend `strictLanguage: true` prompts — themed in `bg-night` / `bg-brand` / `bg-paper` / `border-accent`.
- **Dual UI Architecture Note:** Legacy standalone routes (`/agents`, `/staff/agentic-tools`, `/staff/incidents/[id]`, `/trace`) still exist cleanly alongside the newer Governance Console views (`/admin/*`, `/staff/*`, `/new`, `/my`, `/track`), creating slight visual/header differences between `/agents`/`/trace` (which render without `CitizenShell`/`AdminShell`) and `/admin/*` pages.

---

## 12. Completed, Partially Completed, and Pending Features

| Category | Features |
|---|---|
| **Completed** | • 19-state complaint lifecycle & validation (`state-machine.ts`)<br>• 27-table SQLite/Prisma schema + 800-row dataset import + 30 statutory categories (`C001`–`C030`)<br>• Master Marathi/Minglish/Hindi/English offline NLU (`marathi-nlu.ts`) + live Gemini intake adapter<br>• Agents 02, 03 (Hybrid Vector RAG + caching), 04 (clustering), 05 (SLA monitor + idempotent runs), 06 (autonomous backend tools)<br>• Synchronized EN/MR/HI Chatbot UI + Floating Widget + Web Speech voice UI<br>• Governance Console UI routes (`/admin/*`, `/citizen/*`) |
| **Partially Completed** | • **Live AI:** Built (`RealAiProvider`), requires user `GEMINI_API_KEY` (`AIza...`) in `.env`<br>• **Auth & RBAC:** Core `/api/complaints/*` & `/api/agent/tools/execute` check HMAC sessions; `/api/admin-accounts`, `/api/governance`, `/api/grievances`, etc. do not<br>• **Admin AI Governance (`/admin/ai`):** Persists slider & document metadata in `gov-store.json`, but `PolicyService` still reads `process.env.AI_CONFIDENCE_THRESHOLD` (`0.75`) and `STATUTORY_CATEGORY_KEYWORDS` instead of `gov-store.json`<br>• **File Upload (`/api/upload`):** Validates MIME/size, returns base64 data URI instead of persistent disk/object storage<br>• **Webhooks:** Supports real `N8N_WEBHOOK_URL`, defaults to simulated logs |
| **Pending / Missing** | • Real SMTP email, SMS gateway, and WhatsApp Business API adapters<br>• Real PDF parsing/chunking/embedding ingestion for uploaded SOP documents<br>• Production authentication (hashed passwords via bcrypt/argon2, CSRF protection, rate limiting, session revocation)<br>• PostgreSQL migration deployment & automated CI pipeline<br>• Real automated E2E browser tests (Playwright/Cypress) for the merged `CitizenShell` + `AdminShell` UI & language switching |

---

## 13. Existing Bugs, Limitations, and Technical Issues

Observed directly in codebase files:

1. **CRITICAL — Missing Server-Side Auth on Governance & Admin APIs:** Routes added in the Governance Console (`src/app/api/admin-accounts/route.ts`, `/api/governance/route.ts`, `/api/grievances/route.ts`, `/api/approvals/route.ts`, `/api/inspections/route.ts`, `/api/sla-rules/route.ts`, `/api/workforce/route.ts`, `/api/notifications/route.ts`) do **not** call `getAuthenticatedUser(req)`. Any unauthenticated caller can `POST /api/admin-accounts` to create `ADMIN`/`SENIOR_OFFICER` accounts or mutate SLA rules via API calls.
2. **HIGH — Unprotected Officer Trace View (`src/app/api/complaints/[id]/trace/route.ts:14`):** Defaults `?view=` to `'OFFICER'` without checking `getAuthenticatedUser(req)`, exposing unmasked PII/internal notes if `?view=PUBLIC_MASKED` is omitted.
3. **HIGH — Disconnected AI Governance Controls (`gov-store.json` vs `PolicyService`):** Updating confidence thresholds, sensitive keywords, or RAG document lists on `/admin/ai` writes to `data/gov-store.json`, whereas `PolicyService.evaluatePolicy()` reads `process.env.AI_CONFIDENCE_THRESHOLD` (`0.75`) and hardcoded `STATUTORY_CATEGORY_KEYWORDS`.
4. **MEDIUM — Plaintext Demo Passwords & Hardcoded Secrets:** `src/app/api/auth/login/route.ts` accepts `demo123`/`demo1234`/`admin123` and compares `user.password_hash !== password.trim()` directly without hashing; `src/lib/server-auth.ts` falls back to a static dev signing secret if `SESSION_SECRET` is unset.
5. **MEDIUM — Dual Storage & Ephemeral Filesystem Risk:** `src/lib/gov-store.ts` performs synchronous `fs.readFileSync`/`writeFileSync` against `data/gov-store.json` (risk of race conditions and data loss on serverless/multi-instance hosts). `src/app/api/upload/route.ts` embeds raw `data:image/...;base64` strings directly into SQLite `ComplaintEvidence` rows, inflating database size.
6. **MEDIUM — Dead Duplicate Language Context:** `src/context/LanguageContext.tsx` (`jansahayak_lang`) still wraps `src/app/layout.tsx` even though the entire UI and chatbot use `@/lib/i18n` (`js_lang`).
7. **LOW — External Font Download Warning in Offline/Restricted Builds:** `next build` logs a warning trying to fetch Google Fonts CSS (`Fraunces`, `Mukta`, `IBM Plex Mono`, `Tiro Devanagari Marathi`) in `src/app/layout.tsx` when offline.
8. **LOW — Dev Server vs Production `.next` Collision:** Running scripts like `test-task1-real-ai.js` or `test-agentic-04-05-06.js` spawns `next dev`, which overwrites `.next/` build artifacts used by any concurrently running `next start -p 3000` server.

---

## 14. Security and Performance Status

### Security Controls Present
- **HMAC-SHA256 Signed `HttpOnly` Cookies (`src/lib/server-auth.ts`):** Uses `crypto.timingSafeEqual` and token expiration (`7d`) on guarded routes.
- **Role & Isolation Guard (`src/lib/security.ts`):** `SecurityGuard` enforces citizen ownership, sensitive case visibility restrictions, `> ₹25,000` Senior Officer financial sanction lock, PII masking (`R**** P****`), image MIME/5MB validation (`validatePhotoUpload`), and basic regex prompt-injection sanitization (`sanitizePromptInput`).
- **Database Integrity:** Prisma parameterized queries throughout (zero raw SQL generation by AI); strict 19-state transition map prevents `TRIAGED -> CLOSED` shortcuts.
- **Open Security Exposure:** Unprotected Governance/Trace endpoints listed in Section 13 must be secured before any internet-facing deployment.

### Performance Status
- **Implemented Optimizations:**
  - Agent 01: 30s bounded cache (`intakeLiveCache`) avoids duplicate Gemini API calls.
  - Agent 02: 60s `globalThis` cache + `Promise.all` for category master & departments.
  - Agent 03: 5m TTL pre-indexed 800-row archive (`tokenSet` + `conceptTags` + normalized `sparseVec`) reduced `/api/ai/agent-workbench` execution to single-digit/low-double-digit milliseconds locally (`8ms–11ms` warm).
  - Agent 04: 15m `embeddingCache`, parallel candidate/dept/history queries, concurrency-6 embedding batch prefetch.
  - Agent 05: 5m `buildHistoricalBenchmarkMap()` cache + bulk pre-fetch of `alert_key`s and supervisors in `runMonitoringCycle()`.
  - Agent 06: Concurrent webhook + notification dispatch (`Promise.all`).
- **Remaining Bottlenecks:** SQLite single-writer locking under high concurrency; full-table JS scanning on `mock_grievance_history` if dataset scales beyond 800 rows; base64 photo payloads inside DB queries.

---

## 15. Current Testing Status

| Test Script | Scope | Latest Observed Status |
|---|---|---|
| `node .\node_modules\typescript\bin\tsc --noEmit` | Full TypeScript type check | **Passed (exit `0`)** after all edits |
| `node .\node_modules\next\dist\bin\next build` | Production compilation & 71-route check | **Passed (exit `0`)** after all edits |
| `node test-marathi-chat.js` | Master Marathi NLU + chatbot `/api/ai/chat` | **12 Passed, 0 Failed** (run after final chatbot edits) |
| `node test-task1-real-ai.js` | Live/Mock Gemini fallback, `<0.75` gate, `/api/ai/*`, RBAC `401/403` | **26 Passed, 0 Failed** (run after final chatbot edits) |
| Live SSR + Strict EN/MR/HI Probe (`localhost:3000`) | Pages (`/`, `/new`, `/track`, `/transparency`, `/citizen/chat`, `/admin`), SLA/tracking/errors in EN/MR/HI, context retention | **Passed (all `200`, strict language verified)** |
| `node test-agentic-04-05-06.js` | Agents 04/05/06 + workflow integration | **48 Passed, 0 Failed** *(ran prior to final `AiChatbot`/`route.ts` edits)* |
| `node test-ai-workflow.js` | Canonical demo scenarios, SLA 75% rule, RAG, audit logs | **28 Passed, 0 Failed** *(ran prior to final `AiChatbot`/`route.ts` edits)* |
| `node test-production-mvp.js` | 75 safety, approval gates, PII, and dataset checks | **75 Passed, 0 Failed** *(ran prior to final `AiChatbot`/`route.ts` edits)* |
| `node test-e2e.js` | DB seed integrity, 7 roles, state machine walkthrough | **25 Passed, 0 Failed** *(ran prior to final `AiChatbot`/`route.ts` edits)* |
| Automated Browser E2E (`browser` subagent) | Chrome click-through of language switch + reload persistence | **Blocked / Not Run** (Chrome remote debugging unavailable: `DevToolsActivePort` `ENOENT`) |

---

## 16. Deployment Readiness

**Verdict: Not Production-Ready Yet — Local Demo & Jury Showcase Ready.**

| Requirement | Current State | Blocking? |
|---|---|---|
| Database Engine | Local SQLite (`prisma/dev.db`); `prisma/schema.postgresql.prisma` present but separate | **Yes** for serverless/multi-instance cloud deploy |
| File/State Storage | `data/gov-store.json` + base64 image URLs in DB | **Yes** (ephemeral FS loses `gov-store.json`; large base64 bloats DB) |
| Authentication & API Guards | Hardcoded demo credentials + unguarded Governance API routes | **Yes** |
| Real AI Provider | Works cleanly if `GEMINI_API_KEY` (`AIza...`) & `SESSION_SECRET` are set in hosting env | Conditional |
| Notifications & Webhooks | Simulated SMS/WhatsApp/Email; webhooks live only if `N8N_WEBHOOK_URL` set | Partial |
| Production Build (`next build`) | Clean (`71/71` routes build with `0` TypeScript errors) | Ready |

---

## 17. Recommended Next Development Steps

Prioritized handoff checklist (recommended for next implementation sprint / Claude AI):

1. **Lock Down Unprotected API Routes (`P0 — Security`):**
   - Add `getAuthenticatedUser(req)` + role permission checks (`ADMIN`, `SENIOR_OFFICER`, etc.) to `src/app/api/admin-accounts/route.ts`, `/api/governance/route.ts`, `/api/grievances/route.ts` (`POST`/`PATCH`), `/api/approvals/route.ts`, `/api/inspections/route.ts`, `/api/sla-rules/route.ts`, `/api/workforce/route.ts`, `/api/notifications/route.ts`, and force `PUBLIC_MASKED` for non-staff callers in `src/app/api/complaints/[id]/trace/route.ts`.
2. **Harden Authentication (`P0 — Security`):**
   - Replace plaintext password checks (`demo123`/`admin123`) with hashed passwords (`bcrypt`/`scrypt`), require `SESSION_SECRET` in production without static fallback, and disable auto-citizen login outside explicit `DEMO_MODE=true`.
3. **Unify `gov-store.json` into Prisma + Wire `/admin/ai` to Runtime (`P1 — Architecture`):**
   - Migrate `data/gov-store.json` tables (`ai_settings`, `holidays`, `tiers`, `keywords`, `feedbacks`, `announcements`, `quotes`, `expenditures`) into Prisma models (retiring `fs` writes).
   - Connect `PolicyService` (`src/lib/services/policy-service.ts`) to read the persisted confidence threshold and custom keywords instead of only `process.env.AI_CONFIDENCE_THRESHOLD`.
4. **Upgrade Storage & Messaging Adapters (`P1 — Integrations`):**
   - Replace base64 Data URLs in `src/app/api/upload/route.ts` with S3/Cloudinary/GCS signed uploads.
   - Add optional real SMTP (`nodemailer`) / Twilio / WhatsApp Cloud adapters in `NotificationService` & `AgentToolExecutor` controlled cleanly via env credentials.
5. **Cleanup & Browser E2E Verification (`P2 — Polish & QA`):**
   - Remove unused `src/context/LanguageContext.tsx` from `src/app/layout.tsx` so `src/lib/i18n.tsx` is unambiguously the sole language module.
   - Align `/agents`, `/staff/agentic-tools`, and `/trace` wrappers (`CitizenShell`/`AdminShell`) for uniform navigation, and add Playwright E2E tests verifying the EN/MR/HI toggle + floating chatbot + page reload persistence in a real headless browser.
