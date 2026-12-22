# Build 114 • closed beta candidate

## Tester release notes

We’ve temporarily paused some book data sources while we review permissions. Your scanner still works, but some ISBNs and searches may return fewer matches or missing covers. Your saved books and reading history remain in place. If we miss an edition, try manual entry or Find Book Info Online. Sending the ISBN through Manage → Feedback & Support helps us improve coverage.

## Checks before tester rollout

- Check current Android and iOS build numbers before signing. Require permanent preflight and backend emulator success, then signed artifacts and private Admin gateway verification.
- Verify all five sources paused in the owner panel and public projection. Confirm unapproved and cross-account sessions cannot read reports or change settings. Test restoring and pausing only against fixtures.
- Upgrade retained copies on Android and iOS. Verify a scanned miss and text search show the temporary notice, dismissal survives cold start and the browser opens only by request. Check no requests to paused providers on fresh lookup, saved books, thumbnails, recommendations, cover review or boxed sets. Check offline startup, personal photos, history, plan access, ad-free limits and Before You Buy.
- Never release a build that clears existing records. The impact sample is voluntary, read-only and incomplete. Existing untagged data is not proof of origin. Do not clear caches or alter private libraries to enable the pause.
- Verify older versions separately. They do not observe these switches. Record the time each surface is confirmed live.

## Popup revision

The earlier inline candidate is superseded. Check the popup on Add, Before You Buy, boxed sets, book editor, catalog suggestions, matching, metadata and cover audit. Got it acknowledges that screen for the session. Don’t show again suppresses this advisory on the device. Local-only searches do not request a popup. Confirm that scanning starts after acknowledgement, multiple scans do not re-prompt, and restored provider settings suppress the notice.

## Terms and copyright revision

This revision supersedes both previous candidates. Verify Manage → About → App & Website Terms Of Use offline and compare View Online with the published December 22 Terms. Verify a private cover survives sync and that catalog lookup omits historical image bytes. Only test field removal with disposable fixtures. Test no action on cancellation, stale records, unverified or stale authentication, and a mismatched confirmation. Confirm changed cloud data on another device and check offline edits before enabling the live control. The action does not erase offline copies, backups or exports.
