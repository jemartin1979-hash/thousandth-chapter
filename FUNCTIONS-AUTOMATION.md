# Firebase Functions automation
A dedicated backend-release branch deploys only explicitly named Functions to the development project after tests pass. For v1.13.0, the list is nativePush and notifyLibraryConnectionPush. Do not deploy all functions, rules, indexes, storage, or hosting from this workflow. Future updates must review the --only list before promoting the branch. Keep the workflow disabled until keyless Google Cloud Workload Identity Federation (WIF) is configured. No JSON key or personal Firebase refresh token is required.

Repository Variables:
- TTC_FUNCTIONS_WIF_PROVIDER: full projects/NUMBER/locations/global/workloadIdentityPools/POOL/providers/PROVIDER identifier.
- TTC_FUNCTIONS_DEPLOY_ENABLED: true only after verification and account setup.
Service account: ttc-functions-deployer@thousandth-chapter-dev.iam.gserviceaccount.com
Restrict trust to jemartin1979-hash/thousandth-chapter and refs/heads/backend-release; use GitHub issuer https://token.actions.githubusercontent.com and the repository and ref claims. Grant Cloud Functions Admin and required service-account-user privileges (scope to runtime/build service accounts where possible) plus necessary Firebase project lookup/service usage permissions, not Owner or Editor. Verify FCM send permission on the runtime identity, not the deployment identity. Approve only the development project. Run the workflow manually once after enabling; verify the actual Functions deployment before publishing native apps. The workflow deliberately does not automatically publish app binaries or update policy.
