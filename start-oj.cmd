@echo off
setlocal
set "OJ_NODE_EXE="
set "OJ_LAUNCH_MODE=%~1"

if not defined OJ_NODE goto discover
call :check_node "%OJ_NODE%"
if defined OJ_NODE_EXE goto ready
echo OJ_NODE must point to a working Node.js 24 or newer executable. 1>&2
goto failure

:discover
for /f "delims=" %%I in ('where.exe node.exe 2^>nul') do if not defined OJ_NODE_EXE call :check_node "%%I"
if not defined OJ_NODE_EXE call :check_node "%ProgramFiles%\nodejs\node.exe"
if defined OJ_NODE_EXE goto ready
for /f "delims=" %%I in ('%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -Command "foreach ($package in (Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' -ErrorAction SilentlyContinue)) { Join-Path $package.InstallLocation 'dependencies\node\bin\node.exe' }"') do if not defined OJ_NODE_EXE call :check_node "%%I"
if defined OJ_NODE_EXE goto ready
echo Node.js 24+ was not found. Install it from https://nodejs.org/ or set OJ_NODE to the full path of node.exe. 1>&2
goto failure

:ready
if /i "%OJ_LAUNCH_MODE%"=="-Rebuild" goto build
if /i "%OJ_LAUNCH_MODE%"=="-BuildOnly" goto build
if not "%OJ_LAUNCH_MODE%"=="" (
  echo Usage: start-oj.cmd [-Rebuild ^| -BuildOnly] 1>&2
  goto failure
)
if exist "%~dp0build\geometry.exe" goto serve

:build
if defined CXX goto compile
where.exe g++.exe >nul 2>&1
if not errorlevel 1 goto compile
echo Building requires g++ with MPFR and GMP. Add the MSYS2 UCRT64 bin directory to PATH or set CXX. 1>&2
goto failure

:compile
"%OJ_NODE_EXE%" "%~dp0scripts\build.mjs"
if errorlevel 1 goto failure
if /i "%OJ_LAUNCH_MODE%"=="-BuildOnly" exit /b 0

:serve
"%OJ_NODE_EXE%" "%~dp0server\index.mjs"
if errorlevel 1 goto failure
exit /b 0

:check_node
if "%~1"=="" exit /b 0
if not exist "%~1" exit /b 0
"%~1" -e "if (parseInt(process.versions.node, 10) < 24) process.exit(1)" >nul 2>&1
if not errorlevel 1 set "OJ_NODE_EXE=%~f1"
exit /b 0

:failure
pause
exit /b 1
