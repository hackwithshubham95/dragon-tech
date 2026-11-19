# JanSahayak AI (जनसहाय्यक)
### Multilingual Municipal Grievance Redressal System — Production-Quality MVP
**Simulated Maharashtra Nagarpalika (Urban Local Body) Redressal Platform**

[![Next.js](https://img.shields.io/badge/Next.js-14.2-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue?logo=typescript)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-5.22-green?logo=prisma)](https://www.prisma.io/)
[![Tailwind CSS](https://img.shields.io/badge/TailwindCSS-3.4-38bdf8?logo=tailwind-css)](https://tailwindcss.com/)
[![Tests](https://img.shields.io/badge/Automated%20Tests-99%2F99%20Passing-brightgreen)](#-automated-verification--testing)

---

## 🏛️ Executive Summary & Core Principle

**JanSahayak AI** is a production-quality municipal grievance-redressal application tailored to the statutory workflow and citizen charter (*नागरी सनद*) of a simulated Maharashtra Nagarpalika (e.g., Chhatrapati Sambhajinagar / Pune Division).

### The Core Principle
> **“AI recommends, coordinates, and records; authorised municipal personnel inspect, approve, perform, verify, and close.”**
>
> *The AI must never replace government officers, autonomously impose statutory penalties, or approve financial expenditures.*

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    subgraph CitizenLayer ["1. Citizen & Intake Layer"]
        C[Citizen / CFC Counter] -->|Text / Voice / Photo| Intake[AI Intake Agent]
        Intake -->|Extract Category, Location, Urgency| Conf[Citizen Confirmation UI]
        Conf -->|Confirm / Edit / Add Info| Reg[Case Orchestrator]
    end

    subgraph OrchestratorLayer ["2. Orchestration & Policy Layer"]
        Reg --> Policy[Policy & Safety Agent]
        Policy --> RAG[RAG Memory Service]
        Policy --> Dup[Duplicate Detection]
        Policy --> SLA[SLA Risk Engine]
        Policy --> HRQueue[Human Review Queue]
    end

    subgraph MunicipalFieldLayer ["3. Authorized Field Workflow"]
        Reg --> Assign[Supervisor Allocation]
        Assign --> Inspect[Field Inspection Checklist]
        Inspect --> Gate{Approval Gate Required?}
        Gate -->|Yes: Cost >25k, Road, Bridge, Contractor| Sanction[Senior Officer Sanction]
        Sanction -->|Approved| WorkOrder[Work Order Issued]
        Sanction -->|Returned| Inspect
        Sanction -->|Rejected| ActionPlanned[Action Plan Revised]
        Gate -->|No| WorkOrder
        WorkOrder --> Action[Field Crew / Contractor Action]
        Action --> Proof[Completion Photo & Proof]
        Proof --> Verify[Site Verification Checklist]
    end

    subgraph ObservabilityLayer ["4. Observability, Audit & Notification"]
        Verify --> Notify[Citizen Notification]
        Notify --> CloseGate{Sensitive Case?}
        CloseGate -->|Yes| SeniorClose[Senior Officer Closure Sign-off]
        CloseGate -->|No| Close[Department Closure]
        Close --> Audit[Linear Decision Trace & Audit Log]
    end
```

---

## 🔄 19 Redressal States & Lifecycle State Machine

JanSahayak AI implements a strict 19-state transition state machine preventing illegal lifecycle skips (e.g., `DRAFT` cannot transition directly to `CLOSED` without ground verification).

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> REGISTERED: Citizen Submits
    DRAFT --> CANCELLED_WITH_REASON: Cancelled

    REGISTERED --> TRIAGED: Central Desk Triage
    REGISTERED --> HUMAN_REVIEW_REQUIRED: Low Conf / Sensitive
    REGISTERED --> DUPLICATE_RELATED: Clustered under Root Incident
    REGISTERED --> WAITING_FOR_CITIZEN_INFORMATION: Clarification

    TRIAGED --> ASSIGNED: Supervisor Assigns
    TRIAGED --> ESCALATED: Emergency / SLA Breach

    ASSIGNED --> INSPECTION_PENDING: Officer Accepts
    INSPECTION_PENDING --> ACTION_PLANNED: Routine Work
    INSPECTION_PENDING --> APPROVAL_PENDING: Cost >25k, Road, Bridge, Contractor

    ACTION_PLANNED --> APPROVAL_PENDING: High Cost
    ACTION_PLANNED --> WORK_ASSIGNED: Crew Allocated

    APPROVAL_PENDING --> WORK_ASSIGNED: Approved by Senior Officer
    APPROVAL_PENDING --> INSPECTION_PENDING: Returned for Correction
    APPROVAL_PENDING --> ACTION_PLANNED: Rejected with Reason

    WORK_ASSIGNED --> VERIFICATION_PENDING: Work Executed
    WORK_ASSIGNED --> RESOLUTION_REPORTED: Resolution Filed

    VERIFICATION_PENDING --> RESOLUTION_REPORTED: Verification Passed
    VERIFICATION_PENDING --> WORK_ASSIGNED: Defect Found

    RESOLUTION_REPORTED --> CITIZEN_NOTIFIED: Notification Dispatched
    CITIZEN_NOTIFIED --> CLOSED: Citizen Confirmed / 72h Window
    CITIZEN_NOTIFIED --> REOPENED: Citizen Dissatisfied

    REOPENED --> ASSIGNED: Re-opened for Action
    HUMAN_REVIEW_REQUIRED --> TRIAGED: Reviewer Approved
    HUMAN_REVIEW_REQUIRED --> ASSIGNED: Reviewer Re-routed

    CLOSED --> [*]
    CANCELLED_WITH_REASON --> [*]
```

---

## 🛡️ Responsible AI Boundaries & Safety Rules

JanSahayak AI enforces 8 mandatory statutory rules across all AI and municipal operations:

1. **Sensitive cases must never be automatically closed:** Whistleblower, anti-corruption, vigilance, and illegal dumping complaints require independent senior officer audit before closure.
2. **AI must not automatically reject a valid complaint:** Disputed or unconfirmed complaints route to human desk triage.
3. **AI must not determine legal liability:** Fines, show-cause notices, or civil penalties require designated municipal officer sanction.
4. **AI must not make final disciplinary or enforcement decisions:** Demolitions, sealing of premises, or vendor evictions require statutory executive authority.
5. **Low-confidence cases must go to human review:** Confidence scores `< 0.85` are held in the Human Review Queue.
6. **Safety-related complaints must receive human oversight:** Open drains, leaning electric poles, and water contamination receive high urgency routing with senior alerts.
7. **Illegal dumping complaints require authorised human action:** Automated routing is allowed, but statutory penalties require physical *panchnama* by Junior Engineers.
8. **Town-planning, enforcement, and corruption cases require human review:** All cases touching town planning, unauthorized construction, or officer misconduct require desk operator review.

---

## 📋 Full Municipal Field Workflow

The workflow following department assignment guarantees complete accountability:

```
Complaint Assignment
  → Field Officer Accepts Assignment (moves to INSPECTION_PENDING)
  → Inspection Report with Ground Checklist:
      • Visit Date
      • Location Verified on Ground (Checkbox)
      • Problem Confirmed (Checkbox)
      • Severity (LOW / MEDIUM / HIGH / CRITICAL)
      • Required Work Scope & Materials
      • Estimated Cost (₹ INR)
      • Ground Evidence Photo
      • Recommended Action Plan
  → Approval Gate Check (Cost > ₹25,000, Road reconstruction, Bridge, Contractor, Sensitive)
  → Work Order Issued to Ward Crew or Empanelled Contractor
  → Contractor / Crew Action & Post-Work Proof Photo
  → Site Verification Checklist Signed Off by Junior Engineer
  → Department-Head & Senior Executive Review
  → Citizen Notification Dispatched with Completion Photos
  → Formal Closure with Recorded Audit Log
```

---

## ⚖️ Approval Gates & Executive Sanctions

Certain cases require formal approval before work can proceed:
- **Expenditure > ₹25,000:** Exceeds field delegation limits; requires Additional Municipal Commissioner sanction.
- **Road Reconstruction:** Major civil engineering work gate.
- **Bridge-related complaints:** Structural stability and safety gate.
- **Streetlight installation:** New capital asset creation.
- **Water tank repair:** Public reservoir maintenance sanction.
- **Town-planning / Demolition:** Statutory enforcement gate.
- **Contractor Engagement:** Empanelled contractor work order release.

### Supported Executive Decisions
| Decision | Effect | Next State |
|---|---|---|
| **`APPROVED`** | Sanctions budget, issues formal `WorkOrder` code, assigns crew/contractor | `WORK_ASSIGNED` |
| **`RETURNED_FOR_CORRECTION`** | Returns case to field officer for estimate/scope revision with specific notes | `INSPECTION_PENDING` |
| **`REJECTED`** | Declines sanction with mandatory recorded administrative reason | `ACTION_PLANNED` |

---

## 🔍 Audit & Observability — Decision Trace

JanSahayak AI provides a dedicated Decision Trace page (`/citizen/complaints/[id]/trace`) offering full observability without exposing hidden internal chain-of-thought.

### Structured Decision Trace Schema
```json
{
  "case_id": "MH-MC-2026-DEMO-01",
  "step": "POLICY_CHECK",
  "input_summary": "Garbage has not been collected for four days",
  "result": "Routine solid-waste complaint mapped to standard charter SLA",
  "confidence": 0.93,
  "policy_rule": "SOLID_WASTE_ROUTINE",
  "human_review_required": false,
  "actor_role": "POLICY_AGENT",
  "timestamp": "2026-11-17T03:30:00.000Z",
  "model_version": "JanSahayak-IndicTriage-v1.0.4",
  "policy_version": "Maharashtra Citizen Charter 2026.1"
}
```

### 3 Audience View Modes
- **Officer View:** Operational context with assigned engineer designations and timelines.
- **Admin View:** Full security audit metadata, database IDs, and raw system records.
- **Public Masked View:** Citizen names, phone numbers, and emails are masked (e.g. `R**** P****`, `+91 98*** **10`) for public audit and evaluation demos.

---

## 🔒 Security & Privacy Hardening

- **Citizen Data Isolation:** Citizens can view and manage only their own filed grievances (`GET /api/complaints/[id]` verifies complainant ID).
- **PII Masking:** Names, telephone numbers, and email addresses are dynamically masked for public trace views.
- **File Upload Validation:** Strictly limits evidence photos to `image/jpeg`, `image/png`, and `image/webp` with a 5MB maximum file size.
- **Prompt Injection Defense:** Sanitizes civic text inputs against prompt overrides, script injection, and SQL commands.
- **Controlled Tool Execution:** AI operations route strictly through 15 controlled tool actions in `ToolActionRegistry`; arbitrary SQL generation or shell execution is strictly blocked.
- **Data Retention Settings:** Configurable retention periods (36 months routine, 84 months sensitive, permanent audit logs).

---

## 🌐 Multilingual & Accessibility Support

- **Languages Supported:** English, मराठी (Marathi), and हिन्दी (Hindi).
- **Interactive Language Switcher:** Available in the primary navbar and mobile drawer.
- **Audio & Dictation Support:** Citizen filing screen accepts voice transcripts in English, Marathi, Hindi, and mixed Indic speech.
- **Accessibility:** Large clickable touch controls, accessible color contrast ratios, screen-reader labels, and keyboard-navigable forms.

---

## 📊 Dashboards & Analytics (Synthetic Demo Data)

All dashboards prominently feature a **Synthetic Sandbox Banner** disclosing simulated municipal data:

1. **Grievance Desk (`/staff/grievance-desk`):**
   - Live KPI counters: Total Intake, Unassigned Cases, Low Confidence, Human Review Queue, SLA Escalated, Clustered Duplicates.
   - Interactive Triage Queue and Human Review action modal.
2. **Department Supervisor (`/staff/supervisor`):**
   - 8-stage pipeline radar: Total Dept, Assigned, Inspection Pending, Action Planned, Approval Pending, Work In Progress, Verification Pending, Resolved.
   - SLA Risk Radar with 75% elapsed threshold calculation.
   - Clustered Root Incident viewer.
3. **Senior Executive Commissioner (`/staff/senior-officer`):**
   - City-wide indicators: Resolution Rate, Overdue SLA Breaches, Escalations, > ₹25k Sanctions, Sensitive Oversight.
   - 3-way Approval Gate modal (Approve, Return for Correction, Reject with reason).
   - Sensitive Case Closure Review sign-off.

---

## 🎬 3 Ready-to-Run Demo Cases for Evaluators

| Demo Scenario | Token ID | Highlights & What to Demonstrate |
|---|---|---|
| **Demo A: Routine Civic Grievance** | `MH-MC-2026-DEMO-01` | • AI structured extraction (`0.93` confidence)<br>• Citizen two-stage confirmation<br>• RAG memory retrieval of 3 historical cases<br>• Routed to Solid Waste Management |
| **Demo B: Sensitive Whistleblower Case** | `MH-MC-2026-DEMO-02` | • Commercial chemical dumping report with photo<br>• `sensitive_flag: true`, `identity_protection: true`<br>• Routed to Human Review Queue<br>• Autonomous closure strictly blocked; requires Senior Officer sign-off |
| **Demo C: Clustered Incident & SLA Escalation** | `INC-1001`<br>(`MH-MC-2026-DEMO-03A`, `03B`, `03C`) | • 3 distinct citizen complaints clustered into Root Incident `INC-1001`<br>• Individual tokens preserved; citizen records not merged<br>• SLA Risk Engine: 83.3% elapsed (>75% rule) triggers High Risk & Escalation |

---

## 👥 7 Role Accounts & Credentials

Switch roles in 1 click using the **Top Role Switcher Bar**, or log in via `/login`:

| Role | Name & Designation | Demo Email | Password | Primary Interface |
|---|---|---|---|---|
| `CITIZEN` | Ramesh Patil (नागरिक) | `citizen@jansahayak.gov.in` | `demo123` | `/citizen/complaints` |
| `CFC_CLERK` | Vijay Shinde (CFC Clerk) | `cfc@jansahayak.gov.in` | `demo123` | `/staff/grievance-desk` |
| `GRIEVANCE_DESK_OPERATOR` | Pooja Kulkarni (Desk Triage) | `grievance@jansahayak.gov.in` | `demo123` | `/staff/grievance-desk` |
| `DEPARTMENT_SUPERVISOR` | Er. Anand Gaikwad (SWM Head) | `supervisor.swm@jansahayak.gov.in` | `demo123` | `/staff/supervisor` |
| `FIELD_OFFICER` | Sanjay More (Sanitary Inspector / JE) | `field.swm@jansahayak.gov.in` | `demo123` | `/staff/field-officer` |
| `SENIOR_OFFICER` | Dr. Pravin Salunkhe (Addl. Commissioner) | `senior@jansahayak.gov.in` | `demo123` | `/staff/senior-officer` |
| `ADMIN` | Sachin Thorat (Municipal IT Admin) | `admin@jansahayak.gov.in` | `demo123` | `/staff/admin` |

---

## 🚀 Setup & Execution Guide

### 1. Prerequisites
- Node.js 18+ or 20+
- npm or pnpm

### 2. Installation
```bash
# Clone the repository
git clone https://github.com/your-org/jansahayak-ai.git
cd jansahayak-ai

# Install dependencies
npm install
```

### 3. Database Initialization & Seeding
```bash
# Push Prisma schema to SQLite dev database
npx prisma db push

# Generate Prisma Client
npx prisma generate

# Seed 35 demo complaints, 7 roles, and 3 canonical scenarios
node prisma/seed.js
```

### 4. Running the Development Server
```bash
npm run dev
# Server starts at http://localhost:3000
```

---

## 🧪 Automated Verification & Testing

JanSahayak AI includes 3 comprehensive automated test suites covering 99 distinct assertions:

```bash
# 1. Full Production-Quality MVP Test Suite (46 Tests)
node test-production-mvp.js

# 2. AI Municipal Workflow & Orchestration Tests (28 Tests)
node test-ai-workflow.js

# 3. End-to-End State Machine & Database Integrity Tests (25 Tests)
node test-e2e.js

# 4. Strict TypeScript Typecheck (0 Errors)
npx tsc --noEmit
```

### Test Suite Summary
```
======================================================
PRODUCTION-QUALITY MVP TEST SUITE: 46 Passed, 0 Failed
AI MUNICIPAL WORKFLOW TESTS:       28 Passed, 0 Failed
END-TO-END VERIFICATION TESTS:     25 Passed, 0 Failed
------------------------------------------------------
TOTAL AUTOMATED TESTS:             99 Passed, 0 Failed
TYPESCRIPT TYPECHECK:              0 Errors
======================================================
```

---

## 📡 API Endpoint Reference

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/ai/intake` | Extracts structured JSON from multilingual text/voice |
| `POST` | `/api/complaints/register-confirmed` | Registers confirmed citizen grievance |
| `GET` | `/api/complaints` | Lists complaints with role filtering |
| `GET` | `/api/complaints/[id]` | Fetches full complaint details with data isolation |
| `POST` | `/api/complaints/[id]/inspect` | Submits field inspection checklist & triggers approval gates |
| `POST` | `/api/complaints/[id]/approve` | Sanctions (`APPROVED`, `REJECTED`, `RETURNED_FOR_CORRECTION`) |
| `POST` | `/api/complaints/[id]/resolve` | Submits work completion proof & site verification |
| `POST` | `/api/complaints/[id]/close` | Senior review and formal closure of sensitive/verified cases |
| `GET` | `/api/complaints/[id]/trace` | Returns structured decision trace (Officer, Admin, Public Masked) |
| `GET` | `/api/human-review` | Fetches pending human review queue |
| `POST` | `/api/human-review/[id]/action` | Reviews, overrides, or re-routes held complaints |
| `GET` | `/api/sla-risks` | Returns SLA risk evaluations (75% threshold rule) |
| `GET` | `/api/root-incidents` | Lists clustered duplicate neighborhood incidents |

---

## 📄 License & Attribution

Developed for the Maharashtra Urban Development Department & Municipal Corporations.
Synthetic demonstration dataset created for hackathon and municipal technical evaluations.
All identities, telephone numbers, and addresses are simulated.
