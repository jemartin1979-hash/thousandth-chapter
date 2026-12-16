# Next beta candidate 085 — iOS Home slider regression

Base: released 1.25.1 (084). Report: iPhone/iPad Home sliders move but book taps are swallowed; covers remain purple. Library and Book Details covers are unaffected.

- iOS automatic motion now translates a clipped, permanently mounted strip rather than repeatedly scrolling a native ScrollView. React Native 0.81 ScrollView can capture touches while its momentum timestamps say it is animating, and Fabric emits momentum-end callbacks for nonanimated scroll commands. Presses therefore remain normal Pressable events; only deliberate horizontal swipes claim the pan responder. Vertical scrolling, long-press Home layout editing, timed/outside-touch rejoin alignment and foreground suspension are preserved. Reduced Motion and VoiceOver use a user-driven native scroll view without automatic commands.
- Cover rendering is retained during slider movement, including wraps. Failed remote iOS image requests retry once bypassing the native HTTP image cache; stale error callbacks cannot hide newer image sources. Persistent personal on-device cache, warmed URI index, file-hit/deduplicated downloads and shared-library data access rules remain unchanged. No extra Firestore reads or schema changes.
- Existing Android/Web shelf implementation remains in place, with accessible book labels added for all platforms.

Validation: full local npm test suite passed, including real component rendering with native mocks, clock/gesture timing, mounted image identity across wraps, cover cache reuse, corrupt-file fallback, retry and stale callback, and Home book navigation. Tests do not execute UIKit or a physical device; verify on iPhone/iPad TestFlight before expanding this fix. No beta publication initiated by this change.
