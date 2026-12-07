# Firebase Functions automation

The backend-release branch deploys to thousandth-chapter-dev. The workflow compares the active Firestore rules with the checked-in registration and sharing rules before deployment. It does not publish Firestore rules.

The default `sendInvitation` callable handles beta invitation emails. Its deployment is scoped to that function. A mail-secret metadata denial can trigger a source-only update of the existing function, with checks on its active revision, runtime identity and secret binding. The native-push codebase contains the betaAdministration and libraryProfileConnections callables, device registration and push delivery. Each codebase deploys when its source changes. Deploy backend changes before promoting matching app versions.

Repository Variables:
- TTC_FUNCTIONS_WIF_PROVIDER: full projects/NUMBER/locations/global/workloadIdentityPools/POOL/providers/PROVIDER identifier.
- TTC_FUNCTIONS_DEPLOY_ENABLED: true only after verification and account setup.
Service account: ttc-functions-deployer@thousandth-chapter-dev.iam.gserviceaccount.com
Restrict trust to jemartin1979-hash/thousandth-chapter and refs/heads/backend-release; use GitHub issuer https://token.actions.githubusercontent.com and the repository and ref claims. Grant Cloud Functions Admin and required service-account-user privileges (scope to runtime/build service accounts where possible) plus necessary Firebase project lookup/service usage permissions, not Owner or Editor. Verify FCM send permission on the runtime identity, not the deployment identity. Approve only the development project. Run the workflow manually once after enabling; verify the actual Functions deployment before publishing native apps. The workflow deliberately does not automatically publish app binaries or update policy.
