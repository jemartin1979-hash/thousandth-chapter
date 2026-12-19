# Build 108 review scope (not deployed)

Based on released native 107 and exact verified responsive web-header source.
Candidate identity 1.25.4 / iOS 108; store Android counter to be verified before
signing. Proposed optional update.

Implemented in candidate: collapsed reading daily details, local draft filters
with pinned actions + close, responsive shelf title/progress (actual width),
ASIN or exact work-identity explicit cover recovery, shared popup close and
goal/notification footer controls. No reading-log data migration.

Separate backend candidate: verified current own UID/identity before dependent
rules reads; explicit allowlisted write paths and server-only sync hints;
remove one redundant approval lookup on shared Home rows (transaction still
checks both users); versioned finished preview projection storing only ordered
IDs, returning current book docs under live authorization. Rebuild on version
change, missing/changed selected docs, expiry and absent feed. Cold initial
scan is still required; established full-shelf semantics are unchanged.
Fixture results 864-book collection, 20 unchanged recently-read previews:
old 17,280 book docs; new 1,303 total projection/book/feed reads (92% lower);
excludes authorization and production billing. Cold 866, warm 23; plus one
redundant approval read removed per shared Home call. Not a 24h production total.

Outstanding before distribution: all CI checks and actual small-screen runtime
tests, remaining app-wide popup audit, device-attested App Check verification,
backend emulator checks and source-to-live deployment verification, full heavy
and concurrency replay, grant manifest/authorization traffic improvements,
indexed recent-read migration replacing the first scan, further event fan-out
and goal counter work, cache encryption/recovery, private admin separation.
No production data, access policy, enforcement or store settings changed.
