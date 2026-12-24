"""Build 117 optional beta source-only installation. New direct cover policy remains OFF; requires the independent exact signed-candidate workflow."""
import os, sys, time, urllib.request, urllib.error
import importlib.util, io, json, hashlib
from pathlib import Path
import subprocess, zipfile

HELPER = Path(__file__).with_name('update-invitation-source.py')
SPEC = importlib.util.spec_from_file_location('source_update', HELPER)
SOURCE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SOURCE)
TARGETS = {'ttcCatalogLookup':('functions', False), 'betaAdministration':('functions-push', False), 'ttcBookProviders':('functions-push', False)}
PUBLIC='ttcBookProviders'
PENDING={}
QA='e98528341dba489ea14ba482c283681e653350a2'
PRIOR='8a8f27e815721a7456cb8c811ea55bb2adac48de'
HOLDS=('google','googleArt','open','openArt','publisherArt')
LEGACY=set('catalog enrich google open crossref finna poland dnb wikidata googleArt openArt otherArt publisherArt isbnio datacite'.split())
DISPLAY='openLibraryCoverDisplay'
BASE='https://us-central1-thousandth-chapter-dev.cloudfunctions.net'

def endpoint(name):
    SOURCE.ensure(name in TARGETS or name==PUBLIC, 'Unapproved function target')
    return SOURCE.LOCATION + '/functions/' + name


def live(name):
    current = SOURCE.api('GET', endpoint(name))
    expected = {f'projects/{p}/locations/us-central1/functions/{name}' for p in SOURCE.ALLOWED_PROJECTS}
    build, service = current.get('buildConfig', {}), current.get('serviceConfig', {})
    SOURCE.ensure(current.get('name') in expected and current.get('state') == 'ACTIVE' and
                  current.get('environment') == 'GEN_2' and build.get('entryPoint') == name and
                  build.get('runtime') == 'nodejs22' and
                  service.get('allTrafficOnLatestRevision') is True and
                  service.get('revision') and service.get('serviceAccountEmail'),
                  f'Expected existing active Gen 2 Node 22 callable {name}')
    t=current.get('eventTrigger')
    if name=='invalidateSubscriptionAccess':
        SOURCE.ensure(t and t.get('eventType')=='google.cloud.firestore.document.v1.written' and any(
            f.get('attribute')=='document' and f.get('value')=='subscriptionEntitlements/{uid}' and f.get('operator')=='match-path-pattern'
            for f in t.get('eventFilters',[])),'Invalid revision trigger')
    else:
        SOURCE.ensure(not t,'Unexpected trigger')
    return current



def tracked_sources(root, directory):
    tracked=subprocess.check_output(['git','-C',str(root),'ls-files','-z','--',directory+'/']).decode().split('\0')
    files={}
    for item in filter(None,tracked):
        key=Path(item).relative_to(directory).as_posix()
        if key.endswith('.js') or key in ('package.json','package-lock.json'):
            files[key]=(root/item).read_bytes()
    SOURCE.ensure({'index.js','package.json','admin-gateway.js'} <= files.keys(),'Incomplete reviewed source upload')
    return files

def isolated_sources(root, stage):
    # Both exact prior and reviewed releases use tracked pinned lockfiles.
    SOURCE.ensure((root/'functions'/'package-lock.json').is_file(),'Pinned source lock missing')
    if not stage.exists():
        stage.mkdir()
        subprocess.check_call(['node','scripts/stage-subscription-functions.cjs','stage',str(stage)],cwd=root)
    files={f.name:f.read_bytes() for f in (stage/'functions').iterdir() if f.is_file() and (f.suffix=='.js' or f.name in ('package.json','package-lock.json'))}
    SOURCE.ensure({'admin-gateway.js','provider-policy.js','open-editions.js','community-cover-submissions.js','index.js','package-lock.json'}<=files.keys(),'Missing isolated source')
    SOURCE.ensure(b'defineSecret' not in files['index.js'] and b'privateAdmin(' in files['index.js'],'Wrong private admin package')
    return files

def pack(files):
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED) as writer:
        for name, value in files.items():
            writer.writestr(name, value)
    return out.getvalue()


