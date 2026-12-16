# TTC cache-first release candidate (proposed 087)
Based on staged 086 (not a released binary). Companion backend: cache-first backend candidate based on the staged shared-cover fix. Do not publish automatically.

## Device evidence, 16 Dec 2026 (Central)
- Library warm resume 5 observed project reads; 8 consecutive idle minutes zero.
- Manage warm resume 6 reads; settings change interval 150 reads (61/88/1).
- Home with sliders enabled 148 reads in a single visit; Home warm resume 107 reads.
- Home with sliders disabled zero observed reads. Two shared sliders across two visits 303 reads; visible cover loading/missing covers, existing 90s Refresh Shared Library Shelves prompt.
- Two personal sliders: zero observed Home reads; no visible cover reloading. Recommendations enabled on its own test: zero through 7:50.
Project totals may include other users, reporting delay, background jobs and rule-dependent reads; these are not per-device billed-read measurements.

## Changes
- Shared session read store with independent caller cancellation, bounded LRU, fixed leases, account-object isolation, no error caching and fenced invalidation. Covers page reads for connection/settings selectors, shared inventory/shelves, loan pages, catalog and matching suggestions, owner admin lists and retained-library callable pages. Ordinary saves reuse a recent successfully verified account check; the server still enforces rules and revision checks. Existing persistent personal library/settings/reading archive/covers and incremental book feed retained.
- Home requests the incoming authorized versioned grant list once per 90s authorization lease, uses cached previews immediately on warm navigation, and reuses protected payload only while authorized. At lease renewal, an unchanged server grant plus head avoids a full collection query; a change fetches the affected shelf, revoked/paused/scope-reduced access hides content. Legacy server lacking a versioned grant uses a 90s nonrenewable payload cache and fresh query after expiry. No shared contents stored persistently on disk. Existing privileged actions force fresh server checks and mutations fence cached results.
- When active shared Home needs renewal, the grant check can produce a small number of necessary security reads. No new shared Home polling when backgrounded or on other tabs. Ordinary navigation inside a valid lease generates no redundant reads. This is not a promise of zero Firestore billing: initial, security, actual change, explicitly requested refresh, rule, and conflict reads remain.
- Backend recent preview uses indexed added-date ordering and limits to 21 documents (20 + truncation sentinel), instead of 101. Other first/changed shared shelf queries retain their existing sorting and larger cap until a server-maintained sorted projection is designed. Shared-cover fix carried forward in backend branch.
- Local operation counters distinguish read-cache network requests, hits, joined calls, account clearance and subscription calls. No personal content or telemetry upload. Counters are not billing metrics.

## Local verification
Node direct tests: readCache.test.cjs; sharedReadCache.test.cjs (VM uses actual sharing module and mocked callable responses); liveLibrary.test.cjs; cloudCache.test.cjs; bookFeed.test.cjs; backend test-home-shared-backend.cjs. Full React UI tests and native builds require project dependencies/build pipeline; live platform metrics and permission grant/marker deployment must be verified before release. The protected payload cache is in-memory; persistent shared caching across process termination needs a separate authenticated encrypted-storage design. Remote preference/calendar sync remains coalesced into the normal account refresh and does not yet have its own change-version manifest. No release or database mutation performed.

## Release gates
1. Run entire existing npm test suite and native/web release gates, then compare actual Firestore read counts with same physical-device test procedure. Test repeated every-page navigation, including Settings, shared library, borrowing, notification destinations and catalog matches.
2. Test changed remote book, revoked/suspended connection, old app/backend fallback, permission edits, account switching, concurrent writes, no-change app warm resume, and stale/offline cache behavior.
3. Validate on Android, iOS and web; confirm all shared covers in authorized Home previews. Distinguish actual backend queries, response payload and billing.
4. No automatic deployment; owner review first.

## Separate next change: database Maintenance Mode
Admin-only switch **Disable Standard User Access**, initially off. Preserve designated owner/admin session; all other standard accounts receive a blocking message: “Access is temporarily blocked for database maintenance. Please try again later.” Enforce in Firestore rules and all consumer Cloud Functions, not just a client display, including previously signed-in and older clients. Abort pending sync and prevent new cloud saves while active; retain unsent local work and never revoke subscriptions, remove accounts or delete libraries. Automatic reopening or Retry after the switch is disabled. Verify with owner and non-owner test accounts before activation. Keep control plane accessible to owner, fail safely on configuration errors, and audit activation/deactivation. This switch is a separate outstanding implementation; no live lockout or rule changes were performed for this candidate.
