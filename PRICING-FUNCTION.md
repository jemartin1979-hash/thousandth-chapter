# Replacement value lookup

`getReplacementQuote` is an authenticated Firebase callable in `us-central1` in project `thousandth-chapter-dev`. Its source lives in `functions-pricing`. It checks the account's verified email and active tester approval. For an exact ISBN it searches BooksRun's U.S. domestic physical purchase offers, using the lowest matching item price plus the seller's quoted shipping. Tax is excluded. A missing shipping amount disqualifies that offer. BooksRun documents its response in the [buy/rent price API reference](https://booksrun.com/page/api-reference).

## Activate pricing

1. Obtain a pricing API key from BooksRun with access to the v3 buy endpoint. Confirm the account's permitted usage and request limits before activation.
2. From the project root, run `npx --yes firebase-tools@14 functions:secrets:set BOOKSRUN_API_KEY --project thousandth-chapter-dev`. Enter the key at the interactive prompt. Only the pricing function binds this secret.
3. The **Replacement value pricing checks** workflow tests pricing changes. After a pricing change reaches `backend-release`, the established **Firebase Functions beta deployment** workflow tests and deploys the single callable when the existing `TTC_FUNCTIONS_DEPLOY_ENABLED` and `TTC_FUNCTIONS_WIF_PROVIDER` repository variables are configured. Its source selector preserves the independent account, mail and push deployment baselines. The deployer and runtime identity need the existing permissions for this secret required by Firebase Functions; this workflow does not grant them. From an authorized checkout, the identical deployment target is:

   ```sh
   npm ci --prefix functions-pricing
   npm --prefix functions-pricing test
   npx --yes firebase-tools@14 deploy --non-interactive --project thousandth-chapter-dev --config firebase.pricing.json --only functions:pricing:getReplacementQuote
   ```

4. Confirm the function is active. Sign in with an approved verified tester and try the button for a physical edition currently offered by BooksRun. Compare the item, U.S. shipping and total shown for that edition with the provider at the time of the test. An edition with no matching priced offer returns an empty quote. A provider failure should leave the editor's previous amount available.

   ```sh
   gcloud functions describe getReplacementQuote --gen2 --region us-central1 --project thousandth-chapter-dev --format='value(state)'
   ```

Application budgets are 1,000 lookups per approved user and 5,000 total per UTC day. They only apply to replacement pricing. The provider may impose its own limits. The client receives a dated quote in whole U.S. cents or `{ "quote": null }`. Quotas and temporary provider errors use Firebase callable error codes `resource-exhausted` and `unavailable`.
