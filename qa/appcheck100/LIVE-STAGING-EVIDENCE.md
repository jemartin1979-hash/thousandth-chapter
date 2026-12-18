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


## Superseding decision and cache-first candidate (December 17, 2026, Central)

The owner subsequently selected **Use existing tester tracks for monitor-only verification, then complete Phase 3**. This is an explicit exception to the earlier distribution hold, limited to existing Play internal testing and TestFlight internal testing, not public production. App Check enforcement, backend rules, data reconciliation, maintenance, and web Hosting are still held until genuine native evidence and reviewed rollout checks pass.

- **Final Build 100 candidate source:** `react-phase3-100-cache-first` at `967fcf44c571d88889f0154370c907d2862e1ec6`. Workflow [50220251116](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50220251116) stages all three clients and can distribute only signed native candidates to the existing approved audiences after all required jobs succeed. This candidate replaces the earlier signed 100 artifacts above; do not upload the superseded artifacts.
- Cache-first personal-library startup fixture passes; quiet activity indicator only if no safe cache; server-confirmed approval revocation clears the reader. Native generation, client regression, iOS simulator/startup/signing, and web smoke tests passed. Android compile/sign and subsequent store confirmation were pending at this record.
- Genuine Android and iOS attestation is still pending. Use the read-only monitor metrics check associated with run 50219024297 after actual store-installed devices launch and perform a legitimate Firebase operation. Positive VALID/ALLOW telemetry must belong to the exact app registration and correlate with the installed build and test window. Do not treat fixture or simulator output as proof.
- The user elected to keep camera/ISBN/photo-editor regressions separate as Build 101 rather than delay 100. The corrected Build 101 candidate at `react-build101-camera-repair` (commit `14b7b8664535abdf354a10e4331494cf72828d08`) is staged by [run 50222224647](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50222224647). Its previous staging attempt had a web source counter mismatch and must not be distributed. Build 101 staging does not authorize public launch or App Check enforcement.
- Both candidate updates are **recommended**, with unchanged minimum supported versions. Current published policy remains 099 until the full Phase 3 review and rollout gates succeed.
- Phase 3 production writes are not complete. The existing consistent reservation audit is not migration. Candidate rules/writers, old writer drain, maintenance revision, coverage, rollback and genuine app verification remain requirements. Do not mark the entire Phase 3 complete based on successful staging or store distribution alone.


## Build 100 native publication recovery, 10:12 PM Central

- Original exact stage [50220251116](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50220251116): all native signed candidates, web, regression, and source gates succeeded. Only the monitor release policy check failed because the gate had no `react-release` working directory. Both store publishing jobs were skipped. No app rebuild was needed.
- The recovery workflow [50222688500](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50222688500) on `react-build100-monitor-publish` pinned the original candidate commit, exact artifact IDs/digests and successful stage jobs; policy gate succeeded. It reverified the published version 099 policy and kept Hosting/backend/enforcement untouched.
- **Google Play verified: internal track 1.25.3 code 125018 (Build 100)** as of 2026-12-18 04:12:05 UTC. The signed AAB SHA-256 was `d117e342c10b2b2999cd8ea22546a1b5ba0739c811b016d9e2a9a6eb084ec60e`. No other track changed. Android users can update when Google Play propagates the release. The Apple upload job is in progress at this record.
- Remaining: genuine VALID/ALLOW telemetry only after approved real store-installed device use. App Check remains monitor-only and live backend rollout is not complete. Build 101's corrected identity and web smoke tests passed; native stage jobs are still running.


## Build 100 both native tester tracks confirmed, 10:15 PM Central

- Recovery workflow 50222688500 confirmed all distribution jobs success. Play internal 125018 and TestFlight 100 are the exact intended existing tester audiences.
- TestFlight read-only result at 04:15:40 UTC: 1.25.3 Build 100, processing VALID, internalState IN_BETA_TESTING, nonexpired, allGroupsReady true, one required internal group and unused external placeholder excluded, no public release.
- The first post-Play read-only telemetry query (50219024297 rerun; 04:14:56 UTC) showed zero VALID/ALLOW requests for both exact native app IDs and exact live web app ID. The actual device test is still required. Owner instructed to install/open both store Build 100 clients online. No inference of enforcement readiness from sign/upload success.
- Full rollout is still on hold: App Check remains monitor-only; Hosting remains 099; rules and loan guard migration are not yet applied. Build 101 web and iOS signed stages passed; Android compilation remains pending.
- Additional production read-only writer/rules audit run [50223303121](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50223303121), with deploy/verify/migration jobs skipped by the exact audit message, checks current writer revisions and all-traffic/timeout metadata plus active Firestore rule hash.


## Build 101 native monitor-only publication queued (December 17 Central)

- Owner requested “So lets get 101 rolling” after both native 100 monitor-track releases were verified. Build 101 is the newer candidate for existing native tester tracks only; this does not authorize public launch, web Hosting, update-policy changes, App Check enforcement, maintenance, rules/writer deployment or the loan-guard migration.
- The exact candidate `14b7b8664535abdf354a10e4331494cf72828d08` is staged in [50222224647](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50222224647). Client regression, native generation, web and signed iOS passed; Android compilation was still running when publication was queued. Build 101 source diffs against the final signed Build 100 involve only camera/ISBN/Books/Add, build counters and staging workflow: no App Check provider, identity, security enforcement or backend source change.
- Publication workflow [50224086481](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50224086481) on `react-build101-monitor-publish` will wait for ALL required stage jobs and exact immutable artifact digests; confirm prior Build 100 distribution, unchanged published 099 recommended policy and exact signed identities, and publish to existing Play internal and TestFlight internal only. **Queued, not yet confirmed released.** Android expected code 125019; Apple expected build 101.
- App Check genuine physical-device evidence must correlate with the actual installed candidate and exact registered app ID. If Build 101 supersedes 100 on the store tracks before the real-device test, verify actual store-installed 101 instead. Record exact observed build and query window; do not falsely label evidence as Build 100. Test camera behavior on real Android and iPhone, especially framing and automatic crop quality (fixture/simulator results do not prove hardware behavior).
- Published web and in-app policy remain 099; 100 and 101 are recommended beta updates, not forced. No production migration/enforcement or new public release has occurred.

