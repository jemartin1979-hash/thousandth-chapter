# TTC wishlist discovery and shared sync — review candidate, December 18, 2026

## Backend discovery optimization

Stage 1 introduces server-owned random version markers at hashed guest paths in wishlistDiscoveryVersionsV1. The marker contains only a random version; no book details or raw UID are persisted. The existing rules deny unmatched private-root paths. Validate against exact active production rules before rollout, and add marker cleanup to account deletion. On a real wishlist membership or normalized identity change (including deletions and opt-out), write the marker before the existing fresh baseline scan. Repeated events invalidate conservatively. Cache use remains off by default.

Stage 2, after Stage 1's deployed revision is verified, every older book-trigger invocation has drained, and marker writes are confirmed, opts in to a bounded in-process cache for targeted owner-book deltas. Six-hour lazy cache expiration, no timer, never reuse data across DB instances/accounts, read the current random version for each delta, no cached permissions. Accepted grants, current ownership/borrowed state, current wish identity and recipient opt-in are still verified before delivery. Guest-driven baseline scans are always fresh. Missing marker is initialized with create-only semantics; failed marker read, oversize cache, restart, or eviction falls back to authoritative query. Existing receipt key is unchanged. A simultaneous guest wish addition either invalidates the cache before the owner delta or matches the saved owner book during the fresh guest baseline. No deployment or production user data change in review branch.

## Morning workload replay, controlled fixture

Original source 1ca66a72d44c3229e385a1fd151d085928f333eb; deployed source e974b477dfc714aeef7de2cf056c8854a6d47101. 75 book-change requests, 864 final library size, synthetic one connected guest with 100 wishes, immediate push on, 30/35/40 simulated true additions and remaining metadata edits. Actual aggregate 7–8 AM Central 69,015 Firestore reads is not a per-handler trace. Fixture does not prove actual savings or total daily quota usage.

| Adds | Original | Deployed | Candidate, warm | Wishlist query documents, deployed to candidate |
| ---: | ---: | ---: | ---: | ---: |
| 30 | 29925 | 4952 | 2082 | 3000 to 100 |
| 35 | 34805 | 5612 | 2247 | 3500 to 100 |
| 40 | 39675 | 6287 | 2427 | 4000 to 100 |

35 adds, healthy goal state: 4950 original, 4775 deployed, 1410 candidate. Cold instance every 10 events: 2947; cold instance every invocation: 5647 (35-read overhead versus deployed), preserves all alerts. 500-wish guest: 48805 original, 19612 deployed, 2647 candidate warm. 38 expected push notifications in 35-add/100-wish scenario, all preserved. New marker costs one initial write per guest plus one on each relevant wish mutation. Memory bounded to 64 guests, 1000 wishes/96 KiB per guest. Test fixture exercises multiple independent instances, delayed event baseline, deleted wishes, invalidation collision, opt-out, revocation, marker failure and lazy expiry.

Reproduce after making detached worktrees on original and deployed SHAs:
```sh
node scripts/test-wishlist-version-cache.cjs
node scripts/test-event-work.cjs
node scripts/test-push.cjs
node scripts/test-read-fanout.cjs
TTC_ORIGINAL_SOURCE=/absolute/path/to/original TTC_DEPLOYED_SOURCE=/absolute/path/to/deployed node scripts/replay-wishlist-cache.cjs
```

## Client sync requirements (separate pending implementation, not deployed)

- No routine polling while backgrounded, closed, or open-but-idle. Local own library, wishlist, TBR, recent added and own sliders derive from cache; no duplicate client preflight for ordinary self data. Continue authoritative server-side owner/permission checks, maintenance/revocation enforcement and necessary integrity checks (e.g. an open loan). Lifetime membership no periodic revalidation; initial verification, explicit invalidation, actual subscription/revocation events still handled. Monthly/annual membership uses known renewal/expiry.
- Other users' wishlist and shared content: six-hour change-only synchronization, only when active and relevant. Separate authorization lease/explicit revocation invalidation from cached content freshness, and never display protected content past the allowed grant. No full refresh just because the grant is renewed.
- New books: if a configured push/email provider actually accepts the book-added notification for delivery, mark the recipient's affected scope for immediate incremental refresh on next active use (or current active display); an email alone cannot wake the device. No user notification received is assumed; notification sent/accepted is the exception. Otherwise six-hour update only on changed version. Lost invalidations fall back to the scheduled check. No client polling or payload download on idle devices.
- Use the existing sharedChangesV1 per-grant book change index as the foundation: record scope-specific changes (not private notes or unrelated lists), retain an authorized version/cursor per scope, request only changed authorized book IDs/records and deletion tombstones. Avoid the existing Home wishlist/TBR bounded 101-document query for a 20-book preview whenever a valid snapshot exists. One full initial/recovery baseline only. Recompute order locally, fetch only a needed replacement if a limited local row has an eviction. New grants/changed permissions invalidate content regardless of schedule; no raw IDs/metadata from revoked scopes.
- Secure version/cursor handling must account for delayed/out-of-order events, rapid edits, deletions, membership transitions and permission changes. Add tests for no idle reads, unchanged version zero book reads, single insert/edit/delete, duplicate events, missed notifications, provider-accepted push/email, no data visibility on revocation or account switching, cold/missing cache recovery, and bounded row ordering.
- No new build or production rollout until these client and backend contracts pass regression/authorization tests.

- Apply the same normalized incremental cache across ALL own and authorized shared lists/sliders (Owned, Wishlist, TBR, recent, reading, finished, collections, shelves). One book payload read, many local views. Keep urgent loan/availability, permission revocation, and provider-accepted addition notifications immediate. Recompute personal analytics/goal displays locally; server notification integrity remains authoritative.
