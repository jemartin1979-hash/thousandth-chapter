# TTC Security Phase One — Build 097 candidate (December 16, 2026 Central)

## Scope
Phase one only. Backend candidate security-phase1-097 is based on backend-release; application candidate react-security-097 is based on react-next-096. No live membership, maintenance, rules, production data, or App Check enforcement change. Do not promote until release gates pass.

## Email abuse isolation
The prior shared 80/day transactional delivery allowance is divided into independently reserved UTC-day quotas: password reset 10, verification 20, owner invitation 10, status 15, beta approval 10, feedback 5, connection invitation 10 (total 80). Existing actor/recipient cooldowns remain. Anonymous reset requests have a separate 80/day attempt budget and 5/actor/day recipient throttles, without charging valid delivery capacity for nonexistent accounts. Generic reset responses remain. Existing provider handling, owner checks and approval logic are unchanged. The owner invitation global legacy key is retained; it can conservatively inherit already consumed usage until the UTC day changes. Optional notification/admin alert budgets are unchanged. These conservative beta budgets require monitoring and adjustment before wider launch; not a provider-wide spending guarantee.

Direct callable and trigger deployment enumeration now covers every modified mail implementation. Source-only recovery remains restricted to existing active Node22 Gen2 functions and exact event document paths, preserving runtime identity, configuration, secret binding and trigger. Tests cover the exact selection and trigger path checks. No live deployment initiated on this candidate branch.

## Dependencies and secret review
Run 49971886512 performed fresh auditable package inventories, with aggregate findings and no secret values printed. Production dependency reports: app 29 (7 high, 22 moderate), backend packages 8–9 moderate each, no critical or high. Audit directories without checked-in locks were resolved for inventory only; counts can vary with registry resolution. Targeted same-major gRPC 1.13.6 and PostCSS 8.5.23 overrides: isolated CI run 49972458206 succeeded, with all app fixtures, actual Expo web bundle and tested manifest/lockfile committed to app candidate. App counts fell to 23 (2 high, 21 moderate). The two residual high findings in Expo CLI tar and Metro image-size were patched using scoped overrides (tar 8.0.2 and image-size 2.0.3); run 49972871655 passed audit, regression fixtures, and all three Expo platform bundle exports. The resulting candidate has 21 moderate, 0 high, 0 critical app findings. Signed native compilation and physical-device testing are separate gates. Moderate findings remain and require triage. Dependency remediation is not an all-clear or an independent penetration test.

The redacted credential pattern scan found zero historical candidate commits on both checked-out refs. Limited pattern scan, not proof of absence of all secrets or signed artifact content. No secret rotations were necessary based on those results. Use existing Secret Manager bindings.

## App Check — monitoring only
Live Firebase console confirmed Firestore and Authentication in Monitoring with 0% verified/100% unverified at the observation. Apple iOS app has App Attest registered; Google Play Android, legacy Android, TTC Admin web and TTC Dev web applications are not registered. Keep enforcement OFF in all services. Register and integrate per-platform providers using actual store signing identities, then validate native/web attestation and the existing REST request paths before enforcement. Do not use production debug attestation tokens. Cloud Functions baseline job 49972357521 was denied by existing workload identity access policy on the candidate branch; no policy exception or permissions expansion attempted. The Firebase console did provide Firestore and Auth telemetry; Functions sample is not established. See https://firebase.google.com/docs/app-check/monitor-functions-metrics.

## Release and rollback
The tested phase-one candidate does not change account grants or library data. Before promoting, run existing approved full security and regression gates; validate Android/iOS signed builds, web browser startup and real beta distribution, compare Firebase access/maintenance and mail handler ACTIVE revisions. No candidate-only workflow has production deployment permission. If a deployment is authorized later, preserve original deployed revisions/config and rollback only affected mail functions and app build through the established pipeline. Do not redeploy legacy rules or enable enforcement. Phase two is a separate future change.

## Evidence
- Backend final-email fixture sequence, run 49972632955: successful npm/test-owner/profile/trigger-selection gates; connection-isolation fixture added afterwards; final run 49972908910 passed all backend gates.
- Dependency inventory 49971886512: success.
- Targeted app remediation 49972458206: success.
- App Check live console read-only; automated Functions sample 49972357521: denied.
- Residual Expo toolchain run 49972871655 passed all fixture and bundle tests; 21 moderate, zero high/critical. No signed or published artifact produced.
