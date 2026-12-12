# Premium billing for v1.23.0

Checkout ships disabled. The catalog setup is separate from the app. Saving a draft does not enable checkout, grant access, or deploy a build. Keep the existing production rules in place until approved users have the intended entitlements and the migration has been tested.

## Purchase-disabled tester build

The v1.23.0 beta shows the current plan and blocks new purchases in the app and both native bridges. Leave store products inactive. Verify the approved owner and testers against their current Firebase Authentication identities before granting Lifetime. Check that every existing approved library has active cloud access before deploying subscription restrictions. Recheck the 20-book and five saved scan limits on a separate Free account and confirm that switching accounts leaves local and cloud libraries isolated.

The StoreKit simulator uses its own test host and runtime. Changing that simulator does not change the SDK used for the device build. Signed builds, store distribution and on-device acceptance are separate steps.

## Store setup

Use the existing iOS bundle and Google Play package `com.thethousandthchapter.app`. The owner approved the following identifiers and US prices for unpublished drafts. Verify them in both stores before purchase testing. The app displays localized prices from the store. All three plans unlock the same Premium features.

| Product ID | Planned US price | Apple | Google Play |
| --- | --- | --- | --- |
| `ttc.premium.monthly` | $3.99/month | Auto-renewable, one month | One monthly auto-renewing base plan |
| `ttc.premium.annual` | $39.99/year | Auto-renewable, one year | One annual auto-renewing base plan |
| `ttc.premium.lifetime` | $99.99 once | Non-consumable | One-time product, never consumed |

The monthly and annual Apple drafts share level 1 of the `TTC Premium` group with one-month and one-year terms. Verify U.S. prices, English descriptions and group localization on the existing records. Lifetime is a non-consumable purchase. Leave availability, sales, and review submission off.

Google Play has US-only drafts for the `monthly` and `annual` base plans and the `lifetime` purchase option. The internal release draft for 1.23.0 (123000) supplied the billing permission. Existing tester distribution is unchanged. Check that draft before the next release and reserve a higher version code for the next upload. Leave the three options inactive until purchase testing is authorized.

Before Apple sandbox checkout, the Account Holder must verify the legal entity and complete the [Paid Apps Agreement requirements](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/overview-for-configuring-in-app-purchases/). Confirm the agreement is Active. The product drafts are incomplete for review.

Use the read-only **Inspect TTC store catalogs** workflow on the development branch to check the current records. A successful inventory means the catalogs were read. Inspect the output for missing products, unset billing periods, mismatched prices, and publication status. Draft preparation uses a separate, one-time workflow.

The first version offers regular prices with no trials or introductory offers. Leave family sharing off. Active subscribers see management and restore actions to avoid selling a second subscription. If the subscription originated on another platform, the app names the store where it can be managed. Granting tester Lifetime does not cancel an existing store subscription.

## Server configuration

The separate billing codebase uses Node 22 and `firebase.billing.json`. It exposes two authenticated callables in us-central1 and a scheduled verifier. It also needs the main, push and pricing packages with the same subscription policy and the reviewed `firestore.subscriptions.rules`. Keep private purchase records outside the user library. Use an isolated Firebase project and store test accounts for purchase testing.

