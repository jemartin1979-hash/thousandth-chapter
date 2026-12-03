# 1.8.1 — Patch release

- Fix Android CI icon generation by installing the missing Pillow Python dependency before processing icons.
- Increment native build number to 10801. No changes to authentication or stored library data.

# 1.8.0 — Feature release

- Android native Google credential flow, linked to existing Firebase JS identity.
- Android debug build requires persistent signing key and development Firebase Android configuration.
- Existing web authentication and development hosting retained.
- iOS foundation builds manually triggered until iOS configuration is ready.
- Native sign-in and synchronization require device testing.

# 1.7.3 — Patch release

- Automatic Firebase Hosting deployment on development-branch pushes, after JavaScript validation and web build.
- Explicit development project target; no production hosting or database deployment.
- Requires a dedicated Hosting deployment service account in the GitHub Actions secret FIREBASE_SERVICE_ACCOUNT_THOUSANDTH_CHAPTER_DEV.
- Native builds remain independent of web deployment.
