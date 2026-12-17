# Phase 3 — database access, read economy, App Check (working Build 100)

Development baseline: released Build 099 backend commit a5d9ff9762333145ab23b113992c31b393004ffc. Build 100 is a working label; do not mark a tester update published or required.

## First development increment
- Match lookups require a current production cloud entitlement. Disabled/deletion-pending candidates are skipped before entitlement or private book reads. Approval and entitlement decisions for each candidate owner are reused within one invocation (never shared or persisted). Current source books still determine match confidence, with only anonymous scores returned.
- Connected Libraries, projected shared Home rows, contributor edits, and borrowing/lending cloud operations require the production-eligible entitlement result as well as their specific feature entitlement. Sandbox Premium remains usable for device-only features. Existing authorized disconnect/return cleanup paths are retained; explicit entitlement readers are mandatory for protected features.
- Separate Firestore candidate denies direct library data access while an approval is flagged for deletion; existing self-approval recovery read remains available. Existing production/sandbox/revocation, server-only and cross-account controls remain. The production deployment configuration and pinned rule checksums are unchanged on purpose.
- Seven local fixture suites passed: private matching (including read counts and sandbox exclusion), profile connections, shared Home, invitation/connection authorization, contributor edits, shared cover projections, lending. Fixture-only CI will re-run under Node 22 and evaluate candidate rules with a demo emulator. No cloud identity or deployment credentials.

## Before release
- Audit all Admin SDK endpoints, membership/role checks, cross-account mutation and deletion-pending authorization; expand adversarial fixtures, including revoked grants, disabled users and cleanup cases.
- Reconcile candidate rules and rollout checksum/rollback with the actual deployed backend, after emulator and backward-compatibility testing.
- Review user data fields against real Android/iOS/web serializers; only add field constraints after auditing existing formats/legacy records.
- Trace startup/background cache and shared-library refresh on all platforms; quantify reads before/after with controlled fixtures (not simulated production traffic). Do not promise zero aggregate billing.
- Add App Check readiness inventory and monitor-only QA/test coverage for Android, iOS and web; enforce only after legitimate existing clients and supported older builds demonstrably remain compatible.
- Full regression, signed artifacts, beta distribution approval and explicit required-vs-recommended update decision. No deployment or version bump as part of this development increment.

## Second development increment
- CI run 50182036727 completed successfully: original Phase 3 fixture suite, baseline production rules and separate candidate rules.
- Apply the same active-approval predicate (legacy missing flag is valid; deletion-pending/malformed flag is denied) to subscription live-session, matching, connected library view and metadata updates, Home/profile sharing, loan actions, catalog participation, expired library, Free scan saves and native account-link bridge. Add protection to the callable boundaries for shared-library reads/edits, Home/lending, catalog lookup/propose and archive access: validate the current Auth record, verified email and session revocation cutoff before the handler. The existing user-token access check already used this guard. No new Firestore reads for the Auth record check.
- Reject nonactive approvals before entitlement, receipt, retained-book, and matching-book reads. Charge the matching daily lookup quota for any well-formed saved ID, including a missing book, to avoid an unrestricted missing-book lookup path. After the limit, no source book read.
- Local targeted tests pass for current identity, match privacy/read counts/quota, profile connections, Home scopes, invitations, contributor edits, cover projection, lending, catalog, Free scan, retained library and native account linking. The next branch CI run repeats these and the rules-emulator tests.
- Client branch react-phase3-100-development started from the exact released stage. Local cache grant expiry and invalidation fixtures pass, including versioned shared payload reuse with unchanged markers. Separate isolated client CI validates those along with snapshot/change-feed tests.
- App Check readiness: monitor-only integration plan recorded on client branch; no provider registration, no fake attestation, no enforcement, no project settings or production data changed.
- Remaining: complete endpoint-by-endpoint and field schema authorization inventory (including background notification handlers and raw Firestore rules limitations); real-device cache/sync measurements; provider setup and real test attestations; compatibility, rollout checksum reconciliation, release gates. These are development patches, not yet deployed to testers.
