# Google Play internal testing (Windows)

Version 1.9.8, code 109081, minimum API 24, package com.thethousandthchapter.app. Development Firebase project only.

1. Install Android Studio, Android SDK Platform 36, Build Tools 35.0.0, JDK 21 (JAVA_HOME), Node.js 22 LTS and Python 3 with Windows py launcher. Accept SDK licenses.
2. Run Create-Play-Upload-Key.bat. Back up %USERPROFILE%\.thousandthchapter\play-upload.jks and password securely. Re-running displays the existing certificate.
3. In Firebase project thousandth-chapter-dev, add Android app com.thethousandthchapter.app. Add the upload SHA-1 and SHA-256 displayed by the batch file. Download google-services.json and save it as %USERPROFILE%\.thousandthchapter\google-services-play.json. Keep the old app registration.
4. Run Build-Play-AAB.bat. Enter upload key password when prompted. Verified bundle is in %USERPROFILE%\.thousandthchapter\play-output.
5. Play Console > Internal testing > Create new release. Enable Play App Signing with Google-generated app signing key. Upload the AAB, not the private key.
6. In Play Console > App integrity, retrieve the app signing SHA-1 and SHA-256 and register both with the new Firebase app before testing Google sign-in. Refresh JSON for subsequent builds. For an existing installation, replace the saved google-services-play.json with a newly downloaded file after registering both signing certificates; the build now rejects an upload-key-only configuration.
7. Roll out to internal testers only. Test registration, verification/reset, Google sign-in, library isolation/sync, scanning, invitations and later Play updates.

The Play app and prior sideload app are separate installs. Back up unsynced data first. Same account should access synced library. Never promote this dev-backend build to production. Increment package.json version and corresponding release metadata for future builds; never reuse an uploaded version code. Play codes use (major*10000 + minor*100 + patch)*10 + 1, reserving room for build revisions.

## v1.9.8 update from internal test v1.9.7

- Keep the original upload keystore and password. Do not create a different key or delete the previous app.
- Use Firebase project thousandth-chapter-dev, Android package com.thethousandthchapter.app. Confirm the app signing certificate as well as the upload certificate are registered (SHA-1 and SHA-256 for both). Download the current Android JSON and replace the saved google-services-play.json; never commit this file.
- Run Build-Play-AAB.bat. Expected output: The-Thousandth-Chapter-1.9.8-109081.aab. If OAuth preflight fails, correct the Firebase configuration before continuing.
- Upload the bundle to the existing internal testing track only. Update through Google Play. Verify email/password sign-in and linked Google sign-in access the same existing library, verify reading records/settings and syncing, and verify the installed app version. Do not create another account to work around a failed Google sign-in or uninstall to force an update.
- Preflight checks for the four known certificate-specific OAuth clients confirmed in December 2026 (upload and three Play signing keys), not proof of the actual installed signing certificate. Real-device Google sign-in remains the acceptance test; compare registered fingerprints to Play Console if it still fails.

The Play app checks for eligible updates at launch or from More → Account & Updates. Update now opens the Play listing. Verify the notification with a subsequent higher version on the internal testing track.

Run Deploy-Development-Functions.bat to activate the new private feedback callable before testing Feedback & Support. Test using a verified approved account.
