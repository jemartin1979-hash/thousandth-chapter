# Build 114 • closed beta candidate

## Tester release notes

We’ve temporarily paused some book data sources while we review permissions. Your scanner still works, but some ISBNs and searches may return fewer matches or missing covers. Your saved books and reading history remain in place. If we miss an edition, try manual entry or Find Book Info Online. Sending the ISBN through Manage → Feedback & Support helps us improve coverage.

## Checks before tester rollout

- Check current Android and iOS build numbers before signing. Require permanent preflight and backend emulator success, then signed artifacts and private Admin gateway verification.
- Verify all five sources paused in the owner panel and public projection. Confirm unapproved and cross-account sessions cannot read reports or change settings. Test restoring and pausing only against fixtures.
- Upgrade retained copies on Android and iOS. Verify a scanned miss and text search show the temporary notice, dismissal survives cold start and the browser opens only by request. Check no requests to paused providers on fresh lookup, saved books, thumbnails, recommendations, cover review or boxed sets. Check offline startup, personal photos, history, plan access, ad-free limits and Before You Buy.
- Never release a build that clears existing records. The impact sample is voluntary, read-only and incomplete. Existing untagged data is not proof of origin. Do not clear caches or alter private libraries to enable the pause.
- Verify older versions separately. They do not observe these switches. Record the time each surface is confirmed live.
