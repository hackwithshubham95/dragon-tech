# JanSahayak AI — Dataset vs Admin Portal Alignment Review (Report Only)

**Scope & Constraints:** Strictly read-only review comparing the HackFusion 4.0 synthetic dataset (`data/`) against the JanSahayak AI portal, APIs, and agent services (`src/`, `prisma/`). Zero code, config, tests, migrations, `.env`, `prisma/dev.db`, or `data/gov-store.json` were modified; no imports or external requests were executed.

---

## Step 1 — Dataset Location & Verified Measurements

### Dataset Files Located
1. `data/department_directory.csv` — **20 rows** (`VERIFIED`)
2. `data/grievance_category_master.csv` — **30 rows** (`VERIFIED`)
3. `data/mock_grievance_history.csv` — **800 rows** (`VERIFIED`)
4. `data/README_dataset_notes.txt` (40 lines) & `data/HackFusion_Dataset_Guide.pdf` (3 pages) (`VERIFIED`)

### Computed Dataset Metrics (`VERIFIED` from CSV files as of `2026-12-26`)
| Metric | Reference Value (Prompt) | Verified Value (Computed) | Difference / Exact Breakdown |
|---|---:|---:|---|
| History total rows | 800 | **800** | None (`GRV-00001`..`GRV-00800`; `submission_date`: `2024-01-06` to `2026-10-30`) |
| Category master rows | 30 | **30** | None (`C001`..`C030`; `5` sensitive+identity_hiding, `25` routine) |
| Department directory rows | 20 | **20** | None (`D001`..`D020`; all domains `@example.invalid`, `is_real_contact=False`) |
| Status counts | — | **Submitted: 84 · In Progress: 220 · Resolved: 202 · Closed: 294** | Exact breakdown across 4 statuses |
| Open vs Resolved/Closed | 304 open / 496 done | **304 open / 496 resolved+closed** | None (`84 + 220 = 304`; `202 + 294 = 496`) |
| Sensitive / Identity-hiding | 127 (0 AI-closed) | **127 sensitive (0 AI-closed)** | None (`identity_hiding=True` is also `127`; resolved sensitive rows all use `resolution_actor=HUMAN_OFFICER`) |
| AI auto-closed | 93 | **93** | None (`ai_auto_closed=True`, `resolution_actor=AI_SYSTEM_DEMO`; remaining actors: `403` `HUMAN_OFFICER`, `304` `NOT_RESOLVED`) |
| Open cases overdue as of `2026-12-26` | 304 / 304 | **304 / 304 (100%)** | None (`max(submission_date)=2026-10-30`, 57 days before `2026-12-26`, max `sla_days` is 7) |
| SLA compliance (`resolution_date - submission_date <= sla_days`) | 172 / 496 | **172 / 496 (34.7%)** | None (`324` late; `0` missing `resolution_date`; avg resolution duration `6.93` days = `166.3h`) |
| Geography | 16 talukas, 51 localities | **16 talukas, 51 localities** | None (`0` ward codes, `0` lat/lng coordinates) |
| Directory departments used | 19 of 20 | **19 of 20** | None (`D009` *Women and Child Development Department* has `0` history rows and `0` category master rows) |

---

## Step 2 — How the Portal Uses the Dataset Today

