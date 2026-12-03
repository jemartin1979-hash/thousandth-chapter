@echo off
setlocal
cd /d "%~dp0"
where keytool >nul 2>&1
if errorlevel 1 (
 echo Java keytool not found. Open a terminal with the JDK on PATH.
 pause
 exit /b 1
)
if not exist "%USERPROFILE%\.android" mkdir "%USERPROFILE%\.android"
set "KEY=%USERPROFILE%\.android\ttc-dev.keystore"
if not exist "%KEY%" keytool -genkeypair -keystore "%KEY%" -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Thousandth Chapter Development,O=Development,C=US" -storetype JKS
if errorlevel 1 goto fail
keytool -list -v -keystore "%KEY%" -storepass android -alias androiddebugkey
if errorlevel 1 goto fail
echo Record the SHA1 and SHA256 fingerprints for Firebase.
echo Keep the keystore private. Do not commit or share it.
echo File: %KEY%
pause
exit /b 0
:fail
echo Signing setup failed.
pause
exit /b 1
