# Google Play internal testing (Windows)

Version 1.10.0, code 110001, minimum API 24, package com.thethousandthchapter.app. Development Firebase project only.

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

## v1.9.9 update from internal test v1.9.8

- Keep your working Firebase JSON and existing Play upload keystore. No new Firebase configuration or Functions deployment is required if feedback delivery already works.
- Build with Build-Play-AAB.bat. Expected output: The-Thousandth-Chapter-1.9.9-109091.aab.
- Upload to the existing internal testing track. Before manually updating, open the installed 1.9.8 Play app after Play offers 1.9.9 to the tester. Confirm the Update now / Later notice appears (allow for Play propagation and the five-minute polling cooldown), then choose Update now and install from Play.
- Confirm 1.9.9, existing email and Google sign-ins and library/settings. Test disconnect and relink on a test account with two verified methods; preserve at least one usable method. Confirm the new row layout and feedback delivery.
- Separately update the sideload DEV APK from its prerelease, not by uploading it to Play. Confirm the DEV launcher badge is visible. The Play logo stays unchanged.

## v1.9.10 update

- Build with the same working signing key and Firebase JSON; output The-Thousandth-Chapter-1.9.10-109101.aab. No Functions or Firestore rule changes.
- Confirm update status is identical in the banner and Account & Updates, even if Play availability changes while the page is open.
- Check every More tab: heading and slider stay above all cards; test mouse drag, click, keyboard arrows and touch swipe.
- Development web hosting only is configured to update from this branch. Do not promote to public production.

## v1.10.0 update

- Same upload key and Firebase Android JSON. Expected output The-Thousandth-Chapter-1.10.0-110001.aab.
- Before testing the new features, verify the candidate rule emulator tests, compare the live DEVELOPMENT project rules and merge the sharedLibrariesV2 block. Run Deploy-Connected-Libraries.bat. Do not change production Firebase.
- Test links and private connections from two approved accounts; never grant cross-account direct book reads.
- Upload to the existing internal testing track only after the development web deployment succeeds and the libraryConnections callable is deployed.

## v1.10.1 update

- Use the same upload key and Firebase Android JSON. Expected output The-Thousandth-Chapter-1.10.1-110011.aab.
- Run Deploy-Private-Sharing.bat after confirming the deployed development rules still match v1.10.0. It deploys the updated callable and replaces the old public sharing permissions. All former links are intentionally disabled; no private library documents are deleted.
- Build and upload to internal testing only after both deployments succeed. Test connected-library selector, all-accessible filtering, view-only rows, owner actions, email delivery and resend, old-link denial.

## v1.11.0 update

- Download/extract this release branch and run `Build-Play-AAB.bat` with your existing Play upload key and Firebase Android JSON. Expected file: `The-Thousandth-Chapter-1.11.0-111001.aab`.
- If v1.10.1 private sharing has not been deployed, run `Deploy-Private-Sharing.bat` first. Otherwise, no Firebase rules/functions changes are necessary for v1.11.0.
- Upload the new AAB to the same internal testing track. Test an actual iPhone Safari barcode scan, rapid save/next, sharing between two users, import preview and duplicate prevention, and preservation of library and settings.

## v1.12.0 update

Download/extract the v1.12.0 release branch and run `Build-Play-AAB.bat` using the same Firebase Android configuration and Play upload key. Expected: `The-Thousandth-Chapter-1.12.0-112001.aab`. No new Firebase rules/functions deployment is required if v1.10.1 private sharing was already deployed.

## v1.12.1 update

Download/extract this release and run `Build-Play-AAB.bat` with the existing upload key and Firebase Android configuration. Expected file: `The-Thousandth-Chapter-1.12.1-112011.aab`. No new Firestore rules or Functions deployment is required. Development Hosting includes update-policy.json; beta enforcement is available to clients running v1.12.1 and later only.

## v1.12.2 update

Download/extract v1.12.2 and run `Build-Play-AAB.bat` using the same upload key and Firebase configuration. Expected: `The-Thousandth-Chapter-1.12.2-112021.aab`. The Android Back listener uses the Capacitor App plugin installed with normal npm dependencies. No new Firestore rules or Functions deployment is required.

## v1.12.3 recovery update

Download/extract the recovery release. Run `Build-Play-AAB.bat` using the same signing key and Firebase configuration. Expected: `The-Thousandth-Chapter-1.12.3-112031.aab`. Upload to the existing internal testing track. Do not uninstall, clear storage, or change Firebase. Confirm the app opens and shows the existing library; the experimental Android Back navigation is temporarily removed.

## v1.12.4 Home polish

Download and extract this release; run `Build-Play-AAB.bat` using the existing upload key and Firebase configuration. Expected: `The-Thousandth-Chapter-1.12.4-112041.aab`. No backend or rules deployment is required. Verify 12 tiles in four rows of three, original goal order, four ownership labels on two lines, Favorites in Library filters and valuation under More.

## v1.12.5 search and iOS layout

Download and extract this release; run `Build-Play-AAB.bat` using the existing upload key and Firebase configuration. Expected: `The-Thousandth-Chapter-1.12.5-112051.aab`. No backend deployment required. Upload to internal testing only. Test Dead Med, broad title/author searches, ten-result pagination, selecting the correct edition, and ISBN scans.
