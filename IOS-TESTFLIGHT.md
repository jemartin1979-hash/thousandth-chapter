# iPhone and iPad beta — 1.12.4

The iOS branch is isolated from the Play and web release. No Firestore rules or shared data changes are required.

1. Register explicit App ID `com.thethousandthchapter.app` with Apple; prepare Push Notifications for a later release.
2. Create an iOS app record named The Thousandth Chapter in App Store Connect, SKU TTC-IOS, English (U.S.).
3. Register the same bundle ID as a new Apple platform app in the existing `thousandth-chapter-dev` Firebase project, with Google sign-in enabled. Download the current GoogleService-Info.plist.
4. Configure GitHub Actions secret `TTC_IOS_GOOGLE_SERVICE_INFO_PLIST` with the complete plaintext plist. It is Firebase client configuration, not an admin service-account key.
5. Build the simulator first. The branch can compile without Firebase configuration, but a signed app requires it. No public release or upload happens by default.

## Signing and TestFlight

Use an Apple Distribution certificate with its private key in a password-protected PKCS#12 file and an App Store Connect distribution provisioning profile for this bundle ID. The certificate and profile must be from the same Apple team. Create an App Store Connect API team key with permission to upload builds. Keep private keys out of the repo and chat.

Configure repository Actions secrets:

- TTC_IOS_DISTRIBUTION_P12_BASE64: Base64 of the password-protected PKCS#12 file.
- TTC_IOS_DISTRIBUTION_P12_PASSWORD: password.
- TTC_IOS_PROFILE_BASE64: Base64 of the Apple distribution provisioning profile.
- TTC_ASC_API_KEY_P8: contents of the App Store Connect API key file.
- TTC_ASC_KEY_ID: API key ID.
- TTC_ASC_ISSUER_ID: API issuer ID.
- TTC_APPLE_TEAM_ID: Developer Program Team ID.

After the signing configuration is complete, enable the Actions variable TTC_IOS_UPLOAD_ENABLED=true, then trigger a new build on the isolated branch. The workflow compiles first, then archives and uploads to TestFlight. A public App Store release is not part of this process.

## First-device checks

- Email/password and Google sign-in into existing account, correct library contents and settings.
- Sign-in linking and unlinking without changing the user ID.
- Home layout and navigation on iPhone and iPad, including landscape.
- Manual add, cover photo, camera access and barcode scan.
- Sharing, invitations and feedback.
- Version shown in More; use TestFlight to install new beta builds.

Native Apple sign-in, push notifications, and improved real-world automatic cover cropping are separate follow-up work. Public App Store review requirements must be checked before release.

## Build 4 startup recovery
Build 3 could remain at the private-library connection screen on a physical iPhone. Build 4 packages Firebase JS in the app rather than fetching executable modules from the CDN at startup, initializes JS authentication without the browser popup/redirect resolver, and bounds startup waits with visible retry errors. The native Google credential handoff is preserved. Existing account data and Firebase rules are unchanged. Device testing is still required.

Minimum iOS deployment target is now 15.0. Apple also requires Xcode 27 / iOS 27 SDK from April 2027; update the runner before that deadline.

## v1.12.5 beta

The existing TestFlight workflow builds version 1.12.5 from the established iOS branch, retaining its signing secrets and sequential build numbers. On physical iPhone/iPad, verify all page content remains below the status bar; book detail/edit headers are visible and scrollable fields remain accessible with the keyboard open; bottom menu respects the home indicator without excessive space; and paginated book search works. Verify existing sign-ins and library data. Scanner redesign, Apple sign-in and push notifications remain future work.

## Export compliance

The account holder confirmed the current App Store Connect answer is **None of the algorithms mentioned above**, with no additional documentation requested. Future iOS builds default to `ITSAppUsesNonExemptEncryption = false` and verify that value in the signed archive. Reassess this declaration if the app or bundled libraries change their use of encryption. Set the repository Actions variable `TTC_IOS_EXPORT_EXEMPT` to `false` to omit the declaration and restore the manual questionnaire until reviewed.
