@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed.
  echo Install the LTS version from https://nodejs.org, then double-click start.bat again.
  echo.
  pause
  exit /b 1
)
where git >nul 2>nul
if errorlevel 1 (
  echo Git is not installed, so automatic updates are skipped.
) else (
  if exist ".git" (
    echo Checking for game updates...
    git pull --ff-only
    if errorlevel 1 echo Could not update. Starting the version you already have.
  ) else (
    echo This folder is not a Git folder, so automatic updates are skipped.
  )
)
echo.
node server.js
echo.
pause
