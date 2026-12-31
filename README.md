# JanSahayak AI (जनसहाय्यक AI)

**HackFusion 4.0 — Multilingual Agentic Municipal Grievance Redressal & Governance Platform**

> *"AI recommends, coordinates, and records; authorised municipal personnel inspect, approve, perform, verify, and close."*

- **Live Web App:** https://jansahayak-ai-six.vercel.app
- **GitHub Repository:** https://github.com/hackwithshubham95/jansahayak-ai
- **Languages:** English (`en`) · Marathi (`mr` / मराठी) · Hindi (`hi` / हिंदी)
- **Submission Package:** [`JanSahayak_AI/`](./JanSahayak_AI/)

---

## 1. Project Overview

**JanSahayak AI** is a full-stack municipal grievance redressal platform built for **Maharashtra Nagarpalika Citizen Charters (*नागरी सनद*)**. It connects citizens, field officers, supervisors, senior officers, and administrators on a single transparent platform powered by a 6-agent AI orchestration pipeline, multimodal Gemini AI (voice transcription + before/after photo verification), strict RBAC with 2-step email OTP login, OpenTelemetry observability in Cloud Langfuse, and real-time citizen updates.

Every grievance keeps a unique token (`MH-MC-YYYY-NNNNN`), an immutable audit trail, and mandatory human oversight for sensitive or high-cost work.

---

## 2. Key Features

### Citizen Portal (`/`)
- **Trilingual Experience:** Full UI and intake support in English, Marathi, and Hindi.
- **Movable & Resizable AI Chatbot + Voice Mic:** Powered by Google Gemini (`gemini-3.5-flash-lite` → `3.1-flash-lite`) with client RMS + server PCM silence gates to prevent silent hallucinations and preserve typed text.
- **`Scheme updation` Box on Home (`/`):** Displays official municipal scheme circulars alongside live **Complaint Work Update Reports** strictly scoped to the signed-in citizen's own complaints (Complaint ID, preserved original submission date, `Old → New` target date, `Old → New` department change, clearance status badge, officer review report, and direct complaint link).
- **Citizen Confirmation & Feedback:** Explicit confirmation gate before registration; 1–5 star rating or dispute reopen (reopens under the same ID).

### Officer Portal (`/staff/field-officer`, `/staff/grid`)
- **Department-Scoped Queues:** Strictly isolates queues per department (`SWM`, `SAN`, `WTR`, `PWD`, `ELE`) with a clear department scope banner, while still allowing officers to see complaints they personally filed on their own `/`.
- **Green `Update Work` Button (Extension 01):** Opens the Extension 01 box on `/staff/field-officer`, `/admin/grid`, and `/admin/case/[id]` to update target SLA date, reassign department, choose clearance status (`Under Review` / `Cleared` / `More Info Needed`), and submit an **Officer Review Report for Clearance** — preserving the original Complaint ID and submission date.
- **Automatic Dual Report Emails:** Every `Update Work` save sends **1 email report to the citizen (user)** and **1 copy to Administration** (logged in `EmailNotificationLog` / `/admin/emails`).
- **Adaptive Work Progress Engine:** `LOW`/`MEDIUM` priority skips Stage 3 (*Site Inspection* → 7 stages); `HIGH`/`CRITICAL` (or `EMERGENCY`) restores Stage 3 (8 stages). Stage 2 auto-assigns the least-loaded active department officer. Final stage sends a trilingual feedback request email.

### Admin & Governance Console (`/admin/*`)
- **Executive Command Center & Master Grid:** Citywide KPIs, SLA countdowns, department load, bulk actions, and Excel template import/export (`exceljs-hardened`).
- **AI Photo & EXIF Metadata Verification (Ext 04):** Compares citizen `BEFORE` and officer `AFTER` photos using SHA-256 exact hash, perceptual hash copy detection, EXIF GPS/timestamp distance, and live Gemini Vision analysis (normalized `0–100%`). Missing metadata requests clearer proof rather than accusing officers automatically.
- **Dedicated Admin Operations Copilot:** Floating dark-themed assistant on `/admin/*` grounded in live DB KPIs, overdue SLA cases, unassigned counts, human reviews, photo flags, and RBAC-checked actions (`ESCALATE_CASE`, `SET_PRIORITY`).
- **Audit, Trace & RTI Ledger:** Hash-chained audit log, explainability views, email delivery logs (`/admin/emails`), and sensitive-case PII masking.