- **Prisma Tables & Seeding (`VERIFIED`):** `prisma/import-synthetic-dataset.js:101-292` (called by `prisma/seed.js:6,1538`) and `src/lib/services/dataset-importer.ts:1-453` load the three CSVs into `DepartmentDirectory`, `GrievanceCategoryMaster`, and `MockGrievanceHistory` (`prisma/schema.prisma:503-575`). `data/gov-store.json` (`src/lib/gov-store.ts:1-308`) stores unrelated UI/demo settings (`tiers`, `holidays`, `ai_settings`, `rag_documents`, `keywords`, `beats`, `handovers`, `quotes`, `expenditures`, `feedbacks`, `announcements`, `upvotes`).
- **API & UI Consumers (`VERIFIED`):**
  - `GET /api/dataset` (`src/app/api/dataset/route.ts:9-129`) & `GET /api/grievances/history` (`src/app/api/grievances/history/route.ts:7-56`) & `GET /api/categories` (`src/app/api/categories/route.ts:6-40`) & `GET /api/departments` (`src/app/api/departments/route.ts:6-38`) serve the 3 CSV tables to `AgentsHubPage` (`src/app/staff/agents-hub/page.tsx:338-378,832-910`).
  - **Command Center, Master Grid, `/api/analytics`, Officer Workload, and Active SLA Queues do NOT read `MockGrievanceHistory`:** They query only the live `Complaint` / `Officer` / `Department` tables (`src/app/api/analytics/route.ts:10-25`, `src/app/api/grievances/route.ts:116-142`, `src/app/api/meta/route.ts:26-49`), which `prisma/seed.js:1100-1536` populates with 30 seeded complaints + 5 scenario complaints across 5 municipal departments (`SWM`, `SAN`, `WTR`, `PWD`, `ELE`).
  - **Where the 800 history rows ARE used:** Strictly as **RAG supporting evidence & historical benchmarks** in `RagCaseMemoryService` (`src/lib/services/rag-service.ts:334,433`), `DuplicateService` (`src/lib/services/duplicate-service.ts:311-319,544-568`), and `SlaRiskService.buildHistoricalBenchmarkMap` / `getHistoricalSlaAnalysis` (`src/lib/services/sla-risk-service.ts:151-190,912-985`).
- **"As-of date" & Shared Table (`VERIFIED`):** `MockGrievanceHistory` does **not** share the `Complaint` table (separate Prisma model). There is **no** application-wide `"as-of date"` concept (`missing`): `GET /api/analytics` (`src/app/api/analytics/route.ts:29`) and `SlaRiskService.analyzeComplaintSla` (`src/lib/services/sla-risk-service.ts:241`) compute SLA aging relative to wall-clock `Date.now()`.

---

## Step 3 — Area-by-Area Detailed Comparison

### A. Dashboard Counts by Type, Status & Geography
- **Dataset usable:** `category_id`, `category`, `subcategory`, `department_id`, `status` (`Submitted`, `In Progress`, `Resolved`, `Closed`), `broad_location_taluka`, `broad_location_locality`, `submission_date`, `resolution_date`, `sla_days` (`VERIFIED`).
- **Missing from dataset:** Ward numbers/polygons, intermediate workflow states (`TRIAGED`, `HUMAN_REVIEW_REQUIRED`, `INSPECTION_PENDING`, `ACTION_PLANNED`, `APPROVAL_PENDING`, `WORK_ASSIGNED`, `WAITING_FOR_CITIZEN_INFORMATION`, `ESCALATED`, `REOPENED`, `CANCELLED_WITH_REASON`).
- **Portal now (`VERIFIED`):** `CommandCenterView` (`src/components/pages/admin/CommandCenterView.tsx:100-149,210-270`) and `GET /api/analytics` (`src/app/api/analytics/route.ts:31-185`) count live `Complaint` rows mapped via `mapPrismaStatusToUi` + `mapPrismaStatusToStage` (`src/lib/prisma-mappers.ts:8-61`), while `MasterGridView` (`src/components/pages/admin/MasterGridView.tsx:387-413`) filters across the 19 `REDRESSAL_STATES` (`src/lib/gov.ts:12-32`). `EmailService` groups citizen statuses into 8 buckets (`src/lib/services/email-service.ts:1321-1331`).
- **Status Mapping Table & Gaps:**

