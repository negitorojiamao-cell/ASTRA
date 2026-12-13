@echo off
setlocal
set "ASTRA_ROOT=%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ASTRA] Node.js 18 or later is required.
  echo Install Node.js, then reopen PowerShell.
  if "%~1"=="" pause
  exit /b 1
)

node "%ASTRA_ROOT%bin\astra.js" %*
set "ASTRA_EXIT=%ERRORLEVEL%"

if "%~1"=="" pause
exit /b %ASTRA_EXIT%
