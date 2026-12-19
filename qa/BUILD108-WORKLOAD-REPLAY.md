# Build 108 targeted workload replay (December 19, 2026)

No Firebase SDK, production reads, real accounts, real device tokens, or network/provider activity. Source-module fixture from exact previous deployed backend review source `2ec2737a9f1a7b312a2ed96b77693ce68210f181` and exact passing Build 108 candidate `8d3e56cf9d286027b0b8b6c2a838f882bf5182d8`. Native client prior and candidate activity behavior are **not** modeled in this fixture; neither are all event handlers, actual Firestore rules/dependent or index charges, service retries, transactions/contention, or latency. This is separate from the earlier 69,015-read production hour and the previously reported broader fixture. Not a full-day billing estimate or release clearance.

The morning fixture starts with 864 owned books and 100 wishes. It adds 35 matching books, edits 40 owned books (20 strictly private note-only changes without an Updated sort change, 10 private edits that change Updated sort, 10 finished-date changes), and then requests 20 identical Recently Read previews. Each add and edit exercises the exact push, wishlist discovery, shared marker and candidate finished-projection invalidation modules with synthetic documents; the preview exercises the selection/projection path without unchanged authorization reads. Earlier source does a capped full scan per preview; candidate lazy projection still cold-scans and reads up to 21 selected books on subsequent warm previews. Candidate intentionally retains invalidations when timestamps or finished dates change. Actual mobile saves may update updatedAt even on private-only edits, so the 20 private-only case is illustrative, not guaranteed in live use.

| Targeted operations | Prior reads | Candidate reads | Prior writes | Candidate writes |
|---|---:|---:|---:|---:|
| 35 adds | 1,713 | 1,713 | 422 | 422 |
| 40 edits | 40 | 20 | 80 | 50 |
| 20 finished previews after adds/edits | 17,980 | 1,318 | 0 | 1 |
| Total | 19,733 | 3,051 | 502 | 473 |

84.5% fewer counted reads; 35 deletes on each side; 35 book-added and 35 wishlist-match simulated push acceptances on each side. Exact ranked preview titles/dates match; no add alerts on edits. Private-only shared marker writes avoided, but finished rank invalidation writes retained. This fixture does not model repeated preview access interleaved with numerous finish-date changes and therefore does not establish a universal savings ratio.

Concurrent independent owners: two waves of one book add per owner, 204 starting books, 100 wishes per linked guest, cold discovery module replacement between waves, one in-memory synthetic push device per connected guest. Both source versions produce identical counts and notifications in each case:

| Owners / linked | First wave reads | Second wave reads | Two-wave book-added & wishlist-match notifications (each) |
|---|---:|---:|---:|
| 20 / 0 | 20 | 20 | 0 |
| 20 / 5 | 760 | 250 | 10 |
| 20 / 20 | 2,980 | 940 | 40 |
| 50 / 0 | 50 | 50 | 0 |
| 50 / 50 | 7,450 | 2,350 | 100 |

No concurrency regression for independent adds in these modules; cold connected work remains expensive. Benchmark output in BUILD108-WORKLOAD-RESULTS.jsonl. Run from the repo root with both exact source trees checked out to separate paths: `node scripts/replay-build108.cjs /path/to/prior /path/to/candidate`. Workflow below pins both refs for reproducibility. Add an actual rule-billing and read/write/delete telemetry comparison after separately approved safe deployment, and measure normal 24h use; target remains under 10,000 reads/day for fewer than 20 active users. Device and live backend gates remain required.
