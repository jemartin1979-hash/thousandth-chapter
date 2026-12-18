# Build 100, Phase 3 — live monitor staging evidence (2026-12-17 Central)

**Not a release authorization.** The tester-facing version is still 099; no new backend deployment, loan migration, tester-audience changes, upload or enforcement is authorized by these checks alone.

| Gate | Result | Evidence |
|---|---|---|
| Client regression, including Update Now / Update Later row | PASS | 50192575129; bbf4508d83c1f06ca79ee627e3191a28d7a29886 |
| Phase 3 backend tests and guard/migration package | PASS (fixtures only) | 50191219474 and 50194969467 |
| Live predecessor database scan | Consistent, migration pending | 50193309160: 1 reservation, 1 consistent active loan, 1 missing guard; no mutation |
| Genuine isolated web attestation, unsigned denial | PASS | 50201377915 + QA operator screenshot, recorded on qa-099-auth-cloud |
| Exact Android Firebase app identity + Play Integrity registration | PASS (configuration only) | 1:409262482559:android:9dda6fa03adfc351594b4a; current linked project 409262482559 |
| Exact iOS Firebase app identity + App Attest registration | PASS (configuration only) | 1:409262482559:ios:15fd416793d03024594b4a; App Attest enabled on existing bundle, new profile confirmed on rerun 50202492472 |
| Signed Android candidate | PASS | Actions 50208626254 / artifact 17188329008; code 125018; SHA-256 3847ae36120dc8f9dd4b2e9ae30e091c8b631d54f4fc8f3b9bac6bd750581fec |
| Signed iOS candidate | PASS | Actions 50209592414 latest attempt / artifact 17191194943; build 100; simulator startup and export entitlements passed |
| Genuine Android physical-device attestation | **PENDING** | Store release/access choice and actual verification required |
| Genuine iOS physical-device attestation | **PENDING** | Store release/access choice and actual verification required |
| Consumer production web App Check registration | PASS (configuration only) | App 1:409262482559:web:d78c05338cdde314594b4a; owner created public site key in exact live project 409262482559 restricted to the three Hosting domains; Firebase success and Fraud Defense Registered observed. Admin web app untouched. |
| Web monitor candidate | **BUILD IN PROGRESS** | Actions 50218820798; staging only, not deployed; live web attestation traffic unverified |
| Production enforcement | **OFF** | Live Firestore and Authentication monitoring; no enforce action |
| Update policy | Recommended | No required update recorded |

Android currently has one active internal track (099; 7 testers), and an unused closed Alpha track requiring initial configuration and Google review. Apple currently has one internal group with six testers configured for automatic Xcode build distribution. Do not upload to either existing beta audience before the full gate unless an explicit exception is approved.

Candidate artifacts are staging-only and have not been uploaded or distributed. An owner-only or explicitly approved monitor cohort must supply physical-device evidence. Never classify fixture tokens, unsigned builds, a debug provider, or a simulator as genuine verification.
