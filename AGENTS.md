# TTC repository instructions

For every application, backend, or release change, follow [the permanent release quality policy](docs/TTC-RELEASE-QUALITY.md). This is a living requirement, not a release-number-specific checklist.

- Start from the latest reviewed source (including release quality changes), not a stale release branch.
- Review affected existing tests and add regression coverage for new behavior, bug fixes, migrations, negative paths and platform differences. Register all new convention-named tests in `react-release/package.json` so `npm test` executes them.
- Run the reusable `.github/workflows/ttc-release-preflight.yml` before signed build jobs. Future candidate workflows must call it and depend on its successful jobs; backend deployment and publication must retain their existing independent safety gates. Do not use the preflight as a replacement for signed-artifact, runtime, entitlement, migration or live distribution verification.
- Do not modify an immutable candidate branch or its publication workflow while its release is running. Prepare future changes separately.
- Add checks when a new risk appears; never simply delete or weaken a failing test to obtain a green run. If a requirement legitimately changed, document the old and new expectations and test the new behavior.
- Never label unexecuted, skipped, or deferred checks as passed. Public release readiness is distinct from an explicitly approved closed-beta trial.

- **Runner cost requirement:** standard GitHub-hosted runners for all builds, preflight, signing, and tests. Avrea is allowed only after at least three verified, separate GitHub runner acquisition/provisioning failures for the same job, not compile or test failures, and owner approval for the paid fallback. Never automatically fail over. See the permanent release quality policy.
