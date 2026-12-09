#!/usr/bin/env bash
# Only these independently configured callables use this deployment helper.
set -euo pipefail

case "${1-}" in
  account-auth)
    source_dir=functions-account
    config=firebase.account.json
    codebase=account-auth
    function_name=nativeAccountSession
    ;;
  pricing)
    source_dir=functions-pricing
    config=firebase.pricing.json
    codebase=pricing
    function_name=getReplacementQuote
    ;;
  *)
    echo "Expected the isolated account-auth or pricing deployment target." >&2
    exit 2
    ;;
esac
if [[ "$#" != 1 ]]; then
  echo "Exactly one isolated deployment target is required." >&2
  exit 2
fi

npm ci --prefix "$source_dir"
npx --yes firebase-tools@14 deploy --non-interactive --project thousandth-chapter-dev \
  --config "$config" --only "functions:$codebase:$function_name"
state=$(gcloud functions describe "$function_name" --gen2 --region us-central1 \
  --project thousandth-chapter-dev --format='value(state)')
if [[ "$state" != ACTIVE ]]; then
  echo "Deployment has not confirmed ACTIVE for $function_name." >&2
  exit 1
fi
echo "Confirmed deployment: $function_name is ACTIVE in thousandth-chapter-dev."
if [[ "$codebase" == account-auth ]]; then
  echo "Runtime token signing and provider sign-in still require live verification."
fi
