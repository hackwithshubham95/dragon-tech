# JanSahayak AI (जनसहाय्यक AI)

**HackFusion 4.0 — Multilingual Agentic Municipal Grievance Redressal & Governance Platform**

> *"AI recommends, coordinates, and records; authorised municipal personnel inspect, approve, perform, verify, and close."*

- **Live Web App:** https://jansahayak-ai-six.vercel.app
- **GitHub Repository:** https://github.com/hackwithshubham95/jansahayak-ai
- **Languages:** English (`en`) · Marathi (`mr` / मराठी) · Hindi (`hi` / हिंदी)

---

## 1. Project Overview

**JanSahayak AI** is a full-stack municipal grievance redressal platform built for **Maharashtra Nagarpalika Citizen Charters (*नागरी सनद*)**. It connects citizens, field officers, supervisors, senior officers, and administrators on a single transparent platform powered by a 6-agent AI orchestration pipeline, multimodal Gemini AI (voice transcription + before/after photo verification), strict RBAC with 2-step email OTP login, OpenTelemetry observability in Cloud Langfuse, and real-time citizen updates.

---

## 2. Key Features

- **Citizen Portal (`/`):** Trilingual UI (EN/MR/HI), movable & resizable AI chatbot with voice mic (`gemini-3.5-flash-lite` + PCM/RMS silence gates), **`Scheme updation`** box showing live complaint work updates strictly for the signed-in owner, and 1–5 star feedback / dispute reopen.
- **Officer Portal (`/staff/field-officer`, `/staff/grid`):** Department-scoped queues (`SWM`, `SAN`, `WTR`, `PWD`, `ELE`), green **`Update Work`** button (Extension 01 modal for target date, department change, and officer clearance report), and automatic dual report emails (**1 to User + 1 to Administration**).
- **Adaptive Work Progress & Auto-Assignment:** Stage 2 auto-assigns the least-loaded active department officer. `LOW`/`MEDIUM` skips Stage 3 (*Site Inspection* → 7 stages); `HIGH`/`CRITICAL` keeps Stage 3 (8 stages). Stage 8 triggers a feedback request email.
- **Admin Governance Console (`/admin/*`):** Executive Command Center, Master Grid, Excel bulk import/export, **AI Photo & EXIF Metadata Verification** (SHA-256, perceptual hash, GPS/timestamp, Gemini Vision), dedicated **Admin Operations Copilot**, email logs, and RTI audit ledger.
- **2-Step Email OTP & Portal Isolation:** Password + 6-digit single-use email OTP (`login_otp_challenges`). `Administration Portal` blocks `CITIZEN` accounts (`403`); `Citizen Portal` strictly downgrades official accounts to `CITIZEN` (`/`).
- **Langfuse OTEL Observability:** OpenTelemetry trace flushing inside serverless background tasks.

---

## 3. Technologies Used

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js `14.2.18` (App Router), React `18.3.1`, TypeScript `5.6.3`, Tailwind CSS `3.4.15`, `lucide-react` |
| **Backend** | Next.js Route Handlers (REST APIs), HMAC-SHA256 HttpOnly cookies, `scrypt` hashing, RBAC middleware |
| **Database** | Neon Serverless PostgreSQL + Prisma ORM `5.22.0` (SQLite schema variant included) |
| **AI & Voice/Vision** | Google Gemini API (`gemini-3.5-flash-lite` / `3.1-flash-lite`) with deterministic offline fallback |
| **Observability** | Langfuse v6 (`@langfuse/otel`, `@langfuse/tracing`) + OpenTelemetry OTLP exporter |
| **Email & Hosting** | Nodemailer `11.1.0` (SMTP real/simulated modes), `exceljs-hardened` `5.2.0`, Vercel Serverless |

---

## 4. Architecture

![Architecture Diagram](./Architecture_Diagram.png)

- **Layer 1 (Client):** Citizen Portal (`/`), Officer Portal (`/staff/field-officer`), Admin Console (`/admin/*`), 2-Step Auth UI.
- **Layer 2 (Security & AI):** Next.js API routes, RBAC/department scoping, PII masking, 6-Agent AI Orchestrator, Gemini Voice & Vision.
- **Layer 3 (Domain Extensions):** Ext 01 `Update Work` & live policy packs, adaptive 7/8-stage engine, Ext 04–07 anti-spoof/offline/hotspots/escalation, Langfuse OTEL tracer.
- **Layer 4 (Persistence & External):** Neon PostgreSQL + Prisma, Nodemailer SMTP, Vercel Serverless & Gemini API.

---

## 5. Setup Instructions

Run commands from the **repository root** (`package.json`, `src/`, `prisma/`):

```bash
git clone https://github.com/hackwithshubham95/jansahayak-ai.git
cd jansahayak-ai
npm install
cp JanSahayak_AI/01_Source_Code/Other_Files/.env.example .env
# Fill in your real credentials in .env (never commit real secrets)
npx prisma generate
npx prisma db push
npm run prisma:seed
node prisma/seed-demo-complaints.js
npm run dev
```

For detailed variable documentation, see [`../06_Setup_Instructions/Environment_Configuration.md`](../06_Setup_Instructions/Environment_Configuration.md) and [`../06_Setup_Instructions/Installation_Guide.md`](../06_Setup_Instructions/Installation_Guide.md).

---

## 6. Submission Package Index (`JanSahayak_AI/`)

- `01_Source_Code/` — `Frontend/`, `Backend/`, `Database/`, `Other_Files/` (includes sanitized `.env.example`)
- `02_Documentation/` — `README.md`, `Project_Overview.pdf`, `Architecture_Diagram.png`
- `03_Demo/Screenshots/` — Before/after civic evidence pairs & walkthrough guide
- `04_Test_Cases/` — `Test_Cases.pdf` & `Sample_Test_Data/` (CSV, XLSX, JSON, `policy_updates/`)
- `05_Presentation/` — `Project_Presentation.pptx` (10-slide editable deck)
- `06_Setup_Instructions/` — `Installation_Guide.md`, `Requirements.txt`, `Environment_Configuration.md`