| Dataset `status` (Count) | Portal `Complaint.status` (Prisma) | Portal UI `status` / `stage` (`prisma-mappers.ts`) | Portal `REDRESSAL_STATES` (`gov.ts`) | Citizen Email Bucket (`email-service.ts`) | Gap |
|---|---|---|---|---|---|
| `Submitted` (84) | `REGISTERED`, `DRAFT` | `open` / `registered` | `LODGED`, `ACKNOWLEDGED` | Skipped (`IN_PROGRESS` covered by receipt) | Dataset lacks `HUMAN_REVIEW_REQUIRED`, `TRIAGED`, `WAITING_FOR_CITIZEN_INFORMATION` |
| `In Progress` (220) | `TRIAGED`, `ASSIGNED`, `INSPECTION_PENDING`, `ACTION_PLANNED`, `APPROVAL_PENDING`, `WORK_ASSIGNED`, `VERIFICATION_PENDING`, `WAITING_FOR_EXTERNAL_AGENCY` (+ `ESCALATED`/`REOPENED` when active) | `in_progress` (or `escalated` for `ESCALATED`/`REOPENED`) | `TRIAGED`, `DUPLICATE_MERGED`, `HUMAN_REVIEW`, `WARD_ASSIGNED`, `INSPECTION_PENDING`, `INSPECTION_DONE`, `ESTIMATE_SUBMITTED`, `APPROVAL_PENDING`, `SANCTIONED`, `RETURNED_FOR_CORRECTION`, `WORK_ASSIGNED`, `WORK_IN_PROGRESS`, `ESCALATED`, `REOPENED` | `IN_PROGRESS`, `ASSIGNED_DEPARTMENT`, `INFO_REQUESTED`, `ESCALATED`, `REOPENED` | Dataset collapses 14 operational sub-states into 1 `"In Progress"` label |
| `Resolved` (202) | `RESOLUTION_REPORTED`, `CITIZEN_NOTIFIED` | `resolved` / `resolved` | `RESOLUTION_REPORTED`, `CITIZEN_VERIFICATION` | `RESOLVED` | Matches 1:1 to awaiting citizen confirmation |
| `Closed` (294) | `CLOSED` (and `CANCELLED_WITH_REASON` = `rejected`) | `closed` / `closed` | `CLOSED` (and no dataset equivalent for `CANCELLED`) | `CLOSED`, `CANCELLED` | Dataset has no `CANCELLED` / `REJECTED` distinction |

- **Problems & Fix:** History statuses cannot exercise 14 of the 19 admin states (estimates, sanctions, human review, info requests, reopened, escalated). Keep `MockGrievanceHistory` strictly separate as benchmark/RAG data and keep workflow states in synthetic `Complaint` fixtures.

### B. Ward Map
- **Dataset usable:** `broad_location_taluka` (16), `broad_location_locality` (51).
- **Missing:** Ward IDs, boundaries, GPS `lat`/`lng`.
- **Portal now (`VERIFIED`):** `WARD_GEO` (`src/lib/gov.ts:132-147`) hardcodes static `%` canvas coordinates for `W-01..08` and `WARD-01..06`. `CommandCenterView.tsx:318-396` places pins from live `analytics.byWard` filtered by `mapDept`; clicking a pin selects the ward (`setPin`) AND opens an inline queue box listing up to 6 open complaints (`selectedCases`, clickable `<Link href="/admin/case/${c.id}">`). **Risk:** `CommandCenterView` has no `<AccessGate>` and `GET /api/grievances` sends `sensitive_flag=true` titles/locations to all `isStaffRole` users including clerks/JEs (`src/app/api/grievances/route.ts:61-160`).
- **Recommended Fix:** Render a taluka/locality heatmap list or SVG grid keyed to real `DepartmentZone` / `broad_location_taluka` counts without fabricated GPS coordinates; redact sensitive case titles/locations for junior roles on `/api/grievances` and `/admin` pin queue.

### C. Officer Workload
- **Dataset usable:** `department_id` (`D001`–`D020`, 19 populated) and `GrievanceCategoryMaster.default_assignee` (`"<Dept> - Duty Officer (Demo)"`, 19 generic placeholders).
- **Missing:** Named officers, individual officer IDs, reassignments, caseload per person (`mock_grievance_history.csv` has no assignee column at all).
- **Portal now (`VERIFIED`):** Computed from live Prisma `Complaint` + `Officer` (`status notIn ['CLOSED', 'CANCELLED_WITH_REASON']`) in `GET /api/meta` (`src/app/api/meta/route.ts:42-81`) and `SlaRiskService.getDepartmentBottlenecks` (`src/lib/services/sla-risk-service.ts:830-843`); displayed as `s.active_cases` in `StaffRBACView.tsx:325,466,476`, `MasterGridView.tsx:683`, and `GrievanceDeskView.tsx:164`. Beats & leave handovers live only in `gov-store.json` (`src/app/api/workforce/route.ts:15-77`) and do not affect routing.
- **Recommended Fix:** Keep workload strictly on Prisma `Complaint` + `ComplaintAssignment` + `Officer`; never derive officer counts from `MockGrievanceHistory`.

