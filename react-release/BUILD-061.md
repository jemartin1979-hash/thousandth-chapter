# TTC React 1.25.0 — Build 061 release candidate
December 15, 2026 • **NOT released, NOT approved for tester distribution**

The decision is to use the existing beta's official release pipeline and its existing signing identities. The 060 review APK and source remain untouched. Do not sign the public/beta application with the private review key. No tester accounts, update-policy records, Firebase data, Firebase rules, distribution tracks or websites have been changed in preparing this candidate. This is a source ZIP, not an APK or an IPA.

## Candidate implementation

- Retains all approved 060 UI changes and the merged Firestore review from Build 053. Review mode is still owner-only by default; the explicitly selected beta mode checks the signed-in identity, server approval, verified email and eligible plan. Existing testers only; enrollment and plan parity are release blockers.
- Uses existing Firestore paths: `users/{uid}/books`, `preferences/library`, `preferences/notifications` and `readingYears/{year}/pages`. Document-level update masks, update-time preconditions, account scope and atomic commits keep unrelated fields intact and reject stale concurrent edits. An account-specific pending-save journal handles ambiguous commit responses; pending retries reconfirm the relevant cloud records and loan restrictions. No destructive whole-library replacement or silent migration from the owner's private review data.
- Candidate live adapters use the existing feedback, sharing, contributor and loan function paths. They were exercised with synthetic fixtures, not live tester accounts.
- Keeps the prior optimization patch and focused tests in `review/firestore/`. The earlier beta patch remains a separate change against the archived legacy source and is not assumed deployed.

## Database and caching requirements

- Opening a library requests the server's existing `bookSync:1` grant. A server-granted epoch and timestamp qualify the persistent, account-scoped raw document cache. The first authorized bootstrap enumerates the library; later refreshes query `bookChangesV1` from the stored checkpoint and fetch only affected book documents, including confirmed deletions. Timestamp ties are replayed using marker tokens. Account/epoch mismatch, incomplete checkpoint, malformed response or unavailable feed falls back to a fresh server snapshot, never a guessed change feed.
- An ordinary save uses an atomic delta and the returned update-time receipts; it does not reread every book. The local cache is advanced with the confirmed write before clearing the journal. A pending or explicitly requested recovery refresh reads fresh data for safety. Foreground refreshes are throttled to five minutes; no passive per-second book polling.
- Reading archive pages are reused when their current server metadata revision matches the cached page revision. Preferences and archive metadata are checked on authorized refreshes. No cache can grant cloud access.
- Previous coalescing of overlapping shared inventory and public-feature lookups remains. Successful public sign-in feature flags are reused for 60 seconds in beta mode. Entitlements and approval gates are not replaced by stale cached values. Existing shared inventory permission expiration and explicit refresh behavior remain.
- Every personal-library HTTPS cover uses one native file cache per account in the app documents directory, capped at 256 MiB/1,600 files with concurrent identical requests deduplicated and at most four downloads in flight. Cache persists over ordinary same-package updates; eviction, clearing app data, uninstall, failed downloads or changed source URLs can cause redownloads. The browser still uses its platform image cache. Shared or unowned search results are not persisted by this personal-cover cache. Native device verification remains outstanding.
- Optional local `globalThis.__ttcUsage` counters track request/document counts and cover hits/downloads without book contents or user IDs. These are diagnostic operation counts, not Firebase billing totals.

### Local evidence

- Automated regressions and focused tests in `review/061/`. The 635-book model demonstrated zero book-document fetches on a no-change refresh (marker query plus other necessary reads still apply), and three exact document requests for three changed IDs including deletion. Integration fixture validates persisted restart reuse, a single changed record, stable archived-page reuse, and full bootstrap after an epoch change.
- Final Android Hermes, iOS Hermes and web JS export logs are included. Synthetic release counters and iOS identifiers in those tests are compile fixtures, not approved app IDs/counters or signing evidence. No full native APK/IPA compilation, package signing, physical installation or Firebase deployment was performed.

## Blocking checks before giving this build to testers

Run `npm run release:check`; it must refuse distribution until every required check in `release-gate.json` has verified evidence. Do not mark gates complete just because a source/bundle compiles.

