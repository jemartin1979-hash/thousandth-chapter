"""Select codebases against their last successful deployment, including partial-release retries."""
import json
import os
from pathlib import Path
import re
import subprocess

DEPLOY_STEPS = {
    "functions": {"Deploy affected mail functions with their existing secret bindings",
                  "Deploy owner-only beta invitation email"},
    "functions-push": {"Deploy beta enrollment and notification functions",
                       "Deploy beta management and push functions"},
    "functions-account": {"Deploy isolated account session callable"},
    "functions-pricing": {"Deploy isolated replacement quote callable"},
}
ISOLATED_CODEBASES = {"functions-account", "functions-pricing"}
# Verification-only changes run the workflow without rolling unchanged services.
# Each isolated deployment config/helper must be compared with its own baseline.
DEPLOY_PATHS = {
    "functions": ("functions", "scripts/update-invitation-source.py"),
    "functions-push": ("functions-push",),
    "functions-account": ("functions-account", "firebase.account.json",
                          "scripts/deploy-isolated-function.sh"),
    "functions-pricing": ("functions-pricing", "firebase.pricing.json",
                          "scripts/deploy-isolated-function.sh"),
}


def read_api(path):
    # The built-in Actions token has read-only access to this workflow's public metadata.
    return json.loads(subprocess.check_output(["gh", "api", path]))


def deployed_revisions(repo, request=read_api):
    revisions = {}
    seen = set()
    for status in ("completed", "success"):
        # Keep the previous 50-successful-run history available for legacy
        # codebases even if recent failed attempts fill the completed-run page.
        if status == "success" and all(unit in revisions for unit in DEPLOY_STEPS
                                      if unit not in ISOLATED_CODEBASES):
            break
        runs_path = (f"repos/{repo}/actions/workflows/firebase-functions.yml/runs"
                     f"?branch=backend-release&status={status}&per_page=50")
        for run in request(runs_path)["workflow_runs"]:
            if run["head_branch"] != "backend-release" or run.get("status", "completed") != "completed":
                continue
            run_id = int(run["id"])
            if run_id in seen:
                continue
            seen.add(run_id)
            sha = run["head_sha"]
            if not re.fullmatch(r"[0-9a-f]{40}", sha):
                raise ValueError("Unexpected backend release revision.")
            jobs = request(f"repos/{repo}/actions/runs/{run_id}/jobs")["jobs"]
            for job in jobs:
                if job["name"] != "deploy":
                    continue
                finished = {step["name"] for step in job["steps"] if step["conclusion"] == "success"}
                for codebase, names in DEPLOY_STEPS.items():
                    # Preserve the existing mail/push baseline policy. Their multiple
                    # deployment steps must all finish before that baseline advances.
                    # An isolated callable step already includes its ACTIVE check,
                    # so a later callable failure must not roll it out a second time.
                    if codebase not in ISOLATED_CODEBASES and (
                        run["conclusion"] != "success" or job["conclusion"] != "success"
                    ):
                        continue
                    if finished & names:
                        revisions.setdefault(codebase, sha)
            if len(revisions) == len(DEPLOY_STEPS):
                break
    return revisions


def has_deployment_changes(unit, previous):
    if previous is None:
        return True
    diff = subprocess.run(["git", "diff", "--quiet", previous, "HEAD", "--", *DEPLOY_PATHS[unit]])
    if diff.returncode not in (0, 1):
        raise ValueError(f"Could not compare {unit} with its deployed revision.")
    return diff.returncode == 1


def select_codebases(revisions, dispatch=False, timer_only=False):
    if timer_only and not dispatch:
        return {unit: unit == "functions-push" for unit in DEPLOY_STEPS}
    return {unit: dispatch or has_deployment_changes(unit, revisions.get(unit))
            for unit in DEPLOY_STEPS}


def main():
    revisions = deployed_revisions(os.environ["GITHUB_REPOSITORY"])
    for sha in set(revisions.values()):
        subprocess.run(["git", "fetch", "--quiet", "--no-tags", "--depth=1", "origin", sha], check=True)
    dispatch = os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch"
    # A release may explicitly ship the GitHub-authenticated timer on its own.
    # Native deployment baselines only advance when their own steps actually run.
    target = subprocess.check_output(
        ["git", "log", "-1", "--format=%(trailers:key=Firebase-Only,valueonly)"], text=True
    ).strip()
    if target not in ("", "githubLibraryAlertTimer"):
        raise ValueError("Unrecognized Firebase-Only release target.")
    timer_only = not dispatch and target == "githubLibraryAlertTimer"
    output = [f"timer-only={str(timer_only).lower()}"]
    for unit, selected in select_codebases(revisions, dispatch, timer_only).items():
        previous = revisions.get(unit)
        print(f"{unit} last deployed revision {previous or 'unknown'}, selected {selected}.")
        output.append(f"{unit}={str(selected).lower()}")
        if unit == "functions":
            output.append(f"base={previous or ''}")
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as target:
        target.write("\n".join(output) + "\n")


if __name__ == "__main__":
    main()
