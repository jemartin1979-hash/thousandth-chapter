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


def authorized_session():
    from google.oauth2 import service_account
    from google.auth.transport.requests import AuthorizedSession
    credentials = service_account.Credentials.from_service_account_info(
        json.loads(os.environ.pop("PLAY_SERVICE_ACCOUNT")),
        scopes=["https://www.googleapis.com/auth/androidpublisher"])
    return AuthorizedSession(credentials)


if __name__=='__main__':
    with authorized_session() as s:
        edit=request(s,'POST',API,json={})['id'];base=f'{API}/{edit}'
        try:
            tracks=request(s,'GET',base+'/tracks').get('tracks',[])
            internal=next(t for t in tracks if t['track']=='internal')
            print("Internal releases:",json.dumps([{'name':r.get('name'),'status':r.get('status'),'versionCodes':r.get('versionCodes',[])} for r in internal.get('releases',[])]))
            print("Other-track version codes:",json.dumps([{'track':t['track'],'versions':[c for r in t.get('releases',[]) for c in r.get('versionCodes',[])]} for t in tracks if t['track']!='internal']))
        finally:request(s,'DELETE',base)
