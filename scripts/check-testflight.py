#!/usr/bin/env python3
"""Read-only TestFlight status. Set API_KEY (PEM), API_KEY_ID and API_ISSUER_ID.
Exit 0 when confirmed, 2 while unconfirmed, 1 for a terminal build or API error.
Requires Python 3 and OpenSSL on a trusted macOS/Linux runner. No key files are created.
"""
import argparse
import base64
import json
import os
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
              'aud':'appstoreconnect-v1', 'scope':[scope]}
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


def summary(app_id):
    params = {'filter[app]':app_id, 'filter[version]':BUILD,
              'filter[preReleaseVersion.platform]':'IOS', 'include':'preReleaseVersion,buildBetaDetail,betaGroups',
              'fields[builds]':'version,processingState,expired,usesNonExemptEncryption,preReleaseVersion,buildBetaDetail,betaGroups',
              'fields[preReleaseVersions]':'version,platform', 'fields[buildBetaDetails]':'internalBuildState,externalBuildState',
              'fields[betaGroups]':'isInternalGroup', 'limit[betaGroups]':50, 'limit':200}
    payload = get('/v1/builds',params)
    related = {(i['type'],i['id']):i.get('attributes',{}) for i in payload.get('included',[])}
    def attributes(link):
        return related.get((link.get('type'),link.get('id')), {})
    for build in payload['data']:
        fields = build.get('attributes',{})
        rel = build.get('relationships',{})
        train = attributes(rel.get('preReleaseVersion',{}).get('data') or {})
        if fields.get('version') != BUILD or train.get('version') != VERSION or train.get('platform') != 'IOS':
            continue
        beta = attributes(rel.get('buildBetaDetail',{}).get('data') or {}).get('internalBuildState')
        groups = rel.get('betaGroups',{}).get('data') or []
        internal = any(attributes(group).get('isInternalGroup') is True for group in groups)
        # Do not require a build that has not been distributed to every configured
        # beta group. External groups, if present, must have passed Apple's review.
        group_page = get('/v1/apps/'+app_id+'/betaGroups', {'fields[betaGroups]':'isInternalGroup','limit':200})
        required_groups = group_page.get('data', [])
        group_ids = {g['id'] for g in groups}
        all_groups = bool(required_groups) and not group_page.get('links', {}).get('next') and all(g['id'] in group_ids for g in required_groups)
        external_present = any(g.get('attributes',{}).get('isInternalGroup') is False for g in required_groups)
        external_state = attributes(rel.get('buildBetaDetail',{}).get('data') or {}).get('externalBuildState')
        group_ready = all_groups and (not external_present or external_state=='IN_BETA_TESTING')
        processing = fields.get('processingState')
        encryption = fields.get('usesNonExemptEncryption')
        state = {'version':VERSION,'build':BUILD,'processing':processing,'internalState':beta,
                 'usesNonExemptEncryption':encryption,'expired':fields.get('expired'),
                 'internalGroupConfirmed':internal,'allGroupsReady':group_ready}
        if fields.get('expired') or processing in ('INVALID','FAILED') or beta in ('EXPIRED','PROCESSING_EXCEPTION'):
            return state, 1
        ready = (processing=='VALID' and beta=='IN_BETA_TESTING' and internal and group_ready
                 and fields.get('expired') is False and encryption is False)
        return state, 0 if ready else 2
    return {'version':VERSION,'build':BUILD,'status':'Exact iOS build not visible yet'}, 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--wait-seconds',type=int,default=0,help='Bounded polling, once every 30 seconds')
    wait = parser.parse_args().wait_seconds
    if not all(os.environ.get(name) for name in ('API_KEY','API_KEY_ID','API_ISSUER_ID')):
        raise ValueError('The App Store Connect API credentials are missing on this runner.')
    apps = get('/v1/apps', {'filter[bundleId]':BUNDLE,'fields[apps]':'bundleId','limit':2})['data']
    matching = [app['id'] for app in apps if app.get('attributes',{}).get('bundleId') == BUNDLE]
    if len(matching) != 1:
        raise ValueError('The configured key could not resolve the expected app.')
    end = time.monotonic()+max(0,wait)
    previous = None
    while True:
        state, code = summary(matching[0])
        if state != previous:
            print(json.dumps(state, sort_keys=True), flush=True)
            previous = state
        if code != 2 or time.monotonic() >= end:
            return code
        time.sleep(min(30,max(0,end-time.monotonic())))


if __name__ == '__main__':
    try:
        sys.exit(main())
    except error.HTTPError as exc:
        try:
            details = json.loads(exc.read()).get('errors', [])
            diagnostics = [(str(item.get('code', '')), str(item.get('source', {}).get('parameter', ''))) for item in details]
        except ValueError:
            diagnostics = []
        print(f'App Store Connect returned HTTP {exc.code} for {parse.urlsplit(exc.geturl()).path}: {diagnostics}', file=sys.stderr)
    except (OSError, ValueError, KeyError, error.URLError) as exc:
        # Never log a request, response body, token, key, identity, or group name.
        print('TestFlight verification failed ('+type(exc).__name__+').', file=sys.stderr)
    sys.exit(1)
