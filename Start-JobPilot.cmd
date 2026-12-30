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
rem Use local tools from the installed desktop runtime when available.
for /f "delims=" %%R in ('powershell.exe -NoProfile -NonInteractive -Command "Get-AppxPackage -Name OpenAI.CodexPrimaryRuntime* | Sort-Object Version -Descending | Select-Object -First 1 -ExpandProperty InstallLocation"') do (
  if not defined JOBPILOT_TECTONIC if exist "%%R\dependencies\native\tectonic\tectonic.exe" set "JOBPILOT_TECTONIC=%%R\dependencies\native\tectonic\tectonic.exe"
  if not defined JOBPILOT_PDFINFO if exist "%%R\dependencies\native\poppler\Library\bin\pdfinfo.exe" set "JOBPILOT_PDFINFO=%%R\dependencies\native\poppler\Library\bin\pdfinfo.exe"
)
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
