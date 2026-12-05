@echo off
setlocal
cd /d "%~dp0"
echo The Thousandth Chapter - Development Cloud Functions
echo Project: thousandth-chapter-dev
if not exist "functions\package.json" goto :fail
where npm >nul 2>&1 || goto :fail
call npm install --prefix functions
if errorlevel 1 goto :fail
call npm --prefix functions test
if errorlevel 1 goto :fail
call npx firebase-tools deploy --only functions:sendInvitation,functions:sendAccountEmail,functions:notifyAccessRequest,functions:notifyAccountApproval,functions:notifyInvitationResponse,functions:notifyAdminIssue,functions:notifyAdminEmailLimit,functions:submitFeedback --project thousandth-chapter-dev
if errorlevel 1 goto :fail
echo.
echo Deployment complete.
pause
exit /b 0
:fail
echo.
echo Deployment stopped. Review the error above. No production deployment was requested.
pause
exit /b 1
