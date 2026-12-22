# Build 113 combined candidate: targeted dependency repair (NO DEPLOY)

Based on exact combined candidate cbe113bba774f7c50506b523a502785dfc2b9be3; the beta participation popup and database efficiency changes are retained. The signed-stage run 50956484031 on 2026-12-21 Central failed the mandatory npm audit (18 findings: 12 high, 6 moderate); the original candidate and failed run remain immutable. No release or live data deployment is authorized by this review.

## Repair and verification
- Pinned the only plist consumer (simple-plist) to plist 5.0.1 for GHSA-rwwr-mcmf-whxp; retained Expo SDK 54 and actual Xcode project generation. No forced Expo downgrade.
- Scoped patched glob 14.0.6 and minimatch 11.0.10 to modern dependency trees, leaving React Native's legacy glob 7 and minimatch 3 unchanged. Addresses GHSA-qxr8-q827-836c, GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4 and GHSA-3924-r96c-gp9w.
- Scoped css-what 8.1.0 to css-select to address GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942 and GHSA-9j36-46c5-8qff. Retain the existing React Native SVG and css-select versions.
- Regenerated lockfile with npm, not a manual integrity edit. Local lockfile audit including dev dependencies reported zero vulnerabilities. Local clean installation (without project postinstall because only manifests and fixture were present) passed; registered compatibility fixture passed using Node 22.24.0. This checks CommonJS plist XML and binary roundtrip, Xcode/Expo load, SVG CSS selectors, glob and literal minimatch. No assertion of production runtime compatibility until full CI passes.
- Re-run entire registered suite and web/admin exports and real Android/iOS native generation via the unchanged mandatory preflight, then full signed-artifact and runtime checks. Standard GitHub runners first. No paid runner unless the permanent same-job/candidate retry and approval policy is met. Do not publish, deploy, or activate backend readers until the matching reviewed writer/backend and signed distribution gates are verified and separately approved.

Audit outcome is time-sensitive. Re-run at signed staging; never suppress new high findings. Future dependency updates must update the pinned compatibility assertions and verify the same behavior.
