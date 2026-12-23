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
  API fixtures, exact public ISBN positive smoke, dependency audits. The original
  keyed plan was replaced by the reviewed anonymous ISBN.io single-ISBN
  endpoint (https://isbn.io/terms and https://isbn.io/api permit free commercial
  single lookups). A key may select paid/restricted service, so the key is not
  read, used, bound or required. The conservative anonymous daily cap is 100.
  No backend deploy until previous live endpoint state and rollback are confirmed.
- Required native/web gates: reusable preflight, emulator and simulator startup,
  signed artifacts and digests, store visibility and exact web hosting smoke.
- Physical device checks: upgrade on an existing beta iPhone and Android, scan
  a valid ISBN, inspect positive/missing/offline lookup and compact book add,
  preserve existing library and update dismissal. Outstanding; no assumed
  deferral from Build 115. Need explicit Build 116 approval if deferred.
- No publication until required checks are verified. Existing beta groups only;
  no public or forced update, purchases or unrelated configuration changes.

## Revised owner-approved timing
- Reviewed client predecessor: 441b81267e62a9df89da74429b6db46325b032ea.
- Reviewed backend candidate: 48d6aefd97b4f3cf09aafd47aafe4795fe1c7dc8;
  exact isolated QA run 51352738911 is required, status not yet verified passing.
- Backend: cache first, first validated exact hit, 5s per provider, hedge after
  2.5s, up to 3 concurrent providers per lookup, 8s hard server cap; preserve
  serial legacy route. Shared cancellation does not waive reserved quota.
- Client: allow 10s for modern callable including transport overhead, 8s
  legacy and honor a shorter caller timeout. Existing rights holds are unchanged.
- Local complete app regression and functions suite passed. Native/web hosted,
  isolated emulator/real provider smoke, signing and live gates still required.
  No physical-device deferral is assumed; previous 115 deferral does not apply.
