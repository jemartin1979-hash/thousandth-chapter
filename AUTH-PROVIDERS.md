# Account Sign-In For 1.21.0

The client implements Email/Password, Google, Apple and Facebook sign-in and linking. A successful build is not evidence that an external identity provider is configured. Release validation must confirm each provider against the development Firebase project and the signed store app.

## Account And Library Safety

- Connect providers from the existing signed-in account under Manage > Account & Updates. Linking never merges users or moves library data based on email.
- A credential belonging to another account is rejected. Private relay addresses from Apple remain distinct; the user explicitly consents before associating an Apple identity with other account information.
- Disconnect requires fresh verification with a method that will remain. The app rejects stale provider state or a changed account and preserves the last usable method.
- Native iOS Apple and Facebook Limited Login use the identity token plus the native SDK's raw nonce. Facebook Limited Login does not request App Tracking Transparency. Automatic Facebook app events and advertiser ID collection are disabled in both native targets.
- Android manifest merging removes the Facebook SDK's advertising ID/AdServices permissions, configuration and optional library. The actual package-stage Release manifest is checked before Play bundle promotion; existing camera, network and notification permissions remain intact.
- Capacitor bridge payload logging is disabled in every build so credential-bearing bridge requests are not written to device diagnostic logs.
- Native sign-in continues to feed the existing JavaScript Firebase session; approval, email verification, Firestore rules, UID-scoped storage and shared-library projections remain in force.

## Android Apple Account Management

Capawesome 7.5.0 obtains Android Apple sign-in through Firebase's native sign-in API. Calling that API while attempting to link can create another Firebase identity before linking. Account management therefore uses a separate `TTCAccountAuth` bridge with Firebase's **link** and **reauthenticate** APIs.

The `nativeAccountSession` callable verifies the caller against the current Firebase user record and active tester approval, checks token revocation and verified email, requires authentication within five minutes through a recognized identity provider, refuses custom-token/anonymous sessions and MFA-enrolled users, and rate-limits requests. It issues a Firebase custom token for that same UID only, without extra claims or a caller-supplied target UID. The native bridge verifies the UID, completes the operation, and clears its temporary native session. The JavaScript library session stays attached to the original UID. Native session cleanup is also checked before resuming the library on startup and attempted on every sign-out; cleanup failure is visible and never silently treated as success.

This callable lives in the isolated `functions-account` source and `account-auth` codebase (`firebase.account.json`). It must be deployed from the current backend branch before the Android release; its deployment must not redeploy existing push or mail functions. Its runtime must already be able to sign Firebase custom tokens. If `createCustomToken` is denied because signing IAM or the IAM Credentials API is unavailable, the operation fails closed. This change does not grant permissions, create signing keys or change credentials.

## Required Service Configuration

Firebase project: `thousandth-chapter-dev`. Native store identifier: `com.thethousandthchapter.app`.

1. Enable Apple and Facebook providers in Firebase using the existing approved provider applications. Existing Email/Password and Google settings remain intact.
2. Apple web and Android OAuth need the registered Services ID and Apple code-flow configuration. iOS needs Sign In With Apple on the existing application identifier and in its current App Store provisioning profile. The signing preflight checks the actual profile and signed archive.
3. The Meta application needs the correct iOS bundle ID, Android package and distribution key hashes. Firebase's redirect URI is `https://thousandth-chapter-dev.firebaseapp.com/__/auth/handler`. Authorized web domains must match the actual published app hosts. Meta app status, tester roles and permitted permissions must allow the intended testers.
4. Native build configuration reads `TTC_FACEBOOK_APP_ID` from the repository variable and `TTC_FACEBOOK_CLIENT_TOKEN` from the existing secret. The client token is not the Meta App Secret. Missing or malformed values stop native preparation with a specific error.
5. External provider verification must cover returning users, new pending testers, cancellation, conflicts, linking to an existing library, disconnect with a verified remaining method, and a refused last-method disconnect on web, Android and iOS. No test may create or merge a second library as a recovery action.

## Validation

`scripts/test-auth-121.cjs` exercises routing, nonce requirements, limited Facebook login, account changes, conflicting credentials and safe unlink behavior. `scripts/test-native-account-session.cjs` verifies UID binding, approval, verified email, fresh and non-revoked sessions, allowed intents and rate limits. `scripts/test-native-auth-config.py` generates native metadata from isolated fixture values and checks privacy, callbacks and entitlements. `scripts/test-manage-browser.cjs` retains the existing layout checks and verifies enabled providers plus last-method protection.

`scripts/verify-ios-profile.py` reads only the current provisioning metadata and reports whether the expected app/team, production push and Apple sign-in capability are authorized. It never prints profile bytes or changes the profile.

`scripts/verify-android-manifest.py` checks the actual AGP package-stage Release manifest for advertising declarations and disabled Facebook collection. The Play bundle verifier runs the same check; missing or ambiguous merge output fails closed.

The separate `android-source-compile.yml` workflow uses public synthetic Firebase/Meta inputs to compile the real Android bridges and merge their manifest without signing, packaging or uploading an application. Its fixture retains the public package/project identifiers and certificate fingerprints required by the normal generator, with deliberately invalid API/OAuth values. This check verifies source compatibility only. It cannot satisfy `verify-client-candidate.sh`; release promotion still requires the actual-configuration Android and iOS candidate jobs at the same SHA. Never copy these fixture values into repository provider configuration.

Provider implementation references:

- https://firebase.google.com/docs/auth/web/apple
- https://firebase.google.com/docs/auth/web/facebook-login
- https://firebase.google.com/docs/auth/android/apple
- https://firebase.google.com/docs/auth/ios/facebook-login
- https://github.com/capawesome-team/capacitor-firebase/tree/@capacitor-firebase/authentication@7.5.0/packages/authentication
- https://capacitorjs.com/docs/apis/filesystem
