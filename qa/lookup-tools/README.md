# Build 116 isolated regression tooling
These pinned dependencies are used exclusively for the demo Firestore emulator
and fixtures, never packaged or deployed. Full npm audits must be retained:
functions and functions-push require zero moderate-or-higher findings. The
separate fixture-only Firebase CLI currently has moderate glob traversal
cancellation and minimatch pattern matching/complexity advisories; this test
invokes only checked-in trusted scripts, fixed config and the demo project,
never untrusted glob patterns or filenames. The unchanged billing fixture's
existing lock has moderate uuid buffer-bound findings (no supplied-buffer UUID
calls in the fixture). Neither fixture toolchain changes the deployed billing
service. High or critical findings block the gate. New or changed moderate
findings must be reviewed before release. Do not use this fixture toolchain for
deployment.

## Provider latency recovery
The initial exact Crossref smoke timed out at 2800ms, but the same public ISBN
returned an exact book in 3401ms (diagnostic run 51325932226). The scholarly
per-provider cap is 4800ms with the previously approved 5500ms total lookup
budget unchanged. All exact-match, provenance, quota, caching and permission
checks remain. DataCite exact DOI metadata passed, but the ISBN search timed
out at 12s (run 51330828774); restrict its search to book type, no facets and
only the four parser fields as documented by DataCite. Fixed public examples
replace broad discovery requests. The ISBN search must still return an actual
exact validated positive book match for release; a DOI-only hit cannot pass.

## Free concurrent routing
The owner approved a five-second provider cap, fallback hedging after 2.5s,
maximum three concurrent providers per lookup, and a hard eight-second modern
server budget. Earlier clients retain their serial four-source lookup. Exact
eligible cached metadata and the first verified exact result short-circuit
further work. A fresh policy check fences returned results; unused subscriptions
are cancelled without cancelling another caller or forgiving reserved quota.
Only the anonymous single-ISBN ISBN.io path is reviewed for commercial use
(https://isbn.io/terms and https://isbn.io/api); no key is read or sent, and the
existing conservative 100-request daily ceiling is enforced even if a higher
routing limit is configured. No credential, binding or IAM change is required.
No cover flags or image rights change. The real DataCite ISBN positive gate is
still mandatory; a timed-out search cannot pass.

## Owner-approved DataCite deferral (Build 116 only)
On December 23 James approved deferring DataCite after exact ISBN smoke
run 51352738911 timed out twice and returned no exact result on the third
fixture. Previous exact ISBN search also failed, despite a positive direct DOI.
The released integration now has no DataCite endpoint; eligibility, quota,
public projection and owner admin routing all enforce a source-level lock.
Old persisted schemas remain readable; no live records are changed. Tests
retain the exact ISBN parser, exercise retained metadata with Crossref, and
prove a stale enabled DataCite rule cannot invoke a network request. The real
positive smoke remains mandatory for ISBN.io and Crossref. DataCite is not
a passed service and must be separately validated before a future version
can remove its lock.