- Set `TTC_BILLING_MODE` to `off` (default), `sandbox` or `production`. Sandbox accepts only Apple Sandbox and Play test orders. It verifies the order and exercises finish or acknowledgement without writing production access. Test Premium library access with separate test grants. Keep the renewal worker running for existing customers even when sales are paused. To pause new checkout while continuing restores and renewal checks, clear a production policy URL and redeploy.
- Set `TTC_BILLING_SANDBOX_UIDS` to a comma-separated list of verified TTC test UIDs in sandbox mode. The default list is empty. Use dedicated Free test accounts. Lifetime beta accounts already have Premium and cannot start a second purchase. On Android also enroll the purchasing Play account in [Google Play license testing](https://developer.android.com/google/play/billing/test) and select a test card. The TTC UID check cannot identify which Google account is active in the payment sheet. On iOS use TestFlight or a sandbox account. Cancel if the store shows a real charge.
- Set `TTC_BILLING_PRIVACY_URL` and `TTC_BILLING_TERMS_URL` to the published HTTPS pages under thethousandthchapter.com. Confirm both open from the native apps. New production purchases stay hidden until both are configured.
- Store `TTC_APPLE_BILLING` in Firebase Secret Manager as JSON. Its keys are `key` (App Store Connect In-App Purchase private key in PEM format), `keyId`, `issuerId`, `appAppleId` (numeric Apple app ID) and `roots` (array of base64 DER [Apple root certificates](https://www.apple.com/certificateauthority/)). Bind it to verification and scheduled refresh only. Do not put signing material in app assets or the repository. Use the [Apple server library](https://github.com/apple/app-store-server-library-node) for signed transaction verification with certificate checks.
- Enable Android Publisher API access for the billing runtime service account. Grant it the permissions required to read purchases and acknowledge subscriptions and one-time products for this app in Play Console. The code uses application default credentials. Check the [Play integration guidance](https://developer.android.com/google/play/billing/integrate) for purchase lifecycle testing.
- Run `npm --prefix functions-billing ci` and `npm --prefix functions-billing test`. Use the subscription workflow to run the Firestore emulator, actual app screens with mocked store calls, and the remaining regression suite. The Android source job uses synthetic configuration. The simulator job compiles the plugin in the Capacitor shell. The normal signed release checks remain separate.

## Selected beta testers

A verified, approved TTC account can receive a server-issued Lifetime grant. The operator command verifies the UID and email against the claimed owner-approved beta roster or a legacy accepted owner invitation. A removed or mismatched roster entry takes precedence over an old invitation. Approval for ordinary sign-in never grants Lifetime. Review a dry run with `node functions-billing/tester.cjs PROJECT_ID UID grant`. Add `--apply` only for a confirmed grant. The same operator command accepts `revoke` to remove the beta grant while preserving store purchases. This utility uses administrator credentials and has no client endpoint.

Tester Lifetime includes web and mobile access as an explicit exception to the paid web rule. Reopening the library loads the new plan and preserves the mobile transfer review. Provision and verify existing testers before enforcing the new cloud rules.

## Verification and recovery

A server-derived account UUID accompanies each purchase. A client sends the provider, product ID and transaction ID or token. The server checks the authenticated UID against the provider response and derives the plan and duration there. Apple subscription checks use the newest signed transaction for the original transaction ID. Play checks the package-scoped purchase API and retires replaced tokens. The private ledger binds each order to one UID. The projection in `subscriptionEntitlements` contains no receipt.

A Google order is acknowledged after the transaction commits. Apple finishes after a verified server response. Restore Purchases never starts checkout. Unfinished orders are retried on launch and foregrounding. A successful restore offers a deliberate reopen so a background transaction cannot close an editor. Network failures preserve the last verified term without extending it.

The scheduled worker polls every five minutes, up to 100 due orders per run. It rechecks active subscriptions every four hours or at expiration, Lifetime every six hours and expired subscriptions for up to 45 days. While Apple reports billing retry or Google Play reports account hold, checks continue every 15 minutes on the first day and hourly thereafter. A retry alone grants no Premium access. A recovered payment uses the new deadline returned by the store. Refunds and renewals can take until the next successful check to appear. Monitor due-order backlog and verification failures. Store notifications are not configured. Grace is limited to a verified store deadline. Apple sandbox uses three days for paid-to-paid renewals only. Apple production is unchanged. Both Play subscription drafts use five days. Lifetime has no grace period.

Apple grace requires a matching signed renewal and transaction. Play supplies an updated expiry during grace. The private Apple record separates paid expiry from the grace deadline. The access document exposes the effective cutoff in `paidThroughMs` for existing app and database checks. The server rechecks grace every five minutes. Recovery replaces the temporary cutoff with the store's verified expiry. Never calculate a new term from the payment date. After grace ends, the store can start a new billing cycle on recovery.

## Payment recovery in the app

During a verified billing grace period, Home and Account & Updates identify the store that needs attention. Apple provides a final deadline in the reader's local time. Google Play can move its access cutoff during retries, so its notice directs the reader to Google Play. The access deadline remains authoritative. The notice itself has no effect on permissions.

The app checks for recovery during grace and before saving a mobile edit that crosses a renewal boundary. Only a fresh server confirmation can extend access. A failed check leaves the open edit available for retry. The store management action appears on the platform that billed the subscription. Restoring a purchase during grace keeps that action available.

## Local iPhone simulator checks

The StoreKit bridge workflow compiles the Capacitor app and runs an isolated iPhone app under `native/storekit`. TTC and the simulator host share the product, price consistency and receipt code. Only the simulator host contains `Premium.storekit`. The simulator uses local transactions without billing an Apple account. These checks cover price changes, verified transactions, account tokens and restoring finished purchases. They do not exercise App Store server verification or grant Firebase access.

## Device acceptance before release

1. In the isolated environment, check all localized prices, store account changes, canceled checkout and a pending approval. Verify no customer data appears in logs.
2. Exercise one purchase of each type with test accounts on physical iPhone, iPad and Android devices. Disconnect after checkout, relaunch, restore twice and confirm a different TTC account cannot claim the purchase.
3. Verify renewals, refunds, expiration, subscription management and successful acknowledgement in each store. Confirm a sandbox purchase never grants a production entitlement.
4. Use test grants to verify cross-device access, explicit local transfer, Monthly return to 20 editable books, Annual read-only access, full CSV export, five saved ISBN scans and edits at both Free limits.
5. Confirm selected beta accounts receive Lifetime and keep their existing cloud libraries. Sign in with an ordinary approved account and verify Free restrictions. Complete the full native release checks before distribution.
