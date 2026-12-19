# Build 109 startup review — optional beta update

Supersedes the staged Build 108 candidate without modifying it. Version 1.25.4, Android 125027, iOS 109.

The quiet startup path previously rendered an intentionally empty view while restoring the cached session. Retain the native OS launch surface until a meaningful application frame is laid out; web uses the approved branded phrase, not an empty page. If restoration genuinely takes longer than 1.2 seconds, reveal the neutral ring and “Your Next Chapter Awaits” only. No artificial wait is added to ready cache restores. Same-account local appearance reads overlap lease restoration and the first snapshot is reused instead of cloned again. Start cached-path background reconciliation after the first Reader frame; authorization and account-scoped read-only cache rules remain unchanged. No database schema, rules, or deployment changes.

Required verification before distribution:
- Existing release preflight and startup presentation, appearance isolation, cached startup, access/security and integration tests.
- Cold launch with a populated library (including an 864-book collection) on Android, iOS and web; observe no blank frame, no Checking/Opening messages and no overlay on the ready library. Test online and offline; test new/signed-out account, expired/invalid lease, revocation, and account switching.
- Confirm no startup cloud reads on the healthy local-preview path until the Reader is painted; confirm background refresh/revocation and safe fallback for a cache miss.
- Native splash behavior and timing need store-signed physical-device confirmation; simulator and unit tests do not establish that result.

Routine experience/performance correction: optional update, no forced upgrade, no publish or production deploy from this review.
