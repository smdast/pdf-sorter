@echo off
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node.js 24 LTS and run this file again.
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo Build the app with npm ci and npm run build before launching.
  pause
  exit /b 1
)
node serve.mjs --open
if errorlevel 1 pause
