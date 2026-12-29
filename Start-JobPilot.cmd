@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem A launcher saved on its own (for example in Documents) needs the actual workspace.
set "JP_ROOT=%~dp0"
if not exist "%JP_ROOT%server.js" goto installed
if not exist "%JP_ROOT%jobpilot-career-desk\dist\index.html" goto installed
goto ready
:installed
set "JP_ROOT=%USERPROFILE%\Documents\Skydive\JobPilot\"
if not exist "%JP_ROOT%server.js" goto missing
if not exist "%JP_ROOT%jobpilot-career-desk\dist\index.html" goto missing
:ready
cd /d "%JP_ROOT%" || goto missing
rem This machine already has Poppler. Only use its local path when needed.
if not defined JOBPILOT_PDFINFO if exist "C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1221-1159-0_26.1221.1159.0_x64__3k8sg7r9htsxt\dependencies\native\poppler\Library\bin\pdfinfo.exe" set "JOBPILOT_PDFINFO=C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1221-1159-0_26.1221.1159.0_x64__3k8sg7r9htsxt\dependencies\native\poppler\Library\bin\pdfinfo.exe"
rem Prefer browser typography and Unicode. The renderer falls back to text if needed.
set "TMP=%JP_ROOT%.runtime"
set "TEMP=%TMP%"
if not exist "%TMP%\" mkdir "%TMP%"
if not exist "%TMP%\" goto temp_error
node "%JP_ROOT%server.js"
if errorlevel 1 goto failed
exit /b 0

:missing
echo JobPilot could not find server.js and jobpilot-career-desk\dist\index.html.
echo Checked "%~dp0" and "%JP_ROOT%".
echo Open the launcher inside the complete JobPilot project.
goto failed
:temp_error
echo Could not create "%TMP%".
:failed
pause
exit /b 1