1. Use the original Android signing configuration, actual released package and version code (actual Play run 70 verified com.thethousandthchapter.app, version code 124041), the existing iOS TestFlight provisioning/profile and bundle ID, and the live web hosting pipeline. Confirm the signature from the deployed app, not the private review APK. Use forward-only distribution counters. A release host with Android SDK/Gradle and macOS/Xcode is required. These and the current beta distribution credentials are not available in this workspace.
2. Verify current server rules, non-owner approved/unapproved/suspended and plan flows, data isolation, account linking, billing and enrollment. Legacy Free/local-only, pending additions/edits, stored offline state and web session/device migrations must preserve existing tester data; currently they are not implemented or not verified. Non-premium replacement is intentionally blocked. Implement/verify full import and recovery, push registration, email and notification delivery, notification history, admin/catalog parity, real contributor/lending/sharing/feedback calls. Do not treat mock adapters as production proof.
3. Test on an authorized controlled account with the prior app installed on Android and iOS, including upgrade, login/restore, app-offline and online reconnect, editing and cross-device deletions, pending commit crash, media and barcode scanner, profile/subscription and notification actions. Inspect real server results with existing permissions; never turn off rules to obtain a pass.
4. Confirm the backend advertises version-1 book and shared change feeds and their writers/retention, including writes from the legacy beta and this candidate, and validate scope/revocation. Compare baseline versus candidate with the same user and dataset: cold start, warm restart, idle, foreground, 16 individual adds, updates/deletes, shared-library navigation, and push registration. Measure actual Firestore document reads, writes and backend function traffic (nativePush, libraryProfileConnections, betaAdministration). Check that grants, preference reads and backend trigger activity do not erase the savings. No actual reduction in billed reads is claimed yet.
5. Test persistent cover reuse with exact preceding application identity, after restart, after a same-package update and with offline/access changes. Native cache writes must not compromise device storage, and shared access must remain scoped.

## Official build host configuration

Use the existing official pipeline, not a new signing identity. Source enables beta only when `EXPO_PUBLIC_TTC_RELEASE_CHANNEL=beta`; also set the platform explicitly. The actual release pipeline is unavailable here.

- Android: `TTC_RELEASE_PLATFORM=android`, `TTC_ANDROID_APPLICATION_ID`, `TTC_PREVIOUS_ANDROID_VERSION_CODE`, `TTC_ANDROID_VERSION_CODE` from verified official artifacts, existing Google OAuth registration and release keystore externally.
- iOS: `TTC_RELEASE_PLATFORM=ios`, `TTC_IOS_BUNDLE_ID`, `TTC_PREVIOUS_IOS_BUILD_NUMBER`, `TTC_IOS_BUILD_NUMBER`, `EXPO_PUBLIC_TTC_GOOGLE_IOS_ID` from verified official artifacts, existing Apple team and provisioning externally.
- Web: `TTC_RELEASE_PLATFORM=web` with the verified beta project/hosting pipeline. Check session/cache and local-state migration before any production publish.

The internal build number (061) is not the official store build counter. Retain the existing private owner package by leaving beta mode unset.

## Rollback and distribution sequence

Preserve the actual currently distributed Android/iOS/web artifacts, matching source, update policy and Firebase rules/functions configuration. The previously verified pre-React backup is valuable but is not a current backup; create a new protected backup immediately before release and compare it without touching live data. Rehearse rollback on controlled accounts, with forward-safe data/schema compatibility.

Once all gates pass, distribute to the existing testers (not public launch), and monitor errors, user-reported problems, writes and reads. If a material issue occurs, pause the tester rollout and restore the former web deployment or republish known-good native source through the existing official pipeline using appropriately higher build counters. Preserve changes made after the rollout; do not blindly replace the live database with an older snapshot. Restrict changes during recovery only if needed and compare any targeted repair against the protected backup. Do not send tester release notifications until distribution succeeds.

### Beta version and verified existing distribution identities
Reserve 2.0.0 for public launch. This conversion candidate uses marketing version 1.25.0, internal build 061, Android code 125001 and iOS build 80. Latest verified legacy beta is v1.24.4 (Android 124041, TestFlight 79). Both released native apps use com.thethousandthchapter.app; the separate review package remains untouched.
