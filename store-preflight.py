#!/usr/bin/env python3
"""Read-only TestFlight status. Set API_KEY (PEM), API_KEY_ID and API_ISSUER_ID.
Exit 0 when confirmed, 2 while unconfirmed, 1 for a terminal build or API error.
Requires Python 3 and OpenSSL on a trusted macOS/Linux runner. No key files are created.
"""
import argparse
import base64
from datetime import datetime
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib import error, parse, request

BASE = 'https://api.appstoreconnect.apple.com'
BUNDLE = 'com.thethousandthchapter.app'
VERSION = os.environ['RELEASE_VERSION']
BUILD = os.environ['IOS_BUILD_NUMBER']


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def token(scope):
    now = int(time.time())
    header = {'alg':'ES256', 'kid':os.environ['API_KEY_ID'], 'typ':'JWT'}
    claims = {'iss':os.environ['API_ISSUER_ID'], 'iat':now, 'exp':now+240,
              'aud':'appstoreconnect-v1'}
    # Apple accepts the optional scope claim for GET only. Keep each
    # TestFlight read scoped; the draft writer uses a one-minute JWT.
    if scope is None:
        claims['exp'] = now+60
    else:
        if not scope.startswith('GET '):
            raise ValueError('Expected a single GET operation.')
        claims['scope'] = [scope]
    msg = '.'.join(b64(json.dumps(item, separators=(',', ':')).encode()) for item in (header, claims))
    # Pass the private key via an inherited pipe, separate from the signing input.
    pem = os.environ['API_KEY'].encode()
    if len(pem) > 2048:
        raise ValueError('Unexpected P-256 key length.')
    reader, writer = os.pipe()
    try:
        with os.fdopen(writer, 'wb') as stream:
            stream.write(pem)
        signed = subprocess.run(['openssl','dgst','-sha256','-sign','/dev/fd/'+str(reader)],
                                input=msg.encode(), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                env={'PATH':os.environ['PATH']}, pass_fds=(reader,), check=False)
    finally:
        os.close(reader)
    der = signed.stdout
    if signed.returncode or len(der) < 8 or der[:1] != b'\x30' or der[1] != len(der)-2:
        raise ValueError('ES256 signature failed.')
    # OpenSSL returns short-form DER INTEGERs; JWT uses fixed-width unsigned r and s.
    pos, raw = 2, bytearray()
    for _ in range(2):
        if pos+2 > len(der) or der[pos] != 2 or not 1 <= der[pos+1] <= 33:
            raise ValueError('Invalid ECDSA integer.')
        size = der[pos+1]
        integer = der[pos+2:pos+2+size].lstrip(b'\x00')
        if len(integer) > 32 or not integer:
            raise ValueError('Invalid P-256 integer.')
        raw.extend(integer.rjust(32,b'\x00'))
        pos += 2+size
    if pos != len(der):
        raise ValueError('Invalid ES256 signature length.')
    return msg+'.'+b64(raw)



class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def get(path, params):
    qs = parse.urlencode(params)
    req = request.Request(BASE+path+'?'+qs, method='GET', headers={
        'Authorization':'Bearer '+token('GET '+path+'?'+parse.unquote(qs)), 'Accept':'application/json'})
    with request.build_opener(NoRedirect()).open(req, timeout=25) as response:
        return json.load(response)


def resource_rows(payload, resource_type):
    if not isinstance(payload, dict) or not isinstance(payload.get('data'), list):
        raise ValueError('A complete resource list is required.')
    rows = payload['data']
    links = payload.get('links')
    if not isinstance(links, dict) or (links.get('next') is not None and not isinstance(links['next'], str)):
        raise ValueError('Invalid resource links.')
    meta = payload.get('meta', {})
    if not isinstance(meta, dict) or not isinstance(meta.get('paging', {}), dict):
        raise ValueError('Invalid resource pagination metadata.')
    paging = meta.get('paging', {})
    total = paging.get('total')
    if 'total' in paging and (type(total) is not int or total < len(rows)):
        raise ValueError('Invalid resource count.')
    if 'limit' in paging and (type(paging['limit']) is not int or paging['limit'] < 1):
        raise ValueError('Invalid resource page limit.')
    ids = set()
    for row in rows:
        if (not isinstance(row, dict) or row.get('type') != resource_type or
                not isinstance(row.get('id'), str) or not row['id'] or row['id'] in ids):
            raise ValueError('Invalid resource relationship.')
        ids.add(row['id'])
    return rows


def complete_resources(payload, resource_type, limit):
    """Reject partial or ambiguous lists instead of treating them as empty."""
    rows = resource_rows(payload, resource_type)
    total = payload.get('meta', {}).get('paging', {}).get('total')
    if payload['links'].get('next') or (total is not None and total != len(rows)):
        raise ValueError('The complete resource list was not returned.')
    if total is None and len(rows) >= limit:
        raise ValueError('Resource completeness cannot be established.')
    return rows


