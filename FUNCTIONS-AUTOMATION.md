# Firebase Functions automation
A dedicated backend-release branch deploys only explicitly named Functions to the development project after tests pass. For v1.13.3, the native-push codebase contains nativePush, notifyLibraryConnectionPush, notifySharedBookPush and libraryProfileConnections. The new callable lists authorized connections with projected profiles and atomically records the disconnection initiator before removing access. Its isolated firebase.push.json means Firebase CLI does not inspect the existing email secret or deploy the default codebase.. Do not deploy all functions, rules, indexes, storage, or hosting from this workflow. Future updates must review the --only list before promoting the branch. Keep the workflow disabled until keyless Google Cloud Workload Identity Federation (WIF) is configured. No JSON key or personal Firebase refresh token is required.

Repository Variables:
- TTC_FUNCTIONS_WIF_PROVIDER: full projects/NUMBER/locations/global/workloadIdentityPools/POOL/providers/PROVIDER identifier.
- TTC_FUNCTIONS_DEPLOY_ENABLED: true only after verification and account setup.
Service account: ttc-functions-deployer@thousandth-chapter-dev.iam.gserviceaccount.com
Restrict trust to jemartin1979-hash/thousandth-chapter and refs/heads/backend-release; use GitHub issuer https://token.actions.githubusercontent.com and the repository and ref claims. Grant Cloud Functions Admin and required service-account-user privileges (scope to runtime/build service accounts where possible) plus necessary Firebase project lookup/service usage permissions, not Owner or Editor. Verify FCM send permission on the runtime identity, not the deployment identity. Approve only the development project. Run the workflow manually once after enabling; verify the actual Functions deployment before publishing native apps. The workflow deliberately does not automatically publish app binaries or update policy.

## Isolated account and pricing deployment

The established `firebase-functions.yml` deploy job also owns these explicitly named development-project callables. The separate account and pricing workflows run checks only. Authentication, workflow permissions, deployment identity and the `backend-release` restriction remain unchanged.

| Source | Isolated configuration | Allowed deployment target |
| --- | --- | --- |
| `functions-account` | `firebase.account.json` | `functions:account-auth:nativeAccountSession` |
| `functions-pricing` | `firebase.pricing.json` | `functions:pricing:getReplacementQuote` |

New workflow invocations were rejected by the WIF attribute condition before deployment. The condition itself was not readable, so its precise claim restriction is unverified. Using the existing deployment entry point follows the repository's prior correction: commit `5253f4fe48039f0b772287f2741165caf8831a86` moved a rejected standalone beta-rules check into this workflow, and run `47877700379` authenticated and completed that check. Do not alter credentials, claims, roles or trust to work around an authentication rejection.

The selector compares each isolated source directory, configuration and `scripts/deploy-isolated-function.sh` against that callable's last successfully completed deployment step. The step includes an `ACTIVE` check, so a later failure deploying the other callable does not advance its baseline or redeploy the successful callable on retry. The existing mail/push baseline policy and timer-only selection remain intact. Test and workflow-only changes rerun verification without selecting unchanged deployed sources. A manual dispatch retains the existing explicit full-selection behavior.

An `ACTIVE` state confirms deployment, not complete feature readiness. The account callable still needs a live, authorized token-signing and provider-linking check with the existing runtime identity. Live pricing requires the genuine BooksRun key, confirmed runtime access to that one secret and a successful authorized quote. Pricing can deploy with its runtime switch off before that setup; enabling the affected feature remains blocked until setup is verified. This workflow does not create credentials or change IAM.

## Runtime feature availability

`betaAdministration({action:'getFeatureAvailability'})` is the one public administration action. It returns only the five boolean flags `emailPassword`, `google`, `apple`, `facebook`, `replacementLookup` and a nonnegative integer revision. Missing settings default to email/password, Google and Apple on, Facebook and replacement lookup off. All other administration actions retain the existing verified-owner gate. Only the owner can save all five flags with `setFeatureAvailability` and `expectedRevision`; stale saves are rejected rather than overwriting a newer setting.

Disabling a sign-in method checks the owner's linked methods and exhausts the existing Auth account listing to prevent another active account from losing its last currently enabled linked method. Denied, incomplete or timed-out reads block the change. Firebase Auth account mutations and the settings transaction are separate systems, so clients must refresh availability immediately before unlinking and retain an enabled linked method. No new permissions or public Firestore rules are introduced. The deployment verifies `betaAdministration` is `ACTIVE`, then calls the public action and validates its sanitized response without changing settings.
