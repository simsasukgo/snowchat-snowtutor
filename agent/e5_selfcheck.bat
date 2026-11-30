@echo off
chcp 65001 > NUL
cd /d "%~dp0"
where node > NUL 2> NUL
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b
)
node e5_selfcheck.js %*
pause
