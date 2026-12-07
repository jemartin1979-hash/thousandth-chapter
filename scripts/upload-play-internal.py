"""Publish a signed bundle to the existing TTC internal test track only."""
import json
import os
import sys
from pathlib import Path

PACKAGE = "com.thethousandthchapter.app"
API = f"https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{PACKAGE}/edits"
UPLOAD = f"https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/{PACKAGE}/edits"


def publish(session, bundle, version, code):
    def request(method, url, **kwargs):
        response = session.request(method, url, timeout=300, **kwargs)
        if not response.ok:
            # Do not log request headers, credentials or response bodies.
            raise RuntimeError(f"Google Play API {method} failed: HTTP {response.status_code}")
        return response.json() if response.content else {}

    edit = request("POST", API, json={})["id"]
    base = f"{API}/{edit}"
    committed = False
    try:
        tracks = request("GET", f"{base}/tracks").get("tracks", [])
        existing = [int(c) for track in tracks for release in track.get("releases", [])
                    for c in release.get("versionCodes", [])]
        if existing and code <= max(existing):
            raise RuntimeError("Version code is not newer than existing release; refusing to overwrite.")
        internal = next((t for t in tracks if t["track"] == "internal"), None)
        if internal is None:
            raise RuntimeError("Existing internal testing track not found.")
        if any(r.get("status") != "completed" for r in internal.get("releases", [])):
            raise RuntimeError("Internal track contains an unfinished release; resolve in Play Console.")
        with Path(bundle).open("rb") as data:
            uploaded = request("POST", f"{UPLOAD}/{edit}/bundles?uploadType=media",
                               data=data, headers={"Content-Type": "application/octet-stream"})
        if int(uploaded["versionCode"]) != code:
            raise RuntimeError("Uploaded bundle has unexpected version code.")
        release = {"name": version, "versionCodes": [str(code)], "status": "completed"}
        request("PUT", f"{base}/tracks/internal", json={"track": "internal", "releases": [release]})
        request("POST", f"{base}:validate")
        request("POST", f"{base}:commit")
        committed = True
        print(f"Google Play internal testing release {version} ({code}) committed.")
    finally:
        if not committed:
            # If the edit was not committed, abandon only this edit, not any app release.
            try:
                request("DELETE", base)
            except Exception:
                print("Could not clean up the uncommitted edit; check Play Console.")


def main():
    from google.oauth2 import service_account
    from google.auth.transport.requests import AuthorizedSession
    bundle, version, code = sys.argv[1:]
    parts = version.split(".")
    if len(parts) != 3 or not all(p.isdigit() for p in parts):
        raise ValueError("Invalid release version")
    major, minor, patch = map(int, parts)
    if minor >= 100 or patch >= 100 or int(code) != (major*10000 + minor*100 + patch)*10 + 1:
        raise ValueError("Release version code mismatch")
    credentials = service_account.Credentials.from_service_account_info(
        json.loads(os.environ.pop("PLAY_SERVICE_ACCOUNT")),
        scopes=["https://www.googleapis.com/auth/androidpublisher"])
    with AuthorizedSession(credentials) as session:
        publish(session, bundle, version, int(code))


if __name__ == "__main__":
    main()
