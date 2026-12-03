# Version 1.7.0 — development only

Production main remains 1.6.2. This branch refuses to initialize the production Firebase project.

Setup:
1. Create a separate Firebase project, enable Email/Password, and create a web app. Copy its public web configuration into test-config.js (never a service account key).
2. Create Firestore and publish firestore.test.rules to THAT TEST PROJECT ONLY. These rules intentionally disable sharing until the invitation design is implemented.
3. Create test accounts and manually approve their UIDs using approvedUsers/{uid} with enabled: true in the test console. In-app invitation administration is not implemented yet.
4. Enable Google, Apple and Facebook providers separately in Firebase, configure their provider-specific credentials and authorized web origins. Only web popup flows are implemented. Social sign-in may create an unapproved Firebase identity; it cannot read or write library records under the test rules. Never automatically merge accounts by email. Link from an existing approved account first.
5. npm install; npm run check; npm run build. Serve dist via localhost for web tests. For Android use npm run android:add, then open Android Studio or use CI debug APK. For iOS use npm run ios:add on a Mac, then Xcode. Native social authentication needs platform-specific integration; no embedded OAuth popups. Native camera permission and barcode behavior require testing.
6. Keep test records separate. Do not deploy these rules to production. Do not migrate accounts until tested.

Android CI builds an unsigned-for-release debug APK; iOS CI generates project files, not an installable signed IPA. Fire OS is untested. Web preview can be hosted separately after test configuration.
