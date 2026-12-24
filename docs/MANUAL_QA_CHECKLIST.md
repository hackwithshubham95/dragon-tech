# JanSahayak AI — Manual Browser & UI QA Checklist (Task P4)

> **Automated Browser Subagent Status:** `NOT RUN` (`DevToolsActivePort ENOENT` — Chrome remote debugging not active at `AppData\Local\Google\Chrome\User Data\DevToolsActivePort`).
> Run through the checklist below manually in Chrome/Edge before final submission demo.

## Pre-Check Setup (Safe Local Demo Mode)
1. Temporarily set `DEMO_MODE="true"` in `.env` (remember to switch back to `"false"` for production).
2. Run `npm run dev` and open `http://localhost:3000`.

---

## 1. Multilingual Switching, Reload Persistence & Zero Untranslated Keys
- [ ] First visit opens `/` in **English (`EN`)** with no raw translation key strings visible.
- [ ] Switch navbar language selector to **मराठी (`MR`)** -> UI, hero, cards, and chatbot drawer update without refresh.
- [ ] Press `F5` (reload) -> Marathi persists via `localStorage.js_lang === 'mr'`.
- [ ] Switch to **हिंदी (`HI`)** -> reload (`F5`) -> Hindi persists (`js_lang === 'hi'`), then switch back to **English (`EN`)**.

## 2. Voice Input & Unsupported / Error Behaviour
- [ ] Open the bottom-right floating AI Chatbot widget on `/` (and `/citizen/chat`).
- [ ] In **EN / MR / HI**, trigger voice input (`SpeechRecognition` follows `en-IN` / `mr-IN` / `hi-IN`).
- [ ] In an unsupported browser (e.g., Firefox) or with microphone permission denied, verify `[data-testid="voice-error-banner"]` displays clearly in the active language and **never injects fake sample text**.

## 3. Core Jury Scenarios + Confirm / Dispute Reopen Loop
- [ ] **Scenario 1 (Routine Auto-Resolve):** Sign in at `/login` as `citizen@jansahayak.gov.in` (`demo123`) -> file `"My birth certificate application #BC-2026-881 has been delayed beyond normal portal turnaround time at Ward 4 CFC counter."` -> verify status becomes `CITIZEN_NOTIFIED`, `"AI-generated, not verified"` badge renders, and `ComplaintRoadmapChart` highlights **Stage 9/10 (`Resolved / Citizen Notified`)** on `/g/[id]` and `/citizen/complaints/[id]/trace`.
- [ ] **Dispute & Reopen:** On `/g/[id]`, submit a dispute with reason `"Spelling mistake on certificate"` -> verify case transitions to `REOPENED` (`reopen_count = 1`) and `ComplaintRoadmapChart` moves to **Stage 8/10 (`Reopened`)**.
- [ ] **Scenario 2 (Sensitive Held):** File a sensitive harassment/bribery complaint -> verify status holds at `HUMAN_REVIEW_REQUIRED` and `ComplaintRoadmapChart` highlights **Stage 3/10 (`Human Review Gate`)**.
- [ ] **Scenario 3 (Duplicates & SLA Escalation):** Submit two complaints for the same burst pipe -> sign in as Senior Officer / Admin (`senior@jansahayak.gov.in` / `demo123`) -> inspect `/admin/grid`, `/admin/desk`, and `/admin/agents-hub` (confirm both citizen tokens preserved under shared `RootIncident`, Priority Score `40/35/25`, and `SLA_ESCALATION [SIMULATED]`).

## 4. `ComplaintRoadmapChart` & Second-Citizen Token Isolation (`/my`, `/track`, `/g/[id]`, Trace)
- [ ] Verify `ComplaintRoadmapChart` renders cleanly and switches labels across **EN / MR / HI** on `/g/[id]`, `/my`, `/track`, and `/citizen/complaints/[id]/trace`.
- [ ] Copy a Citizen 1 token (e.g. `MH-MC-2026-DEMO-01`), sign out, and sign in as **Citizen 2** (`sunita.citizen@jansahayak.gov.in` / `demo123`).
- [ ] Open `/my` -> verify Citizen 2 sees **only Citizen 2's own cases** and `Preview Chart:` selector lists no Citizen 1 tokens.
- [ ] Open `/track` -> search `MH-MC-2026-DEMO-01` and partial string `MH-MC` -> verify **"No records found"** (`0` Citizen 1 cases leaked), then search Citizen 2's own exact token and verify `ComplaintRoadmapChart` renders cleanly.

## 5. Responsive Viewport Layout (`1280x800` & `390x844`)
- [ ] Inspect `/`, `/login`, `/my`, `/track`, `/g/[id]`, `/citizen/complaints/[id]/trace`, and `/admin/emails` at desktop (`1280x800`) and mobile (`390x844`) in DevTools Device Toolbar — confirm mobile stepper cards on `ComplaintRoadmapChart` stack cleanly with zero horizontal overflow or button overlap.
