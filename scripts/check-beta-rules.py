"""Validate the beta rules and guard the one-time subscription rules rollout."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
from urllib.error import HTTPError
from urllib.request import Request, urlopen

PROJECT = "thousandth-chapter-dev"
LEGACY = "firestore.v1.10.1.rules"
PREVIOUS = "firestore.v1.23.0.rules"
PRE_MAINTENANCE = "firestore.pre-maintenance.rules"
PRE_PHASE2 = "firestore.pre-phase2.rules"
PRE_108 = "firestore.pre-108.rules"
TARGET = "firestore.subscriptions.rules"
CONFIG = "firebase.subscriptions.json"
HASHES = {
    LEGACY: "b5c22843d218214dc31f5fabb4c84c52794ee8abc65a5e3080790f426b69c8ff",
    PREVIOUS: "24a350050b5b86b89c00e2ef33c14af07c0a1cb0c95396cb5826271e8716a03b",
    PRE_MAINTENANCE: "63bf60e0a38c9d0d58898f5910d2fa339303422c194f2d105e131e873090c080",
    PRE_PHASE2: "5951d3f2fd2ef680a1d69d5db522f5d97d9fc3b7a1c5e8bb0b21fd848797919c",
    PRE_108: "9ab0551d5d04aa1f871ae4f4460f525b5061cf1feb5e61a076de8606b3dbd046",
    TARGET: "e93a9e15cc9cb02d21b5d65f620b93313c0b88ba6b764235bc7fba3661cbd03e",
}


def digest(source):
    return hashlib.sha256(source.replace("\r\n", "\n").strip().encode()).hexdigest()


def check_files():
    for path, expected in HASHES.items():
        if digest(Path(path).read_text()) != expected:
            raise SystemExit("Unreviewed change to " + path)
    config = json.loads(Path(CONFIG).read_text())
    if config.get("firestore") != {"rules": TARGET} or set(config) - {"firestore", "emulators"}:
        raise SystemExit("Unexpected subscription deployment configuration.")


def live_rules():
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()

    def read_resource(name):
        if not name.startswith(f"projects/{PROJECT}/"):
            raise ValueError("Unexpected Rules resource")
        request = Request(f"https://firebaserules.googleapis.com/v1/{name}",
                          headers={"Authorization": "Bearer " + token})
        try:
            with urlopen(request, timeout=20) as response:
                return json.load(response)
        except HTTPError as error:
            raise SystemExit(f"Reading {name.split('/')[2]} returned HTTP {error.code}") from None

    release = read_resource(f"projects/{PROJECT}/releases/cloud.firestore")
    name = release["rulesetName"]
    if not name.startswith(f"projects/{PROJECT}/rulesets/"):
        raise SystemExit("Unexpected live Firestore ruleset reference.")
    files = read_resource(name)["source"]["files"]
    if len(files) != 1:
        raise SystemExit("Unexpected number of live rules files. Review before deployment.")
    print("Current Firestore ruleset:", name)
    return files[0]["content"]


def classify(source):
    sha = digest(source)
    for path, expected in HASHES.items():
        if sha == expected:
            print("Verified live Firestore rules:", path, sha)
            return path
    raise SystemExit("Unrecognized live rules. Reconcile them before changing access.")


def check_callables():
    # A callable must handle a signed-out request itself. No accounts or records are changed.
    expected = {"getSubscriptionAccess": (403, "PERMISSION_DENIED"),
                "claimFreeIsbnScan": (403, "PERMISSION_DENIED"),
                "getExpiredLibraryPage": (403, "PERMISSION_DENIED")}
    for name, result in expected.items():
        req = Request(f"https://us-central1-{PROJECT}.cloudfunctions.net/{name}",
                      data=b'{"data":{}}', headers={"Content-Type": "application/json"})
        try:
            with urlopen(req, timeout=30):
                pass
        except HTTPError as e:
            if (e.code, json.load(e).get("error", {}).get("status")) == result:
                print(name, "is reachable and requires sign-in.")
                continue
        raise SystemExit(name + " did not return the expected sign-in requirement.")


def preflight():
    check_files()
    if classify(live_rules()) == LEGACY:
        subprocess.run(["node", "scripts/verify-beta-grants.cjs"], check=True)


def rollout():
    if (os.environ.get("GITHUB_REPOSITORY") != "jemartin1979-hash/thousandth-chapter" or
            os.environ.get("GITHUB_REF") != "refs/heads/backend-release" or
            os.environ.get("GITHUB_EVENT_NAME") != "push"):
        raise SystemExit("Only a release branch push can apply subscription rules.")
    check_files()
    initial = classify(live_rules())
    if initial == TARGET:
        subprocess.run(["node", "scripts/verify-current-beta-access.cjs", "--allow-enabled"], check=True)
        return
    check_callables()
    # Only exact reviewed, already-entitlement-gated rulesets qualify
    # for policy-only upgrades. Preserve the old migration safeguards.
    entitlement_upgrade = initial in (PRE_MAINTENANCE, PRE_PHASE2, PRE_108)
    if entitlement_upgrade:
        subprocess.run(["node", "scripts/verify-current-beta-access.cjs"], check=True)
    else:
        subprocess.run(["node", "scripts/verify-beta-grants.cjs"], check=True)
        subprocess.run(["node", "scripts/inspect-library-coverage.cjs", "--require-active"], check=True)
    if classify(live_rules()) == initial:
        subprocess.run(["npx", "--yes", "firebase-tools@14", "deploy", "--non-interactive",
                        "--project", PROJECT, "--config", CONFIG, "--only", "firestore:rules"], check=True)
    if classify(live_rules()) != TARGET:
        raise SystemExit("Subscription rules were not confirmed active.")
    subprocess.run(["node", "scripts/verify-current-beta-access.cjs" if entitlement_upgrade else "scripts/verify-beta-grants.cjs"], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--preflight", action="store_true")
    mode.add_argument("--rollout", action="store_true")
    args = parser.parse_args()
    if args.rollout:
        rollout()
    elif args.preflight:
        preflight()
    else:
        check_files()
        classify(live_rules())
