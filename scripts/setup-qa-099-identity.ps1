# One-time QA-only setup for Windows Google Cloud SDK Shell.
# No live TTC project access, no service account keys, no application data reads/writes.
[CmdletBinding()]
param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$Project = 'thousandth-chapter'
$Number = '117940933133'
$Pool = 'ttc-qa-099'
$Provider = 'github'
$DeployerId = 'ttc-qa-099-deployer'
$RuntimeId = 'ttc-qa-099-runtime'
$Deployer = "$DeployerId@$Project.iam.gserviceaccount.com"
$Runtime = "$RuntimeId@$Project.iam.gserviceaccount.com"
$RepositoryId = '1482301396'
$OwnerId = '363984871'
$Repo = 'jemartin1979-hash/thousandth-chapter'
$Branch = 'refs/heads/qa-099-auth-cloud'
$Workflow = "$Repo/.github/workflows/qa-099-cloud-access.yml@$Branch"
$ProviderPath = "projects/$Number/locations/global/workloadIdentityPools/$Pool/providers/$Provider"
$Condition = "assertion.repository_id == '$RepositoryId' && assertion.repository_owner_id == '$OwnerId' && assertion.ref == '$Branch' && assertion.workflow_ref == '$Workflow' && assertion.event_name == 'push'"
$Mapping = 'google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id'
$script:GcloudExe = (Get-Command gcloud.cmd -ErrorAction Stop).Source
function Invoke-GcloudChecked {
  & $script:GcloudExe @args
  if ($LASTEXITCODE -ne 0) { throw "Google Cloud CLI failed (exit $LASTEXITCODE). Stop and share the error; do not rerun an incomplete setup." }
}
$Actual = (Invoke-GcloudChecked projects describe $Project '--format=value(projectNumber)' | Out-String).Trim()
if ($Actual -ne $Number) { throw 'Wrong QA project number; stopping.' }
if (-not $Apply) {
  Write-Host "DRY RUN: verified QA project $Project ($Number)."
  Write-Host 'Only the separate QA project will receive two dedicated identities, restricted GitHub OIDC trust and required service APIs.'
  Write-Host 'No keys, live project changes, or application data changes. Re-run with -Apply to perform setup.'
  exit 0
}
# Check for collisions by listing the QA project only. Fail on permission errors.
Invoke-GcloudChecked services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudfunctions.googleapis.com cloudbuild.googleapis.com run.googleapis.com artifactregistry.googleapis.com eventarc.googleapis.com identitytoolkit.googleapis.com firestore.googleapis.com firebase.googleapis.com "--project=$Project"
$Accounts = @(Invoke-GcloudChecked iam service-accounts list "--project=$Project" '--format=value(email)')
if ($Accounts -contains $Deployer -or $Accounts -contains $Runtime) {
  throw 'A matching QA identity already exists. Check existing setup rather than overwriting it.'
}
$Pools = @(Invoke-GcloudChecked iam workload-identity-pools list '--location=global' "--project=$Project" '--format=value(name)')
if (@($Pools | Where-Object { $_ -match "/workloadIdentityPools/$Pool$" }).Count -ne 0) {
  throw 'The QA pool already exists. Check existing setup rather than overwriting it.'
}
Invoke-GcloudChecked iam service-accounts create $DeployerId "--project=$Project" '--display-name=TTC Build 099 QA deployment'
Invoke-GcloudChecked iam service-accounts create $RuntimeId "--project=$Project" '--display-name=TTC Build 099 QA blocking-function runtime'
$Roles = @('roles/cloudfunctions.admin','roles/firebaseauth.admin','roles/datastore.user','roles/firebase.viewer','roles/serviceusage.serviceUsageConsumer','roles/artifactregistry.reader')
foreach ($Role in $Roles) {
  Invoke-GcloudChecked projects add-iam-policy-binding $Project "--member=serviceAccount:$Deployer" "--role=$Role" '--condition=None' '--quiet' | Out-Null
}
Invoke-GcloudChecked projects add-iam-policy-binding $Project "--member=serviceAccount:$Runtime" '--role=roles/datastore.viewer' '--condition=None' '--quiet' | Out-Null
Invoke-GcloudChecked iam service-accounts add-iam-policy-binding $Runtime "--project=$Project" "--member=serviceAccount:$Deployer" '--role=roles/iam.serviceAccountUser' '--condition=None' '--quiet' | Out-Null
Invoke-GcloudChecked iam workload-identity-pools create $Pool '--location=global' "--project=$Project" '--display-name=TTC 099 isolated QA'
Invoke-GcloudChecked iam workload-identity-pools providers create-oidc $Provider '--location=global' "--workload-identity-pool=$Pool" "--project=$Project" '--display-name=GitHub Build 099 QA' '--issuer-uri=https://token.actions.githubusercontent.com/' "--attribute-mapping=$Mapping" "--attribute-condition=$Condition"
$Principal = "principalSet://iam.googleapis.com/projects/$Number/locations/global/workloadIdentityPools/$Pool/attribute.repository_id/$RepositoryId"
Invoke-GcloudChecked iam service-accounts add-iam-policy-binding $Deployer "--project=$Project" '--role=roles/iam.workloadIdentityUser' "--member=$Principal" '--condition=None' '--quiet' | Out-Null
Write-Host "QA workload identity setup completed: $ProviderPath"
Write-Host 'Next: rerun the isolated QA workflow. No deployment or application record change was performed.'
Write-Host 'After QA, disable this provider and remove the dedicated deployer bindings.'
