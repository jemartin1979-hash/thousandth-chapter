# Build 118: startup responsiveness and retained cover display

Owner reports a new Build 117 regression: native icon splash hangs for an existing tester; symptoms began with direct Open Library covers. Device diagnostics are not yet available, so exact cause is unconfirmed.

- Native icon first meaningful frame or a 1.2-second JS-side watchdog under normal execution, independent of React layout, local auth, policy reads, cache restoration and cover IO. Bounded retries on rejected hide. OS and JS process must be running for this safeguard.
- Existing verified identity-bound personal cache remains the first usable Reader; no network required for that cache path. Preserve server authorization fences, revocation, cloud writes, shared screens and first-run verification.
- Defer remote cover normalization, policy requests, cache probes/downloads and image mounting until the cached Reader paints, even if network authorization is pending. Local/embedded photos render normally. No discovery or cover overwrite on startup. Preserve Build 118 retained-cover compatibility.
- Branded ring remains a fallback for an unavailable safe cached Reader, not a blocking gate for successfully restored library.
- Verification: regression tests exercise missing layout, early/watchdog release, bounded retries, deferred remote cover IO, local photo display and existing retained-cover tests. Physical beta-device retained-data cold start online/offline, especially large libraries with legacy Open Library covers, must measure icon duration and interactive Home/Library navigation. No actual device timing or confirmed root cause until measured.
- Optional existing-tester beta update. No mandatory minimum change, backend deployment, policy change or user data migration.

Build 117 added direct Open Library URL parsing to the normal cover-render path, including existing embedded photo strings. Build 118 fast-rejects non-provider references before parsing, and checks the URL type before private disk cache eligibility. The regression instrument verifies zero URL parses for repeated 5 MB embedded photos, local files and unrelated URLs while maintaining exact provider validation. This is a concrete possible 117-related startup cause, not a device-confirmed diagnosis. Supersedes unsigned run 51594097485 (manual cancellation; not a runner failure).
