# TTC additional database efficiency review — December 18, 2026

Status: review-only backend candidate; no Firebase deployment, entitlement change, release or live-user data modification. Builds on the stage-two versioned wishlist cache review (1dd93af0). Not a replacement for the pending Build 105 native changes. No Firestore rule widening.

## Changes

* A cold wishlist matching process can read a bounded, versioned, hashed, private per-guest projection instead of reading every wishlist document. The initial eligible match builds it lazily; no background backfill. It is nested under the user's existing server-written book-change subtree, outside the direct change-feed query and covered by recursive account deletion. Only the account itself can read it under existing approved, verified, paid access rules. Guests cannot read each other's projections; clients cannot write them. Store only salted hashes of normalized ISBN and title/author identity and book IDs, not raw book metadata. Max 1000 rows or 224 KiB, expires lazily after seven days. An absent, invalid, expired, oversized or unreadable projection falls back to authoritative source reads. Writes transactionally compare the already-observed version and current account approval. Changed wishlist identity or membership invalidates the marker; a baseline always reads authoritative wishes. A live candidate wish, owner book, approved users, current accepted grant, opt-in and original receipt deduplication are checked before dispatch. Derived indexes never authorize permissions.
* Consolidate four completed release watermarks into one private overview. Completed canonical per-platform markers remain authoritative; a signed release event still checks its channel immediately. Scheduled recovery confirms canonical watermark at least daily for completed channels. Failure to write/read optimization falls back safely. If an administrator manually deletes/resets a canonical marker to force replay, also clear its corresponding overview entry (otherwise scheduled recovery may wait up to 24 hours); avoid unsupported manual resets.
* Skip an owner approval read on owner-book notifications when there are no eligible connected recipients. Eligible notifications keep original approval and transaction checks.

## Replayed workload (deterministic synthetic instrumented document operations)

Two waves of one new owned book per user, independent connected recipient with 100 wishes and both notifications enabled when connected; force a completely new discovery process between waves. Prior RAM-only versioned-cache candidate compared with new durable versioned cache. This is NOT a production billing measurement, does not model all SDK/rule reads/retries/index-entry costs, and must not be substituted for actual Firebase metrics.

| Cohort | Prior first cold | New first cold | Prior subsequent cold | New subsequent cold |
|---|---:|---:|---:|---:|
| 20 users, none connected | 120 | 100 | 120 | 100 |
| 20 users, 5 connected | 840 | 840 | 840 | 330 |
| 20 users, all connected | 3000 | 3060 | 3000 | 1020 |
| 50 users, none connected | 300 | 250 | 300 | 250 |
| 50 users, all connected | 7500 | 7650 | 7500 | 2550 |

First-use durable indexing adds 3 reads and 1 write per linked recipient (offset by no-recipient fast path in mixed case). 50 linked first-wave writes 850 -> 900; second-wave writes remain 800. Across both waves, all-linked 50 sends 100 book-added and 100 wishlist-match notifications in both versions. No links send none. These are not complete daily totals. Previous 7–8 AM replay was measured separately and numbers cannot be directly added.

Release recovery ticks with all four channels unchanged: 143 ticks read 715 prior -> 286 after initial migration (429 saved; 3 fewer per ordinary tick, about 432 daily before reconciliation/weekly migration overhead). The first aggregate migration costs 10 reads instead of 5; canonical reconciliation incurs some periodic reads. No live worker schedule/notification latency changes.

## Gates and rollout

Existing version marker producer first, allow old trigger instances to drain, verify mutation markers across process boundaries, then activate cache readers and durable projection. Do not enable persisted indexes while a legacy wishlist writer can omit marker updates. Verify mixed app versions, first index creation, live revocation/opt-out, account deletion, delayed trigger recovery, notification delivery and release rollback. Verify security-rule emulator, fixture replay, and backend deployment canary before rollout. Separate native Build 105 and backend review integration; routine optimization is optional update, no forced upgrade introduced here. Inspect real operation counts at 15/60min and daily; roll back on missed notifications/access, unexplained reads/writes or failures. Under 10,000 total reads/day at fewer than 20 users is a release acceptance criterion; aim materially lower and demonstrate from actual monitoring before claiming attainment.

## Next highest-value work

* Shared finished/history Home preview currently scans up to ~1000 books to select most recently finished. Introduce server-derived per-book last-finished and scoped, ordered bounded queries; stage migration and fallback for legacy clients. Prove sort, edits, multiple readings and deletion/revocation; do not change grant lease.
* Shared-scope change revisions: avoid invalidating unrelated sliders for private-only changes, but full inventory currently carries timestamps. Compare exact authorized views and stage old-writer compatibility before removing markers. Then send only changed projections/tombstones and validate convergence across devices.
* Scheduled jobs (release/notification, lending, digest, milestone): empty queries and scheduler coordination still cost reads when nobody is active. Develop due-work/event-driven dispatch with durable retries and sparse reconciliation, no idle user permission checks, no delayed urgent release/access events. Instrument reads per feature and per active user/day; never log private book fields.
* ISBN catalog lookup: measure repeated resolver/rate limiter requests and cache exact normalized public metadata on device or server with safe TTL; never use lookup cache in place of permissions or quota enforcement.

Local test suite: wishlist version cache, persistent projection, release overview, push behavior; concurrency replay takes two checkout dirs (wishlist-candidate at parent commit and efficiency-candidate at new candidate) in working directory. CI includes fixture tests and Firestore rules emulator.
