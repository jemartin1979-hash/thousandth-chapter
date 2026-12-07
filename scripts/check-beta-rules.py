"""Compare the live development rules with the registration baseline without deploying."""
import hashlib
import json
from pathlib import Path
import subprocess
from urllib.error import HTTPError
from urllib.request import Request, urlopen

project = "thousandth-chapter-dev"
token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()


def read_resource(name):
    if not name.startswith(f"projects/{project}/"):
        raise ValueError("Unexpected Rules resource")
    request = Request(f"https://firebaserules.googleapis.com/v1/{name}",
                      headers={"Authorization": "Bearer " + token})
    try:
        with urlopen(request, timeout=20) as response:
            return json.load(response)
    except HTTPError as error:
        raise SystemExit(f"Reading {name.split('/')[2]} returned HTTP {error.code}") from None


release = read_resource(f"projects/{project}/releases/cloud.firestore")
files = read_resource(release["rulesetName"])["source"]["files"]
if len(files) != 1:
    raise SystemExit("The live ruleset has multiple files. Review it before changing access rules.")
live = files[0]["content"].replace("\r\n", "\n").strip()
baseline = Path("firestore.v1.10.1.rules").read_text().strip()
print("Live rules SHA-256:", hashlib.sha256(live.encode()).hexdigest())
if live != baseline:
    raise SystemExit("The live rules differ from the release baseline. Preserve and reconcile the live rules.")
print("Live rules match the versioned registration, invitation and private-library rules.")