def empty_relationship(payload, resource_type):
    rows = resource_rows(payload, resource_type)
    if rows:
        # One known member is enough to keep the group required, even if there are more.
        return False
    return not complete_resources(payload, resource_type, 1)


def unused_external_group(group):
    """Only a non-public group with no testers/invitations AND no builds is unused."""
    fields = group.get('attributes', {})
    if fields.get('isInternalGroup') is not False or fields.get('publicLinkEnabled') is not False:
        return False
    group_id = parse.quote(group['id'], safe='')
    # Relationship endpoints return IDs only. Pending invitations are not filtered out.
    testers = get('/v1/betaGroups/'+group_id+'/relationships/betaTesters', {'limit':1})
    if not empty_relationship(testers, 'betaTesters'):
        return False
    builds = get('/v1/betaGroups/'+group_id+'/relationships/builds', {'limit':1})
    return empty_relationship(builds, 'builds')



def inspect_apple():
    apps=complete_resources(get('/v1/apps',{'filter[bundleId]':BUNDLE,'fields[apps]':'bundleId','limit':2}),'apps',2)
    assert len(apps)==1 and apps[0]['attributes']['bundleId']==BUNDLE
    app_id=apps[0]['id']
    fields='name,isInternalGroup,publicLinkEnabled,hasAccessToAllBuilds'
    groups=complete_resources(get('/v1/apps/'+app_id+'/betaGroups',{'fields[betaGroups]':fields,'limit':200}),'betaGroups',200)
    out=[]
    for n,g in enumerate(groups,1):
        a=g['attributes']
        testers=get('/v1/betaGroups/'+parse.quote(g['id'],safe='')+'/relationships/betaTesters',{'limit':200})
        rows=complete_resources(testers,'betaTesters',200)
        out.append({'number':n,'internal':a.get('isInternalGroup'),'automatic':a.get('hasAccessToAllBuilds'),'public':a.get('publicLinkEnabled'),'testerCount':len(rows)})
    existing=get('/v1/builds',{'filter[app]':app_id,'filter[version]':BUILD,'filter[preReleaseVersion.platform]':'IOS','include':'preReleaseVersion','fields[builds]':'version,processingState,expired,preReleaseVersion','fields[preReleaseVersions]':'version,platform','limit':50})
    build_trains={(x['type'],x['id']):x.get('attributes',{}) for x in existing.get('included',[])}
    present=[]
    for b in existing['data']:
        rel=b['relationships']['preReleaseVersion']['data']
        a=b['attributes']
        present.append({'marketingVersion':build_trains.get((rel['type'],rel['id']),{}).get('version'),'build':a.get('version'),'processing':a.get('processingState'),'expired':a.get('expired')})
    print(json.dumps({'testflightGroups':out,'candidateBuildAlreadyPresent':present},sort_keys=True))

def inspect_play():
    from google.oauth2 import service_account
    from google.auth.transport.requests import AuthorizedSession
    root='https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+BUNDLE+'/edits'
    creds=service_account.Credentials.from_service_account_info(json.loads(os.environ.pop('PLAY_SERVICE_ACCOUNT')),scopes=['https://www.googleapis.com/auth/androidpublisher'])
    with AuthorizedSession(creds) as session:
        def call(method,url,**kwargs):
            r=session.request(method,url,timeout=35,**kwargs)
            if not r.ok: raise RuntimeError('Play '+method+' HTTP '+str(r.status_code))
            return r.json() if r.content else {}
        edit=call('POST',root,json={})['id']
        base=root+'/'+edit
        try:
            tracks=call('GET',base+'/tracks').get('tracks',[])
            out=[]
            for t in tracks:
                track=t['track']
                row={'track':track,'releases':[{'status':r.get('status'),'codes':r.get('versionCodes',[])} for r in t.get('releases',[])]}
                if track not in ('production','internal'):
                    try:
                        testers=call('GET',base+'/testers/'+parse.quote(track,safe=''))
                        row['googleGroupCount']=len(testers.get('googleGroups',[]))
                    except RuntimeError: row['googleGroupCount']='unavailable'
                out.append(row)
            print(json.dumps({'playTracks':out},sort_keys=True))
        finally:
            call('DELETE',base)
if __name__=='__main__':
    try:
        if sys.argv[1]=='apple': inspect_apple()
        elif sys.argv[1]=='play': inspect_play()
        else: raise ValueError('Unknown preflight')
    except error.HTTPError as exc:
        print('App Store Connect HTTP '+str(exc.code)+' for '+parse.urlsplit(exc.geturl()).path,file=sys.stderr)
        sys.exit(1)
    except Exception as exc:
        print('Preflight failed ('+type(exc).__name__+')'+((': '+str(exc)) if isinstance(exc,RuntimeError) else ''),file=sys.stderr)
        sys.exit(1)
