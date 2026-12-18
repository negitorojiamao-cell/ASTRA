@echo off
setlocal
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
