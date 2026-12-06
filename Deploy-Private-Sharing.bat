@echo off
setlocal
cd /d "%~dp0"
echo The Thousandth Chapter - private sharing update (development only)
echo This disables ALL old public sharing links, including existing ones.
echo Your personal library records, registration settings and connected libraries remain intact.
choice /C YN /M "Proceed with development deployment"
if errorlevel 2 exit /b 1
call npm install --prefix functions
if errorlevel 1 goto :fail
call npm --prefix functions test
if errorlevel 1 goto :fail
call npx firebase-tools deploy --only functions:libraryConnections --project thousandth-chapter-dev
if errorlevel 1 goto :fail
call npx firebase-tools deploy --only firestore:rules --config firebase.private-sharing.json --project thousandth-chapter-dev
if errorlevel 1 goto :fail
echo Private sharing and invitation email deployed.
pause
exit /b 0
:fail
echo Deployment stopped. Review the error above before continuing.
pause
exit /b 1
