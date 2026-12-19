# TTC web purchases — sandbox foundation (review only)

All beta testers retain complimentary Lifetime Premium. Build 106 contains no purchase changes. This branch adds an isolated Square API adapter and tests; no HTTPS endpoints are exported, no customer is charged, and no live entitlement is changed.

## Fixed public-launch pricing (USD)
- Monthly $3.99, renewing monthly.
- Annual $39.99, renewing yearly.
- Lifetime $99.99 one-time, subject to existing lifetime terms.

## Required before activating checkout
1. Create a dedicated Square developer sandbox, US sandbox location, and two indefinite, single-phase STATIC subscription plan variations at the exact amounts and cadence. Keep sandbox keys in secret storage, never in repo/web/client. Configure a preview-only return URL and webhook notification URL.
2. Use an email ownership challenge for new buyers (no general free website account creation); existing buyers must authenticate a verified TTC account. Ensure bot/rate limits, explicit terms consent, current tax and cancellation disclosure. Bind a short-lived immutable checkout intent to verified account/email. Never send UID in a URL or trust client pricing. Suppress purchasing for an existing active or complimentary Lifetime membership and prevent double recurring subscriptions.
3. Atomically persist the intent and Square payment-link/order identifiers before redirecting to hosted checkout. Retry with the SAME idempotency key rather than creating a second order. A browser return or a screenshot never proves payment.
4. Verify Square's exact raw webhook body with HMAC and the configured URL before any database reads. Verify merchant/location and event identity; persist event deduplication and payment/subscription ownership in an atomic, server-only transaction. Retrieve payment/associated order/invoice/subscription from Square, rather than trusting the event's content. Grant nothing for pending/failed/reversed/partial/refunded payments.
5. For subscriptions, reconcile the exact initial order with the paid invoice, plan variation, customer and subscription; only confirmed paid invoice periods extend access. Cancellation stops renewal while the verified paid term continues; missed renewals never extend access. Refund/chargeback/reversal invalidates affected payment evidence. Lifetime updates only on trusted revocation/refund signals; no periodic device rechecks.
6. Wire a verified production-only Square source into the existing billing ledger and entitlement projection, plus all mirrored access resolvers and Firestore rules. Do NOT label Square purchases as Apple, Google, or beta. Do NOT allow sandbox records to grant live access. Preserve precedence (lifetime, longest active paid period), archives, revocation signal, account isolation, and deletion/export rights. Square webhook verification must not trigger polling or repeated library reads. Retain careful reconciliation of missing webhooks and billing disputes using private, indexed records; no broad scans.
7. Run sandbox end-to-end tests with isolated Firebase, verified identity, real provider responses, duplicate/delayed/out-of-order notifications, canceled/failed/refunded purchases, cross-device entitlements, chargebacks, account ownership and malicious inputs. Review US taxes, state/consumer terms, StoreKit and Play Billing regional rules, refund process, pricing PDF, privacy policy, recurring cancellation & manage-billing screens. Keep in-app purchase methods appropriate to each store.
8. Explicit production launch approval, transaction safeguards, and rollback plan before enabling any live endpoint or website button.

This prototype intentionally does **not** issue account credentials, fetch live payment data, expose a callable handler, store real order IDs, or grant Premium. The existing provider handlers and live billing configuration are unchanged.

Technical references:
- https://developer.squareup.com/docs/checkout-api/subscription-plan-checkout
- https://developer.squareup.com/docs/devtools/sandbox/overview
- https://developer.squareup.com/docs/webhooks/step3validate
- https://developer.squareup.com/docs/subscriptions-api/subscription-billing
