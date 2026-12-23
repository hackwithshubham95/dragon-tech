# JanSahayak AI — Langfuse Public Traces Checklist

> **Synthetic Data Only:** Run all traced demo scenarios strictly with synthetic complaints (`@example.invalid` / `@jansahayak.gov.in` test users, no real citizen phone/email/IDs). Ensure `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, and `LANGFUSE_BASE_URL` are set in `.env` (never in `.env.example`) before generating live traces.

## Pre-Publish Checklist
- [ ] Confirm `GET /api/observability` (as authenticated staff) shows `langfuse.configured: true`
- [ ] Verify PII masking (`SecurityGuard.redactPiiText` / `[REDACTED_SENSITIVE_PII]` / `[REDACTED_SENSITIVE_CASE]`) on span inputs/outputs in Langfuse UI
- [ ] Confirm `provider_mode` (`GEMINI_LIVE` / `MOCK_FALLBACK` / `MOCK_EXPLICIT`) appears in trace metadata
- [ ] Toggle each completed trace to **Public** inside the Langfuse dashboard and paste its public URL below

---

## Scenario 1: Routine Non-Field Case Auto-Resolved (`AUTO_RESOLVE_V1`)
- **Suggested Synthetic Input:** `"My birth certificate application #BC-2026-881 has been delayed beyond normal portal turnaround time at Ward 4 CFC counter."`
- **Trace Correlation ID:** `(pending live trace)`
- **Provider Mode Recorded (`GEMINI_LIVE` / `MOCK_FALLBACK`):** `(pending live trace)`
- **Public Langfuse Trace URL:** ` `
- **Verified Checks:**
  - [ ] No raw phone, email, Aadhaar/PAN, or identity PII visible in Langfuse spans
  - [ ] Case transitions only to `CITIZEN_NOTIFIED` (never `CLOSED`) with unverified resolution notice

---

## Scenario 2: Sensitive / Identity-Hiding Case Held for Human Review
- **Suggested Synthetic Input:** `"एस.टी. स्टँड परिसरात संध्याकाळी महिला सुरक्षा आणि छेडछाड तक्रार — तातडीने कारवाई करा."`
- **Trace Correlation ID:** `(pending live trace)`
- **Provider Mode Recorded (`GEMINI_LIVE` / `MOCK_FALLBACK`):** `(pending live trace)`
- **Public Langfuse Trace URL:** ` `
- **Verified Checks:**
  - [ ] `sensitive_redacted: true` in metadata and sensitive text replaced with `[REDACTED_SENSITIVE_CASE]`
  - [ ] Initial status held at `HUMAN_REVIEW_REQUIRED` and `AUTO_RESOLVE_V1` rejected

---

## Scenario 3: Duplicate Clustering (`RootIncident`) or SLA Escalation
- **Suggested Synthetic Input:** Two synthetic citizen complaints for `"Burst main water supply pipe flooding Ward 7 Station Chowk"` followed by SLA monitoring (`POST /api/sla-risks`)
- **Trace Correlation ID:** `(pending live trace)`
- **Provider Mode Recorded (`GEMINI_LIVE` / `MOCK_FALLBACK`):** `(pending live trace)`
- **Public Langfuse Trace URL:** ` `
- **Verified Checks:**
  - [ ] Separate citizen tokens preserved (no silent merges/drops) linked under a shared `RootIncident`
  - [ ] Proactive `SLA_ESCALATION` (simulated) hop and no raw citizen PII in spans
