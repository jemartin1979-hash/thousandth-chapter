# Build 116 closed beta candidate
- Existing app: com.thethousandthchapter.app; 1.25.10, Android 125034, iOS 116.
- Optional update: lookup-provider functionality, no minimum-version change.
- Baseline: Build 115 publication 51301202862 at 138269e488436bc29ef4c356b97184e43cb6874b. Prior backend-release 85392173bff12fa9e2f97b35e19a9b50a923cef6.
- Scope: server-mediated, exact ISBN lookups, provider availability/ordering in
  the existing private administration console, no direct new device-to-provider
  requests; no paid requests, no raw provider records or artwork, no account
  or entitlement changes. Preserve prior provider settings and offline results.
- Reviewed client reference: 9d7166a0c3244b56d66025a2c8467a88d0852280.
- New client tests: legacy and modern policy projection, validation, exact ISBN
  mismatch, disabled providers, malformed policy, no direct Crossref modern
  requests, signed-out restrictions and no inappropriate metadata fields.
- Required backend gates: isolated emulator roles/permissions, billing regression,
  API fixtures, exact public ISBN positive smoke, dependency audits. Key existence
  and scoped runtime binding must be verified without exposing the ISBN.io key.
  No backend deploy until previous live endpoint state and rollback are confirmed.
- Required native/web gates: reusable preflight, emulator and simulator startup,
  signed artifacts and digests, store visibility and exact web hosting smoke.
- Physical device checks: upgrade on an existing beta iPhone and Android, scan
  a valid ISBN, inspect positive/missing/offline lookup and compact book add,
  preserve existing library and update dismissal. Outstanding; no assumed
  deferral from Build 115. Need explicit Build 116 approval if deferred.
- No publication until required checks are verified. Existing beta groups only;
  no public or forced update, purchases or unrelated configuration changes.
