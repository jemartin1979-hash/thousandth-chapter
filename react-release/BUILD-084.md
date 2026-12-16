# TTC next React beta changes (working branch — not released)

- All shared ranked horizontal charts (collection health/insights authors, genres, publishers, formats, reading history and Goals genre reports) normalize the leading entry to 100% of the track. Other bars use their exact value divided by the largest value in the entire chart, unrounded.
- Actual percentage and book/session count labels are preserved. Positive shares that round down to zero display `<1%`; genuine zero remains `0%`. A 2-point minimum visible marker prevents a positive result from disappearing.
- Weighted Year In Books genres retain their existing fractional weighting. Show More/Show Less shares the same fixed chart maximum; chart rows, popup labels, theme colors and compact dimensions remain.
- A compact "Bars Relative To Top Result" label distinguishes bar scale from actual percentage shares.
- No Firestore queries, writes, entitlements, membership, data migration or notification settings changed.
- Combined the previously released web-compatible camera/authentication fixes with the iOS 83 scene-lifecycle fix and its mandatory release checks on this working branch.
- Local regression suite: 163 PASS lines, using `EXPO_PUBLIC_TTC_RELEASE_CHANNEL=review NODE_ENV=test TZ=Pacific/Honolulu npm test` (exit 0). New checks cover a 635-entry distribution, true zeros, sub-one-percent values, proportional widths, tied bars, weighted genres, and Show More/Show Less.
- Native device and deployed web checks remain pending until the next build. No store upload or Hosting deployment was triggered by these changes.

## Home goal width and default theme

- Home Library Milestones and Annual Reading Challenge always have separate full-width rows. Removed the Goal Width selector and side-by-side logic; old 50% preferences no longer affect rendering, imported backups normalize old widths to 100%, and goal values, layout order, and drag/reorder remain intact.
- Lavender is now the signed-out and new-library default, including the onboarding default/skip path and new Free libraries. Existing explicit themes (including Classic Library and Custom) remain unchanged. The named Reset Colors To Classic action remains available.
- All 163 local regression checks passed (exit 0), including signed-out Lavender cards, fallback theme and explicit Classic preservation, new Free defaults, legacy goal width, backup restore, and drag reorder. Not deployed; native device checks pending.

## iOS Home auto-scroll

- Corrected the iOS Fabric ScrollView behavior: nonanimated programmatic scrollTo dispatches momentum-end, which previously reset the resume deadline on every animation frame. Only a genuine momentum-begin/end pair can finish user deceleration; touch, drag and deceleration are independently tracked.
- The real Shelf component regression test simulates iOS scroll-end events on every frame and confirms both shelves continue to glide, align on resume after the timeout or an outside tap, honor Reduce Motion and stop in background. Android behavior is unchanged. Full local suite: 164 PASS lines (exit 0). Physical iOS test remains pending.

## Christmas Day greeting

- Original full-screen evergreen, gold and burgundy book-tree Christmas greeting with The Thousandth Chapter branding, a rounded Continue action, accessible dismiss/Android Back, safe-area layout, and scrolling on small devices. Presents once each December 25 in the device's local calendar, whether signed out or with a prepared library (not during loading or access errors).
- Persist the year-specific claim locally before presenting. Local storage access occurs only on Christmas Day, no Firebase calls or shared user data. Reopen and remount cannot repeat the greeting while its storage is retained; a separate device/browser or cleared storage has its own marker. No background notification or network activity.
- Full regression suite: 165 PASS lines, exit 0; new holiday tests cover local midnight/foreground, one-time claim, concurrent claims, next year, unavailable storage, dismissal and reopening. Physical-device rendering and actual release delivery remain pending.


## Native photo selection, genre picker and Manage ordering

- Use the operating-system image library on Android/iOS for cover, signature and profile photos; continue to open TTC's existing crop workflow. Web retains image-only browser upload. Document imports remain separate. Expo ImagePicker is pinned to the SDK 54-compatible 17.0.11, with photo-library permission wording and native link checks; no new microphone or broad storage permissions.
- Restore compact searchable multi-selection for genres on new and existing books. Combine common genres and existing genres from the loaded personal library, support typed custom genres, deduplicate case-insensitively, preserve saved selections, and require Apply to change the draft. No new database queries.
- Sort main Manage destinations alphabetically, including Admin Panel for authorized owners only. Preserve the current default destination and nested menu order.
- 169 automated checks passed, including owner/non-owner Manage order, image-picker routing/cancellation/validation and new/existing book genre workflows. Native autolinking and iOS config inspection passed; native builds and physical-device verification remain pending. No tester deployment performed.