### D. Officer Performance & Hardcoded Fallbacks in `analytics/route.ts`
- **Computable from dataset (department/category level only):** Resolution days (`6.93`d / `166.3h`), SLA rate (`172/496 = 34.7%`), `ai_auto_closed` (`93`), feedback counts (`Satisfied: 101`, `Partially satisfied: 146`, `Not satisfied: 124`, `No feedback received: 125`, `Not yet provided: 304`).
- **Missing from dataset:** Per-officer attribution, `reopened`, `escalated`, numeric star ratings (`citizen_feedback` is text only).
- **Verified Mismatches (`src/app/api/analytics/route.ts` vs Dataset CSV):**

| Metric | Portal Fallback (`analytics/route.ts`) | Dataset CSV Value (`VERIFIED`) | Discrepancy |
|---|---|---|---|
| `slaCompliance` | `88`% (`line 52` when `doneCases.length === 0`) | **34.7%** (`172 / 496`) | Hardcoded fallback is **+53.3 pts** higher than dataset |
| `avgResolutionHours` | `28`h (`line 59` when `resHours.length === 0`) | **166.3h** (`6.93` days) | Hardcoded fallback is **5.9x lower** than dataset |
| `satisfaction` | `4.3` (`line 124` when `gov-store.feedbacks` empty) | **Missing numeric score** (text labels only: 101/146/124) | No mapping from `citizen_feedback` text exists anywhere in `src/` (`VERIFIED`) |
| `deptSlaMap` (`line 99`) | `SWM: 24, SAN: 24, WTR: 12, PWD: 48, ELE: 12` (hrs) | Master CSV: `D001 PWD: 120–168h`, `D002 WTR: 48–120h`, `D003 SWM/SAN: 48–96h`, `D005 ELE: 24–120h` | Portal department baseline SLAs are **2x–10x shorter** than `GrievanceCategoryMaster` (`sla_days`) |
| `deltas` (`line 175`) | `{ lodged: 8, closed: 12 }` | Computed live vs prior weekly diff missing | Percentage trends hardcoded (`8%`, `12%`) |

- **Recommended Fix:** Remove hardcoded `88`, `28`, `4.3`, `deltas`, and `deptSlaMap` fallbacks in `analytics/route.ts`; return `null` (rendered `"—"` in UI) when `0` cases exist, and read department SLA targets from `ComplaintCategory` / `GrievanceCategoryMaster`.

### E. Other Workflow Features
- **Dataset evidence (`VERIFIED`):** Dataset contains **zero** records or fields for `REQUEST_INFO`, `REOPENED`, signed-in officer filters, periodic cron monitoring, or `ESCALATED`.
- **Portal now (`VERIFIED`):**
  - *Request Information:* No staff UI button (`0` callers in `src/`); backend `POST /api/human-review/[id]/action` (`route.ts:138-147`) -> `ControlledToolActions.requestMoreInformation` (`tool-actions.ts:439-492`) + `EmailService` `INFO_REQUESTED` (`email-service.ts:1572`).
  - *Reopened:* Supported in `POST /api/feedback` (`feedback/route.ts:74-235`), KPI card (`CommandCenterView.tsx:260-268`), `REDRESSAL_STATES` chip (`MasterGridView.tsx:387-413`), and Supervision `escalated` tab (`prisma-mappers.ts:18-20`). No dedicated reopened queue page.
  - *Signed-in Officer Filter:* `GET /api/complaints?assigned_officer_id=...` (`complaints/route.ts:21,66`) exists on backend only; no staff UI filters by logged-in officer (`FieldInspectionView.tsx:17-35`).
  - *Automatic SLA Scheduler vs Manual:* **Not manual-only** — `SlaRiskService.ensurePeriodicMonitoringStarted()` (`sla-risk-service.ts:796-819`) starts a 5-min in-process `setInterval` (`DISABLE_SLA_SCHEDULER='true'` disables) triggered by `GET /api/sla-risks` (`route.ts:36`) and `CaseOrchestrator.confirmAndRegister` (`case-orchestrator.ts:256`); `POST /api/sla-risks` (`route.ts:13-28,56-124`) also supports external cron via `CRON_SECRET`.
  - *Escalation:* Manual via `SupervisionView.tsx:62-71` (`PUT /api/grievances`) + `human-review/[id]/action` (`L148-156`) + automated via `SlaRiskService.triggerPreemptiveEscalations` (`sla-risk-service.ts:986-1012`).

