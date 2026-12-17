# Build 099 isolated QA verification — December 17, 2026

Target: original isolated Firebase project `thousandth-chapter`, project number `117940933133`. Live `thousandth-chapter-dev` has not been changed by these tests.

Backend code under test: `4b8ef09617b85c2fe1dbf8a063174d2498ae2664`.

## Verified evidence
- [QA Gen2 password gate](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50157742949): approved signup accepted (6394 ms conservative client-observed cold-path duration), unauthorized signup blocked (634 ms), existing password sign-in accepted (95 ms), synthetic fixture cleanup succeeded. Correct exact Cloud Run `run.app` audience registration verified; SDK signature verification remained enabled.
- [Repeat password gate and temporary provider probe deployment](https://github.com/jemartin1979-hash/thousandth-chapter/actions/runs/50159561622): approved signup accepted (953 ms), unauthorized signup blocked (565 ms), existing password sign-in accepted (80 ms), synthetic fixture cleanup succeeded. The temporary probe only targets isolated QA.
- **Google new account admission: PASS**, twice, user-reported real interactive Google OAuth attempts returned the precise TTC admission-denial message in the QA test page (observed screenshot). There was no raw provider credential or email in its result. 
- **Google existing linked sign-in: PASS**. After two initial invalid-credential attempts before valid QA fixture sign-in, the interactive probe displayed `PASS: temporary QA password fixture signed in.`, `PASS: google.com linked to the same QA fixture identity.`, and `PASS: existing linked google.com sign-in returned the same QA identity.` Directly verified in the live QA test page on December 17. Signed out afterward; no secrets or user identifiers recorded here.

## Not yet verified
- Real Apple new-account denial and existing linked Apple sign-in.
- Live deployment authorization and live configuration, historical private-index migration, post-deploy compatibility and beta distribution.
- Review isolated provider configuration and temporary probe/domain and synthetic identity cleanup after the gate.

This is partial evidence only; it does **not** satisfy the complete production activation gate.
