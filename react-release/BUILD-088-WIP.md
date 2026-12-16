# Build 088 — development checkpoint (not distributed)
Baseline: React release 087 at c2b9b0ad8d4ee0ecdf64db2277cc22b70aa7039a.

## First pass
- ASIN field in Add/Edit and Details: local ten-letter-or-digit format validation with right-aligned green check, red invalid marker after blur, and no marker for blank/partially typed input. The search ASIN tab also shows a green format indicator. No external metadata lookup is triggered; a valid format is not proof of a matched edition. Existing saved values are not rewritten. Guide describes the actual check.
- Appearance & Layout's Home slider source picker now requests only accepted incoming grants through the same versioned cache as Home. The complete list remains separate for outgoing access and invitations. This avoids redundant connection-list requests within the existing lease; no authorization lease extension or database/rules change.
- Ordinary action pills retain the Home Log Reading design; fixed border space, common text metrics and aligned footer actions avoid differing heights. Library's four large shortcuts now use the action palette/rounded style, equal dimensions and readable two-line labels. Narrow phones or larger accessibility text reflow to two columns rather than squeezing type.
- Web release identity is derived from app.json, including the HTML marker, update policy and service-worker shell cache; stamping refuses a mismatched iOS distribution counter before writing files. This reduces future version-label inconsistency.

## Verified in this workspace
- Standalone ASIN, action-style, update-check, shared read-cache, legacy/personal read-cache, book-feed, cloud-cache, live-library, review/import, camera model and web release stamping tests passed with local fixtures.
- Added React rendering assertions for ASIN edit status and responsive shortcut layout. Full npm test cannot run here because React and other project packages are absent; run the repository CI suite and test native devices before release.
- No live Firestore read counts measured. Simulated repeated Home/slider-picker navigation used one list request within the lease; live billed counts depend on backend authorization, rule reads, activity and timing.

## Still required before distributing 088
1. Verify Build 087 release results; use the actual latest distributed baseline/counters and bump candidate native/web identities together. This development branch retains 087 identity until that is verified.
2. Complete the page-by-page UI audit: consistent Log Reading-style actions, card padding, section headers, short equal-height button rows; review at large accessibility text sizes.
3. Validate Home, Library, Manage, Add and Goals navigation against live read counts (cold vs warm, idle, personal/shared sliders on and off; changes on another device). Prioritize excessive shared read volume, not just HTTP counts.
4. On physical iPhone/iPad and Android verify covers/taps, shared covers, cover cropping and saves (including conflict cases), navigation restoration, login theme and actual update-channel behavior; test web separately.
5. Confirm server-side sharing revocation, maintenance, authentication and access enforcement, and legacy data safety. Preserve prior release and do not change live data or release automatically.

This checkpoint does not approve Google Play, TestFlight, or Hosting deployment.
