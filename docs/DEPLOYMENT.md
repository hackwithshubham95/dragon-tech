# JanSahayak AI — Deployment Preparation & Hosting Guide (T14)

> **Status Summary:** External scheduler `CRON_SECRET` endpoint authentication is **IMPLEMENTED** in `src/app/api/sla-risks/route.ts`. PostgreSQL (`Neon`) shared schema/data migration and `data/gov-store.json` PostgreSQL model migration (`portal-store.ts`) are **IMPLEMENTED**. External object-storage upload for base64 photos remains **NOT IMPLEMENTED** in this repository.

---

## 1. Required Production Environment Variables

Configure these in your hosting platform secret manager (never commit `.env`):

| Variable | Required in Prod? | Purpose / Safe Setting |
|---|---|---|
| `DATABASE_URL` | **Yes** | PostgreSQL connection URI (e.g. `postgresql://user:pass@host:5432/jansahayak?schema=public`). |
| `SESSION_SECRET` | **Yes** | Random 32+ byte secret (`openssl rand -hex 32`). Required in `NODE_ENV=production` with no fallback. |
| `DEMO_MODE` | **Yes** | Must be `"false"` in production. Disables automatic citizen login, one-click role switching, and demo password hints. |
| `CRON_SECRET` | **Yes** (if scheduled) | Random 24+ byte secret sent by external cron via `x-cron-secret` or `Authorization: Bearer <CRON_SECRET>` to `POST /api/sla-risks`. |
| `GEMINI_API_KEY` | Recommended | Live Google Gemini key (`AIza...`). Without a valid key, extraction falls back visibly to `MockAiProvider` & routes cases to human review. |
| `GEMINI_MODEL` | Yes | Official active Gemini model ID (default: `gemini-3.6-flash`). Invalid/retired models fail visibly. |
| `EMBEDDING_MODEL` | Yes | Active Gemini embedding model (default: `gemini-embedding-2`; retired `text-embedding-004` is blocked). |
| `AI_CONFIDENCE_THRESHOLD` | Optional | Default `0.75`; overridden at runtime by `/admin/ai` settings in `gov-store.json`. |
| `JUDGE_EMAIL` / `JUDGE_PASSWORD` / `JUDGE_ROLE` | Optional | Seeded evaluator accounts without hardcoded repository credentials (`JUDGE_ACCOUNTS_JSON` also supported). |
| `N8N_WEBHOOK_URL` / `ZAPIER_WEBHOOK_URL` / `WEBHOOK_SECRET` | Optional | Leave unset in demo/staging to keep all webhooks strictly `SIMULATED`. |

---

## 2. Database Migration & PostgreSQL Parity

`prisma/schema.prisma` now targets **PostgreSQL** (with `directUrl = env("DIRECT_URL")`), `prisma/migrations/0_init_postgresql/` holds the PostgreSQL baseline migration, and `prisma/schema.sqlite.prisma` preserves the SQLite schema for isolated local test suites.

**Current State (`IMPLEMENTED` for Neon PostgreSQL):**
- Active application runtime connects to Neon PostgreSQL via pooled `DATABASE_URL` and direct `DIRECT_URL` (`connect_timeout=30` added automatically in `src/lib/prisma.ts`).
- `scripts/migrate-sqlite-to-pg.js` provides repeatable strict transfer + field-by-field parity verification from SQLite snapshots.
- All `data/gov-store.json` sections run on PostgreSQL models via `src/lib/portal-store.ts` when `DATABASE_URL` is PostgreSQL.

---

## 3. Ephemeral Filesystem & Photo Storage Considerations

Hosting platforms with ephemeral or read-only containers (e.g. Vercel Serverless, Cloud Run without persistent volumes) are ready for shared DB/governance persistence, with binary photo storage deferred:

1. **`data/gov-store.json` Migration (`IMPLEMENTED` on PostgreSQL):** Replaced on PostgreSQL by the 12 portal Prisma models via `src/lib/portal-store.ts` (keeping local `gov-store.json` fallback only on isolated SQLite tests).
2. **Evidence Photo Storage (`NOT IMPLEMENTED`):** Currently uploaded complaint/inspection photos are stored inline as base64 data URLs (`file_url`) or local paths. In production, upload binary assets to S3 / GCS / Cloudflare R2 via pre-signed URLs and persist only CDN object keys in `ComplaintEvidence`.

---

## 4. External SLA Monitoring Scheduler Setup

Invoke `POST /api/sla-risks` every 15 minutes from an external cron runner (GitHub Actions, Vercel Cron, Cloud Scheduler, or systemd timer):

```bash
curl -X POST https://<your-domain>/api/sla-risks \
  -H "Content-Type: application/json" \
  -H "x-cron-secret: $CRON_SECRET" \
  -d '{"action":"RUN_MONITORING"}'
```

- Uses constant-time HMAC/buffer comparison (`crypto.timingSafeEqual`).
- Records `MonitoringRun` with `trigger_type: "SCHEDULED"`.
- Preserves existing `requireStaff(req)` authentication for UI operators and rejects cron attempts on human-only actions (`ACKNOWLEDGE_ALERT` -> `403`).
