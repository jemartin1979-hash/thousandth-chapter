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