### F. Policy Checks Against Dataset
- **Source of Truth (`VERIFIED`):** `PolicyService.evaluatePolicy` (`src/lib/services/policy-service.ts:276-441`) queries `GrievanceCategoryMaster` dynamically for `sensitive`, `identity_hiding`, `auto_resolution_allowed`, `sla_days`, `default_priority` rather than hardcoding sensitive category IDs. (Note: `CATEGORY_KEYWORD_HINTS` lines 78–130 are matching hints only, not policy overrides.)
- **5 Sensitive Categories (`C010`, `C017`, `C018`, `C026`, `C030`):** All 5 have `sensitive=True`, `identity_hiding=True`, `auto_resolution_allowed=False` (`VERIFIED`). In `PolicyService` (`L496-515`), `CaseOrchestrator` (`L579-646`), and `evaluateSafeAutoResolve` (`src/lib/services/auto-resolve.ts:90-147`), they unconditionally route to `HUMAN_REVIEW_REQUIRED` and cannot auto-close.
- **`C027` (`Disaster Management` — `Localised flooding / storm damage`):** Dataset has `sensitive=False, identity_hiding=False, default_priority='CRITICAL', sla_days=1, auto_resolution_allowed=True`. In the portal: `PolicyService` (`L539-545`) sees `priority === 'CRITICAL'` and enforces `mandatoryHumanReview = true` (`RULE-SAFETY-01`, status `HUMAN_REVIEW_REQUIRED`, `auto_routing_allowed = false`), AND `evaluateSafeAutoResolve` blocks auto-resolve via `PHYSICAL_FIELD_CATEGORIES.has('C027')` (`auto-resolve.ts:42`) + `no_safety_or_legal_flag` — honoring `C027`'s `policy_note` ("closure must follow configured policy and human/customer confirmation") without misflagging it `sensitive=true`.
- **Junior Role Exposure (`VERIFIED`):** **Gap exists.** `SecurityGuard.canAccessSensitiveDetails` (`src/lib/security.ts:40-42`) restricts sensitive cases to `SENIOR_OFFICER`, `ADMIN`, and `DEPARTMENT_SUPERVISOR`, yet `GET /api/grievances` (`src/app/api/grievances/route.ts:61-160`) returns all `sensitive_flag=true` descriptions, locations, and citizen PII to `CFC_CLERK` and `FIELD_OFFICER`, and `CaseFileView` lacks `<AccessGate>`.

### G. Department Directory (`.invalid` Emails, Webhooks & `D009`)
- **`.invalid` Emails & Mock Webhooks (`VERIFIED`):** All 20 directory rows use `@example.invalid` and `MOCK-WEBHOOK-D001..D020`. `EmailService.notifyAssignment` (`src/lib/services/email-service.ts:1767`) uses only verified admin-configured `Officer.configured_email` / `Department.officer_email`, never `DepartmentDirectory.contact_email_demo` or `Department.contact_email`, and `isSyntheticNonRoutableEmail` (`L108-113`) blocks `.invalid`/`.example`/`.test`/`.local`/`@jansahayak.gov.in`. `AgentToolExecutor.toolDispatchWebhook` (`src/lib/services/agent-tool-executor.ts:690-765`) records `SIMULATED_MOCK_ACK` with `mock_webhook_id` unless `N8N_WEBHOOK_URL`/`ZAPIER_WEBHOOK_URL` env vars are explicitly set.
- **Empty State / Mapping Defect for `D009` (`VERIFIED`):** `D009` (*Women and Child Development Department*) has `0` history rows and `0` category master rows (`C017`/`C018` use `D017`/`D018`). `GET /api/grievances/history?department_id=D009` returns `{ total_matching: 0, count: 0, records: [] }` (`src/app/api/grievances/history/route.ts:30-55`); `AgentsHubPage` renders no explicit empty-state message when `historyRows` is empty (`staff/agents-hub/page.tsx:850-865`). **Routing Defect:** `MASTER_DEPT_TO_CODE['D009']` in `src/lib/services/fk-resolver.ts:20` (and `AiChatbot.tsx:503`) maps `D009` to **`'SWM'` (Solid Waste Management)** — which would misroute Women & Child complaints to garbage crews if `D009` were ever referenced.