## Build 101 confirmed and separate native announcement authorized (December 17 Central)

- Exact publication [50224086481](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50224086481) succeeded. Play internal code 125019 verified at 04:26:51 UTC; TestFlight build 101 VALID, IN_BETA_TESTING, allGroupsReady at 04:29:26 UTC. No public tracks.
- User reported two updates required manually going to Google Play, and selected **Yes — always announce verified native tester releases** in response to the explicitly separate native-only announcement question. This supersedes the earlier blanket policy hold ONLY for verified native tester announcements; no web application release, enforcement, backend/rules changes, maintenance or data migration.
- Policy-only [50227664682](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50227664682) succeeded at 04:51:03 UTC. Identical verified 099 web artifact; byte manifest confirms change only to update-policy.json. Live Hosting version `5c76e6912bc35fc1`; web releaseBuild 099, nativeBuilds Android 125019/iOS 101, nativeReleaseBuilds 101/101, recommended, unchanged min support. Existing older clients may still display web build 099 as latest label even though native counter comparison detects the update. Build 102 adds correct platform-specific labels and quiet automatic check/recommended update prompt on ready native main tabs and subsequent foreground. No actual push provider message sent.
- Owner photo showed iOS Build 101 crop outline but absent/misrendered photo, clarified not necessarily zoom; reported dropdown headings right aligned on Edit Book. Build 102 exact candidate `d7ef16ae045ccfcbcec2750e86b376f4e99061cf` on `react-build102-ios-photo-preview` explicitly renders normalized JPEG bytes with fallback to file URI, no opaque iOS outline mask, View Original fallback (no crop geometry change), left aligns dropdown headings/choices on editor while preserving read-only Book Details metadata.
- [50227789339](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50227789339): all reusable preflight, regression, three source gates and native generation passed; signed build/web compile still in progress. Regression logs explicitly PASS iOS exact encoded preview and fallback, left dropdown alignment, correct split-platform native notice, silent auto check, dismissal and no repeated tab remount prompt. Physical iPhone photo behavior still unverified.
- Native monitor-only publication [50227989034](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50227989034) queued to verify exact complete source stage and artifact digests, existing Play internal 125020/TestFlight 102, then native-only announcement following BOTH verified store releases. Web remains 099 (unchanged app files), minimum support unchanged and recommended. Cannot be considered released until verified. If stage fails, publication gates fail closed. App Check physical device and reviewed production security rollout still pending.

## Native App Check positive monitor telemetry, 10:54 PM Central

- Latest read-only metrics job [50219024297 / 154911306366](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50219024297/job/154911306366) at 04:54:09 UTC observed **58 Android VALID/ALLOW requests** (last 04:48:45 UTC) and **43 iOS VALID/ALLOW requests** (last 04:53:23 UTC) on the exact registered live native app IDs. These latest timestamps are after confirmed native Build 101 distribution. The live web app ID had zero verified requests; isolated genuine web QA previously passed but live web is still 099.
- Owner has reported manually obtaining native store updates and supplied photo of the iOS crop screen containing the Build 101-only Auto Detect control. Native monitor telemetry is now positive; the aggregate does not encode binary build or device identity, so correlate exact installed build, legitimate request/test window, and user confirmation before marking the final physical evidence gate complete. No enforcement, migration, maintenance, or new web release performed.
- Owner explicitly said “Push 102.” Exact stage remains in progress with regression, native generation, source preflight, and web stage complete; Android compiling, iOS simulator verification/signing underway. The 102 publishing workflow already waits for the successful exact signed stage, then both store confirmations and metadata-only announcement.


## Build 102 native tester release verified (December 17, Central)

- Candidate stage [50227789339](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50227789339): all required source, regression, generation, Android signed bundle, iOS simulator/signed archive and web build jobs passed.
- Publication [50227989034](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50227989034): all five jobs succeeded. Android Google Play existing internal track code 125020 verified 11:09:43 PM CT; iOS TestFlight Build 102 VALID, IN_BETA_TESTING, allGroupsReady 11:13:33 PM CT.
- Native-only policy announcement verified 11:14:05 PM CT; live Hosting version `9c247d9f805eb4f1`. Native 102 on both platforms, web remains 099, recommended; original web app bytes and minimum-supported versions unchanged. No enforcement, public track or data migration.
- Physical-device iPhone crop/Android scanner smoke test of 102 remains needed. Do not mark full Phase 3 complete yet.


## December 18, 11:31 AM Central read-only App Check evidence

- Native monitor traffic continues after the verified 102 publication. [Metrics job 155325068382](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50219024297/job/155325068382), query window 05:31–17:31 UTC (both native releases were confirmed before the window): Android 32 VALID/ALLOW, latest 14:31:45 UTC; iOS 1902 VALID/ALLOW, latest 17:29:23 UTC; live consumer web zero. Aggregate native metrics are app-ID specific but do not prove each installed binary or support enforcement without proportion/negative-traffic review.
- Priority today: confirm real store-installed 102 crop/ISBN and editor alignment on both platforms, obtain native device/build-correlated test evidence, then authorize and verify live web monitor candidate separately before reviewed backend/guard reconciliation. Keep the backend/enforcement hold and recommended update policy until the gates pass. 
