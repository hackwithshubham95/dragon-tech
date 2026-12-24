# JanSahayak AI — 4-Scenario Live Jury Demo Script (2–5 Minutes)

**Pre-Demo Setup (`DEMO_MODE=true` local demo):**
1. Ensure local database is seeded (`node prisma/seed.js` & `node prisma/import-synthetic-dataset.js --apply`) and start the app (`npm run dev`).
2. Open `http://localhost:3000` in English (`EN`), verify the floating bottom-right AI Chatbot widget, and have a second tab logged in as Supervisor / Senior Officer on `/admin/desk` and `/trace`.
3. Mention explicitly during the demo whether AI extraction is running on `Live Gemini` (when a valid `AIza...` key is loaded) or `MockAiProvider (Deterministic Fallback)`.

---

## Scenario 1 (45s): Routine Non-Field Case Safely Auto-Resolved (`C013`)
1. On `/` (or `/citizen/chat`), open the **AI Chatbot** (or switch UI language to **Marathi (`मराठी`)** / **Hindi (`हिंदी`)** and verify chatbot & welcome card update immediately without page refresh).
2. Submit a routine administrative request:
   - *"My birth certificate application #BC-2026-881 has been delayed beyond normal portal turnaround time at Ward 4 CFC counter."*
3. Highlight the **Citizen Confirmation Gate** card: AI shows extracted category (`C013` Delayed Certificate), confidence vs threshold, provider badge, and `"AI-generated, not verified"` notice before writing to DB.
4. Click **Confirm & Submit**. Point out:
   - `AUTO_RESOLVE_V1` evaluates all 7 safety conditions (`master_allows_auto_resolution`, `not_sensitive`, `not_identity_hiding`, `no_ai_failure`, `confidence >= threshold`, `no_cost_field_contractor_approval`, `no_safety_or_legal_flag`).
   - Because all 7 pass, the case transitions strictly via `AI_SYSTEM` to **`CITIZEN_NOTIFIED`** (never jumping to `CLOSED`), creates an unverified `ResolutionReport`, and records `AUTO_RESOLVED` simulated webhook + T3 `AI_SYSTEM` audit logs.
   - Open `/trace` (or `/citizen/complaints/[id]/trace`) to show the 10-step **Live Complaint Update Chart (`ComplaintRoadmapChart`)** highlighting Stage 9/10, the green `AUTO_RESOLVE_V1` 7-condition breakdown in `ExplainabilityPanel`, PII masking in `Public Masked` mode, and A2A Langfuse hop status on `/admin/agents-hub`.

---

## Scenario 2 (45s): Sensitive Case Held for Mandatory Human Review (`C017` / `C030`)
1. Submit a sensitive grievance via Chatbot or `/new`:
   - *"एस.टी. स्टँड परिसरात संध्याकाळी महिला सुरक्षा आणि छेडछाड तक्रार — तातडीने कारवाई करा."* (or bribery/harassment grievance).
2. Confirm registration and show the result:
   - **Policy Gate (`POLICY_SENSITIVE_HOLD`):** Sets `sensitive_flag=true`, `identity_protection_flag=true`, and status **`HUMAN_REVIEW_REQUIRED`**.
   - **Auto-Resolve Rejected:** Show `AUTO_RESOLVE_V1` verdict (`Blocked` on `not_sensitive`, `not_identity_hiding`, `master_allows_auto_resolution`).
   - **No Unauthorized Leakage:** Note that unauthenticated `/api/complaints/[id]/trace` requests to sensitive cases return `401 Unauthorized`, and no officer auto-assignment occurs without human review.

---

## Scenario 3 (60s): Duplicate Clustering, Priority Independence & SLA Escalation
1. Register two grievances describing the same water trunk pipe burst at **Ward 7 Station Chowk** under two different citizen accounts.
2. Open `/admin/desk` (or `/admin/grid`) and point out:
   - **No Silent Drops:** Each citizen retains their own unique complaint token (`MH-MC-2026-xxxxx`), linked together under a shared `RootIncident` (`#INC-...`) badge.
   - **Transparent Priority Formula:** Show the Officer Queue card displaying `Priority Score: XX/100 (Sev | Urg | Pop)` (`100 x (0.40*severity + 0.35*urgency + 0.25*affected_population)`), proving adding duplicates or upvotes does **not** inflate priority.
3. Open **SLA Risk Radar** (`/staff/agents-hub` or trigger `POST /api/sla-risks` with `action: "RUN_MONITORING"`) to show proactive breach prediction, chronic pattern detection, and the idempotent **`SLA_ESCALATION` [SIMULATED]** webhook log in `/admin/audit?actor=AI_SYSTEM`.

---

## Scenario 4 (45s): Citizen Dispute Reopens Case (`CITIZEN_NOTIFIED` / `CLOSED` -> `REOPENED`)
1. Open the citizen's Complaint Detail page (`/g/[id]` or `/citizen/complaints/[id]`) for the Scenario 1 resolved case.
2. First click **Confirm Resolution** -> case moves to `CLOSED` with `COMPLAINT_CLOSED` simulated webhook.
3. Next simulate dissatisfaction: enter a dispute reason in the **Confirm or Dispute** card (e.g., *"Birth certificate PDF still contains spelling error"*) and click **Dispute & Reopen**:
   - Case transitions cleanly through `validateStateTransition` to **`REOPENED`** (`reopen_count = 1`), extends SLA deadline by 48h, creates `ComplaintStatusHistory`, `ComplaintEvent`, simulated `Notification`, `AuditLog` (`CITIZEN_DISPUTE_REOPEN`), and dispatches **`COMPLAINT_REOPENED`** simulated webhook.
   - Note that disputing a *sensitive* case automatically routes `REOPENED -> HUMAN_REVIEW_REQUIRED` and opens a new pending `HumanReview` task.