### H. Duplicates (`166` Multi-Row Groups)
- **Dataset structure (`VERIFIED`):** `166` unique `(category_id, broad_location_locality)` pairs appear `>1` time in `mock_grievance_history.csv` (max group size `4`, total `227` candidate pairs across `2024-01-06`..`2026-10-30`).
- **How `DuplicateService.detectDuplicates` works (`VERIFIED`):** `src/lib/services/duplicate-service.ts:292-540` evaluates **active `Complaint` rows** within a `timeWindowDays` window (default `14` days) using weighted scoring: semantic (`0..0.28`, Gemini embeddings or trilingual n-grams/concepts), geo (`0..0.28`, Haversine distance or locality/ward token Jaccard with ward-only cap `0.05`), temporal (`0..0.12`), category (`0..0.16`), dept compatibility (`0..0.08`), and keywords (`0..0.08`). Thresholds: `possible >= 0.40`, `strong >= 0.65`, `veryStrong >= 0.85`.
- **What it flags on this data (`VERIFIED`):** Only **`9` of the `166` groups (`9` of `227` pairs)** fall within a `14`-day temporal window of each other. Additionally, `detectDuplicates` queries `mockGrievanceHistory` only for top-5 `historical_duplicates` supporting items (`hScore >= 0.55`, lines `311-319,544-568`) and **never** groups historical rows into `RootIncident`. If imported as live `Complaint` rows, only those `9` temporally close pairs (assuming sufficient text similarity to clear `0.65` with geo `0.28` + category `0.16` + dept `0.08` + temporal `0.03–0.12`) would become strong duplicate candidates; the remaining `157` groups fall outside `14` days.

---

## Step 4 — Synthesis Tables, Traps, Synthetic Fixture Plan & Top 10 Fixes

### 1. Area Comparison Matrix

| Area | Dataset Usable | Missing | Portal Now | Gap | Fix | Evidence (`file:line`) | Status |
|---|---|---|---|---|---|---|---|
| **A. Dashboard counts & status** | 4 statuses, category, dept, dates, sla_days | Wards, 15 intermediate states | Queries 35 live `Complaint` rows; maps 19 states & 4 UI statuses | History doesn't exercise human review, estimate, sanction, reopen | Keep CSVs as RAG/benchmarks; add synthetic workflow fixture | `analytics/route.ts:10-185`, `gov.ts:12-32`, `prisma-mappers.ts:8-61` | **VERIFIED** |
| **B. Ward map** | 16 talukas, 51 localities | Ward IDs, polygons, lat/lng | Hardcoded `WARD_GEO` canvas `%` for live wards; pin opens <=6 cases | Fake coordinates; junior roles can read sensitive cases via pin queue | Use taluka/locality table or real zones; redact sensitive cases | `gov.ts:132-147`, `CommandCenterView.tsx:100-149,318-396`, `grievances/route.ts:61-160` | **VERIFIED** |
| **C. Officer workload** | `department_id`, generic `default_assignee` | Named officers, officer IDs | Live `Complaint` count per `Officer` in `/api/meta` & `SlaRiskService` | Beats/handovers in `gov-store.json` ignored by routing | Drive workload solely from Prisma `Officer` & `ComplaintAssignment` | `meta/route.ts:42-81`, `workforce/route.ts:15-77`, `StaffRBACView.tsx:325,466` | **VERIFIED** |
| **D. Officer performance** | Dept resolution days (`6.93d`), SLA (`34.7%`), text feedback | Per-officer data, reopened, numeric score | `analytics/route.ts` uses hardcoded `88%`, `28h`, `4.3`, `deptSlaMap`, `deltas` | Massive mismatches (`88%` vs `34.7%`, `28h` vs `166.3h`, SLA hrs mismatch) | Remove hardcoded fallbacks (show `"—"` when null); sync SLAs with master | `analytics/route.ts:52,59,99,124,175`, `dataset/route.ts:9-129` | **VERIFIED** |
| **E. Workflow features** | None (0 reopened/escalated/info-req) | All 5 operational workflows | `REQUEST_INFO` API-only; no "my assigned" UI; 5-min SLA scheduler exists | Missing staff UIs for `REQUEST_INFO`, "my assigned", dedicated reopened tab | Complete Task 13/14 UIs & add `REQUEST_INFO` / `assigned_to_me` controls | `human-review/[id]/action/route.ts:138-147`, `sla-risk-service.ts:796-819`, `complaints/route.ts:21,66` | **VERIFIED** |
| **F. Policy checks** | Master `sensitive`, `identity_hiding`, `auto_resolution_allowed` | Explicit C027 field-check note in CSV | Dynamic master read; 5 sensitive -> HR; C027 CRITICAL -> HR + blocked | Sensitive cases visible to clerks/JEs on `GET /api/grievances` & `/admin/case/[id]` | Enforce `SecurityGuard.canAccessSensitiveDetails` on API & redact for junior roles | `policy-service.ts:276-545`, `auto-resolve.ts:42,90-147`, `security.ts:40-42` | **VERIFIED** |
| **G. Dept directory & D009** | `.invalid` emails, `MOCK-WEBHOOK-D001..20` | Operational emails; D009 categories/history | `.invalid` never emailed; `mock_webhook_id` simulated unless env URL set | `D009` mapped to `SWM` in `fk-resolver.ts`; empty state blank in Hub | Fix `D009` mapping (or add WCD dept) & add empty state note in Hub | `email-service.ts:108-113,1767`, `agent-tool-executor.ts:690-765`, `fk-resolver.ts:20` | **VERIFIED** |
| **H. Duplicates** | 166 `(category, locality)` groups (max 4) | Fine street/lat-lng & timestamps in CSV | 14-day multi-factor detector on `Complaint` + top-5 RAG evidence | Only 9 of 166 groups fall within 14d window; history never clusters | Keep 14d window for live incidents; expose CSV groups only as recurrence | `duplicate-service.ts:292-568`, `root-incidents/route.ts:13-87` | **VERIFIED** |

