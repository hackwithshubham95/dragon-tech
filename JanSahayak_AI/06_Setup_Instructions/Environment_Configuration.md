# Environment Configuration Guide

All secrets belong **only** in `.env` / `.env.local` (or Vercel Project Environment Variables). **Never commit real credentials to Git.**

## Required Variables

| Variable | Description | Example / Placeholder |
|---|---|---|
| `DATABASE_URL` | Pooled PostgreSQL connection string (Neon/Postgres) | `postgresql://<user>:<password>@<host>/<db>?sslmode=require` |
| `DIRECT_URL` | Direct PostgreSQL connection string for Prisma migrations | `postgresql://<user>:<password>@<direct-host>/<db>?sslmode=require` |
| `SESSION_SECRET` | Random secret (min 16 chars) for HMAC-SHA256 signed cookies | `<generate-64-hex-random-string>` |
| `APP_BASE_URL` | Base URL used inside email deep-links | `https://your-app.vercel.app` |
| `NEXT_PUBLIC_APP_URL` | Public URL exposed to browser | `https://your-app.vercel.app` |

## Email Delivery (OTP, Feedback & Work Update Reports)

| Variable | Description | Example / Placeholder |
|---|---|---|
| `EMAIL_MODE` | `"simulated"` (safe default, no network) or `"real"` (live SMTP) | `simulated` |
| `SMTP_HOST` | Outbound SMTP host | `smtp.gmail.com` |
| `SMTP_PORT` | SMTP port (`587` TLS or `465` SSL) | `587` |
| `SMTP_USER` | SMTP login username / sender email | `<your-smtp-email>` |
| `SMTP_PASS` | SMTP password or app password | `<your-app-password>` |
| `EMAIL_FROM` | From header shown to recipients | `JanSahayak AI <<your-smtp-email>>` |
| `ADMIN_NOTIFICATION_EMAIL` | Admin inbox receiving complaint & Ext 01 work-update reports | `<admin-email>` |

## AI, Voice, Vision & Observability

| Variable | Description | Example / Placeholder |
|---|---|---|
| `GEMINI_API_KEY` | Google Gemini API key (optional; deterministic fallback if empty) | `<your-gemini-api-key>` |
| `GEMINI_MODEL` | Primary Gemini model name | `gemini-3.5-flash-lite` |
| `EMBEDDING_MODEL` | Embedding model for vector RAG | `gemini-embedding-2` |
| `LANGFUSE_PUBLIC_KEY` | Langfuse public key / project ID | `<your-langfuse-public-key>` |
| `LANGFUSE_SECRET_KEY` | Langfuse secret key | `<your-langfuse-secret-key>` |
| `LANGFUSE_BASE_URL` | Langfuse endpoint URL | `https://cloud.langfuse.com` |

## Optional Controls

| Variable | Description | Default |
|---|---|---|
| `DEMO_MODE` | Enables demo shortcuts (`"true"` / `"false"`) | `false` |
| `CRON_SECRET` | Auth token (min 16 chars) for scheduled SLA risk endpoint | *(empty)* |
| `EMAIL_MAX_PER_DAY` | Global daily real-mode email cap | `400` |
| `EMAIL_MAX_CITIZEN_PER_DAY` | Daily citizen + signup cap | `250` |
| `EMAIL_MAX_CITIZEN_PER_HOUR` | Hourly citizen email cap | `60` |
| `EMAIL_MAX_REGISTRATION_PER_HOUR` | Hourly signup email cap | `10` |