def unpack(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        return {name.removeprefix('./'): archive.read(name) for name in archive.namelist() if not name.endswith('/')}


def download(name):
    remote = SOURCE.api('POST', endpoint(name)+':generateDownloadUrl', {})
    return SOURCE.storage('GET', remote['downloadUrl'])


def matches(name, expected):
    actual = unpack(download(name))
    return all(actual.get(k) == v for k,v in expected.items())


def apply_source(name, initial, archive, files):
    SOURCE.ensure(SOURCE.capture(live(name)) == SOURCE.capture(initial), 'Active source changed before staging')
    options = {'environment':'GEN_2'}
    if initial.get('kmsKeyName'):
        options['kmsKeyName'] = initial['kmsKeyName']
    upload = SOURCE.api('POST', SOURCE.LOCATION+'/functions:generateUploadUrl', options)
    SOURCE.storage('PUT', upload['uploadUrl'], archive)
    SOURCE.ensure(SOURCE.capture(live(name)) == SOURCE.capture(initial), 'Active source changed before update')
    operation = SOURCE.api('PATCH', endpoint(name)+'?updateMask=buildConfig.source',
                           {'name':initial['name'], 'buildConfig':{'source':{'storageSource':upload['storageSource']}}})
    PENDING[name]=operation['name']
    SOURCE.await_operation(operation['name'])
    PENDING.pop(name,None)
    after = live(name)
    SOURCE.ensure(after['serviceConfig']['revision'] != initial['serviceConfig']['revision'] and
                  SOURCE.config_hash(after) == SOURCE.config_hash(initial) and matches(name, files),
                  'Could not verify exact active source and unchanged configuration')
    return after



def json_request(name,data=None):
    url=BASE+'/'+name
    req=urllib.request.Request(url,data=json.dumps(data).encode() if data is not None else None,
        headers={'Content-Type':'application/json'} if data is not None else {})
    try:
        with urllib.request.build_opener(SOURCE.NoRedirect).open(req,timeout=25) as resp:
            return resp.status,dict(resp.headers),json.load(resp)
    except urllib.error.HTTPError as err:
        return err.code,dict(err.headers),json.load(err)

def projection():
    code,headers,p=json_request(PUBLIC)
    SOURCE.ensure(code==200 and 'no-store' in {k.lower():v for k,v in headers.items()}.get('cache-control',''),'Bad provider projection status/cache')
    SOURCE.ensure(set(p)=={'flags','revision'} and type(p['revision']) is int and p['revision']>=0 and
      all(type(v) is bool for v in p['flags'].values()) and all(p['flags'].get(k) is False for k in HOLDS),'Provider holds not confirmed')
    return p

def validate_projection(before,after):
    SOURCE.ensure(set(before['flags'])==LEGACY and set(after['flags'])==LEGACY|{DISPLAY},'Unexpected provider projection keys')
    SOURCE.ensure(before['revision']==after['revision'] and all(before['flags'][k]==after['flags'][k] for k in LEGACY),'Previously live policy changed unexpectedly')
    SOURCE.ensure(before['flags']['datacite'] is False and after['flags']['datacite'] is False,'DataCite lock not verified')
    SOURCE.ensure(after['flags'][DISPLAY] is False,'Unexpected direct cover activation; stop and inspect')

def safe_probes():
    for name in ('ttcCatalogLookup','getSubscriptionAccess','claimFreeIsbnScan','getExpiredLibraryPage','libraryProfileConnections'):
        code,_,p=json_request(name,{'data':{}})
        SOURCE.ensure(code in (401,403) and p.get('error',{}).get('status') in ('UNAUTHENTICATED','PERMISSION_DENIED'),'Unsigned callable access not denied: '+name)
    for name in ('betaAdministration','ttcCatalogReview','adminTesterEmail','sendInvitation'):
        code,_,p=json_request(name,{'data':{'action':'list'}})
        SOURCE.ensure(code==403 and p.get('error',{}).get('status')=='PERMISSION_DENIED' and p['error'].get('message')=='Private administration console required.','Private gateway not confirmed: '+name)
    code,_,p=json_request('betaAdministration',{'data':{'action':'getFeatureAvailability'}})
    SOURCE.ensure(code==200 and isinstance(p.get('result'),dict),'Existing public feature availability not confirmed')
    return p['result']

def exact_old(old, expected):
    # Cloud Functions can contain additional non-runtime packaging files.
    # Compare all exact prior runtime JS and pinned manifest/lock bytes; no changed JS allowed.
    SOURCE.ensure(set(expected)<=set(old) and all(old[k]==v for k,v in expected.items()),'Actual prior source differs from exact reviewed Build 116')
    SOURCE.ensure({k for k in old if k.endswith('.js')}=={k for k in expected if k.endswith('.js')},'Unexpected deployed runtime JS')
    SOURCE.ensure('package-lock.json' in old and isinstance(json.loads(old['package-lock.json']),dict),'Missing prior generated lock')

def deploy():
    # The workflow independently verifies exact signed candidate, artifact digests, and approval before authentication.
    SOURCE.ensure(os.environ.get('GITHUB_EVENT_NAME')=='push' and os.environ.get('GITHUB_RUN_ATTEMPT')=='1' and os.environ.get('TTC117_SIGNED_GATE')=='verified-51498045099','Signed-candidate gate missing or repeated run')
    SOURCE.ensure(os.environ.get('GITHUB_REF')=='refs/heads/backend-release' and os.environ.get('TTC_117')=='optional-beta-117-source-only-default-off','Wrong authorization')
    SOURCE.ensure(SOURCE.command('gcloud','projects','describe',SOURCE.PROJECT,'--format=value(projectNumber)').strip()==b'409262482559','Wrong project')
    workspace=Path(os.environ['GITHUB_WORKSPACE']); temp=Path(os.environ['RUNNER_TEMP'])
    reviewed=workspace/'reviewed'; prior=workspace/'prior-reviewed'
    os.chdir(reviewed)
    for path,sha in ((reviewed,QA),(prior,PRIOR)):
        SOURCE.ensure(subprocess.check_output(['git','-C',str(path),'rev-parse','HEAD']).decode().strip()==sha,'Wrong exact source')
        subprocess.check_call(['git','-C',str(path),'diff','--exit-code','HEAD','--','functions','functions-push','scripts'])
    packages={'functions':isolated_sources(reviewed,temp/'isolated117'),'functions-push':tracked_sources(reviewed,'functions-push')}
    for pkg in packages.values(): SOURCE.ensure('package-lock.json' in pkg,'Pinned candidate lock missing')
    baseline_projection=projection()
    SOURCE.ensure(set(baseline_projection['flags'])==LEGACY,'Prior projection not exact Build 116 shape; inspect before writing')
    baseline_feature=safe_probes()
    baselines={}
    old_push=tracked_sources(prior,'functions-push')
    for name,(directory,_) in TARGETS.items():
        initial=live(name); archive=download(name); old=unpack(archive)
        expected=isolated_sources(prior,temp/'isolated117-prior') if directory=='functions' else old_push
        exact_old(old,expected)
        SOURCE.ensure(SOURCE.capture(live(name))==SOURCE.capture(initial),'Callable changed during preflight')
        baselines[name]=(initial,archive,old,packages[directory])
        print(name+': exact prior source, config and rollback archive verified.',flush=True)
    SOURCE.ensure(set(baselines)==set(TARGETS),'Missing scoped rollback baseline')
    # Recheck all read-only baselines before any source update.
    SOURCE.ensure(projection()==baseline_projection and safe_probes()==baseline_feature,'Prior live policy or feature availability changed')
    attempted=[]
    try:
        for name in TARGETS:
            before,_,_,files=baselines[name]
            SOURCE.ensure(not matches(name,files),'Unexpected already-active candidate; inspect before writing')
            attempted.append(name)
            apply_source(name,before,pack(files),files)
            print(name+': exact reviewed source active; configuration unchanged.',flush=True)
        after=projection();validate_projection(baseline_projection,after)
        SOURCE.ensure(safe_probes()==baseline_feature,'Feature availability changed')
        # Same public-only bounded actual positive checks as isolated QA. No live accounts or data.
        subprocess.check_call(['node','scripts/test-live-lookup-116.cjs'],cwd=reviewed)
        for name,(initial,_,_,files) in baselines.items():
            SOURCE.ensure(SOURCE.config_hash(live(name))==SOURCE.config_hash(initial) and matches(name,files),'Post-activation verification failed: '+name)
        validate_projection(baseline_projection,projection())
        print('BUILD 117 SOURCE ONLY VERIFIED: exact three source-only updates, prior policy and revision unchanged, direct Open Library covers remain OFF, DataCite locked, rights holds preserved, live denials and positive free provider probes passed.',flush=True)
    except Exception:
        print('Activation failed: inspecting attempted changes for safe rollback.',flush=True)
        for name in reversed(attempted):
            initial,archive,old,files=baselines[name]
            try:
                if name in PENDING:
                    # Never roll back while an asynchronous update may still be running.
                    op=SOURCE.api('GET',PENDING[name])
                    SOURCE.ensure(op.get('done') is True,'Prior source operation still running; inspect before retry')
                    PENDING.pop(name,None)
                cur=live(name)
                SOURCE.ensure(SOURCE.config_hash(cur)==SOURCE.config_hash(initial),'Configuration drift prevents rollback')
                if matches(name,old):
                    print(name+': original source still active.',flush=True);continue
                SOURCE.ensure(matches(name,files),'Unexpected/intermediate source; do not overwrite')
                apply_source(name,cur,archive,old)
                print(name+': exact prior archive restored.',flush=True)
            except Exception:
                print(name+': cannot confirm automatic rollback; inspect operation/state before retry.',flush=True)
        raise

if __name__=='__main__':
    try: deploy()
    except Exception as exc:
        # No URLs, environment values, JSON bodies or credential-bearing errors are emitted.
        if isinstance(exc,RuntimeError): print(str(exc)[:150],flush=True)
        raise SystemExit('Build 117 source-only installation halted; inspect exact preceding stage before any retry.') from None