### 2. Traps to Avoid
1. **Trap 1 — Importing 800 history rows into the live `Complaint` queue:** As of `2026-12-26`, **all 304 open rows (`100%`) become immediately overdue** (`submission_date` ends `2026-10-30`), flooding every SLA alarm and Command Center counter.
2. **Trap 2 — Citing dataset SLA compliance next to `analytics/route.ts` fallback KPIs:** Dataset resolved SLA rate is **`34.7%` (`172/496`)** with **`166.3h` (`6.93d`)** avg resolution, whereas `analytics/route.ts` falls back to **`88%`** and **`28h`** if live rows lack resolved cases.
3. **Trap 3 — Comparing department SLA health without checking `deptSlaMap`:** `analytics/route.ts` scores depts against `12h–48h` (`deptSlaMap`), while `GrievanceCategoryMaster` grants **`24h–168h`** (`1–7 days`).
4. **Trap 4 — Converting `citizen_feedback` strings to star ratings:** The dataset has only text labels (`Satisfied`, `Partially satisfied`, `Not satisfied`, `No feedback received`, `Not yet provided`), whereas the UI KPI defaults to hardcoded **`4.3`**.
5. **Trap 5 — Assuming the 166 duplicate groups match live clustering:** Across a 3-year span (`2024–2026`), only **`9` of `166`** groups fall inside the 14-day `DuplicateService` window.
6. **Trap 6 — Treating `D009` as unroutable/validly mapped:** `D009` (*Women & Child Development*) has 0 history/category rows AND silently maps to **`SWM` (Solid Waste Management)** in `fk-resolver.ts:20`.
7. **Trap 7 — Assuming sensitive complaints are hidden from clerks/JEs:** They route safely to `HUMAN_REVIEW_REQUIRED`, but `GET /api/grievances` still exposes full details to every `isStaffRole` user.

### 3. Proposed SYNTHETIC Test Fixture Plan (Description Only — No Files Created)
- **Labeling & Isolation:** Store strictly in an isolated test helper (e.g., `tests/fixtures/` or inline inside isolated temp-DB tests via `tests/test-db-helper.js`, never seeded into production `prisma/dev.db`), tagged `[SYNTHETIC_TEST]` with non-routable `@example.invalid` / `@test.local` addresses.
- **Anchor `asOfDate`:** Pin fixture timestamps relative to an explicit injected `asOf` clock (e.g. `2026-12-26T12:00:00Z`) passed into evaluation helpers (`nowMs`) so overdue vs within-SLA assertions remain deterministic forever.
- **Labelled Test Entities:**
  - `2` active departments (e.g. `WTR`, `PWD`) + `1` zero-case control department, `3` labelled test officers (1 with verified contact + staff user, 1 unverified, 1 zero-complaint empty officer) + `1` `AUDITOR` test user + `1` junior (`CFC_CLERK`) user.
  - Per-officer complaint set linked via real `ComplaintAssignment` + `ComplaintStatusHistory`:
    - `2` resolved within SLA (`created_at = asOf - 20h`, `updated_at = asOf - 5h`, `sla_deadline = asOf + 4h`)
    - `1` resolved late (`created_at = asOf - 60h`, `updated_at = asOf - 2h`, `sla_deadline = asOf - 12h`)
    - `2` open (1 pending `ASSIGNED`, 1 past `sla_deadline` overdue)
    - `1` `REOPENED` (with `reopen_count = 1` and `ComplaintStatusHistory` transition `RESOLUTION_REPORTED -> REOPENED`)
    - `1` `ESCALATED` (`status = 'ESCALATED'`, `SlaRiskAlert` OPEN)
    - `1` `sensitive_flag = true` assigned complaint (`C017` pattern) to verify junior/auditor redaction (`token`, `status`, SLA only)
    - `1` unassigned open complaint (`assigned_officer_id = null`) for department/unassigned totals.

