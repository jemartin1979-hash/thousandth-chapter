# 1.7.3 — Patch release

- Automatic Firebase Hosting deployment on development-branch pushes, after JavaScript validation and web build.
- Explicit development project target; no production hosting or database deployment.
- Requires a dedicated Hosting deployment service account in the GitHub Actions secret FIREBASE_SERVICE_ACCOUNT_THOUSANDTH_CHAPTER_DEV.
- Native builds remain independent of web deployment.
