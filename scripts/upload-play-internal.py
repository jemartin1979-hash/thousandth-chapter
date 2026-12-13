"""Publish a signed bundle to the existing TTC internal test track only."""
import json
import os
import sys
from pathlib import Path

PACKAGE = "com.thethousandthchapter.app"
API = f"https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{PACKAGE}/edits"
UPLOAD = f"https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/{PACKAGE}/edits"


def request(session, method, url, **kwargs):
    response = session.request(method, url, timeout=300, **kwargs)
    if not response.ok:
        # Classify only known reasons, never log raw provider messages or credentials.
        known = {"SERVICE_DISABLED", "ACCESS_TOKEN_SCOPE_INSUFFICIENT",
                 "IAM_PERMISSION_DENIED", "CONSUMER_INVALID", "API_KEY_SERVICE_BLOCKED",
                 "PERMISSION_DENIED", "UNAUTHENTICATED", "accessNotConfigured",
                 "permissionDenied", "forbidden", "insufficientPermissions",
                 "userRateLimitExceeded", "quotaExceeded", "rateLimitExceeded"}
        reasons = set()
        try:
            error = response.json().get("error", {})
            candidates = [error.get("status")] + [
                item.get("reason") for field in ("errors", "details")
                for item in error.get(field, []) if isinstance(item, dict)]
            reasons.update(r for r in candidates if isinstance(r, str) and r in known)
            message = str(error.get("message", "")).lower()
            if "has not been used" in message or "api is disabled" in message:
                reasons.add("SERVICE_DISABLED")
            if "caller does not have permission" in message:
                reasons.add("permissionDenied")
        except (ValueError, TypeError, AttributeError):
            pass
        detail = ", ".join(sorted(reasons)) or "no recognized reason"
        raise RuntimeError(f"Google Play API {method} failed: HTTP {response.status_code} ({detail})")
    return response.json() if response.content else {}


def preflight(session):
    edit = request(session, "POST", API, json={})["id"]
    try:
        request(session, "GET", f"{API}/{edit}/tracks")
        print("Google Play API access confirmed.")
    finally:
        request(session, "DELETE", f"{API}/{edit}")


def publish(session, bundle, version, code):
    def call(method, url, **kwargs):
        return request(session, method, url, **kwargs)

    edit = call("POST", API, json={})["id"]
    base = f"{API}/{edit}"
    committed = False
    try:
        tracks = call("GET", f"{base}/tracks").get("tracks", [])
        existing = [int(c) for track in tracks for release in track.get("releases", [])
                    for c in release.get("versionCodes", [])]
        if existing and code <= max(existing):
            raise RuntimeError("Version code is not newer than existing release; refusing to overwrite.")
        internal = next((t for t in tracks if t["track"] == "internal"), None)
        if internal is None:
            raise RuntimeError("Existing internal testing track not found.")
        releases = internal.get("releases", [])
        unfinished = [r for r in releases if r.get("status") != "completed"]
        # The one-time billing setup artifact is never promoted. Only the tested
        # successor may replace the exact recorded setup draft on this track.
        if unfinished:
            expected = (version == "1.23.0" and code == 123001 and len(unfinished) == 1
                        and unfinished[0].get("name") == "1.23.0 billing setup (draft only)"
                        and unfinished[0].get("status") == "draft"
                        and unfinished[0].get("versionCodes") == ["123000"]
                        and any(r.get("status") == "completed" and r.get("versionCodes") == ["122121"]
                                for r in releases))
            if not expected:
                raise RuntimeError("Internal track contains an unexpected unfinished release.")
        with Path(bundle).open("rb") as data:
            uploaded = call("POST", f"{UPLOAD}/{edit}/bundles?uploadType=media",
                               data=data, headers={"Content-Type": "application/octet-stream"})
        if int(uploaded["versionCode"]) != code:
            raise RuntimeError("Uploaded bundle has unexpected version code.")
        release = {"name": version, "versionCodes": [str(code)], "status": "completed"}
        call("PUT", f"{base}/tracks/internal", json={"track": "internal", "releases": [release]})
        call("POST", f"{base}:validate")
        if unfinished:
            staged = call("GET", f"{base}/tracks/internal").get("releases", [])
            if len(staged) != 1 or any(staged[0].get(k) != v for k,v in release.items()):
                raise RuntimeError("Unexpected internal release after validation.")
        call("POST", f"{base}:commit")
        committed = True
        print(f"Google Play internal testing release {version} ({code}) committed.")
    finally:
        if not committed:
            # If the edit was not committed, abandon only this edit, not any app release.
            try:
                call("DELETE", base)
            except Exception:
                print("Could not clean up the uncommitted edit; check Play Console.")


def main():
    args = sys.argv[1:]
    check_only = args == ["--preflight"]
    if check_only:
        with authorized_session() as session:
            preflight(session)
        return
    bundle, version, code = args
    parts = version.split(".")
    if len(parts) != 3 or not all(p.isdigit() for p in parts):
        raise ValueError("Invalid release version")
    major, minor, patch = map(int, parts)
    if minor >= 100 or patch >= 100 or int(code) != (major*10000 + minor*100 + patch)*10 + (2 if version=="1.23.1" else 1):
        raise ValueError("Release version code mismatch")
    with authorized_session() as session:
        publish(session, bundle, version, int(code))


def authorized_session():
    from google.oauth2 import service_account
    from google.auth.transport.requests import AuthorizedSession
    credentials = service_account.Credentials.from_service_account_info(
        json.loads(os.environ.pop("PLAY_SERVICE_ACCOUNT")),
        scopes=["https://www.googleapis.com/auth/androidpublisher"])
    return AuthorizedSession(credentials)


if __name__ == "__main__":
    main()
