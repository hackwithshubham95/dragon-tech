# JanSahayak AI — Submission Documentation

**HackFusion 4.0 Submission**  
AI-Powered Multilingual Municipal Grievance Redressal & Governance Platform for Maharashtra Nagarpalika.

- **Live Deployment:** https://jansahayak-ai-six.vercel.app
- **GitHub Repository:** https://github.com/hackwithshubham95/jansahayak-ai
- **Languages Supported:** English, Marathi (मराठी), Hindi (हिंदी)

---

## Folder Structure (`JanSahayak_AI/`)

| Folder | Contents |
|---|---|
| `01_Source_Code/Frontend/` | Next.js 14 UI pages (`app/`), React components (`components/`), Auth/Meta/Gov contexts (`context/`), static assets (`public/`). |
| `01_Source_Code/Backend/` | REST API Route Handlers (`api/`), AI/security/email/workflow services (`lib/`), `middleware.ts`, `instrumentation.ts`. |
| `01_Source_Code/Database/` | Prisma schemas (`schema.prisma`, PostgreSQL & SQLite variants), migration directories, and seed scripts. |
| `01_Source_Code/Other_Files/` | Project configs (`package.json`, `tsconfig.json`, `next.config.js`, `tailwind.config.js`, sanitized `.env.example`), utility scripts. |
| `02_Documentation/` | `README.md`, `Project_Overview.pdf`, `Architecture_Diagram.png`. |
| `03_Demo/Screenshots/` | Before/after municipal grievance demo evidence images & demo guide. |
| `04_Test_Cases/` | `Test_Cases.pdf` and `Sample_Test_Data/` CSV/XLSX/JSON test fixtures. |
| `05_Presentation/` | `Project_Presentation.pptx` (10-slide project deck). |
| `06_Setup_Instructions/` | `Installation_Guide.md`, `Requirements.txt`, `Environment_Configuration.md`. |

> **Note:** The runnable Next.js app remains at the repository root (`src/`, `prisma/`, `package.json`) so local development (`npm run dev`) and live Vercel auto-deployment continue working seamlessly. `JanSahayak_AI/` is the clean organized submission mirror with **zero real secrets or `.env` files**.

---

## Key Capabilities

1. **Multilingual Citizen Portal (`/`)**: File and track grievances in English, Marathi, or Hindi with AI voice transcription (`gemini-3.5-flash-lite` + PCM/RMS silence gates) and a movable, resizable Civic AI Chatbot.
2. **2-Step Email OTP & Strict Portal Isolation**: Password check + 6-digit single-use email OTP. `Administration Portal` offers `Administration Login` vs `Officer Login` and blocks `CITIZEN` accounts (`403`). `Citizen Portal` strictly downgrades any official account session to `CITIZEN` (`/`).
3. **6-Agent AI Orchestrator & Langfuse Observability**: Automated intake extraction, department routing (`SWM`, `SAN`, `WTR`, `PWD`, `ELE`), priority scoring, duplicate clustering, SLA risk monitoring, sensitive-case Human Review gating, and OpenTelemetry trace flushing to Cloud Langfuse.
4. **AI Photo & EXIF Metadata Verification (Ext 04)**: Compares citizen `BEFORE` and officer `AFTER` photos via SHA-256, perceptual hash copy check, EXIF GPS/timestamp distance, and live Gemini Vision analysis.
5. **Priority-Based Work Progress & Auto-Assignment**: Stage 2 automatically assigns the least-loaded active department officer. `LOW`/`MEDIUM` skips Stage 3 (`Site Inspection` → 7 stages); `HIGH`/`CRITICAL` restores Stage 3 (8 stages). Stage 8 triggers a citizen feedback email.
6. **Extension 01 `Update Work` & `Scheme updation`**: Green **`Update Work`** button on Field Officer Dashboard (`/staff/field-officer`), Master Grid (`/admin/grid`), and Case File (`/admin/case/<id>`) updates target SLA date, department, and officer clearance report while preserving the original Complaint ID and submission date. Updates appear immediately inside the **`Scheme updation`** box on the owner citizen's Home Page (`/`) and trigger **1 email report to the user + 1 email report to Administration**.
7. **Dedicated Admin Operations Copilot**: Floating assistant on `/admin/*` grounded in live DB KPIs, SLA alerts, unassigned counts, and RBAC-checked actions.
