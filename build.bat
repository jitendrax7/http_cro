@echo off
:: ─────────────────────────────────────────────────────────────────────────────
:: build.bat — Build HTTPMonitorSetup.exe
:: Run this from the PROJECT ROOT directory
:: Produces: setup\output\HTTPMonitorSetup.exe  (single file, ~45MB)
:: ─────────────────────────────────────────────────────────────────────────────
setlocal enabledelayedexpansion
title HTTP Monitor — Build EXE

echo.
echo  ╔═══════════════════════════════════════════════════════╗
echo  ║    HTTP Monitor — Building Single EXE Installer       ║
echo  ╚═══════════════════════════════════════════════════════╝
echo.

:: ─── Check Node ──────────────────────────────────────────────────────────────
where node >nul 2>&1 || (echo [ERROR] Node.js not found. Install from https://nodejs.org && pause && exit /b 1)
for /f "tokens=*" %%v in ('node --version') do echo [1] Node.js %%v found.

:: ─── Install server deps ─────────────────────────────────────────────────────
echo.
echo [2] Installing server dependencies...
pushd server
call npm install --silent
if errorlevel 1 (echo [ERROR] Server npm install failed && popd && pause && exit /b 1)
popd
echo     Done.

:: ─── Install agent deps ──────────────────────────────────────────────────────
echo.
echo [3] Installing agent dependencies...
pushd agent
call npm install --silent
if errorlevel 1 (echo [ERROR] Agent npm install failed && popd && pause && exit /b 1)
popd
echo     Done.

:: ─── Install setup deps ──────────────────────────────────────────────────────
echo.
echo [4] Installing setup dependencies...
pushd setup
call npm install --silent
if errorlevel 1 (echo [ERROR] Setup npm install failed && popd && pause && exit /b 1)
popd
echo     Done.

:: ─── Embed agent source files ────────────────────────────────────────────────
echo.
echo [5] Embedding agent files into installer...
pushd setup
call node embed.js
if errorlevel 1 (echo [ERROR] Embed step failed && popd && pause && exit /b 1)
popd
echo     Done.

:: ─── Install pkg if needed ───────────────────────────────────────────────────
where pkg >nul 2>&1
if errorlevel 1 (
    echo.
    echo [6] Installing pkg bundler...
    call npm install -g pkg
)

:: ─── Build the EXE ───────────────────────────────────────────────────────────
echo.
echo [7] Building HTTPMonitorSetup.exe with pkg...
echo     This may take 2-3 minutes (bundling Node.js runtime)...

if not exist setup\output mkdir setup\output

:: Build to a temp directory outside OneDrive to avoid file-lock errors
set TEMP_OUT=C:\Temp\HTTPMonitorBuild
if not exist %TEMP_OUT% mkdir %TEMP_OUT%

pushd setup
call npx pkg package.json ^
  --output %TEMP_OUT%\HTTPMonitorSetup.exe ^
  --compress GZip

if errorlevel 1 (
    echo.
    echo [ERROR] pkg build failed. Check errors above.
    popd
    pause
    exit /b 1
)
popd

:: Copy result back (force-delete old file first)
if exist setup\output\HTTPMonitorSetup.exe del /F /Q setup\output\HTTPMonitorSetup.exe
copy /Y %TEMP_OUT%\HTTPMonitorSetup.exe setup\output\HTTPMonitorSetup.exe >nul
del /F /Q %TEMP_OUT%\HTTPMonitorSetup.exe >nul 2>&1

echo.
echo ═══════════════════════════════════════════════════════════
echo  ✓  BUILD COMPLETE
echo.
echo     Output: setup\output\HTTPMonitorSetup.exe
for %%f in (setup\output\HTTPMonitorSetup.exe) do echo     Size:   %%~zf bytes
echo.
echo  HOW TO USE:
echo     1. Deploy server: cd server ^&^& node index.js
echo     2. Share: setup\output\HTTPMonitorSetup.exe
echo     3. User double-clicks the EXE as Administrator
echo     4. Enters username + password → agent installs automatically
echo ═══════════════════════════════════════════════════════════
echo.
pause
