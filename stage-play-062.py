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



import hashlib
OLD_CODE='124041'
NEW_CODE='125002'
EXPECTED_SHA='3d8b459b196178cca1f498931a83c2786359a51dbe0f8ae8c24709a411e15dfe'
DRAFT={'name':'1.25.0 React Build 062 (draft)','versionCodes':[NEW_CODE],'status':'draft',
       'releaseNotes':[{'language':'en-US','text':'React Native beta upgrade, compact interface, local-library migration, persistent cover cache and incremental synchronization. Draft pending upgrade verification.'}]}

def state(releases):
    return sorted((r.get('status'),tuple(r.get('versionCodes',[]))) for r in releases)
def stage(session,bundle):
    bundle=Path(bundle)
    if hashlib.sha256(bundle.read_bytes()).hexdigest()!=EXPECTED_SHA:
        raise RuntimeError('Signed artifact hash mismatch.')
    edit=request(session,'POST',API,json={})['id']
    base=f'{API}/{edit}'
    committed=False
    try:
        tracks=request(session,'GET',base+'/tracks').get('tracks',[])
        assert all(NEW_CODE not in r.get('versionCodes',[]) for t in tracks for r in t.get('releases',[]))
        internal=next(t for t in tracks if t['track']=='internal')
        old=internal['releases']
        if state(old)!=[('completed',(OLD_CODE,))]: raise RuntimeError('Unexpected active Play internal release. Staging stopped.')
        with bundle.open('rb') as data:
            result=request(session,'POST',f'{UPLOAD}/{edit}/bundles?uploadType=media',data=data,headers={'Content-Type':'application/octet-stream'})
        if str(result.get('versionCode'))!=NEW_CODE: raise RuntimeError('Verified artifact has unexpected upload code.')
        if result.get('sha256') and result['sha256'].lower()!=EXPECTED_SHA: raise RuntimeError('Play bundle SHA256 does not match signed artifact.')
        expected=sorted([('completed',(OLD_CODE,)),('draft',(NEW_CODE,))])
        request(session,'PUT',base+'/tracks/internal',json={'track':'internal','releases':old+[DRAFT]})
        request(session,'POST',base+':validate')
        got=request(session,'GET',base+'/tracks/internal')
        if state(got['releases'])!=expected: raise RuntimeError('Play did not preserve existing completed release plus new draft.')
        request(session,'POST',base+':commit')
        committed=True
    finally:
        if not committed:
            request(session,'DELETE',base)
    # A separate read edit verifies the applied track, never updates it.
    edit=request(session,'POST',API,json={})['id']
    base=f'{API}/{edit}'
    try:
        got=request(session,'GET',base+'/tracks/internal')
        if state(got['releases'])!=expected: raise RuntimeError('Post-commit track verification did not find exact expected release state.')
        print('PLAY STAGED: 124041 remains completed and 125002 is draft. No tester rollout or notification.')
    finally:
        request(session,'DELETE',base)

if __name__=='__main__':
    with authorized_session() as s:
        stage(s,sys.argv[1])
