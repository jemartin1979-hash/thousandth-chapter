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
if [[ "$version" == 1.23.1 ]]; then branch="$branch-app"; fi
endpoint="repos/$GITHUB_REPOSITORY/actions/runs?branch=$branch&head_sha=$GITHUB_SHA&event=push&per_page=100"
for attempt in {1..120}; do
  state=$(gh api "$endpoint" | jq -r '
    [.workflow_runs[] | select(.path == ".github/workflows/camera-catalog-check.yml")] |
    max_by(.id) | .conclusion // .status // "missing"')
  case "$state" in
    success) break ;;
    queued|in_progress|pending|requested|waiting|missing) sleep 10 ;;
    *) echo "::error::Catalog and client checks on $branch at $GITHUB_SHA ended with $state."; exit 1 ;;
  esac
done
if [[ "$state" != success ]]; then
  echo "::error::No successful catalog and client checks on $branch at $GITHUB_SHA within twenty minutes."
  exit 1
fi
# The subscription beta must also pass permissions, upgrade and regression tests.
# Only the push of this exact candidate can be used by release workflows.
if [[ "$version" == 1.23.0 || "$version" == 1.23.1 || "$version" == 1.23.2 || "$version" == 1.23.3 || "$version" == 1.23.4 || "$version" == 1.23.5 || "$version" == 1.23.6 || "$version" == 1.24.0 || "$version" == 1.24.1 || "$version" == 1.24.2 || "$version" == 1.24.3 || "$version" == 1.24.4 ]]; then
  for suite in subscription-security v122-candidate-checks; do
    for attempt in {1..120}; do
      state=$(gh api "$endpoint" | jq -r --arg sha "$GITHUB_SHA" --arg branch "$branch" --arg path ".github/workflows/$suite.yml" '
        [.workflow_runs[] | select(.path == $path and .head_sha == $sha and
          .head_branch == $branch and .event == "push")] |
        max_by(.id) | .conclusion // .status // "missing"')
      case "$state" in
        success) break ;;
        queued|in_progress|pending|requested|waiting|missing) sleep 10 ;;
        *) echo "::error::Required $suite check ended with $state."; exit 1 ;;
      esac
    done
    [[ "$state" == success ]] || { echo "::error::Missing $suite result for $GITHUB_SHA"; exit 1; }
  done
fi
# v1.21 releases retain native authentication and its release validation. Both
# real native targets must compile at the identical candidate SHA before distribution.
if [[ "$version" == 1.21.0 || "$version" == 1.21.1 || "$version" == 1.21.2 || "$version" == 1.21.3 || "$version" == 1.22.0 || "$version" == 1.22.1 || "$version" == 1.22.2 || "$version" == 1.22.3 || "$version" == 1.22.5 || "$version" == 1.22.6 || "$version" == 1.22.7 || "$version" == 1.22.8 || "$version" == 1.22.9 || "$version" == 1.22.10 || "$version" == 1.22.11 || "$version" == 1.22.12 || "$version" == 1.23.0 || "$version" == 1.23.1 || "$version" == 1.23.2 || "$version" == 1.23.3 || "$version" == 1.23.4 || "$version" == 1.23.5 || "$version" == 1.23.6 || "$version" == 1.24.0 || "$version" == 1.24.1 || "$version" == 1.24.2 || "$version" == 1.24.3 || "$version" == 1.24.4 ]]; then
  for attempt in {1..120}; do
    native=$(gh api "$endpoint" | jq -c --arg sha "$GITHUB_SHA" --arg branch "$branch" '
      [.workflow_runs[] | select(.path == ".github/workflows/native-candidate-check.yml" and
        .head_sha == $sha and .head_branch == $branch and .event == "push")] |
      max_by(.id) // {}')
    state=$(jq -r '.conclusion // .status // "missing"' <<< "$native")
    case "$state" in
      success)
        native_run=$(jq -er '.id | select(type == "number")' <<< "$native")
        gh api "repos/$GITHUB_REPOSITORY/actions/runs/$native_run/jobs?per_page=100" | jq -e --arg sha "$GITHUB_SHA" '
          [.jobs[] | select(.name == "Android candidate compile" or .name == "iOS candidate compile")] |
          length == 2 and
          ([.[].name] | unique | length == 2) and
          all(.[]; .head_sha == $sha and .status == "completed" and .conclusion == "success")' >/dev/null || {
            echo "::error::Both native candidate jobs must have completed successfully at $GITHUB_SHA."
            exit 1
          }
        break ;;
      queued|in_progress|pending|requested|waiting|missing) sleep 10 ;;
      *) echo "::error::Native compilation on $branch at $GITHUB_SHA ended with $state."; exit 1 ;;
    esac
  done
  if [[ "$state" != success ]]; then
    echo "::error::No successful native candidate compilation on $branch at $GITHUB_SHA within twenty minutes."
    exit 1
  fi
fi
# The new sharing scopes cannot be released before their actual backend deploy.
if [[ "$version" == 1.18.0 || "$version" == 1.19.* ]]; then
  backend_sha=bd8e2d04338548adc5a89e79534fe14017008961
  backend_run=48095129004
  for attempt in {1..180}; do
    status=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$backend_run")
    test "$(jq -r .head_sha <<< "$status")" = "$backend_sha"
    case "$(jq -r '.conclusion // .status' <<< "$status")" in
      success)
        gh api "repos/$GITHUB_REPOSITORY/actions/runs/$backend_run/jobs" | jq -e '[.jobs[] | select(.name=="deploy" and .conclusion=="success") | .steps[] | select((.name=="Deploy affected mail functions with their existing secret bindings" or .name=="Deploy beta enrollment and notification functions") and .conclusion=="success")] | length==2'
        exit 0 ;;
      queued|in_progress|pending|requested|waiting) sleep 10 ;;
      *) echo "::error::Required sharing backend deployment failed."; exit 1 ;;
    esac
  done
  echo "::error::Required sharing backend deployment not verified."
  exit 1
fi

if [[ "$version" == 1.20.1 ]]; then
  backend_sha=9d6c38998128df8a4b1af389e96bbfb7b91fa920
  backend_run=48230865334
  for attempt in {1..180}; do
    status=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$backend_run")
    test "$(jq -r .head_sha <<< "$status")" = "$backend_sha"
    case "$(jq -r '.conclusion // .status' <<< "$status")" in
      success)
        gh api "repos/$GITHUB_REPOSITORY/actions/runs/$backend_run/jobs" | jq -e '[.jobs[] | select(.name=="deploy" and .conclusion=="success") | .steps[] | select((.name=="Deploy affected mail functions with their existing secret bindings" or .name=="Deploy beta enrollment and notification functions") and .conclusion=="success")] | length==2'
        exit 0 ;;
      queued|in_progress|pending|requested|waiting) sleep 10 ;;
      *) echo "::error::Required v1.20.1 backend deployment failed."; exit 1 ;;
    esac
  done
  echo "::error::Required v1.20.1 backend deployment not verified."
  exit 1
fi
