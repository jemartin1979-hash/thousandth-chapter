# Automated Google Play internal releases

The Android workflow builds on release branches named `play-v<version>` and on the dedicated `android-release-automation` build-only verification branch. It uses the existing Play upload key, validates Firebase OAuth configuration, signs and verifies the bundle, and saves it as a workflow artifact. Uploads are separately opt-in and target only the existing internal track. This does not change the iOS or web workflow.

## One-time setup

1. In Google Cloud Console, select the existing thousandth-chapter-dev project. Enable Google Play Android Developer API. Create a dedicated service account for publishing (no broad project IAM role needed).
2. In Play Console > Users and permissions, invite that service account's email. Give it access only to The Thousandth Chapter and permission to release apps to testing tracks; no production or financial permissions.
3. Create a service-account JSON key only if permitted by your Google Cloud policy; keep it private. Never paste secrets into chat or commit them. If key creation is blocked, use Workload Identity Federation instead (requires a different authentication configuration).
4. In GitHub repository Settings > Secrets and variables > Actions, add repository secrets:
   - `TTC_ANDROID_UPLOAD_KEY_BASE64`: base64 of the existing `%USERPROFILE%\.thousandthchapter\play-upload.jks` (PKCS12 alias ttc-upload).
   - `TTC_ANDROID_UPLOAD_KEY_PASSWORD`: existing upload key password.
   - `TTC_ANDROID_GOOGLE_SERVICES_JSON`: complete contents of existing `google-services-play.json`.
   - `TTC_PLAY_SERVICE_ACCOUNT_JSON`: complete service-account JSON key.
5. Add repository variable `TTC_ANDROID_BUILD_ENABLED=true`. Leave upload disabled for the first signed build. The verification branch always skips upload, even if upload is enabled later. Verify the signed artifact and certificate against Play Console. Then set `TTC_ANDROID_UPLOAD_ENABLED=true` for the next unpublished release. Never reuse an uploaded version code.
6. The next Play release branch push triggers the pipeline. Check the Actions job, then verify the new version is available to internal testers. Google may require processing/review or manual resolution of outstanding releases. No production uploads.

Do not regenerate or reset the existing upload key, and keep its local backup. Variable gates are off by default. The workflow refuses versions not newer than the currently listed track releases and unfinished internal releases.
