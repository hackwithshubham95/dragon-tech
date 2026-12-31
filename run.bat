@echo off
title JanSahayak AI - Maharashtra Municipal Grievance Redressal System
color 0A
cls

echo.
echo ============================================================
echo  JanSahayak AI - Maharashtra Nagarpalika
echo  Multilingual Municipal Grievance Redressal System
echo  [ DEMO / DEVELOPMENT MODE ]
echo ============================================================
echo.

cd /d "%~dp0"

echo [1/4] Checking Node.js and npm...
call node --version >nul 2>&1
if errorlevel 1 (
    color 0C
    echo.
    echo [ERROR] Node.js is not installed or not found in PATH.
    echo Please install Node.js from https://nodejs.org and try again.
    echo.
    pause
    exit /b 1
)

call npm --version >nul 2>&1
if errorlevel 1 (
    color 0C
    echo.
    echo [ERROR] npm is not found. Please verify your Node.js installation.
    echo.
    pause
    exit /b 1
)
echo [OK] Node.js and npm are ready.

echo.
echo [2/4] Checking project dependencies...
if not exist node_modules (
    echo node_modules missing. Installing packages, please wait...
    call npm install
    if errorlevel 1 (
        color 0C
        echo.
        echo [ERROR] npm install failed. Check your internet connection.
        echo.
        pause
        exit /b 1
    )
    echo [OK] Dependencies installed.
) else (
    echo [OK] node_modules already present. Skipping install.
)

echo.
echo [3/4] Checking database connection and Prisma client...
if not exist node_modules\.prisma\client\index.js (
    echo Prisma Client not found. Generating Prisma Client...
    call npx prisma generate
    if errorlevel 1 (
        color 0C
        echo.
        echo [ERROR] Prisma generate failed.
        pause
        exit /b 1
    )
)

findstr /R /I "^DATABASE_URL=.*postgres" .env >nul 2>&1
if not errorlevel 1 (
    echo Detected PostgreSQL database in .env. Running safe read-only check...
    call node scripts/check-db.js
    if errorlevel 2 (
        echo.
        echo [WARN] Database schema missing. Push schema manually with:
        echo        npx prisma db push ^&^& node prisma/seed.js
        pause
        exit /b 1
    )
    if errorlevel 1 (
        echo.
        echo [WARN] Continuing to start dev server, but database features will fail
        echo        until connectivity is restored ^(Neon wake-up / internet check^).
        echo.
    )
) else (
    if exist prisma\dev.db (
        echo [OK] Database prisma\dev.db is ready.
    ) else (
        echo SQLite database not found. Initializing schema and importing seed data...
        call npx prisma db push --accept-data-loss
        if errorlevel 1 (
            color 0C
            echo [ERROR] Prisma db push failed.
            pause
            exit /b 1
        )
        call npx prisma generate
        call node prisma/seed.js
        echo [OK] Database initialized and synthetic demo data seeded.
    )
)

echo.
echo [4/4] Starting JanSahayak AI server...
echo.
echo ============================================================
echo  Demo Login Accounts - Password for all: demo123
echo ============================================================
echo  Citizen:          citizen@jansahayak.gov.in
echo  CFC Clerk:        cfc@jansahayak.gov.in
echo  Grievance Desk:   grievance@jansahayak.gov.in
echo  Supervisor:       supervisor.swm@jansahayak.gov.in
echo  Field Officer:    field.swm@jansahayak.gov.in
echo  Senior Officer:   senior@jansahayak.gov.in
echo  Admin:            admin@jansahayak.gov.in
echo ============================================================
echo.
echo Launching browser in 3 seconds at: http://localhost:3000
echo TIP: If your browser opens old cached apps, open Incognito: Ctrl+Shift+N
echo.

start "" cmd /c "timeout /t 3 >nul && start http://localhost:3000"

call npm run dev

echo.
echo Server stopped.
pause
