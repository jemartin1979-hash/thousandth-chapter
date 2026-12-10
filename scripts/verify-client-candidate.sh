#!/usr/bin/env bash
# Store releases promote the same commit that passed the candidate's browser checks.
set -euo pipefail
version=$(node -p "require('./package.json').version")
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] ||
   [[ "$GITHUB_REF_NAME" != "play-v$version" && "$GITHUB_REF_NAME" != "ios-testflight-v$version" ]]; then
  echo "::error::Release branch $GITHUB_REF_NAME does not match package version $version."
  exit 1
fi
branch="candidate-v$version"
endpoint="repos/$GITHUB_REPOSITORY/actions/runs?branch=$branch&head_sha=$GITHUB_SHA&event=push&per_page=100"
for attempt in {1..120}; do
  state=$(gh api "$endpoint" | jq -r '
    [.workflow_runs[] | select(.path == ".github/workflows/camera-catalog-check.yml")] |
    max_by(.id) | .conclusion // .status // "missing"')
  case "$state" in
    success) exit 0 ;;
    queued|in_progress|pending|requested|waiting|missing) sleep 10 ;;
    *) echo "::error::Catalog and client checks on $branch at $GITHUB_SHA ended with $state."; exit 1 ;;
  esac
done
echo "::error::No successful catalog and client checks on $branch at $GITHUB_SHA within twenty minutes."
exit 1
