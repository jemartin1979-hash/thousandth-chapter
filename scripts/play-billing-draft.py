"""One unpublished billing setup bundle. Never invoke the internal rollout function."""
from pathlib import Path
import os
import runpy
import sys

play = runpy.run_path(str(Path(__file__).with_name('upload-play-internal.py')))
API, UPLOAD = play['API'], play['UPLOAD']
CODE = '123000'  # regular build of 1.23.0 will use 123001
DRAFT = {'name':'1.23.0 billing setup (draft only)', 'status':'draft', 'versionCodes':[CODE]}


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def serving(tracks):
    return sorted((t['track'],r['status'],tuple(sorted(r.get('versionCodes',[]))))
                  for t in tracks for r in t.get('releases',[]) if r['status'] != 'draft')


def check_result(tracks, prior):
    require(serving(tracks)==prior,'Serving releases changed')
    drafts = [(t['track'], r['versionCodes']) for t in tracks for r in t.get('releases',[])
              if r['status']=='draft' and (t['track']=='internal' or CODE in r['versionCodes'])]
    require(drafts==[('internal',[CODE])],'New release must be an internal draft only')


def setup(session, bundle):
    def call(method, url, **kw):
        return play['request'](session,method,url,allow_redirects=False,**kw)

    edit = call('POST',API,json={})['id']
    base = API+'/'+edit
    committed = False
    try:
        tracks = call('GET',base+'/tracks')['tracks']
        prior = serving(tracks)
        require(any(t=='internal' and s=='completed' and ids for t,s,ids in prior),
                'Expected an existing internal release')
        require(all(r['status']=='completed' for t in tracks if t['track']=='internal'
                    for r in t.get('releases',[])), 'Unfinished internal release')
        codes = [int(c) for t in tracks for r in t.get('releases',[]) for c in r.get('versionCodes',[])]
        codes.extend(int(b['versionCode']) for b in call('GET',base+'/bundles').get('bundles',[]))
        require(max(codes)<int(CODE),'Reserved draft code is already used or obsolete')
        with Path(bundle).open('rb') as file:
            uploaded = call('POST', UPLOAD+'/'+edit+'/bundles?uploadType=media', data=file,
                            headers={'Content-Type':'application/octet-stream'})
        require(str(uploaded['versionCode'])==CODE,'Unexpected bundle version')
        # tracks.update replaces the list. Retain every existing internal release exactly.
        internal = next(t for t in tracks if t['track']=='internal')
        call('PUT',base+'/tracks/internal',json={'track':'internal','releases':[*internal['releases'],DRAFT]})
        call('POST',base+':validate')
        check_result(call('GET',base+'/tracks')['tracks'], prior)
        call('POST',base+':commit',params={'changesInReviewBehavior':'ERROR_IF_IN_REVIEW'})
        committed = True
        print('Saved unpublished internal draft',CODE)
    finally:
        if not committed:
            call('DELETE',base)

    read = API+'/'+call('POST',API,json={})['id']
    try:
        check_result(call('GET',read+'/tracks')['tracks'],prior)
        print('Verified draft 123000 and unchanged serving releases')
    finally:
        call('DELETE',read)


if __name__=='__main__':
    require(os.environ.get('TTC_PLAY_DRAFT_ONLY')==CODE and play['PACKAGE']=='com.thethousandthchapter.app',
            'Draft setup disabled')
    with play['authorized_session']() as session:
        setup(session,sys.argv[1])
