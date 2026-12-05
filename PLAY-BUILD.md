# Google Play internal testing (Windows)

Version 1.9.6, code 109061, minimum API 24, package com.thethousandthchapter.app. Development Firebase project only.

1. Install Android Studio, Android SDK Platform 36, Build Tools 35.0.0, JDK 21 (JAVA_HOME), Node.js 22 LTS and Python 3 with Windows py launcher. Accept SDK licenses.
2. Run Create-Play-Upload-Key.bat. Back up %USERPROFILE%\.thousandthchapter\play-upload.jks and password securely. Re-running displays the existing certificate.
3. In Firebase project thousandth-chapter-dev, add Android app com.thethousandthchapter.app. Add the upload SHA-1 and SHA-256 displayed by the batch file. Download google-services.json and save it as %USERPROFILE%\.thousandthchapter\google-services-play.json. Keep the old app registration.
4. Run Build-Play-AAB.bat. Enter upload key password when prompted. Verified bundle is in %USERPROFILE%\.thousandthchapter\play-output.
5. Play Console > Internal testing > Create new release. Enable Play App Signing with Google-generated app signing key. Upload the AAB, not the private key.
6. In Play Console > App integrity, retrieve the app signing SHA-1 and SHA-256 and register both with the new Firebase app before testing Google sign-in. Refresh JSON for subsequent builds.
7. Roll out to internal testers only. Test registration, verification/reset, Google sign-in, library isolation/sync, scanning, invitations and later Play updates.

The Play app and prior sideload app are separate installs. Back up unsynced data first. Same account should access synced library. Never promote this dev-backend build to production. Increment package.json version and corresponding release metadata for future builds; never reuse an uploaded version code. Play codes use (major*10000 + minor*100 + patch)*10 + 1, reserving room for build revisions.