### Authentication & Security
- **2-Step Email OTP + Salted `scrypt` Passwords:** Password verified first, then 6-digit single-use OTP (10-min TTL, 60s resend cooldown, max 5 attempts) backed by Neon PostgreSQL (`login_otp_challenges`).
- **Simplified Portal Login & Strict Isolation:** `Administration Portal` offers **`Administration Login`** (`ADMIN` only) vs **`Officer Login`** (any official role) and blocks `CITIZEN` accounts (`403`). `Citizen Portal` strictly downgrades any official account session to `CITIZEN` (`department_id: null`, `officer_id: null`) and redirects to `/`.
- **Core Safety Invariants:**
  1. AI never submits a complaint without explicit citizen confirmation.
  2. Sensitive, identity-hiding, safety/legal, or `> ₹25,000` cases never auto-close without human review.
  3. AI outputs are labeled `"AI-generated, not verified"`.
  4. Prompt-injection defense (Ext 02) and strict server-side `requireAuth` / `requireMutableStaff` guards protect every API route.

---

## 3. Technologies Used

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js `14.2.18` (App Router), React `18.3.1`, TypeScript `5.6.3`, Tailwind CSS `3.4.15`, `lucide-react` `0.460.0` |
| **Backend & APIs** | Next.js Route Handlers (REST APIs), HMAC-SHA256 HttpOnly signed sessions, `scrypt` password hashing, RBAC middleware |
| **Database & ORM** | Neon Serverless PostgreSQL + Prisma ORM `5.22.0` (SQLite schema variant also included in `prisma/`) |
| **AI & Multimodal** | Google Gemini API (`gemini-3.5-flash-lite` / `3.1-flash-lite`) for Marathi/Hindi/EN voice transcription, before/after Vision verification & Admin Copilot; deterministic fallback when offline |
| **Observability** | Langfuse v6 (`@langfuse/otel` `6.2.0`, `@langfuse/tracing` `6.2.0`) + OpenTelemetry OTLP exporter (`flushAgentTraces()` in serverless background tasks) |
| **Email & Documents** | Nodemailer `11.1.0` (SMTP real/simulated toggle with rate caps & idempotency), `exceljs-hardened` `5.2.0` |
| **Hosting & CI** | Vercel Serverless (auto-deploy from GitHub `main`) |

---

## 4. System Architecture

![JanSahayak AI Architecture Diagram](./JanSahayak_AI/02_Documentation/Architecture_Diagram.png)

```mermaid
flowchart TB
    subgraph UI["Layer 1: Client Portals (Next.js 14 + Tailwind CSS)"]
        Citizen["Citizen Portal (/, /new, /my, /track, /g/[id])"]
        Officer["Officer Portal (/staff/field-officer, /staff/grid)"]
        Admin["Admin Console (/admin/*, Master Grid, Admin Copilot)"]
        AuthUI["2-Step OTP Login (Citizen vs Admin/Officer)"]
    end

    subgraph API["Layer 2: Security, APIs & 6-Agent AI Orchestrator"]
        Routes["Next.js App Router APIs (/api/complaints/*, /api/auth/*, /api/ai/*)"]
        Guard["RBAC, Dept Scoping, PII Masking & Prompt Guard"]
        Agents["6-Agent Orchestrator (Intake, Routing, Priority, Duplicates, Assignment, SLA)"]
        Multimodal["Gemini Voice (MR/HI/EN) & Vision Before/After Check"]
    end

    subgraph Services["Layer 3: Workflow Extensions 01-07 & Observability"]
        Ext01["Ext 01: Update Work & Live Policy Engine"]
        Progress["Adaptive Work Progress (7 vs 8 Stages)"]
        Ext04["Ext 04-07: Photo Anti-Spoof, Offline Sync, Hotspots, Escalation"]
        Trace["Langfuse Cloud (OpenTelemetry Spans)"]
    end

    subgraph Data["Layer 4: Persistence & External Services"]
        DB["Neon PostgreSQL + Prisma ORM"]
        SMTP["Nodemailer SMTP (OTP, Feedback, User + Admin Reports)"]
        Cloud["Vercel Serverless + Gemini API"]
    end

    UI --> API --> Services --> Data
```

