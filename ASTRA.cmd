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
set "NODE_EXE="
if exist "%~dp0runtime\node.exe" set "NODE_EXE=%~dp0runtime\node.exe"
if not defined NODE_EXE (
  for /f "delims=" %%N in ('where node.exe 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%N"
)
if not defined NODE_EXE (
  echo ERROR: Bundled Node.js or Node.js 18 or later was not found.
  exit /b 1
)
"%NODE_EXE%" "%~dp0bin\astra.js" %*
exit /b %errorlevel%
