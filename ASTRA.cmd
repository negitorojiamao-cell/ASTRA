@echo off
setlocal
if "%~1"=="" (
  echo ASTRA command line
  echo Usage: ASTRA.cmd ^<command^> ^<file.astra^>
  echo Example: ASTRA.cmd run examples\sales-report.astra
  echo.
  echo Commands: run, check, compile, vm, debug, format, pkg
  exit /b 0
)
where node.exe >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js 18 or later was not found on PATH.
  echo Install Node.js, then reopen this window.
  exit /b 1
)
node "%~dp0bin\astra.js" %*
exit /b %errorlevel%
