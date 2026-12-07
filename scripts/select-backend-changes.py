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
}


def read_api(path):
    # The built-in Actions token has read-only access to this workflow's public metadata.
    return json.loads(subprocess.check_output(["gh", "api", path]))


def deployed_revisions(repo, request=read_api):
    runs_path = (f"repos/{repo}/actions/workflows/firebase-functions.yml/runs"
                 "?branch=backend-release&status=success&per_page=50")
    revisions = {}
    for run in request(runs_path)["workflow_runs"]:
        if run["head_branch"] != "backend-release" or run["conclusion"] != "success":
            continue
        sha = run["head_sha"]
        if not re.fullmatch(r"[0-9a-f]{40}", sha):
            raise ValueError("Unexpected backend release revision.")
        jobs = request(f"repos/{repo}/actions/runs/{int(run['id'])}/jobs")["jobs"]
        for job in jobs:
            if job["name"] != "deploy" or job["conclusion"] != "success":
                continue
            finished = {step["name"] for step in job["steps"] if step["conclusion"] == "success"}
            for codebase, names in DEPLOY_STEPS.items():
                if finished & names:
                    revisions.setdefault(codebase, sha)
        if len(revisions) == len(DEPLOY_STEPS):
            break
    return revisions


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
    for unit in DEPLOY_STEPS:
        previous = revisions.get(unit)
        if previous:
            diff = subprocess.run(["git", "diff", "--quiet", previous, "HEAD", "--", unit])
            if diff.returncode not in (0, 1):
                raise ValueError(f"Could not compare {unit} with its deployed revision.")
            changed = diff.returncode == 1
        else:
            changed = True
        selected = (unit == "functions-push") if timer_only else (dispatch or changed)
        print(f"{unit} last deployed revision {previous or 'unknown'}, selected {selected}.")
        output.append(f"{unit}={str(selected).lower()}")
        if unit == "functions":
            output.append(f"base={previous or ''}")
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as target:
        target.write("\n".join(output) + "\n")


if __name__ == "__main__":
    main()
