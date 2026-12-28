# JanSahayak AI — Complete Admin Portal Read-Only Inventory

**Audit Scope:** Read-only code inspection of all admin, staff, and agent observability routes (`33` `page.tsx` routes representing `19` distinct views and `14` `/staff/*` route aliases), shared shell chrome (`AdminShell`, `AdminAccountForm`, `SanctionDrawer`, `ExplainabilityPanel`), role/permission guards (`src/lib/roles.ts`, `src/lib/permissions.ts`, `src/lib/server-auth.ts`), and all backend API route handlers (`src/app/api/**`).  
**Constraints Respected:** Zero source, `.env`, database, configuration, or test modifications. No servers started, no external requests, no emails sent, no secrets or full email addresses printed.

---

## 1. Complete Admin & Staff Route and Sidebar Registry

### A. Primary Sidebar Items (`MODULES` in `src/lib/roles.ts`, Sidebar Order)

| # | Module ID & Group | Primary Route | File Path | Aliases (`/staff/*`) | Rendered Component | Allowed Roles (`src/lib/roles.ts` `ROLE_ACCESS`) | UI Guard (`AccessGate` / Shell) |
|---|---|---|---|---|---|---|---|
| 1 | `command` (`governance`) | `/admin` | `src/app/admin/page.tsx` | `/staff/admin` (`src/app/staff/admin/page.tsx`) | `CommandCenterView` | All 7: `clerk`, `desk_operator`, `supervisor`, `field_je`, `senior_officer`, `admin`, `auditor` | **No `<AccessGate>`**; `AdminShell` (`user.role !== 'CITIZEN'`) only |
| 2 | `grid` (`governance`) | `/admin/grid` | `src/app/admin/grid/page.tsx` | `/staff/grid` (`src/app/staff/grid/page.tsx`) | `MasterGridView` | All 7 roles | `<AccessGate module="grid">` |
| 3 | `charter` (`governance`) | `/admin/charter` | `src/app/admin/charter/page.tsx` | `/staff/charter` (`src/app/staff/charter/page.tsx`) | `CitizenCharterView` | `supervisor`, `senior_officer`, `admin`, `auditor` | `<AccessGate module="charter">` |
| 4 | `ai` (`governance`) | `/admin/ai` | `src/app/admin/ai/page.tsx` | `/staff/ai` (`src/app/staff/ai/page.tsx`) | `AIGovernanceView` | `admin`, `auditor` | `<AccessGate module="ai">` |
| 5 | `agents_hub` (`governance`) | `/admin/agents-hub` | `src/app/admin/agents-hub/page.tsx` | `/staff/agents-hub` (`src/app/staff/agents-hub/page.tsx`) | `AgentsHubPage` | `desk_operator`, `supervisor`, `senior_officer`, `admin`, `auditor` | **No `<AccessGate>`**; `AdminShell` only |
| 6 | `trace` (`governance`) | `/trace` | `src/app/trace/page.tsx` | None | `GlobalTraceHubPage` | `supervisor`, `senior_officer`, `admin`, `auditor` | **No `<AccessGate>`**; `AdminShell` only |
| 7 | `ledger` (`governance`) | `/admin/ledger` | `src/app/admin/ledger/page.tsx` | `/staff/ledger`, `/staff/senior-officer` (`src/app/staff/senior-officer/page.tsx`) | `SanctionsLedgerView` | `senior_officer`, `admin` | `<AccessGate module="ledger">` |
| 8 | `audit` (`governance`) | `/admin/audit` | `src/app/admin/audit/page.tsx` | `/staff/audit` (`src/app/staff/audit/page.tsx`) | `AuditRTIView` | `senior_officer`, `admin`, `auditor` | `<AccessGate module="audit">` |
| 9 | `staff` (`governance`) | `/admin/staff` | `src/app/admin/staff/page.tsx` | `/staff/staff` (`src/app/staff/staff/page.tsx`) | `StaffRBACView` | `supervisor`, `senior_officer`, `admin` | `<AccessGate module="staff">` |
| 10 | `emails` (`governance`) | `/admin/emails` | `src/app/admin/emails/page.tsx` | None | `EmailLogsView` | `admin` only | **No `<AccessGate>`**; enforced `403` by API |
| 11 | `agentic` (`operations`) | `/staff/agentic-tools` | `src/app/staff/agentic-tools/page.tsx` | None | `AgenticToolsPage` | `desk_operator`, `supervisor`, `admin` | **No `<AccessGate>`**; `AdminShell` only |
| 12 | `clerk` (`operations`) | `/admin/clerk` | `src/app/admin/clerk/page.tsx` | `/staff/clerk` (`src/app/staff/clerk/page.tsx`) | `ClerkDeskView` | `clerk`, `desk_operator`, `admin` | `<AccessGate module="clerk">` |
| 13 | `desk` (`operations`) | `/admin/desk` | `src/app/admin/desk/page.tsx` | `/staff/grievance-desk` (`src/app/staff/grievance-desk/page.tsx`) | `GrievanceDeskView` | `desk_operator`, `supervisor`, `admin` | `<AccessGate module="desk">` |
| 14 | `supervisor` (`operations`) | `/admin/supervisor` | `src/app/admin/supervisor/page.tsx` | `/staff/supervisor` (`src/app/staff/supervisor/page.tsx`) | `SupervisionView` | `supervisor`, `senior_officer`, `admin` | `<AccessGate module="supervisor">` |
| 15 | `field` (`operations`) | `/admin/field` | `src/app/admin/field/page.tsx` | `/staff/field-officer` (`src/app/staff/field-officer/page.tsx`) | `FieldInspectionView` | `supervisor`, `field_je`, `admin` (plus `senior_engineer` alias) | `<AccessGate module="field">` |
| 16 | `estimation` (`operations`) | `/admin/estimation` | `src/app/admin/estimation/page.tsx` | `/staff/estimation` (`src/app/staff/estimation/page.tsx`) | `EstimateReviewView` | `senior_officer`, `admin` | `<AccessGate module="estimation">` |

### B. Unlinked Admin & Staff Routes (No Sidebar Link in `MODULES`)

| # | Route | File Path | Rendered Component | Linked From | Guard Status |
|---|---|---|---|---|---|
| 17 | `/admin/case/[id]` | `src/app/admin/case/[id]/page.tsx` | `CaseFileView` | Case token links in `MasterGridView`, `GrievanceDeskView`, `SupervisionView`, `FieldInspectionView`, `EstimateReviewView`, `AIGovernanceView`, Officer Emails | `AdminShell` (`user.role !== 'CITIZEN'`), **no `<AccessGate>`** |
| 18 | `/staff/incidents/[id]` | `src/app/staff/incidents/[id]/page.tsx` | `RootIncidentDetailPage` | `agents-hub` / `agentic-tools` links | **No `<AdminShell>` and no `<AccessGate>`**; only `/api/root-incidents` `requireStaff` protects data |
| 19 | `/agents` | `src/app/agents/page.tsx` | `AgentsWorkbenchPage` | Header button (`Agent 2 & 3 Studio`) inside `/trace` | `AdminShell`, **no `<AccessGate>`**; calls `POST /api/ai/agent-workbench` (which has no `requireStaff`) |

> **Note on Role Parity (`src/lib/roles.ts` vs `src/lib/permissions.ts` & `src/lib/server-auth.ts`):** UI `ROLES` defines 7 posts (`clerk`, `desk_operator`, `supervisor`, `field_je`, `senior_officer`, `admin`, `auditor`), whereas backend `UserRole` and `VALID_ROLES` only have 6 staff roles (`CFC_CLERK`, `GRIEVANCE_DESK_OPERATOR`, `DEPARTMENT_SUPERVISOR`, `FIELD_OFFICER`, `SENIOR_OFFICER`, `ADMIN`) plus `CITIZEN`. In `mapDesignationToRole` (`src/lib/prisma-mappers.ts:127-128`), `auditor` maps directly to `ADMIN` on account creation. Also note `Next.js` middleware (`src/middleware.ts`) does **not** exist; all route gating is client-side (`AdminShell` / `AccessGate`) backed by API `requireAuth` / `requireStaff` / `requireRoles` / `requirePermission`.

---

## 2. Shared Admin Shell Chrome (`src/components/AdminShell.tsx` & `AdminAccountForm.tsx`)

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Sidebar Navigation (`governance` & `operations` links)** (Left rail / mobile drawer) | Navigates between the 16 admin modules filtered by `allowedModules(effectiveDesignation)`. | Client `<Link>` navigation (`src/components/AdminShell.tsx`). | Filtered per role via `ROLE_ACCESS` (`src/lib/roles.ts`). | **WORKING** |
| **Create account button & Modal** (Sidebar footer + top header) | Opens `AdminAccountForm` to provision a new municipal staff user (and `Officer` row if Field/Supervisor + department selected). | Submits `POST /api/admin-accounts` (`src/app/api/admin-accounts/route.ts:6-55`, `requireRoles(['ADMIN'])`), then `logAudit('ACCOUNT_PROVISIONED')` (`POST /api/audit/route.ts:75-100`). Displays temporary password in plaintext on success screen (`src/components/AdminAccountForm.tsx`). | Visible when `!readOnly && allowedModules.includes('staff')` (`supervisor`, `senior_officer`, `admin`), though backend `POST /api/admin-accounts` rejects non-`ADMIN` with `403`. | **WORKING** |
| **PII mask toggle** (Sidebar utility + Header badge) | Toggles `maskPII` in `GovContext` (`pii()` in `src/lib/gov.ts:114-117`) to mask/unmask citizen names and phones across admin views. | Client React state update (`setMaskPII`); does not change backend responses (`src/components/AdminShell.tsx`). | All staff roles (`AdminShell`). | **WORKING** |
| **LanguageSwitcher (`dark`)** (Sidebar utility) | Switches admin UI copy between English, Marathi, and Hindi (`useI18n`). | Client i18n context state (`src/components/AdminShell.tsx`). | All staff roles (`AdminShell`). | **WORKING** |
| **Citizen Portal link (`/`)** (Sidebar footer) | Returns the official to the public citizen landing page. | Client `<Link href="/">`. | All staff roles. | **WORKING** |
| **Sign out button** (Sidebar footer) | Ends the authenticated staff session and clears cookies. | Calls `signOut()` from `AuthContext` (`src/components/AdminShell.tsx`). | All staff roles. | **WORKING** |
| **Header `Live` status pill & date** (Top header bar) | Displays static live-console badge and current formatted date. | Static display (`src/components/AdminShell.tsx`). | All staff roles. | **PLACEHOLDER** |

---

## 3. Page-by-Page Inventory (Governance Section — Sidebar Order)

