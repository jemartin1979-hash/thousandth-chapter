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
