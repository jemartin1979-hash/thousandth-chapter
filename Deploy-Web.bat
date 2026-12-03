@echo off
setlocal
cd /d "%~dp0"
call npm install
if errorlevel 1 goto fail
call npm run check
if errorlevel 1 goto fail
call npm run build
if errorlevel 1 goto fail
call firebase deploy --only hosting --project thousandth-chapter-dev
if errorlevel 1 goto fail
echo Development website deployed successfully.
pause
exit /b 0
:fail
echo Deployment failed. Review the errors above.
pause
exit /b 1
