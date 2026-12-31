# Installation & Local Setup Guide

## Prerequisites
- **Node.js** `18.18+` (recommended `20 LTS` or `22+`)
- **npm** `9+`
- **PostgreSQL** (Neon Serverless recommended) or local SQLite for offline tests
- **Git**

> **Important:** Run commands from the **repository root** (`d:\hackfusion` / project root), where the runnable `package.json`, `src/`, and `prisma/` directories live.

## Step 1 — Clone & Install Dependencies
```bash
git clone https://github.com/hackwithshubham95/jansahayak-ai.git
cd jansahayak-ai
npm install
```
`postinstall` automatically runs `prisma generate`.

## Step 2 — Configure Environment Variables
Copy the sanitized template from `JanSahayak_AI/01_Source_Code/Other_Files/.env.example` to `.env` in the repository root and fill in your real keys (see `Environment_Configuration.md` for details).

```bash
cp JanSahayak_AI/01_Source_Code/Other_Files/.env.example .env
```

## Step 3 — Push Database Schema & Seed Data
```bash
npx prisma generate
npx prisma db push
npm run prisma:seed
node prisma/seed-demo-complaints.js
```

## Step 4 — Start Development Server
```bash
npm run dev
```
Open **http://localhost:3000** in your browser.

## Step 5 — Type-Check & Production Build
```bash
npx tsc --noEmit
npm run build
npm start
```

## Production Deployment (Vercel)
1. Push your branch to GitHub (`origin/main`).
2. Import the repository in Vercel (Root Directory: `.`).
3. Configure all environment variables listed in `Environment_Configuration.md` in **Vercel → Settings → Environment Variables**.
4. Vercel automatically runs `prisma generate && next build` and deploys live.
