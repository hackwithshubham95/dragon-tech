@echo off
title JanSahayak AI — Maharashtra Municipal Grievance Redressal System
color 0A
cls

echo.
echo  ============================================================
echo   JanSahayak AI — Maharashtra Nagarpalika
echo   Multilingual Municipal Grievance Redressal System
echo   [ DEMO / DEVELOPMENT MODE ]
echo  ============================================================
echo.

:: Change to the directory where this batch file lives
cd /d "%~dp0"

echo  Checking Node.js...
node --version >nul 2>&1
if errorlevel 1 (
    color 0C
    echo.
    echo  [ERROR] Node.js is not installed or not in PATH.
    echo  Please install Node.js from https://nodejs.org and try again.
    echo.
    pause
    exit /b 1
)
echo  [OK] Node.js found.

echo.
echo  Checking npm...
npm --version >nul 2>&1
if errorlevel 1 (
    color 0C
    echo.
    echo  [ERROR] npm is not found. Please reinstall Node.js.
    echo.
    pause
    exit /b 1
)
echo  [OK] npm found.

echo.
echo  ============================================================
echo   STEP 1 of 4 — Installing dependencies
echo  ============================================================
echo.

if not exist node_modules (
    echo  node_modules not found. Installing packages...
    echo  This may take a few minutes on first run.
    echo.
    npm install
    if errorlevel 1 (
        color 0C
        echo.
        echo  [ERROR] npm install failed. Check your internet connection.
        echo.
        pause
        exit /b 1
    )
    echo.
    echo  [OK] Dependencies installed successfully.
) else (
    echo  [OK] node_modules already present. Skipping install.
)

echo.
echo  ============================================================
echo   STEP 2 of 4 — Syncing database schema
echo  ============================================================
echo.

echo  Running: npx prisma db push
npx prisma db push --accept-data-loss
if errorlevel 1 (
    color 0C
    echo.
    echo  [ERROR] Prisma db push failed. Check your .env file and DATABASE_URL.
    echo.
    pause
    exit /b 1
)
echo.
echo  [OK] Database schema is in sync.

echo.
echo  ============================================================
echo   STEP 3 of 4 — Generating Prisma client
echo  ============================================================
echo.

npx prisma generate
if errorlevel 1 (
    echo  [WARN] Prisma generate had an issue but continuing...
) else (
    echo  [OK] Prisma client generated.
)

echo.
echo  ============================================================
echo   STEP 4 of 4 — Seeding demo data
echo  ============================================================
echo.

if exist prisma\dev.db (
    echo  Database file found. Seeding demo data...
) else (
    echo  Seeding fresh database...
)

node prisma/seed.js
if errorlevel 1 (
    echo.
    echo  [WARN] Seed script reported an error (data may already exist).
    echo  Continuing startup...
) else (
    echo.
    echo  [OK] Demo data seeded successfully.
)

echo.
echo  ============================================================
echo   STARTING SERVER
echo  ============================================================
echo.
echo  Demo login accounts:
echo.
echo    Role                   Email                              Password
echo    -----------------      --------------------------------   --------
echo    Citizen                citizen@jansahayak.gov.in          demo123
echo    CFC Clerk              cfc@jansahayak.gov.in              demo123
echo    Grievance Desk         desk@jansahayak.gov.in             demo123
echo    Dept Supervisor        supervisor@jansahayak.gov.in       demo123
echo    Field Officer          fieldofficer@jansahayak.gov.in     demo123
echo    Senior Officer         senior@jansahayak.gov.in           demo123
echo    Admin                  admin@jansahayak.gov.in            demo123
echo.
echo  All above accounts use password: demo123
echo.
echo  ============================================================
echo.
echo  Opening browser in 4 seconds...
timeout /t 4 /nobreak >nul
start http://localhost:3000

echo.
echo  Starting Next.js development server on http://localhost:3000
echo  Press Ctrl+C to stop the server.
echo.

npm run dev

echo.
echo  Server stopped.
pause

