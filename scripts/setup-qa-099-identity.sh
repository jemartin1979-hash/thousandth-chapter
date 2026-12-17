#!/usr/bin/env bash
# One-time administrative setup; run only as the owner of the original QA project.
# No live project access, no service account keys, no application-data reads/writes.
set -euo pipefail
PROJECT=thousandth-chapter
NUMBER=117940933133
REGION=us-central1
POOL=ttc-qa-099
PROVIDER=github
DEPLOYER_ID=ttc-qa-099-deployer
RUNTIME_ID=ttc-qa-099-runtime
DEPLOYER="$DEPLOYER_ID@$PROJECT.iam.gserviceaccount.com"
RUNTIME="$RUNTIME_ID@$PROJECT.iam.gserviceaccount.com"
REPO_ID=1482301396
OWNER_ID=363984871
REPO=jemartin1979-hash/thousandth-chapter
BRANCH=refs/heads/qa-099-auth-cloud
WORKFLOW="$REPO/.github/workflows/qa-099-cloud-access.yml@$BRANCH"
PROVIDER_PATH="projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"
CONDITION="assertion.repository_id == '$REPO_ID' && assertion.repository_owner_id == '$OWNER_ID' && assertion.ref == '$BRANCH' && assertion.workflow_ref == '$WORKFLOW' && assertion.event_name == 'push'"
MAPPING="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id"

command -v gcloud >/dev/null || { echo "Install the official Google Cloud CLI and sign in first." >&2; exit 1; }
actual="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
[[ "$actual" = "$NUMBER" ]] || { echo "Wrong project number. Stopping." >&2; exit 1; }
if [[ "${1:-}" != "--apply" ]]; then
  echo "DRY RUN: verified QA project $PROJECT ($NUMBER)."
  echo "Will enable function/identity APIs, create two QA-specific identities and an OIDC trust limited to $WORKFLOW."
  echo "Deployer gets project-scoped Functions Admin, Firebase Authentication Admin, Datastore User, Firebase Viewer, and Service Usage Consumer."
  echo "Runtime gets Datastore Viewer only. Deployer can act as the new runtime identity. No keys."
  echo "The existing live project and its IAM policy are not touched."
  echo "To apply, rerun this script with --apply."
  exit 0
fi
# Fail rather than modifying an existing same-name pool or impersonating an unrelated account.
for id in "$DEPLOYER" "$RUNTIME"; do
  if gcloud iam service-accounts describe "$id" --project="$PROJECT" >/dev/null 2>&1; then
    echo "An identity already exists: $id. Inspect before resuming; refusing to overwrite." >&2; exit 1
  fi
done
if gcloud iam workload-identity-pools describe "$POOL" --project="$PROJECT" --location=global >/dev/null 2>&1; then
  echo "The QA pool already exists. Inspect before resuming; refusing to overwrite." >&2; exit 1
fi

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudfunctions.googleapis.com cloudbuild.googleapis.com run.googleapis.com artifactregistry.googleapis.com eventarc.googleapis.com identitytoolkit.googleapis.com firestore.googleapis.com firebase.googleapis.com --project="$PROJECT"
gcloud iam service-accounts create "$DEPLOYER_ID" --project="$PROJECT" --display-name="TTC Build 099 QA deployment"
gcloud iam service-accounts create "$RUNTIME_ID" --project="$PROJECT" --display-name="TTC Build 099 QA blocking-function runtime"

# Set narrowly scoped roles in the QA project. Never grant owner/editor or dev-project access.
for role in roles/cloudfunctions.admin roles/firebaseauth.admin roles/datastore.user roles/firebase.viewer roles/serviceusage.serviceUsageConsumer roles/artifactregistry.reader; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$DEPLOYER" --role="$role" --condition=None --quiet >/dev/null
done
gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$RUNTIME" --role=roles/datastore.viewer --condition=None --quiet >/dev/null
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME" --project="$PROJECT" --member="serviceAccount:$DEPLOYER" --role=roles/iam.serviceAccountUser --condition=None --quiet >/dev/null

gcloud iam workload-identity-pools create "$POOL" --location=global --project="$PROJECT" --display-name="TTC 099 isolated QA"
gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --location=global --workload-identity-pool="$POOL" --project="$PROJECT" --display-name="GitHub Build 099 QA" --issuer-uri=https://token.actions.githubusercontent.com/ --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION"
# The trusted provider is locked to both numeric repository IDs and the exact branch/workflow/event.
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER" --project="$PROJECT" --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/$REPO_ID" --condition=None --quiet >/dev/null
echo "QA workload identity setup completed: $PROVIDER_PATH"
echo "Next: rerun the QA-only cloud access preflight. No deployment or record change was made."
echo "After QA completes, disable this provider and remove the deployer-specific bindings."
