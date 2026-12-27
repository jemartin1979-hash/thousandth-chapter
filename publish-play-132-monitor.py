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
OLD_CODE='125049'
NEW_CODE='125050'

def state(releases):
    return sorted((r.get('status'),tuple(r.get('versionCodes',[]))) for r in releases)

def exact_active(releases,code):
    drafts=[r for r in releases if r.get('status')=='draft']
    if len(drafts)>1 or any(r.get('versionCodes') or r.get('name') or r.get('releaseNotes') or r.get('userFraction') for r in drafts):
        return False
    return state([r for r in releases if r.get('status')!='draft'])==[('completed',(code,))]

def verify_notice(releases):
    if not any(NEW_CODE in r.get('versionCodes',[]) and any(n.get('language')=='en-US' and n.get('text','').strip()=="Optional beta update: This build removes the startup waiting message, replaces page wheels with number entry, and groups editions from multiple sources. Try audiobook search and let us know through Manage → Feedback & Support if startup still stalls after updating." for n in r.get('releaseNotes',[])) for r in releases):
        raise RuntimeError('Optional update notice not confirmed on existing internal release.')

def publish(session, bundle):
    bundle=Path(bundle)
    sha=hashlib.sha256(bundle.read_bytes()).hexdigest()
    edit=request(session,'POST',API,json={})['id'];base=f'{API}/{edit}'
    committed=False
    try:
        tracks=request(session,'GET',base+'/tracks').get('tracks',[])
        internal=next(t for t in tracks if t['track']=='internal')
        if any(NEW_CODE in r.get('versionCodes',[]) for t in tracks if t['track']!='internal' for r in t.get('releases',[])):
            raise RuntimeError('Candidate appears on another track; stopped.')
        if exact_active(internal.get('releases',[]),NEW_CODE):
            bundles=request(session,'GET',base+'/bundles').get('bundles',[])
            if not any(str(b.get('versionCode'))==NEW_CODE and b.get('sha256','').lower()==sha for b in bundles):
                raise RuntimeError('An existing version is not the exact candidate.')
            verify_notice(internal.get('releases',[]))
            print('Exact signed Android release and optional notice already verified.');return
        if not exact_active(internal.get('releases',[]),OLD_CODE):
            raise RuntimeError('Unexpected active Play internal release; no tracks changed.')
        bundles=request(session,'GET',base+'/bundles').get('bundles',[])
        previous=[b for b in bundles if str(b.get('versionCode'))==NEW_CODE]
        if previous:
            if len(previous)!=1 or previous[0].get('sha256','').lower()!=sha:
                raise RuntimeError('Existing uploaded code is not exact candidate; no duplicate upload.')
            print('Exact candidate already uploaded; only finish existing internal-track release.')
        else:
            with bundle.open('rb') as data:
                result=request(session,'POST',f'{UPLOAD}/{edit}/bundles?uploadType=media',data=data,headers={'Content-Type':'application/octet-stream'})
            if str(result.get('versionCode'))!=NEW_CODE or result.get('sha256','').lower()!=sha:
                raise RuntimeError('Uploaded code or SHA256 differs from verified artifact.')
        release={'name':'1.25.26 React Build 132','versionCodes':[NEW_CODE],'status':'completed','releaseNotes':[{'language':'en-US','text':'Optional beta update: This build removes the startup waiting message, replaces page wheels with number entry, and groups editions from multiple sources. Try audiobook search and let us know through Manage → Feedback & Support if startup still stalls after updating.'}]}
        request(session,'PUT',base+'/tracks/internal',json={'track':'internal','releases':[release]})
        request(session,'POST',base+':validate')
        if not exact_active(request(session,'GET',base+'/tracks/internal')['releases'],NEW_CODE):
            raise RuntimeError('Validated track differs from expected new release.')
        verify_notice(request(session,'GET',base+'/tracks/internal')['releases'])
        request(session,'POST',base+':commit');committed=True
    finally:
        if not committed:
            request(session,'DELETE',base)
    edit=request(session,'POST',API,json={})['id'];base=f'{API}/{edit}'
    try:
        if not exact_active(request(session,'GET',base+'/tracks/internal')['releases'],NEW_CODE):
            raise RuntimeError('Committed release not yet confirmed.')
        verify_notice(request(session,'GET',base+'/tracks/internal')['releases'])
        print('GOOGLE PLAY VERIFIED: version 1.25.26 code 125050 on existing internal track only.')
    finally:request(session,'DELETE',base)

if __name__=='__main__':
    with authorized_session() as s:publish(s,sys.argv[1])
