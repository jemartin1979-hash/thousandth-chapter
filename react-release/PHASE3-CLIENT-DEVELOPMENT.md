# Phase 3 client development (working Build 100)

Baseline: released Build 099 stage ce2e61ef5ad1c9fde3b95b6eaa3a3520c5839843. No build number or release policy changed. Do not sign, publish, or deploy this branch.

## Cache security and read behavior
- Caller-supplied grant expiry is verified before returning a warm cache or starting network work, and again after an awaited response.
- Joined requests retain the strictest expiry and TTL for the cached result. Invalidation fences the result even if a network task just completed.
- Shared projections are returned only while the current cached authorization matches the lease, scope and server version used by the request. Unchanged authorized versioned payloads can still be reused, without another collection query.
- Local fixtures: expired caller cannot use hot cache or start a request; joined requests cannot extend the short lease; grant invalidated during payload load cannot return the payload; twenty repeated Home navigations use one permission request and one shelf request; renewal with unchanged server marker skips the shelf request. These counts are controlled fixture network calls, not live billable Firestore measurements.
- Existing library snapshot has delta reads for books and revision-based reuse of reading-year page documents. Foreground refresh still re-reads library and notification preferences and year metadata; do not skip those without a reliable version/change signal and legacy compatibility plan.

## App Check readiness (no provider registration or enforcement)
The client uses the Firebase JS SDK for auth and uses direct REST for Firestore, HTTPS callable operations, and protected matching and shared inventory. Inspect and inventory all direct Firebase requests as well as SDK operations. For native builds, select genuine Play Integrity (Android) and App Attest / supported fallback (iOS) using compatible native integration. For web, use reCAPTCHA Enterprise or reviewed provider. Manually constructed requests will need the appropriate App Check token header, without logging tokens or substituting auth tokens. Native bridge/login, Firestore, callable, account claim, beta admission, background refresh, cached launch and old build compatibility all require real isolated device/provider testing. Start with monitor-only metrics; enforce per service only after legitimate supported builds are verified, with rollback steps and explicit release decision.

Official guidance:
- https://firebase.google.com/docs/app-check
- https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider
- https://firebase.google.com/docs/app-check/monitor-metrics
- https://firebase.google.com/docs/app-check/custom-resource-backend

## Third increment — batched removal validation
Collect changed owned physical copies and probe at most 50 at a time, using a single status RPC for multi-copy batches. A 20-copy fixture issues one call instead of 20; untouched books issue none. Every returned ID and status must be present, in order, and explicitly clear. Open, incomplete, denied or network-error results stop the save. Only an explicit invalid-argument response permits the individually authorized legacy fallback. Read-only probes do not invalidate unrelated shared-library caches. Backend-first rollout and full physical-book/data-integrity verification remain mandatory before release.
