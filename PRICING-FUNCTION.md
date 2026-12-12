# Replacement value lookup

`getReplacementQuote` is an authenticated Firebase callable in `us-central1` in project `thousandth-chapter-dev`. Its source lives in `functions-pricing`. It checks the account's verified email, active tester approval and server-verified Premium access. The function reads the subscription in the same transaction as the quote budget. Free, expired and revoked accounts cannot reserve a lookup or cause a provider request. For an exact ISBN it searches BooksRun's U.S. domestic physical purchase offers, using the lowest matching item price plus the seller's quoted shipping. Tax is excluded. A missing shipping amount disqualifies that offer. BooksRun documents its response in the [buy/rent price API reference](https://booksrun.com/page/api-reference).

## Availability and deployment

The owner controls replacement lookup through the Admin feature settings. The persisted `replacementLookup` flag defaults to `false`. The callable checks it on every approved request and rejects disabled lookup before reserving quota, reading a credential or contacting BooksRun. The callable can therefore be deployed while lookup is off without a BooksRun key or new secret permissions; completed app features can be distributed independently of live pricing setup.

The **Replacement value pricing** workflow tests pricing changes. After a pricing change reaches `backend-release`, the established **Firebase Functions beta deployment** workflow tests and deploys the single callable when the existing `TTC_FUNCTIONS_DEPLOY_ENABLED` and `TTC_FUNCTIONS_WIF_PROVIDER` repository variables are configured. Its source selector preserves the independent account, mail and push deployment baselines. From an authorized checkout, the identical deployment target is:

```sh
npm ci --prefix functions-pricing
npm --prefix functions-pricing test
npx --yes firebase-tools@14 deploy --non-interactive --project thousandth-chapter-dev --config firebase.pricing.json --only functions:pricing:getReplacementQuote
```

## Activate live pricing

1. Obtain a pricing API key from BooksRun with access to the v3 buy endpoint. Confirm the account's permitted usage and request limits before activation.
2. An authorized administrator creates or updates `BOOKSRUN_API_KEY` in project `thousandth-chapter-dev`, entering the genuine key through the provider's protected secret input. For example, `npx --yes firebase-tools@14 functions:secrets:set BOOKSRUN_API_KEY --project thousandth-chapter-dev` prompts for its value. Do not put it in source, client configuration or workflow output.
3. Confirm the deployed pricing function's actual runtime service account before granting it access to this one secret. The server uses the standard Secret Manager client with existing runtime credentials to access only `projects/thousandth-chapter-dev/secrets/BOOKSRUN_API_KEY/versions/latest`, lazily after authorization, the enabled flag and quota checks. There is no deployment-time secret binding. The workflow does not create credentials, grant permissions or print secret values. Missing credentials or denied secret access produce a sanitized `unavailable` error.
4. Confirm the function is active, then enable replacement lookup in Admin. Sign in with an approved verified tester and try the button for a physical edition currently offered by BooksRun. Compare the item, U.S. shipping and total shown for that edition with the provider at the time of the test. An edition with no matching priced offer returns an empty quote. A provider failure should leave the editor's previous amount available. Keep lookup off until this setup is ready.

   ```sh
   gcloud functions describe getReplacementQuote --gen2 --region us-central1 --project thousandth-chapter-dev --format='value(state)'
   ```

Application budgets are 1,000 lookups per approved Premium user and 5,000 total per UTC day. They only apply to replacement pricing. The provider may impose its own limits. The client receives a dated quote in whole U.S. cents or `{ "quote": null }`. Quotas and temporary provider errors use Firebase callable error codes `resource-exhausted` and `unavailable`.