### Key API Endpoints
- **Auth & OTP:** `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, `/api/auth/otp/send`, `/api/auth/otp/verify`
- **Complaints & Updates:** `/api/complaints`, `/api/complaints/[id]`, `/api/complaints/[id]/work-update`, `/api/complaints/my-updates`, `/api/complaints/[id]/work-progress`, `/api/complaints/[id]/verify-evidence`, `/api/complaints/[id]/status`, `/api/complaints/[id]/resolve`, `/api/complaints/[id]/trace`
- **AI Services:** `/api/ai/intake`, `/api/ai/chat`, `/api/ai/admin-chat`, `/api/ai/transcribe`, `/api/ai/agent-workbench`
- **Governance & Extensions:** `/api/grievances`, `/api/notifications`, `/api/admin/emails`, `/api/admin/excel/*`, `/api/admin/extensions/*`

---

## 5. Setup Instructions

### Prerequisites
- **Node.js** `18.18+` (recommended `20 LTS` or `22+`)
- **npm** `9+`
- **PostgreSQL** (Neon Serverless recommended)
- **Git**

### Local Installation
1. **Clone the repository**
   ```bash
   git clone https://github.com/hackwithshubham95/jansahayak-ai.git
   cd jansahayak-ai
   ```
2. **Install dependencies** (`postinstall` runs `prisma generate`)
   ```bash
   npm install
   ```
3. **Configure environment variables**
   Copy the **sanitized** template into `.env` at the repository root and fill in your credentials locally (never commit real secrets):
   ```bash
   cp JanSahayak_AI/01_Source_Code/Other_Files/.env.example .env
   ```
   Key variables:
   - `DATABASE_URL` & `DIRECT_URL` (PostgreSQL connection strings)
   - `SESSION_SECRET` (random secret, min 16 chars)
   - `APP_BASE_URL` & `NEXT_PUBLIC_APP_URL` (`http://localhost:3000` locally)
   - `EMAIL_MODE` (`"simulated"` default or `"real"` with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `ADMIN_NOTIFICATION_EMAIL`)
   - `GEMINI_API_KEY` (optional; deterministic fallback used if empty)
   - `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` (optional tracing)
   - `DEMO_MODE` (`"false"` by default)

   See [`Environment_Configuration.md`](./JanSahayak_AI/06_Setup_Instructions/Environment_Configuration.md) for the full variable reference.

4. **Push Prisma schema & seed data**
   ```bash
   npx prisma generate
   npx prisma db push
   npm run prisma:seed
   node prisma/seed-demo-complaints.js
   ```
5. **Run development server**
   ```bash
   npm run dev
   ```
   Open **http://localhost:3000**.

6. **Type-check & production build**
   ```bash
   npx tsc --noEmit
   npm run build
   npm start
   ```

### Deployment (Vercel)
Push to `origin/main` → import the repo in Vercel (Root Directory: `.`) → add all environment variables in **Vercel → Settings → Environment Variables**. Vercel runs `prisma generate && next build` automatically.

---

## 6. Repository & Submission Structure

The runnable Next.js app stays at the repo root (`src/`, `prisma/`, `package.json`) so local dev and Vercel auto-deploy work cleanly. The structured submission package is organized under `JanSahayak_AI/`:

```text
.
├── src/                               # Runnable Next.js App Router source (app, components, context, lib)
├── prisma/                            # Prisma schemas, migrations, and seed scripts
├── data/                              # Civic CSV datasets & Extension 01 policy packs
├── tests/                             # Automated test suites (RBAC, AI, Email, Ext 01–07)
├── package.json                       # Project dependencies & npm scripts
└── JanSahayak_AI/                     # Organized HackFusion 4.0 Submission Package
    ├── 01_Source_Code/
    │   ├── Frontend/                  # UI pages, components, contexts & public assets
    │   ├── Backend/                   # API routes, lib services, middleware & instrumentation
    │   ├── Database/                  # Prisma schemas, migrations & seed scripts
    │   └── Other_Files/               # Configs, scripts & sanitized .env.example
    ├── 02_Documentation/
    │   ├── README.md
    │   ├── Project_Overview.pdf
    │   └── Architecture_Diagram.png
    ├── 03_Demo/
    │   └── Screenshots/               # Before/after civic demo images & walkthrough guide
    ├── 04_Test_Cases/
    │   ├── Test_Cases.pdf
    │   └── Sample_Test_Data/          # CSV, XLSX, JSON & policy_updates test fixtures
    ├── 05_Presentation/
    │   └── Project_Presentation.pptx  # 10-slide editable presentation deck
    └── 06_Setup_Instructions/
        ├── Installation_Guide.md
        ├── Requirements.txt
        └── Environment_Configuration.md
```

---

## 7. Testing & Verification

- **TypeScript check:** `npx tsc --noEmit` (passes with exit code `0`).
- **Test matrix:** See [`Test_Cases.pdf`](./JanSahayak_AI/04_Test_Cases/Test_Cases.pdf) for `TC-01`–`TC-12` covering OTP, portal isolation, Extension 01 `Update Work` & dual emails, AI photo verification, voice transcription, dynamic stages, and Langfuse flushing.
- **Automated scripts:** Run `npm run test:all` (note: production uses PostgreSQL; some legacy standalone scripts in `tests/` expect a SQLite `DATABASE_URL` unless configured against PostgreSQL).
