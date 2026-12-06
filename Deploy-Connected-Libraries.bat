@echo off
setlocal
cd /d "%~dp0"
echo The Thousandth Chapter - Connected Libraries (development only)
call npm install --prefix functions
if errorlevel 1 goto :fail
call npm --prefix functions test
if errorlevel 1 goto :fail
call npx firebase-tools deploy --only functions:libraryConnections --project thousandth-chapter-dev
if errorlevel 1 goto :fail
echo Connected Libraries function deployed.
pause
exit /b 0
:fail
echo Deployment stopped. Review the error above.
pause
exit /b 1
