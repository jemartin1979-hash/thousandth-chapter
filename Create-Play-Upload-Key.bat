@echo off
setlocal
set "KEYDIR=%USERPROFILE%\.thousandthchapter"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
where keytool.exe >nul 2>&1 || goto fail
if not exist "%KEYDIR%" mkdir "%KEYDIR%"
if exist "%KEYDIR%\play-upload.jks" goto show
keytool -genkeypair -keystore "%KEYDIR%\play-upload.jks" -storetype PKCS12 -alias ttc-upload -keyalg RSA -keysize 2048 -validity 10000
if errorlevel 1 goto fail
:show
keytool -list -v -keystore "%KEYDIR%\play-upload.jks" -storetype PKCS12 -alias ttc-upload
if errorlevel 1 goto fail
echo Back up this key and password securely. Never upload the key to GitHub.
pause
exit /b 0
:fail
echo Key setup failed.
pause
exit /b 1
