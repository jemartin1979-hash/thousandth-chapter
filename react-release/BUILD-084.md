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