### Page 1: Executive Command Center (`/admin` | alias `/staff/admin`)
- **Files:** `src/app/admin/page.tsx:1-5`, `src/app/staff/admin/page.tsx:1-5`, `src/components/pages/admin/CommandCenterView.tsx:1-466`
- **Purpose:** Gives leadership and staff an executive overview of municipal complaint totals, SLA compliance, ward GIS density, and department leaderboard metrics.
- **Guard:** `AdminShell` (`user.role !== 'CITIZEN'`). **No `<AccessGate>`** inside `CommandCenterView`.
- **Data Sources:** `GET /api/analytics` (`src/app/api/analytics/route.ts:8-186`) + `GET /api/grievances?limit=400` (`src/app/api/grievances/route.ts:53-163`), reading Prisma `complaint`, `departmentZone`, `department`, `approval`, `inspectionReport`, plus `data/gov-store.json` (`feedbacks`, `upvotes`). **Hardcoded / fallback values flagged:** `WARD_GEO` normalized SVG coordinates (`src/lib/gov.ts:132-147`); `/api/analytics` returns hardcoded fallback `slaCompliance = 88`, `avgResolutionHours = 28` if `doneCases.length === 0`, `satisfaction = 4.3` if no `feedbacks` ratings, hardcoded `deltas: { lodged: 8, closed: 12, ... }`, and hardcoded `deptSlaMap: { SWM: 24, SAN: 24, WTR: 12, PWD: 48, ELE: 12 }` (`src/app/api/analytics/route.ts:52-181`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Emergency Marquee Banner** (Top above KPIs) | Alerts staff to open `critical` priority complaints (`isEmergency`). | Links or highlights critical complaints via `GET /api/grievances?limit=400` (`src/components/pages/admin/CommandCenterView.tsx`, `src/lib/gov.ts:96-98`). | All staff (`AdminShell`). | **WORKING** |
| **5 Executive KPI Cards** (Total, Open/In Progress, Breached/At Risk, SLA Compliance %, Avg Resolution / Satisfaction) | Displays municipal volume, breach counts, and performance averages. | Read-only display populated by `GET /api/analytics` (`src/app/api/analytics/route.ts:8-186`); note `slaCompliance`/`satisfaction`/`deltas` use hardcoded fallbacks when counts are zero. | All staff (`AdminShell`). | **WORKING** |
| **Department Filter Chips (`meta.departments.slice(0, 6)`)** (Above GIS Ward Map) | Filters map pins and ward metrics by up to 6 active municipal departments. | Client state filter updating the GIS map overlay (`CommandCenterView.tsx`). | All staff (`AdminShell`). | **WORKING** |
| **Interactive Ward GIS Map** (Center left card) | Plots complaint/ward pins on a stylized ward canvas using `WARD_GEO` static coordinates and real ward counts. | Clicking a ward pin selects the ward and inspects its breakdown (`CommandCenterView.tsx`, coords from `src/lib/gov.ts:132-147`). | All staff (`AdminShell`). | **SIMULATED** (spatial X/Y coordinates in `WARD_GEO` are hardcoded static percentages, not real GIS polygons/GPS lat-lng) |
| **Department League Table** (Lower full-width card) | Ranks municipal departments using a weighted score (60% resolution rate + 40% speed). | Computed client-side from `analytics.byDept` (`GET /api/analytics`, `src/app/api/analytics/route.ts:100-119`, with hardcoded `deptSlaMap`). | All staff (`AdminShell`). | **WORKING** |
| **12-Week Trend / Status Breakdown** (Analytics charts/cards) | Visualizes weekly lodged vs closed trends computed from DB timestamps. | Read-only chart rendered from `analytics.trend` (`src/app/api/analytics/route.ts:131-155`). | All staff (`AdminShell`). | **WORKING** |

---

### Page 2: Master Grievance Grid (`/admin/grid` | alias `/staff/grid`)
- **Files:** `src/app/admin/grid/page.tsx:1-5`, `src/components/pages/admin/MasterGridView.tsx:1-863`
- **Purpose:** Central searchable, filterable table of all complaints with single/bulk routing, SLA extension, quick inspection drawer, sanction review launcher, and CSV export.
- **Guard:** `<AccessGate module="grid">` (all 7 `ROLES` in `src/lib/roles.ts`).
- **Data Sources:** `GET /api/grievances?limit=400` (`src/app/api/grievances/route.ts:53-163`), `MetaContext` (`/api/meta`), `data/gov-store.json` (`upvotes`). **Heuristic flag:** `aiConfidence()` (`src/lib/gov.ts:119-130`) synthesizes a FNV-1a hash score (`0.55–0.99`) whenever `confidence_score` is missing.

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Search Box & 4 Dropdowns** (Department, Ward, Priority, Category — top toolbar) | Filters the 400 loaded complaints client-side by text, department, ward, priority, or category. | Client array filter over `useCases` (`MasterGridView.tsx`). | All 7 staff roles (`AccessGate('grid')`). | **WORKING** |
| **19-State Redressal Chip Strip** (Below dropdowns) | Filters table rows by `REDRESSAL_STATES` bucket (`LODGED` through `ESCALATED`). | Client state filter using `redressalState()` (`src/lib/gov.ts:62-94`). | All 7 staff roles. | **WORKING** |
| **CSV Export Button** (Top right toolbar) | Downloads currently filtered complaints as UTF-8 BOM CSV and writes an audit entry. | Calls `toCsv` + `downloadCsv` (`src/lib/gov.ts:149-163`), then `logAudit()` -> `POST /api/audit` (`src/app/api/audit/route.ts:75-100`). | All 7 staff roles (including read-only `auditor`). | **WORKING** |
| **Row Selection Checkboxes & Bulk Action Bar** (Left column + floating/top bar) | Allows bulk department reassignment or SLA deadline extension across selected tickets. | Calls `PUT /api/grievances` (`src/app/api/grievances/route.ts:461-789`, `isStaffRole` check) + `logAudit()` (`POST /api/audit`). Also triggers webhooks + emails on backend. | Hidden/disabled for `readOnly` (`auditor`); visible to other 6 roles. | **WORKING** |
| **Row Action Menu (`Reassign` / `Extend SLA` / `Cluster` / `Inspect` / `Sanction`)** (Rightmost table column) | Executes single-complaint updates, opens Quick View Drawer, or opens `SanctionDrawer`. | Reassign/SLA/Cluster call `PUT /api/grievances` (`route.ts:461-789`) + `logAudit()`; `Sanction` opens `SanctionDrawer`. | Actions disabled for `readOnly` (`auditor`). | **WORKING** |
| **Token Link (`MH-MC-2026-XXXXX`)** (First column) | Navigates directly to the full case file view. | `<Link href="/admin/case/[id]">` (`src/app/admin/case/[id]/page.tsx`). | All 7 staff roles. | **WORKING** |
| **Quick View Drawer** (Slide-over right drawer) | Shows masked/unmasked citizen info (`pii()`), SLA clock, `priority_score_breakdown`, and timeline link without leaving the grid. | Reads loaded grievance data (`MasterGridView.tsx`); PII obeys `maskPII` toggle. | All 7 staff roles. | **WORKING** |
| **Sanction Drawer (`SanctionDrawer`)** (Slide-over modal from pending-sanction row) | Lets senior officers review inspection photos, BOM checklist, L1 vendor quotes, and approve/return/reject >₹25k estimates. | Loads `/api/inspections`, `/api/ledger`, `/api/approvals`; submits `POST /api/approvals` (`src/app/api/approvals/route.ts:56-130`, `COMPLAINT_APPROVE`), `POST /api/ledger` if sanctioned (`src/app/api/ledger/route.ts:47-69`), and `logAudit` (`src/components/SanctionDrawer.tsx:66-127`). *(Note: BOM checkboxes in `SanctionDrawer` are local UI state only.)* | Buttons disabled for `readOnly`; backend enforces `COMPLAINT_APPROVE` (`ADMIN`, `SENIOR_OFFICER`, `DEPARTMENT_SUPERVISOR`). | **WORKING** |

---

### Page 3: Citizen Charter & SLA Matrix (`/admin/charter` | alias `/staff/charter`)
- **Files:** `src/app/admin/charter/page.tsx:1-5`, `src/components/pages/admin/CitizenCharterView.tsx:1-459`
- **Purpose:** Configures department/category SLA hours, the 3-tier automatic escalation ladder, and municipal public holidays that pause SLA clocks.
- **Guard:** `<AccessGate module="charter">` (`supervisor`, `senior_officer`, `admin`, `auditor`).
- **Data Sources:** `GovContext` backed by `GET/PUT/POST/DELETE /api/sla-rules` (`src/app/api/sla-rules/route.ts:9-122`), reading/writing Prisma `complaintCategory` and `data/gov-store.json` (`tiers`, `holidays`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **3-Tier Escalation Ladder Cards** (Threshold % / Hours inputs & Active toggles — top section) | Edits SLA warning thresholds, notification channels, and active flags for Tier 1–3 escalations. | Calls `PUT /api/sla-rules` with `kind: 'tier'` (`src/app/api/sla-rules/route.ts:45-56`, `CONFIG_MANAGE`), updating `data/gov-store.json`. | Visible to `charter` roles; editing disabled when `readOnly` (`auditor`); backend permits only `ADMIN` (`CONFIG_MANAGE`). | **WORKING** |
| **Baseline Resolution Hours Table** (Category hours, Emergency toggle, Save — middle left/main) | Updates statutory `default_sla_hours` and `default_priority` (`CRITICAL` vs `MEDIUM`) per complaint category. | Calls `PUT /api/sla-rules` (`src/app/api/sla-rules/route.ts:58-65`, `CONFIG_MANAGE`) + `logAudit('CHARTER_AMENDED')` (`POST /api/audit`). | Visible to `charter` roles; disabled for `auditor`; backend restricts `PUT` to `ADMIN` (`CONFIG_MANAGE`). | **WORKING** |
| **Holiday Mini Calendar & Add Holiday Form** (Right/bottom panel) | Adds public/state holidays that mark SLA pause dates in `gov-store.json`. | Calls `POST /api/sla-rules` with `kind: 'holiday'` (`src/app/api/sla-rules/route.ts:74-86`, `CONFIG_MANAGE`). *(Note: `Complaint.sla_deadline` calculation at intake does not subtract `gov-store.json` holidays—only stored in charter config.)* | Visible to `charter` roles; backend restricts `POST` to `ADMIN` (`CONFIG_MANAGE`). | **WORKING** |
| **Delete Holiday Button** (Holiday list row action) | Removes a holiday entry from `gov-store.json`. | Calls `DELETE /api/sla-rules` with `kind: 'holiday'` (`src/app/api/sla-rules/route.ts:109-122`). **Security gap: `DELETE` handler lacks `requirePermission` and `requireStaff` auth checks!** | Visible to non-`readOnly` charter roles; API endpoint itself is unauthenticated. | **WORKING** |

---

### Page 4: AI Governance & RAG Knowledge Base (`/admin/ai` | alias `/staff/ai`)
- **Files:** `src/app/admin/ai/page.tsx:1-5`, `src/components/pages/admin/AIGovernanceView.tsx:1-605`
- **Purpose:** Tunes AI auto-triage/auto-close thresholds, manages blocked sensitivity keywords, previews the human-review queue, and maintains the RAG policy document list.
- **Guard:** `<AccessGate module="ai">` (`admin`, `auditor`).
- **Data Sources:** `GovContext` (`GET/PUT/POST/DELETE /api/governance`, `src/app/api/governance/route.ts:7-119`, backed solely by `data/gov-store.json`: `ai_settings`, `rag_documents`, `keywords`) + `GET /api/grievances?limit=400` (`src/app/api/grievances/route.ts:53-163`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **4 AI Governance KPI Cards** (Threshold, Auto-Close Status, Watchlist Keywords, KB Chunks) | Summarizes current AI safety parameters and knowledge base metrics. | Derived from `GovContext` (`GET /api/governance`) and loaded grievances (`AIGovernanceView.tsx`). | `admin`, `auditor` (`AccessGate('ai')`). | **WORKING** |
| **Confidence Threshold Slider & 3 Automation Toggles + Fallback Desk Select** (Left config panel) | Adjusts `confidence_threshold`, `auto_triage_enabled`, `auto_close_enabled`, `rag_citations_required`, and `fallback_role`. | Calls `PUT /api/governance` (`src/app/api/governance/route.ts:41-55`, `CONFIG_MANAGE`), saving to `data/gov-store.json`. | Editable by `admin`; disabled for `auditor`. | **WORKING** |
| **3 Guardrail Policy Cards** (Safety Policy / Statutory Rules / Watchlist Block) | Displays statutory AI blocks; the Watchlist toggle has `locked: true` so it cannot be turned off. | Two informational cards + one intentionally locked toggle (`AIGovernanceView.tsx`). | `admin`, `auditor`. | **PLACEHOLDER** |
| **Blocked Keyword Watchlist Input & Delete Chips** (Keywords section) | Adds or removes sensitivity keywords that force `HUMAN_REVIEW_REQUIRED` on `POST /api/grievances`. | Calls `POST /api/governance` (`kind: 'keyword'`, `route.ts:64-73`) and `DELETE /api/governance` (`route.ts:103-119`, `CONFIG_MANAGE`). | Editable by `admin`; read-only for `auditor`. | **WORKING** |
| **Human Review Queue Preview List** (Middle/right card) | Shows complaints flagged `HUMAN_REVIEW_REQUIRED` (`raw_status === 'HUMAN_REVIEW_REQUIRED'`) and links to their case file. | Filtered from `GET /api/grievances?limit=400`; `<Link href="/admin/case/[id]">` (`AIGovernanceView.tsx`). | `admin`, `auditor`. | **WORKING** |
| **RAG Knowledge Base Dropzone, Upload Modal, Index & Delete Actions** (Bottom panel) | Registers document metadata (`title`, `doc_type`, `version`, `pages`) in `gov-store.json` and simulates indexing chunks. | Calls `POST`/`PUT`/`DELETE /api/governance` (`route.ts:25-39, 75-97`). **No actual file bytes are parsed or embedded; `indexDoc` writes synthetic `chunks = Math.max(8, pages * 4)` to `gov-store.json`, whereas runtime Agent 03 RAG searches Prisma `MockGrievanceHistory` / `TextEmbedding`.** | Editable by `admin`; disabled for `auditor`. | **SIMULATED** |

---

### Page 5: Agents 01–06 Command Hub (`/admin/agents-hub` | alias `/staff/agents-hub`)
- **Files:** `src/app/admin/agents-hub/page.tsx:1-3`, `src/app/staff/agents-hub/page.tsx:1-915`
- **Purpose:** Interactive multi-agent control room for testing all 6 AI agents, inspecting A2A Langfuse observability, and browsing the 20-dept / 30-category / 800-case HackFusion CSV datasheet.
- **Guard:** `AdminShell` (`user.role !== 'CITIZEN'`). **No `<AccessGate>`** (`ROLE_ACCESS` intends `desk_operator`, `supervisor`, `senior_officer`, `admin`, `auditor`, but `clerk` & `field_je` can still visit directly by URL).
- **Data Sources:** `GET /api/dataset?type=summary|departments|categories` (`src/app/api/dataset/route.ts:9-129`), `GET /api/grievances/history` (`src/app/api/grievances/history/route.ts:7-56`), `GET /api/sla-risks` (`src/app/api/sla-risks/route.ts:32-52`), `GET /api/agent/tools/logs` (`src/app/api/agent/tools/logs/route.ts:8-71`), `GET /api/audit-logs` (`src/app/api/audit-logs/route.ts:7-104`), `GET /api/observability` (`src/app/api/observability/route.ts:9-17`), `GET /api/root-incidents` (`src/app/api/root-incidents/route.ts:13-87`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Header Navigation Links (`Citizen AI Chat (01)`, `Tool Console (06)`, `Refresh All`)** (Top dark banner) | Jumps to `/citizen/chat`, `/staff/agentic-tools`, or reloads all hub metrics. | `<Link>` navigation / `loadBootstrap()` (`src/app/staff/agents-hub/page.tsx:316-336`). | All staff (`AdminShell`). | **WORKING** |
| **5 Hub Summary KPI Cards** (Departments, Category Master, Historical Corpus, Active SLA Risks, Tool & Audit Logs) | Displays real counts from `departmentDirectory` (20), `grievanceCategoryMaster` (30), `mockGrievanceHistory` (800), SLA alerts, and logs. | Populated by `GET /api/dataset?type=summary`, `GET /api/sla-risks`, `GET /api/agent/tools/logs`, `GET /api/audit-logs` (`agents-hub/page.tsx:338-378`). | All staff (`AdminShell`). | **WORKING** |
| **Agent Section Filter Tabs (`All 6 Agents`, `01`–`06`, `Datasheet Tables`)** (Banner footer) | Switches visibility across individual agent panels or shows all sections at once. | Client state `setActiveTab` (`agents-hub/page.tsx:380-400`). | All staff (`AdminShell`). | **WORKING** |
| **Agent 01 Conversational Intake Sandbox** (Sample buttons, textarea, `Extract Structured Draft` button) | Tests NLU extraction (category, urgency, location, language) using live Gemini or MockAiProvider fallback. | Calls `POST /api/ai/intake` (`src/app/api/ai/intake/route.ts:39-71`, **no `requireStaff` auth check**) and renders model/mock badge (`agents-hub/page.tsx:414-490`). | All staff (`AdminShell`). | **WORKING** |
| **Agent 02 + 03 Policy Gate & RAG Evaluator** (Sensitive/Routine preset buttons, text input, `Evaluate Policy + RAG`) | Evaluates category master policy flags + retrieves top-3 historical precedents from the 800-case corpus. | Calls `POST /api/ai/agent-workbench` (`src/app/api/ai/agent-workbench/route.ts:12-274`, **no `requireStaff` auth check**, `agents-hub/page.tsx:508-600`). | All staff (`AdminShell`). | **WORKING** |
| **Agent 04 Duplicate Scanner (`Scan Cluster` & `Cascade Update`)** (Section 04) | Runs semantic/geo/temporal cluster detection or cascades status notifications to every linked citizen token in a root incident. | Calls `POST /api/root-incidents` with `DETECT_CLUSTER` or `CASCADE_UPDATE` (`src/app/api/root-incidents/route.ts:95-160`, `requireStaff`, `agents-hub/page.tsx:620-690`). | All staff (`AdminShell`). | **WORKING** |
| **Agent 05 Predictive SLA Radar (`Dispatch Pre-Emptive Escalation Alerts` + Urgent Risks Table)** (Section 05) | Triggers pre-emptive breach alerts for at-risk tickets and displays breach probabilities against historical averages. | `GET /api/sla-risks` + `POST /api/sla-risks` (`PREEMPTIVE_ESCALATION`, `src/app/api/sla-risks/route.ts:54-143`, `requireStaff`, `agents-hub/page.tsx:695-755`). | All staff (`AdminShell`). | **WORKING** |
| **Agent 06 Autonomous Backend Execution (`Execute 4-Tool Autonomous Pipeline`)** (Section 06 + link to `/staff/agentic-tools`) | Runs all 4 backend tools (DB mutation, autonomous assignment, simulated webhook, simulated WhatsApp/Email) on the latest open complaint. | Calls `POST /api/agent/tools/execute` with `RUN_PIPELINE` (`src/app/api/agent/tools/execute/route.ts:7-180`, staff-only). Webhook & multichannel notifications are simulated. | All staff (`AdminShell`). | **SIMULATED** (webhook & multichannel delivery are simulated; DB update + assignment are real) |
| **A2A Observability · Langfuse Card** (`All 6 Agents` view) | Displays Langfuse connection status (`CONNECTED` vs `STANDBY`) and the latest 6 traced agent-to-agent hops. | Reads `GET /api/observability` (`src/app/api/observability/route.ts:9-17`, `requireStaff`, `agents-hub/page.tsx:786-829`). | All staff (`AdminShell`). | **WORKING** |
| **Datasheet Explorer (800-Row History Search + 30-Row Category Master Table)** (Bottom section / `Datasheet Tables` tab) | Searches synthetic historical resolutions and displays statutory flags (`sensitive`, `identity_hiding`, `auto_resolution_allowed`, `sla_days`). | Calls `GET /api/grievances/history?q=...` (`src/app/api/grievances/history/route.ts:7-56`) and `GET /api/dataset?type=categories` (`src/app/api/dataset/route.ts:62-77`), labeled `SYNTHETIC_DEMO` (`agents-hub/page.tsx:832-910`). | All staff (`AdminShell`). | **WORKING** |

---

### Page 6: Live Decision Trace Hub (`/trace`)
- **Files:** `src/app/trace/page.tsx:1-421`
- **Purpose:** Inspects the end-to-end AI decision chain, policy verdict, explainability panel, and timeline for any complaint across 3 audience masking views.
- **Guard:** `AdminShell` (`user.role !== 'CITIZEN'`). **No `<AccessGate>`** (`ROLE_ACCESS` intends `supervisor`, `senior_officer`, `admin`, `auditor`, but any staff role can open `/trace` directly).
- **Data Sources:** `GET /api/complaints?limit=25` (`src/app/api/complaints/route.ts:12-129`) and `GET /api/complaints/[id]/trace?view=${viewMode}` (`src/app/api/complaints/[id]/trace/route.ts:11-68`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Share Live Trace Link Button** (Top header) | Copies the deep link URL (`/trace?id=...`) for the currently inspected complaint to the clipboard. | `navigator.clipboard.writeText(...)` (`src/app/trace/page.tsx`). | All staff (`AdminShell`). | **WORKING** |
| **Agent 2 & 3 Studio Link (`/agents`)** (Top header) | Opens the unlinked `AgentsWorkbenchPage` multi-agent studio. | `<Link href="/agents">` (`src/app/trace/page.tsx`). | All staff (`AdminShell`). | **WORKING** |
| **Left Stream Search Box & 4 Filter Pills** (Left complaint stream column) | Filters the 25 fetched complaints by search text or status/sensitivity buckets. | Client filter over `GET /api/complaints?limit=25` (`src/app/trace/page.tsx`). | All staff (`AdminShell`). | **WORKING** |
| **Audience Masking Toggle (`PUBLIC_MASKED` / `OFFICER` / `ADMIN`)** (Right pane header) | Re-fetches the decision trace with audience-specific PII and internal note redaction. | Calls `GET /api/complaints/[id]/trace?view=...` (`src/app/api/complaints/[id]/trace/route.ts:11-68`, server clamps non-staff to `PUBLIC_MASKED`). | All staff (`AdminShell`). | **WORKING** |
| **Explainability Panel (`ExplainabilityPanel`)** (Right pane top) | Displays confidence vs threshold, policy rule verdict, flags, retrieved precedents, auto-resolve checks, and `AI_SYSTEM` audit records. | Rendered from `auditPkg.explainability` returned by `/api/complaints/[id]/trace` (`src/components/ExplainabilityPanel.tsx:55-291`). | All staff (`AdminShell`). | **WORKING** |
| **Linear Decision Trace Stepper** (Right pane body) | Renders chronological trace nodes (Intake, Policy Gate, RAG, Auto-Resolve, Assignment, Execution). | Rendered from `auditPkg` trace array (`src/app/trace/page.tsx`). | All staff (`AdminShell`). | **WORKING** |

---

### Page 7: Sanctions & Works Ledger (`/admin/ledger` | aliases `/staff/ledger`, `/staff/senior-officer`)
- **Files:** `src/app/admin/ledger/page.tsx:1-5`, `src/app/staff/senior-officer/page.tsx:1-5`, `src/components/pages/admin/SanctionsLedgerView.tsx:1-574`
- **Purpose:** Senior officer financial console for sanctioning works estimates above ₹25,000, tracking estimate-to-actual variance, and reconciling contractor bills.
- **Guard:** `<AccessGate module="ledger">` (`senior_officer`, `admin`).
- **Data Sources:** `GET /api/grievances?limit=400`, `GET/POST /api/approvals` (`src/app/api/approvals/route.ts:5-130`), `GET /api/inspections` (`src/app/api/inspections/route.ts:5-50`), `GET/POST/PUT /api/ledger` (`src/app/api/ledger/route.ts:7-92`). **Simulated data flagged:** When `data/gov-store.json` `expenditures` is empty, `GET /api/ledger` synthesizes fake contractor rows (`Sahyadri Civil Contractors Pvt Ltd`, `BILL-2026-0X`, `Math.round(amt * 0.96)`, fallback `32000`, `src/app/api/ledger/route.ts:13-37`). Approvals write to Prisma `Approval`/`Complaint`; expenditures & quotes reside in `data/gov-store.json`.

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **4 Financial KPI Cards** (Pending Sanctions >₹25k, Total Sanctioned, Actual Billed, Variance) | Summarizes pending work-order estimates and sanctioned vs billed amounts. | Computed from `/api/grievances`, `/api/approvals`, and `/api/ledger` (`SanctionsLedgerView.tsx`). | `senior_officer`, `admin`. | **WORKING** |
| **3 View Tabs (`queue`, `variance`, `register`)** (Below KPIs) | Switches between pending approvals (>₹25k), estimate-vs-actual variance chart/table, and bill expenditure register. | Client state tab switcher (`SanctionsLedgerView.tsx`). | `senior_officer`, `admin`. | **WORKING** |
| **Sanction Queue Table & Review Button** (`queue` tab) | Lists complaints in `approval` / `pending_sanction` state and opens the inline financial review drawer. | Opens Review Drawer preloaded with `/api/inspections`, `/api/ledger` quotes, `/api/approvals` (`SanctionsLedgerView.tsx`). | `senior_officer`, `admin`. | **WORKING** |
| **Budget Head Selector (`defaultValue="4217-RD-07"`)** (Inside Review Drawer) | Shows municipal accounting head dropdown (`<GSelect>`) with hardcoded options and **no `value`/`onChange` binding or API submission**. | UI-only element; selected budget code is never sent in `POST /api/approvals` or `POST /api/ledger` (`SanctionsLedgerView.tsx`). | `senior_officer`, `admin`. | **PLACEHOLDER** |
| **Material Checklist Checkboxes** (Inside Review Drawer) | Lets officer tick off BOM materials from `inspection.materials` locally while reviewing. | Local React `checked` state only; never persisted (`SanctionsLedgerView.tsx`). | `senior_officer`, `admin`. | **PLACEHOLDER** |
| **Approve & Sanction / Return / Reject Buttons** (Review Drawer Footer) | Issues work order sanction, returns scope to JE, or rejects estimate with mandatory order remarks. | Calls `POST /api/approvals` (`src/app/api/approvals/route.ts:56-130`, `COMPLAINT_APPROVE`), `POST /api/ledger` if sanctioned (`src/app/api/ledger/route.ts:47-69`), and `logAudit` (`POST /api/audit`). | `senior_officer`, `admin` (`readOnly` excluded). | **WORKING** |
| **Actual Amount & Bill No Inputs (`onBlur` `saveActual`)** (`register` tab) | Saves billed actual expenditure and contractor bill number into `data/gov-store.json`. | Calls `PUT /api/ledger` on blur (`src/app/api/ledger/route.ts:71-92`, `COMPLAINT_APPROVE`). | `senior_officer`, `admin`. | **WORKING** |
| **Seeded Fallback Expenditure Rows** (`register` / `variance` tabs when store empty) | Populates table with synthetic vendor/bill numbers when `gov-store.json` `expenditures` is empty. | Generated on-the-fly by `GET /api/ledger` (`src/app/api/ledger/route.ts:13-37`). | `senior_officer`, `admin`. | **SIMULATED** |

---

### Page 8: Decision Audit & RTI Export (`/admin/audit` | alias `/staff/audit`)
- **Files:** `src/app/admin/audit/page.tsx:1-5`, `src/components/pages/admin/AuditRTIView.tsx:1-429`
- **Purpose:** Provides a tamper-evident SHA-256 hash-chained decision ledger (`HUMAN` vs `AI_SYSTEM`), global PII toggle, and RTI dossier print-PDF exporter.
- **Guard:** `<AccessGate module="audit">` (`senior_officer`, `admin`, `auditor`).
- **Data Sources:** `GET /api/audit?limit=300` (`src/app/api/audit/route.ts:10-73`, Prisma `AuditLog` with on-the-fly SHA-256 hash chain computed on read and hardcoded fallback `'10.24.0.14 (ULB Intranet)'` IP hint) + `GET /api/grievances?limit=400`.

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Global PII Masking Toggle** (Top control card) | Switches `maskPII` state so citizen names/phones in RTI exports and audit displays obey masking. | Updates `GovContext` `setMaskPII` (`AuditRTIView.tsx`). | `senior_officer`, `admin`, `auditor`. | **WORKING** |
| **4 Audit KPI Cards** (Total Entries, AI Decisions, Human Actions, Chain Integrity Status) | Displays row counts and verifies SHA-256 `prev_hash` -> `hash` continuity across returned log rows. | Computed client-side from `GET /api/audit?limit=300` (`src/app/api/audit/route.ts:10-73`). | `senior_officer`, `admin`, `auditor`. | **WORKING** |
| **RTI Dossier Case Selector & Print/PDF Button** (RTI Generator Card) | Opens a formatted printable browser window with masked/unmasked case history and audit trail. | Calls `window.open(...)` print view + `logAudit('RTI_DOSSIER_GENERATED')` -> `POST /api/audit` (`src/app/api/audit/route.ts:75-100`). | `senior_officer`, `admin`, `auditor`. | **WORKING** |
| **Audit Search Box, Actor Filter (`ALL`/`AI_SYSTEM`/`HUMAN`), Entity Filter** (Ledger Toolbar) | Filters audit ledger entries by keyword, actor type (`AI_SYSTEM` vs `HUMAN`), or entity type. | Client filter over fetched `GET /api/audit` rows (`AuditRTIView.tsx`). | `senior_officer`, `admin`, `auditor`. | **WORKING** |
| **SHA-256 Chained Decision Audit Ledger Table** (Bottom main table) | Shows chronological actor, action, entity ID, reasoning, truncated SHA-256 hashes, and IP hint. | Read-only display from `GET /api/audit` (`src/app/api/audit/route.ts:28-68`; note hashes and `prev_hash` are computed dynamically on `GET` rather than stored in Prisma). | `senior_officer`, `admin`, `auditor`. | **WORKING** |

---

### Page 9: Municipal Staff & RBAC (`/admin/staff` | alias `/staff/staff`)
- **Files:** `src/app/admin/staff/page.tsx:1-5`, `src/components/pages/admin/StaffRBACView.tsx:1-525`
- **Purpose:** Manages municipal staff directory, ward beat assignments, temporary leave charge handovers, RBAC module matrix inspection, and staff account creation.
- **Guard:** `<AccessGate module="staff">` (`supervisor`, `senior_officer`, `admin`).
- **Data Sources:** `GET/POST/PUT/DELETE /api/workforce` (`src/app/api/workforce/route.ts:7-97`, backed by `data/gov-store.json`: `beats`, `handovers`) + `MetaContext.staff` (`GET /api/meta`, `src/app/api/meta/route.ts:23-92`, reading Prisma `user`, `officer`, `departmentZone`, `department`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Create account Button & Modal (`AdminAccountForm`)** (Page header) | Opens official account creation modal to create a Prisma `User` (and `Officer` if field/supervisor). | Submits `POST /api/admin-accounts` (`src/app/api/admin-accounts/route.ts:6-55`, `ADMIN` only) + `logAudit` (`AdminAccountForm.tsx`). | Visible to `staff` roles (`supervisor`, `senior_officer`, `admin`), API restricts `POST` to `ADMIN`. | **WORKING** |
| **Temporary Charge Handover Banner & Active Toggle** (Top banner when handovers exist) | Highlights active officer leave delegations and lets supervisors mark a handover inactive. | Calls `PUT /api/workforce` (`{ id, active }`, `src/app/api/workforce/route.ts:60-77`, `requireRoles(['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER', 'ADMIN'])`). | `supervisor`, `senior_officer`, `admin`. | **WORKING** |
| **7 Role Filter Cards** (`clerk` .. `auditor`) | Filters the staff directory grid by municipal post (`MetaContext.staff`). | Client filter (`StaffRBACView.tsx`). | `supervisor`, `senior_officer`, `admin`. | **WORKING** |
| **Officer Directory Cards & Detail Drawer (`Ward Beat Mapping` + `Leave Handover Modal`)** (Main directory) | Assigns ward beat notes (`POST /api/workforce`) or creates temporary charge delegations (`kind: 'handover'`) in `gov-store.json`. | Calls `POST /api/workforce` (`src/app/api/workforce/route.ts:15-58`) + `logAudit()` (`POST /api/audit`). **Stored only in `gov-store.json` (`beats`/`handovers`), not used by Prisma complaint auto-routing.** | `supervisor`, `senior_officer`, `admin`. | **SIMULATED** (persists to `gov-store.json` for admin console display only; auto-routing reads Prisma `Officer` & `Department` instead) |
| **RBAC Permissions Matrix Table** (Lower card) | Displays `ROLES` x `MODULES` accessibility (`ROLE_ACCESS` from `src/lib/roles.ts`) as a static audit table. | Read-only matrix rendered from `src/lib/roles.ts` (`StaffRBACView.tsx`). | `supervisor`, `senior_officer`, `admin`. | **WORKING** |

---

### Page 10: Email Notifications & Officer Contacts (`/admin/emails`)
- **Files:** `src/app/admin/emails/page.tsx:1-5`, `src/components/pages/admin/EmailLogsView.tsx:1-759`
- **Purpose:** Configures department & officer notification emails with 24h verification links, sends manual alerts for flagged `needs_officer` cases, monitors daily/hourly SMTP caps, and retries failed email logs.
- **Guard:** `AdminShell` (`user.role !== 'CITIZEN'`). **No `<AccessGate>`**; strict `403` enforced on backend by `GET/POST /api/admin/emails` and `GET/PUT/POST /api/admin/officer-contacts` (`auth.user.role !== 'ADMIN'`).
- **Data Sources:** `GET/POST /api/admin/emails` (`src/app/api/admin/emails/route.ts:16-192`, reading/writing Prisma `EmailNotificationLog`), `GET/PUT/POST /api/admin/officer-contacts` (`src/app/api/admin/officer-contacts/route.ts:28-485`, reading/writing Prisma `Department`, `Officer`, `Complaint`, `AuditLog`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Email Mode Pill, Refresh & `Test Admin Email` Button** (Top bar) | Shows `SIMULATED` vs `REAL (SMTP)` mode, send-cap usage pills (Daily, Citizen/24h, Citizen/hr, Reg/hr), and sends a test email to `ADMIN_NOTIFICATION_EMAIL`. | Calls `POST /api/admin/emails` (`action: 'TEST_SEND'`, `src/app/api/admin/emails/route.ts:154-180`, `ADMIN` only). | `admin` (non-`ADMIN` gets `403` error). | **SIMULATED** when `EMAIL_MODE=simulated` / **WORKING** when `EMAIL_MODE=real` |
| **Department Officer Contacts Table (Name, Email, `VERIFIED`/`UNVERIFIED`/`NOT_CONFIGURED` Badge, `has_staff_account` Warning, `Save` & `Resend Verify`)** (Section 1) | Edits `Department.officer_name` and `Department.officer_email`, resets verification on email change, and dispatches a 24h SHA-256 verification link. | Calls `PUT`/`POST /api/admin/officer-contacts` (`targetType: 'department'`, `src/app/api/admin/officer-contacts/route.ts:183-339`, `ADMIN` only, writes `AuditLog`). Verification link hits `GET /api/officer-contacts/verify`. | `admin` only. | **WORKING** |
| **Direct Officer Contact Overrides Table (`configured_email`, `has_staff_account` Note, `Save` & `Resend Verify`)** (Section 2) | Configures individual `Officer.configured_email` overrides and triggers verification emails. | Calls `PUT`/`POST /api/admin/officer-contacts` (`targetType: 'officer'`, `src/app/api/admin/officer-contacts/route.ts:342-469`, `ADMIN` only). | `admin` only. | **WORKING** |
| **Flagged `Needs Officer` Complaints Panel & `Send Now` Button** (Section 3) | Lists open complaints flagged `needs_officer = true` and lets admin immediately email once a verified officer/department address exists. | Calls `POST /api/admin/emails` (`action: 'SEND_NOW'`, `src/app/api/admin/emails/route.ts:130-152`, `ADMIN` only). | `admin` only. | **WORKING** |
| **5 Delivery Status KPI Cards** (`TOTAL`, `SENT`, `SIMULATED`, `FAILED`, `SKIPPED_NO_OFFICER`) | Displays aggregate counts across `EmailNotificationLog` rows. | Populated by `prisma.emailNotificationLog.groupBy` (`src/app/api/admin/emails/route.ts:69-88`). | `admin` only. | **WORKING** |
| **Logs Filter Bar (`statusFilter`, `typeFilter`, `search`)** (Above delivery table) | Filters `EmailNotificationLog` rows by status (`ALL`, `SENT`, `SIMULATED`, `FAILED`, `PENDING`, `SKIPPED_NO_OFFICER`, `SKIPPED_NO_RECIPIENT`), event type, or search query. | Re-fetches `GET /api/admin/emails?status=...&type=...&q=...` (`src/app/api/admin/emails/route.ts:26-48`). | `admin` only. | **WORKING** |
| **Email Delivery Logs Table & `Retry` Button** (Bottom main table) | Shows masked/recipient email, CC, notification type, scrubbed error, attempt count, and retries failed/capped rows. | Clicking `Retry` calls `POST /api/admin/emails` (`action: 'RETRY'`, `src/app/api/admin/emails/route.ts:118-128`, `ADMIN` only) -> `EmailService.retryEmailByLogId`. | `admin` only. | **WORKING** |

---

## 4. Page-by-Page Inventory (Operations Section — Sidebar Order)

### Page 11: Agentic Tool Execution Console (`/staff/agentic-tools`)
- **Files:** `src/app/staff/agentic-tools/page.tsx:1-509`
- **Purpose:** Lets staff execute individual or chained Agent 06 backend tools (`RUN_PIPELINE`, `UPDATE_DB`, `ASSIGN`, `WEBHOOK`, `NOTIFICATION`) on active complaints and inspect tool logs.
- **Guard:** `AdminShell` (`user.role !== 'CITIZEN'`). **No `<AccessGate>`** (`ROLE_ACCESS` intends `desk_operator`, `supervisor`, `admin`, though all staff roles can load the page; `POST /api/agent/tools/execute` allows any non-`CITIZEN` session user).
- **Data Sources:** `GET /api/agent/tools/logs` (`src/app/api/agent/tools/logs/route.ts:8-71`), `POST /api/agent/tools/execute` (`src/app/api/agent/tools/execute/route.ts:7-180`). *(Note: `metrics.totalNotificationsDelivered` state is loaded into UI state but never displayed; WhatsApp/Webhook previews use simulated/static payloads.)*

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **DB Mutation & Autonomous Assignment Buttons (`UPDATE_DB`, `ASSIGN`)** (Top action bar) | Executes real Prisma complaint status transition (`TRIAGED`) or department officer auto-assignment on the target complaint. | Calls `POST /api/agent/tools/execute` (`src/app/api/agent/tools/execute/route.ts:62-109`, staff-only). | Visible to all staff; intended for `desk_operator`, `supervisor`, `admin`. | **WORKING** |
| **4-Tool Pipeline, Simulated Webhook & Multichannel Notification Buttons (`RUN_PIPELINE`, `WEBHOOK`, `NOTIFICATION`)** (Top action bar) | Runs the autonomous backend chain or triggers simulated webhook (`n8n`/mock) and simulated WhatsApp/Email `Notification` rows. | Calls `POST /api/agent/tools/execute` (`src/app/api/agent/tools/execute/route.ts:44-60, 111-155`, `toolDispatchWebhook` & `toolSendMultichannelNotification`). | Visible to all staff; backend allows non-`CITIZEN`. | **SIMULATED** (webhooks & `toolSendMultichannelNotification` write local DB log/notification rows labelled WhatsApp/Email without external delivery) |
| **Live Tool Execution Console List** (Center/left stream) | Shows persisted `AgentToolExecutionLog` and recent `ComplaintEvent` records with execution status. | Populated from `GET /api/agent/tools/logs` (`src/app/api/agent/tools/logs/route.ts:8-71`, `requireStaff`). | All staff (`AdminShell`). | **WORKING** |
| **Right-Pane WhatsApp Preview Card** (Right panel) | Displays a hardcoded illustrative WhatsApp template preview message. | Static template UI preview (`src/app/staff/agentic-tools/page.tsx`). | All staff (`AdminShell`). | **PLACEHOLDER** |
| **Right-Pane Webhook JSON Payload Preview** (Right panel) | Displays either the latest tool result payload or a default JSON sample for evaluator inspection. | Read-only `<pre>` viewer fed by action response / fallback JSON (`agentic-tools/page.tsx`). | All staff (`AdminShell`). | **SIMULATED** |

---

### Page 12: Walk-In & Phone CFC Intake (`/admin/clerk` | alias `/staff/clerk`)
- **Files:** `src/app/admin/clerk/page.tsx:1-5`, `src/components/pages/admin/ClerkDeskView.tsx:1-222`
- **Purpose:** Enables Citizen Facilitation Centre (CFC) clerks to log walk-in or telephone complaints on behalf of citizens and issue tracking tokens immediately.
- **Guard:** `<AccessGate module="clerk">` (`clerk`, `desk_operator`, `admin`).
- **Data Sources:** `useCases` (`GET /api/grievances`), `MetaContext` (`GET /api/meta`), `POST /api/grievances` (`src/app/api/grievances/route.ts:165-459`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Walk-In / Phone Intake Form** (Citizen name, phone, ward, category, priority, title, description, landmark, channel — left main panel) | Validates inputs and registers a new complaint in Prisma with `created_by` clerk metadata, auto-resolve check, and non-blocking emails. | Submits `POST /api/grievances` (`src/app/api/grievances/route.ts:165-459`, `requireAuth`) -> creates `Complaint`, `Event`, `StatusHistory`, `Notification`, `AuditLog`, webhooks, and emails. | `clerk`, `desk_operator`, `admin` (`readOnly` excluded). | **WORKING** |
| **Token Receipt Card & `Copy` Button** (Top right / post-submit banner) | Displays the generated `MH-MC-2026-XXXXX` token and copies it to clipboard for issuing to the citizen. | Calls `navigator.clipboard.writeText(token)` (`ClerkDeskView.tsx`). | `clerk`, `desk_operator`, `admin`. | **WORKING** |
| **Today's Walk-In Intake List (`todayIntake`)** (Right/bottom table) | Shows recent complaints logged on the current day (`GET /api/grievances`), with token links to `/admin/case/[id]`. | Reads `useCases` filtered by today's date (`ClerkDeskView.tsx`). | `clerk`, `desk_operator`, `admin`. | **WORKING** |

---

### Page 13: Grievance Desk Triage (`/admin/desk` | alias `/staff/grievance-desk`)
- **Files:** `src/app/admin/desk/page.tsx:1-5`, `src/components/pages/admin/GrievanceDeskView.tsx:1-190`
- **Purpose:** Triage queue where grievance desk operators classify newly registered complaints and route them to municipal departments or field engineers.
- **Guard:** `<AccessGate module="desk">` (`desk_operator`, `supervisor`, `admin`).
- **Data Sources:** `useCases` (`GET /api/grievances`), `MetaContext` (`/api/meta`), `PUT /api/grievances` (`src/app/api/grievances/route.ts:461-789`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **3 Queue Tabs (`Awaiting triage`, `Routed`, `All`)** (Top tab bar) | Filters complaints by registration/triage stage vs already routed cases. | Client state filter over `useCases` (`GrievanceDeskView.tsx`). | `desk_operator`, `supervisor`, `admin`. | **WORKING** |
| **Complaint Queue Rows & Token Links** (Main list) | Shows complaint priority, location, SLA, and links to full case file (`/admin/case/[id]`). | `<Link href="/admin/case/[id]">` (`GrievanceDeskView.tsx`). | `desk_operator`, `supervisor`, `admin`. | **WORKING** |
| **Route Button & Route Modal** (Department, Assigned Officer, Priority, Remarks — row action + modal) | Routes a complaint to a target department/officer, updates status, writes `AuditLog` + `ComplaintAssignment`, and dispatches assignment + citizen status emails. | Submits `PUT /api/grievances` (`src/app/api/grievances/route.ts:461-789`, `isStaffRole` check) + simulated webhooks + emails. | `desk_operator`, `supervisor`, `admin` (`readOnly` excluded). | **WORKING** |

---

### Page 14: Supervision & SLA Escalations (`/admin/supervisor` | alias `/staff/supervisor`)
- **Files:** `src/app/admin/supervisor/page.tsx:1-5`, `src/components/pages/admin/SupervisionView.tsx:1-218`
- **Purpose:** Supervisor console for tracking SLA-breached, at-risk, escalated, and work-completed grievances and issuing escalations, reassignments, or final resolutions.
- **Guard:** `<AccessGate module="supervisor">` (`supervisor`, `senior_officer`, `admin`).
- **Data Sources:** `useCases` (`GET /api/grievances`), `MetaContext` (`/api/meta`), `PUT /api/grievances` (`src/app/api/grievances/route.ts:461-789`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **4 Supervisor KPI `Stat` Cards** (Breached, At Risk <24h, Escalated, Ready to Resolve) | Summarizes department/ward SLA pressure counts. | Computed client-side from `useCases` (`SupervisionView.tsx`). | `supervisor`, `senior_officer`, `admin`. | **WORKING** |
| **5 Queue Filter Tabs (`breached`, `risk`, `escalated`, `ready`, `all`)** (Below KPIs) | Filters supervisor workload by SLA status and execution readiness. | Client tab filter (`SupervisionView.tsx`). | `supervisor`, `senior_officer`, `admin`. | **WORKING** |
| **Escalate / Assign to / Mark resolved Row Actions & Modals** (Table row buttons + action modals) | Updates status (`ESCALATED`, `ASSIGNED`, `RESOLUTION_REPORTED`), reassigns field officer, records history/audit, and triggers webhooks + citizen status/assignment emails. | Submits `PUT /api/grievances` (`src/app/api/grievances/route.ts:461-789`, `isStaffRole`). *(Note: UI lets supervisor mark resolved directly; sensitive cases enforce closure restriction only on `CLOSED` in `/api/complaints/[id]/status`, whereas `PUT /api/grievances` checks `isStaffRole` only.)* | `supervisor`, `senior_officer`, `admin` (`readOnly` excluded). | **WORKING** |

---

### Page 15: Field Officer Inspection & Works (`/admin/field` | alias `/staff/field-officer`)
- **Files:** `src/app/admin/field/page.tsx:1-5`, `src/components/pages/admin/FieldInspectionView.tsx:1-227`
- **Purpose:** Field Junior Engineer workbench to log site inspections with photographic evidence and cost estimates, resubmit revised scopes, and mark sanctioned works complete.
- **Guard:** `<AccessGate module="field">` (`supervisor`, `field_je`, `admin`, `senior_engineer`).
- **Data Sources:** `useCases` (`GET /api/grievances`), `POST /api/upload` (`src/app/api/upload/route.ts:6-27`), `POST /api/inspections` (`src/app/api/inspections/route.ts:52-132`), `PUT /api/grievances` (`src/app/api/grievances/route.ts:461-789`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **3 Workbench Tabs (`queue`, `revision`, `sanctioned`)** (Top bar) | Separates awaiting site visits, estimates returned for correction, and sanctioned works ready for completion. | Client filter over `useCases` (`FieldInspectionView.tsx`). | `supervisor`, `field_je`, `admin`. | **WORKING** |
| **Submit Site Inspection Modal & Evidence Upload** (Photo file input, severity, findings, estimated cost, materials, recommendation) | Validates and base64-encodes photo via `/api/upload`, creates `InspectionReport` + `ComplaintEvidence`, and moves status to `APPROVAL_PENDING` (>₹25k) or `ACTION_PLANNED` (<=₹25k). | Calls `POST /api/upload` (`src/app/api/upload/route.ts:6-27`, max 5MB JPEG/PNG/WEBP) then `POST /api/inspections` (`src/app/api/inspections/route.ts:52-132`, `COMPLAINT_INSPECT`). | `supervisor`, `field_je`, `admin`. | **WORKING** |
| **Mark Work Complete (`completeWork`) Button** (`sanctioned` tab) | Marks sanctioned field execution as `RESOLUTION_REPORTED`, triggering citizen verification email. | Calls `PUT /api/grievances` (`src/app/api/grievances/route.ts:461-789`, `status: 'resolved'`). | `supervisor`, `field_je`, `admin`. | **WORKING** |

---

### Page 16: Technical Estimate Review (`/admin/estimation` | alias `/staff/estimation`)
- **Files:** `src/app/admin/estimation/page.tsx:1-5`, `src/components/pages/admin/EstimateReviewView.tsx:1-202`
- **Purpose:** Pre-sanction engineering verification queue where submitted field estimates are technically recommended upward or sent back for revision.
- **Guard:** `<AccessGate module="estimation">` (`senior_officer`, `admin`).
- **Data Sources:** `GET /api/inspections?status=submitted` (`src/app/api/inspections/route.ts:5-50`), `GET /api/grievances?limit=300`, `POST /api/approvals` (`src/app/api/approvals/route.ts:56-130`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Submitted Estimates Queue Table** (Main list) | Pairs inspection reports in `ACTION_PLANNED` (`submitted`) status with grievance context, BOM, and cost estimate. | Reads `/api/inspections?status=submitted` + `/api/grievances?limit=300` (`EstimateReviewView.tsx`). | `senior_officer`, `admin`. | **WORKING** |
| **Recommend / Send back Modal & Action Buttons** (Row actions + modal) | Submits technical recommendation (`decision: 'recommended'` -> `APPROVAL_PENDING`) or returns for field correction (`decision: 'revise'` -> `INSPECTION_PENDING`). | Calls `POST /api/approvals` (`src/app/api/approvals/route.ts:56-130`, `COMPLAINT_APPROVE`). *(Note: `/api/approvals` does not call `EmailService.notifyCitizenStatusChange`.)* | `senior_officer`, `admin` (`readOnly` excluded). | **WORKING** |

---

## 5. Unlinked Admin & Staff Routes (Accessible via Links/Buttons, Not Sidebar)

### Route 17: Individual Case File Detail (`/admin/case/[id]`)
- **Files:** `src/app/admin/case/[id]/page.tsx:1-5`, `src/components/pages/admin/CaseFileView.tsx:1-440`
- **Purpose:** Unified deep-dive dossier for a single complaint showing citizen details (respecting PII mask), AI priority breakdown, explainability panel, stage timeline, inspections, approvals, feedback, internal notes, and email logs.
- **Guard:** `AdminShell` (`user.role !== 'CITIZEN'`). **No `<AccessGate>`** (accessible to all staff roles). **No sensitive-case RBAC block inside view** (`SecurityGuard.canAccessSensitiveDetails` restricts sensitive cases to `SENIOR_OFFICER`/`ADMIN`/`DEPARTMENT_SUPERVISOR`, but `GET /api/grievances?id=...` and `CaseFileView` return them to any `isStaffRole`, including `CFC_CLERK` and `FIELD_OFFICER`).
- **Data Sources:** `GET /api/grievances?id=...`, `GET/POST /api/events` (`src/app/api/events/route.ts:7-106`), `GET /api/inspections?grievance_id=...`, `GET /api/approvals?grievance_id=...`, `GET /api/feedback?grievance_id=...`, `GET /api/complaints/[id]/trace?view=OFFICER`, `GET/POST /api/admin/emails?complaint_id=...`.

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Case Header & KPI Cards** (Status, SLA, Department, Citizen Info with `maskPII`) | Displays citizen contact (masked when `maskPII=true`), category, priority, and SLA countdown. | Populated by `GET /api/grievances?id=...` (`CaseFileView.tsx`). | All staff (`AdminShell`). | **WORKING** |
| **Priority Score Breakdown Strip** (Below header) | Displays deterministic/AI urgency breakdown (`priority_score_breakdown`) computed by `queue-scoring.ts`. | Rendered from mapped grievance (`src/lib/prisma-mappers.ts:209-216`). | All staff (`AdminShell`). | **WORKING** |
| **Explainability Panel (`ExplainabilityPanel`)** (Collapsible/inline section) | Shows confidence vs threshold, policy rule ID, flags, retrieved precedents, auto-resolve verdict, and `AI_SYSTEM` logs. | Fed by `GET /api/complaints/[id]/trace?view=OFFICER` (`src/components/ExplainabilityPanel.tsx:55-291`). | All staff (`AdminShell`). | **WORKING** |
| **Stage Track (`StageTrack`), Event `TimelineList` & `Add note` Form** (Center column) | Visualizes progress stages, shows full event stream, and lets any staff member append an official note (`ComplaintEvent`). | `Add note` submits `POST /api/events` (`src/app/api/events/route.ts:60-106`, `requireAuth` + `isStaffRole`). | All staff (`AdminShell`); `readOnly` (`auditor`) cannot mutate if disabled. | **WORKING** |
| **Photo Evidence, Inspections, Approvals & Citizen Feedback Cards** (Side/lower panels) | Displays attached uploaded images, field inspection findings/estimates, sanction rulings, and citizen ratings/disputes (`gov-store.json` + Prisma). | Loaded via `/api/inspections`, `/api/approvals`, `/api/feedback` (`CaseFileView.tsx`). | All staff (`AdminShell`). | **WORKING** |
| **Email Notification Status Card (`Send Now` & `Retry` Buttons)** (Lower panel) | Lists per-complaint `EmailNotificationLog` rows and allows retrying failed sends or triggering officer assignment mail. | Loads `GET /api/admin/emails?complaint_id=...`; buttons call `POST /api/admin/emails` (`SEND_NOW` / `RETRY`, `ADMIN` only -> `403` for non-admin staff). | Card visible to all staff if component renders; backend restricts API to `ADMIN` only (`403` for non-`ADMIN`). | **WORKING** |

---

### Route 18: Root Incident Cluster Detail (`/staff/incidents/[id]`)
- **Files:** `src/app/staff/incidents/[id]/page.tsx:1-235`
- **Purpose:** Displays a clustered `RootIncident`, every linked individual citizen grievance token (demonstrating No-Silent-Drops), and multi-factor duplicate audit scores.
- **Guard:** **Neither `<AdminShell>` nor `<AccessGate>` is used** on this page! Unauthenticated/citizen visitors render the page frame and receive `401`/`403` from `GET /api/root-incidents` (`requireStaff`, `src/app/api/root-incidents/route.ts:14-15`).
- **Data Sources:** `GET /api/root-incidents?id=...` (`src/app/api/root-incidents/route.ts:13-53`), reading Prisma `RootIncident`, linked `Complaint`s (including `citizen.name`, `citizen.phone`), and `DuplicateCandidateReview`.

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **Root Incident Summary Header** (Top card) | Displays incident code, title, department, zone, and aggregate linked complaint count. | Loaded from `GET /api/root-incidents?id=...` (`src/app/staff/incidents/[id]/page.tsx`). | Staff-protected at API (`requireStaff`). | **WORKING** |
| **Linked Citizen Grievances List & Case/Trace Links** (Main list) | Lists each linked complaint token with links to `/citizen/complaints/[id]` and `/citizen/complaints/[id]/trace`. | Client `<Link>` navigation (`staff/incidents/[id]/page.tsx`). *(Note: Displays unmasked `citizen.name` and `citizen.phone` in API response regardless of global `maskPII` because page sits outside `AdminShell`/`GovContext`.)* | Staff-protected at API (`requireStaff`). | **WORKING** |
| **Duplicate Candidate Review Audit Cards** (Bottom panel) | Shows semantic, spatial, and temporal factor match scores for linked duplicate detections. | Rendered from `DuplicateCandidateReview` table via `/api/root-incidents` (`src/app/api/root-incidents/route.ts:44-50`). | Staff-protected at API (`requireStaff`). | **WORKING** |

---

### Route 19: Multi-Agent Studio Workbench (`/agents`)
- **Files:** `src/app/agents/page.tsx:1-940`
- **Purpose:** Evaluator workbench for testing Agent 1 (Intake) + Agent 2 (Policy Gate) + Agent 3 (Case Memory RAG) side-by-side with live confidence slider tuning and 1-click live DB lodging.
- **Guard:** `AdminShell` (`user.role !== 'CITIZEN'`). **No `<AccessGate>`**. Note backend `POST /api/ai/agent-workbench` (`src/app/api/ai/agent-workbench/route.ts:12`) has **no `requireStaff` or `requireAuth` check**, while `POST /api/complaints` requires auth.
- **Data Sources:** `POST /api/ai/agent-workbench` (`src/app/api/ai/agent-workbench/route.ts:12-274`), `POST /api/complaints` (`src/app/api/complaints/route.ts:131-337`).

| Item & Location | Purpose (1 Sentence) | Click / Change Handler & Backend | Role Visibility | Evidence |
|---|---|---|---|---|
| **1-Click Benchmark Test Preset Buttons** (Top banner) | Loads preset civic grievance test strings (routine and sensitive categories) and executes the 3-agent pipeline. | Calls `executePipeline(...)` -> `POST /api/ai/agent-workbench` (`src/app/agents/page.tsx:251-280`, `src/app/api/ai/agent-workbench/route.ts:12-274`). | All staff (`AdminShell`). | **WORKING** |
| **Input Form & `Run Agent 2 & 3 Pipeline` Button** (Text + Locality inputs — top form) | Runs Agent 1 extraction, Agent 2 category master gate, and Agent 3 RAG lookup for arbitrary text. | Submits `POST /api/ai/agent-workbench` (`src/app/agents/page.tsx:312-360`). | All staff (`AdminShell`). | **WORKING** |
| **`Official Lodge in Live Database` Button & Lodged Banner** (Action bar + banner) | Persists the currently evaluated grievance into live Prisma SQLite and provides a link to `/citizen/complaints/[id]/trace`. | Calls `POST /api/complaints` (`src/app/agents/page.tsx:363-395`, `src/app/api/complaints/route.ts:131-337`, `requireAuth`). | All staff (`AdminShell`). | **WORKING** |
| **Dynamic Confidence Threshold Slider (`0.60`–`0.99`)** (Inside Agent 2 panel) | Re-runs `POST /api/ai/agent-workbench` live to demonstrate routing to `HUMAN_REVIEW_REQUIRED` when confidence falls below threshold. | `onChange` triggers `executePipeline` (`src/app/agents/page.tsx:583-608`). | All staff (`AdminShell`). | **WORKING** |
| **3 Output View Tabs (`Agent 2 & 3 Side-by-Side`, `Chain of Thought`, `Raw Telemetry JSON`) + `Explainable Scoring Breakdown` Toggle** (Main workspace) | Inspects synthesized Field SOP plan, precedent scoring breakdown, statutory policy flags, CoT steps, and raw JSON telemetry. | Client view toggles over `workbench` response (`src/app/agents/page.tsx:468-940`). | All staff (`AdminShell`). | **WORKING** |

---

## 6. Cross-Checks

### A. Role Matrix (Every UI/Backend Role vs Admin Page & Action)

Legend: **RW** = Sidebar link visible + mutations allowed · **RO** = Read-only view / mutations disabled · **URL** = Hidden from sidebar (`ROLE_ACCESS`), but page lacks `<AccessGate>` so direct URL loads UI (API RBAC still applies) · **NO** = Blocked by `<AccessGate>` / `403`

| Page / Action | `clerk` (`CFC_CLERK`) | `desk_operator` (`GRIEVANCE_DESK_OPERATOR`) | `supervisor` (`DEPARTMENT_SUPERVISOR`) | `field_je` (`FIELD_OFFICER`) | `senior_officer` (`SENIOR_OFFICER`) | `admin` (`ADMIN`) | `auditor` (maps to `ADMIN` on creation) |
|---|---|---|---|---|---|---|---|
| `/admin` (`command`) | URL/RW | URL/RW | URL/RW | URL/RW | URL/RW | RW | RO |
| `/admin/grid` (`grid`) | RW | RW | RW | RW | RW | RW | RO |
| `/admin/charter` (`charter`) | NO | NO | RW (UI) / `403` API | NO | RW (UI) / `403` API | RW | RO |
| `/admin/ai` (`ai`) | NO | NO | NO | NO | NO | RW | RO |
| `/admin/agents-hub` (`agents_hub`) | URL | RW | RW | URL | RW | RW | RO |
| `/trace` (`trace`) | URL | URL | RW | URL | RW | RW | RO |
| `/admin/ledger` (`ledger`) | NO | NO | NO | NO | RW | RW | NO |
| `/admin/audit` (`audit`) | NO | NO | NO | NO | RW | RW | RO |
| `/admin/staff` (`staff`) | NO | NO | RW (API `ADMIN` for create acct) | NO | RW (API `ADMIN` for create acct) | RW | NO |
| `/admin/emails` (`emails`) | URL / `403` API | URL / `403` API | URL / `403` API | URL / `403` API | URL / `403` API | RW | NO |
| `/staff/agentic-tools` (`agentic`) | URL/RW | RW | RW | URL/RW | URL/RW | RW | URL |
| `/admin/clerk` (`clerk`) | RW | RW | NO | NO | NO | RW | NO |
| `/admin/desk` (`desk`) | NO | RW | RW | NO | NO | RW | NO |
| `/admin/supervisor` (`supervisor`) | NO | NO | RW | NO | RW | RW | NO |
| `/admin/field` (`field`) | NO | NO | RW | RW | NO | RW | NO |
| `/admin/estimation` (`estimation`) | NO | NO | NO | NO | RW | RW | NO |
| `/admin/case/[id]` (Unlinked) | URL/RW | URL/RW | URL/RW | URL/RW | URL/RW | RW | URL |
| `/staff/incidents/[id]` (Unlinked) | URL | URL | URL | URL | URL | URL | URL |
| `/agents` (Unlinked) | URL | URL | URL | URL | URL | URL | URL |

---

### B. Mutating & Email-Sending Admin Actions and Their Guards

| Action & UI Trigger | API Route & File | Auth & Role Guard | Confirmation Dialog? | Side Effects / Emails |
|---|---|---|---|---|
| **Create Staff Account** (`AdminAccountForm.tsx`) | `POST /api/admin-accounts` (`src/app/api/admin-accounts/route.ts:6-55`) | `requireRoles(req, ['ADMIN'])` | None (submits directly on form submit) | Creates Prisma `User` (`scrypt` hash) + optional `Officer`; logs `ACCOUNT_PROVISIONED` audit. |
| **Log Walk-In Complaint** (`ClerkDeskView.tsx`) | `POST /api/grievances` (`src/app/api/grievances/route.ts:165-459`) | `requireAuth(req)` | None | Creates `Complaint`, `Event`, `StatusHistory`, `Notification`, `AuditLog`; sends Admin, Officer & Citizen receipt emails + mock webhooks. |
| **Lodge Grievance from Studio** (`src/app/agents/page.tsx`) | `POST /api/complaints` (`src/app/api/complaints/route.ts:131-337`) | `requireAuth(req)` | None | Creates `Complaint`, `Event`, `StatusHistory`, `Notification`, `AuditLog`; sends Admin, Officer & Citizen receipt emails. |
| **Route / Bulk Reassign / Extend SLA / Escalate / Resolve** (`MasterGridView`, `GrievanceDeskView`, `SupervisionView`, `FieldInspectionView`) | `PUT /api/grievances` (`src/app/api/grievances/route.ts:461-789`) | `requireAuth(req)` + `isStaffRole` (`403` for citizens) | Uses inline action modals for single ops; **no confirm modal** on bulk bar | Updates `Complaint`, creates `ComplaintAssignment` / `StatusHistory` / `AuditLog`, dispatches mock webhooks, sends `ASSIGN_OFFICER` / `ASSIGN_DEPARTMENT` + `COMPLAINT_STATUS_CITIZEN` emails. |
| **Assign Officer** (API route `/assign`) | `POST /api/complaints/[id]/assign` (`src/app/api/complaints/[id]/assign/route.ts:7-257`) | `getAuthenticatedUser` + `hasPermission('COMPLAINT_ASSIGN')` | UI modal on Desk/Supervisor | Atomic `$transaction` with optimistic `updated_at` guard; sends `ASSIGN_OFFICER` + `COMPLAINT_STATUS_CITIZEN` emails + `IN_APP` notifications. |
| **Change Status** (`/status`) | `POST /api/complaints/[id]/status` (`src/app/api/complaints/[id]/status/route.ts:8-155`) | `getAuthenticatedUser` + `validateStateTransition` + `getAvailableNextStates` + sensitive `CLOSED` guard (`SENIOR_OFFICER`/`ADMIN`) | N/A | Updates status, writes history/event, sends `COMPLAINT_STATUS_CITIZEN` email. |
| **Submit Site Inspection** (`FieldInspectionView.tsx`) | `POST /api/inspections` (`src/app/api/inspections/route.ts:52-132`) | `requirePermission(req, 'COMPLAINT_INSPECT')` | Inside inspection modal | Creates `InspectionReport` + `ComplaintEvidence`; sets status `APPROVAL_PENDING` (>₹25k) or `ACTION_PLANNED`. |
| **Recommend / Sanction / Reject Estimate** (`EstimateReviewView`, `SanctionsLedgerView`, `SanctionDrawer`) | `POST /api/approvals` (`src/app/api/approvals/route.ts:56-130`) + `POST/PUT /api/ledger` (`src/app/api/ledger/route.ts:47-92`) | `requirePermission(req, 'COMPLAINT_APPROVE')` | Mandatory remark text >=5 chars inside modal/drawer; no separate confirmation alert | Creates `Approval`, updates `Complaint.status`, writes `gov-store.json` `expenditures`. *(Does not send citizen status email.)* |
| **Edit SLA Charter Tiers / Rules / Holidays** (`CitizenCharterView.tsx`) | `PUT/POST/DELETE /api/sla-rules` (`src/app/api/sla-rules/route.ts:40-122`) | `PUT`/`POST`: `requirePermission('CONFIG_MANAGE')`; **`DELETE`: NO AUTH GUARD** | None | Updates Prisma `ComplaintCategory` or `data/gov-store.json` (`tiers`, `holidays`). |
| **Update AI Settings, Keywords, RAG KB Docs** (`AIGovernanceView.tsx`) | `PUT/POST/DELETE /api/governance` (`src/app/api/governance/route.ts:17-119`) | `requirePermission(req, 'CONFIG_MANAGE')` | None | Writes `data/gov-store.json` only (`ai_settings`, `keywords`, `rag_documents`). |
| **Beat Mapping & Leave Handover** (`StaffRBACView.tsx`) | `POST/PUT/DELETE /api/workforce` (`src/app/api/workforce/route.ts:15-97`) | `requireRoles(['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER', 'ADMIN'])` | None | Writes `data/gov-store.json` (`beats`, `handovers`). |
| **Update Officer Contacts / Resend Verify** (`EmailLogsView.tsx`) | `PUT/POST /api/admin/officer-contacts` (`src/app/api/admin/officer-contacts/route.ts:183-485`) | `requireAuth` + `ADMIN` role only (`403`) | None | Saves `Department.officer_email` / `Officer.configured_email`, writes `AuditLog`, emails `OFFICER_VERIFY` link (24h SHA-256 token). |
| **Retry / Send Now / Test Admin Email** (`EmailLogsView.tsx`, `CaseFileView.tsx`) | `POST /api/admin/emails` (`src/app/api/admin/emails/route.ts:105-192`) | `requireAuth` + `ADMIN` role only (`403`) | None | Sends or retries email via `EmailService` (or records `SIMULATED` if `EMAIL_MODE !== 'real'`). |
| **Execute Autonomous Backend Tools** (`AgenticToolsPage`, `AgentsHubPage`) | `POST /api/agent/tools/execute` (`src/app/api/agent/tools/execute/route.ts:7-180`) | `getAuthenticatedUser` + `role !== 'CITIZEN'` | None | Mutates DB (`UPDATE_DB`, `ASSIGN`) and writes simulated webhook / notification rows (`WEBHOOK`, `NOTIFICATION`, `RUN_PIPELINE`). |
| **Pre-Emptive SLA Escalation** (`AgentsHubPage`) | `POST /api/sla-risks` (`src/app/api/sla-risks/route.ts:54-143`) | `verifyCronSecretHeader` (`CRON_SECRET`) OR `requireStaff` | None | Dispatches SLA risk alerts and escalations. |
| **Cascade Cluster Update** (`AgentsHubPage`) | `POST /api/root-incidents` (`src/app/api/root-incidents/route.ts:95-160`) | `requireStaff` | None | Updates all complaints in a `RootIncident` cluster and issues citizen `IN_APP` notifications. |
| **Add Case Note / Write Audit Entry** (`CaseFileView`, client `logAudit`) | `POST /api/events` (`src/app/api/events/route.ts:60-106`), `POST /api/audit` (`src/app/api/audit/route.ts:75-100`) | `requireAuth` + `isStaffRole` (events allow owner); `requireStaff` (audit) | None | Inserts `ComplaintEvent` or `AuditLog`. |

---

### C. Navigation vs Route Alignment

- **Missing / Empty Sidebar Pages:** `0` — every one of the `16` items in `MODULES` (`src/lib/roles.ts`) maps to an existing, populated `page.tsx`.
- **Unlinked Routes (exist on disk, no sidebar entry in `MODULES`):**
  1. `/admin/case/[id]` (`src/app/admin/case/[id]/page.tsx`) — linked internally from complaint tables/drawers.
  2. `/staff/incidents/[id]` (`src/app/staff/incidents/[id]/page.tsx`) — linked from agent hub clusters; notably omits `<AdminShell>`.
  3. `/agents` (`src/app/agents/page.tsx`) — linked from `/trace` header button (`Agent 2 & 3 Studio`).
  4. **14 `/staff/*` Duplicate Route Aliases** (`/staff/admin`, `/staff/grid`, `/staff/charter`, `/staff/ai`, `/staff/agents-hub`, `/staff/ledger`, `/staff/senior-officer`, `/staff/audit`, `/staff/staff`, `/staff/clerk`, `/staff/grievance-desk`, `/staff/supervisor`, `/staff/field-officer`, `/staff/estimation`) that render identical view components as `/admin/*`.

---

### D. Sensitive-Case & Citizen PII Exposure Risks

1. **Missing sensitive-case role restriction in `GET /api/grievances` & `/admin/case/[id]`:** `SecurityGuard.canAccessSensitiveDetails` (`src/lib/security.ts:39-42`) defines that sensitive/whistleblower cases should be limited to `SENIOR_OFFICER`, `ADMIN`, and `DEPARTMENT_SUPERVISOR`. However, `GET /api/grievances` (`src/app/api/grievances/route.ts:81-160`) returns all complaints—including `sensitive_flag: true` descriptions and citizen names/phones—to **every** `isStaffRole` caller (`CFC_CLERK`, `FIELD_OFFICER`, `GRIEVANCE_DESK_OPERATOR`), and `CaseFileView` has no `<AccessGate>`.
2. **Default Unmasked State & Local-Only `PII mask` Toggle:** `GovContext` `maskPII` only transforms display strings in React (`pii()` in `src/lib/gov.ts:114-117`); the full unmasked `citizen_name` and `citizen_phone` are already transmitted over the wire in `GET /api/grievances` and `GET /api/complaints`, and `/staff/incidents/[id]` (`src/app/api/root-incidents/route.ts:27-39`) renders citizen names/phones outside `AdminShell` without respecting `maskPII`.
3. **Public PII Exposure Risk in `GET /api/analytics` & Unauthenticated Config Endpoints:**
   - `GET /api/analytics` (`src/app/api/analytics/route.ts:8`) has **no `requireStaff` check** (exposes municipal aggregate metrics publicly).
   - `DELETE /api/sla-rules` (`src/app/api/sla-rules/route.ts:109-122`) has **no authentication or permission guard**, allowing unauthenticated holiday deletion in `gov-store.json`.
   - `POST /api/ai/intake` and `POST /api/ai/agent-workbench` lack `requireStaff` checks (accessible to any caller who hits those routes directly).
4. **Plaintext Temporary Password Display (`AdminAccountForm.tsx`):** Upon provisioning a new official, `AdminAccountForm` displays the created temporary password in plaintext on screen (low risk if one-time admin handoff, but visible over shoulder/screen sharing).
5. **Sensitive Case Deletion/Resolution Guards Inconsistent:** `/api/complaints/[id]/status` blocks non-senior/admin from setting `CLOSED` on sensitive cases (`route.ts:56-61`), whereas `PUT /api/grievances` only checks `isStaffRole` without a sensitive-case closure guard (`route.ts:471-579`).

---

## 7. Summary & Final Inventory Counts

### End-to-End Admin Capabilities (10 Lines)
An authenticated `ADMIN` user has full visibility across all 16 sidebar modules and 3 unlinked deep-dive/studio views, plus 14 legacy `/staff/*` route aliases. End to end, an admin can intake walk-in/AI complaints (`ClerkDeskView`, `/agents`), triage and bulk-route grievances (`GrievanceDeskView`, `MasterGridView`), monitor ward/department SLAs and trigger pre-emptive escalations (`CommandCenterView`, `SupervisionView`, `AgentsHubPage`), inspect AI Chain-of-Thought decision traces (`GlobalTraceHubPage`, `CaseFileView`), execute Agent 06 backend tools (`AgenticToolsPage`), review field inspections and sanction >₹25,000 work orders (`FieldInspectionView`, `EstimateReviewView`, `SanctionsLedgerView`), configure SLA charters and AI keyword guardrails (`CitizenCharterView`, `AIGovernanceView`), audit SHA-256 logs and print RTI dossiers (`AuditRTIView`), manage staff accounts/RBAC (`StaffRBACView`), and configure verified officer email contacts, inspect delivery caps, and retry failed emails (`EmailLogsView`).

### Verified Counts
- **Routes on disk:** `33` (`15` `/admin/**`, `16` `/staff/**`, `/trace`, `/agents`)
- **Distinct Admin/Staff Views Inventoried:** `19` (`16` sidebar modules + `3` unlinked routes) + `1` shared shell (`AdminShell` / `AdminAccountForm`)
- **Total Inventoried UI Items:** `105`
  - **WORKING:** `92`
  - **SIMULATED:** `8` *(Ward GIS `WARD_GEO` coords; simulated RAG document chunk indexer in `gov-store.json`; Agent 06 webhook/multichannel notifications x3 across Hub & Tool Console + JSON sample preview; simulated fallback contractor expenditures in `GET /api/ledger`; beat/handover mappings stored in `gov-store.json`; `Test Admin Email` in default `EMAIL_MODE=simulated`)*
  - **PLACEHOLDER:** `5` *(`AdminShell` `Live` status pill; `AIGovernanceView` locked/informational guardrail cards; `SanctionsLedgerView` unbound `Budget Head` dropdown & local-only material checklist checkboxes; `AgenticToolsPage` static WhatsApp template card)*
  - **UNVERIFIED:** `0`

**Verification Confirmation:** Read-only audit complete. Zero source files, `.env`, Prisma schemas, SQLite databases, configurations, or tests were modified. Only `docs/ADMIN_PORTAL_INVENTORY.md` was created.