### 4. Top 10 Fixes Ranked by Demo Risk

| Rank | Fix | Risk Addressed | Effort |
|---:|---|---|---|
| 1 | Enforce `SecurityGuard.canAccessSensitiveDetails` & Task 13 sensitive-case redaction in `GET /api/grievances` & `/admin/case/[id]` | Stops junior staff (`clerk`, `field_je`) & `auditor` from reading whistleblower/harassment details | **Medium** |
| 2 | Add real `AUDITOR` backend role support in `permissions.ts`, `server-auth.ts`, `prisma-mappers.ts` (stop mapping `auditor -> ADMIN`) | Prevents read-only Auditor logins from gaining `ADMIN` powers on APIs | **Small** |
| 3 | Add `requirePermission('CONFIG_MANAGE')` to `DELETE /api/sla-rules` and `requireStaff` to `GET /api/analytics` | Closes unauthenticated holiday deletion and public internal-analytics endpoints | **Small** |
| 4 | Remove hardcoded fallbacks (`88`, `28`, `4.3`, `deltas`, `deptSlaMap`) in `src/app/api/analytics/route.ts`; return `null` (`"—"`) and read real category SLAs | Stops Command Center from showing fake 88%/28h/4.3 numbers when queues change | **Small** |
| 5 | Fix `D009` (`Women & Child Development`) mapping in `fk-resolver.ts:20` & `AiChatbot.tsx:503` (stop mapping to `SWM`) + add empty-state UI for `D009` in `AgentsHubPage` | Prevents misrouting sensitive welfare issues to Solid Waste & fixes blank table state | **Small** |
| 6 | Add `<AccessGate>` to unguarded admin views (`/admin`, `/admin/emails`, `/admin/agents-hub`, `/trace`, `/staff/agentic-tools`, `/agents`, `/admin/case/[id]`) + `<AdminShell>` on `/staff/incidents/[id]` | Stops hidden-sidebar roles from loading gated UI screens via direct URL | **Small** |
| 7 | Implement Task 14 `/admin/officers` (`GET /api/admin/officer-performance`) with real SQL/Prisma metrics & `"—"` empty states | Provides true per-officer resolution, overdue, reopened & SLA % accountability | **Medium** |
| 8 | Add UI controls for `"My assigned complaints"` filter (passing `assigned_officer_id`) and `"Request Information"` (`POST /api/human-review/[id]/action`) | Closes the broken UX loop where `WAITING_FOR_CITIZEN_INFORMATION` & officer filter only exist on backend | **Medium** |
| 9 | Remove fake fallback contractor expenditures in `GET /api/ledger` & wire/remove unbound Budget Head & BOM checkboxes in `SanctionsLedgerView` / `SanctionDrawer` | Eliminates simulated vendor/bill numbers (`BILL-2026-0X`) & dead drawer inputs during financial demos | **Small** |
| 10 | Label `WARD_GEO` schematic map clearly as zone schematic (or aggregate by `DepartmentZone`/taluka) & persist RAG KB / workforce beats cleanly or mark them demo-only | Eliminates misleading static ward coordinates and `gov-store.json` split-brain with Prisma | **Large** |

### 5. Read-Only Confirmation
Nothing except `docs/DATASET_PORTAL_REVIEW.md` was created. Zero source code, config, tests, migrations, `.env`, `prisma/dev.db`, `data/gov-store.json`, or emails were touched or triggered.
