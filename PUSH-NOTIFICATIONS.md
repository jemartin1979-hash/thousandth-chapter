# Native push beta 1.13.0

Manage > Account & Updates > Notifications. Enable on each device, allow system permission, then send a test. Alerts cover incoming and accepted library connections, ended access to accepted shared libraries, and new additions to shared Inventory, TBR and Wishlist lists. Android now uses a dedicated native alert channel and high-priority FCM delivery. The installed app must be opened after updating to initialize its channel. All lock-screen text is generic; existing emails and connection records remain authoritative. Signing out unregisters the device and deletes its token when possible; if offline and both operations fail, old generic alerts may continue until token cleanup or the registration expires (30 days). A registration is account-bound, refreshed on app launch/focus, and closed on explicit disable. Web push is not included.

## Deployment (development Firebase only)
After candidate build/test checks pass, deploy only the isolated native-push codebase (three isolated push functions) from the 1.13.0 checkout:
```
npm install --prefix functions-push
node scripts/test-push.cjs
npx firebase-tools deploy --config firebase.push.json --only functions:native-push --project thousandth-chapter-dev
```
No rules change: these new root collections are server-only and not matched by the existing public/user rules. Ensure Firebase Cloud Messaging API is enabled and the Cloud Functions runtime account has permission to send FCM. Do not deploy unrelated admin or account functions. Production APNs key and new matching App Store provisioning profile are configured by the account holder. The native build asserts production aps-environment entitlement before upload.

## Test
- Existing Android/iOS sign-ins and data intact; Manage icon/label.
- Enable, deny, disable, re-enable; test alert while foregrounded and while in background.
- From approved account A, invite approved B. B receives an alert; acceptance alerts A. Add a book to a shared list and verify only authorized viewers receive an alert; adding to an unshared list does not alert them. Revoke access and confirm B receives the access-ended alert. Email and in-app sharing still work.
- Sign out and sign in as another account; no prior account alerts.
- Test with both phone platforms, including device notification settings.
- Validate Android internal upload and TestFlight build before broader release.
