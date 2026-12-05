@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-play-aab.ps1"
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
