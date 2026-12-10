# Firebase Functions automation

The backend-release branch deploys to thousandth-chapter-dev. The workflow compares the active Firestore rules with the checked-in registration and sharing rules before deployment. It does not publish Firestore rules.

The default `sendInvitation` callable handles beta invitation emails. Its deployment is scoped to that function. A mail-secret metadata denial can trigger a source-only update of the existing function, with checks on its active revision, runtime identity and secret binding. The native-push codebase contains the betaAdministration and libraryProfileConnections callables, device registration and push delivery. Each codebase deploys when its source changes. Deploy backend changes before promoting matching app versions.

Repository Variables:
- TTC_FUNCTIONS_WIF_PROVIDER: full projects/NUMBER/locations/global/workloadIdentityPools/POOL/providers/PROVIDER identifier.
- TTC_FUNCTIONS_DEPLOY_ENABLED: true only after verification and account setup.
Service account: ttc-functions-deployer@thousandth-chapter-dev.iam.gserviceaccount.com
Restrict trust to jemartin1979-hash/thousandth-chapter and refs/heads/backend-release; use GitHub issuer https://token.actions.githubusercontent.com and the repository and ref claims. Grant Cloud Functions Admin and required service-account-user privileges (scope to runtime/build service accounts where possible) plus necessary Firebase project lookup/service usage permissions, not Owner or Editor. Verify FCM send permission on the runtime identity, not the deployment identity. Approve only the development project. Run the workflow manually once after enabling; verify the actual Functions deployment before publishing native apps. The workflow deliberately does not automatically publish app binaries or update policy.

## v1.21.0 isolated services

The authoritative deployment integration lives on `backend-release`, at commit `409943c74845859ade27cfeac9517748e6bd6eef`. Its established **Firebase Functions beta deployment** workflow tests the services and deploys only these named targets:

| Service source | Isolated configuration | Deployment target |
| --- | --- | --- |
| `functions-account` | `firebase.account.json` | `functions:account-auth:nativeAccountSession` |
| `functions-pricing` | `firebase.pricing.json` | `functions:pricing:getReplacementQuote` |

The **Firebase account session checks** and **Replacement value pricing checks** workflows provide verification only. The backend branch owns independent deployment baselines for these services and preserves the separately maintained mail, push, notification-worker and timer changes. Promote reviewed service changes onto that branch; the client release branch is not a replacement for its backend deployment state.

The initial integration run is `48421288385`. Check its actual deployment steps before treating either service as deployed. An `ACTIVE` function state does not prove runtime token signing, provider linking or an authorized BooksRun quote. Those still require live verification using the existing account configuration, runtime identity and secret binding; no credential or permission changes are part of this integration.
