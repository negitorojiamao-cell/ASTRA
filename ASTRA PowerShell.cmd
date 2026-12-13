@echo off
setlocal
where node.exe >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js 18 or later was not found on PATH.
  echo Install Node.js, then reopen this window.
  pause
  exit /b 1
)
pushd "%~dp0"
if "%~1"=="" (
  echo Running the ASTRA sample program...
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0astra.ps1" run "examples\hello.astra"
) else (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0astra.ps1" %*
)
set "ASTRA_EXIT=%ERRORLEVEL%"
popd
if "%~1"=="" pause
exit /b %ASTRA_EXIT%
