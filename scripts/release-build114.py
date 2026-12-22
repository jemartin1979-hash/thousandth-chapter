"""Build 114 closed beta. Scoped source updates, preserving live configuration and authorization."""
import os,sys,time,urllib.request
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import zipfile

HELPER = Path(__file__).with_name('update-invitation-source.py')
SPEC = importlib.util.spec_from_file_location('source_update', HELPER)
SOURCE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SOURCE)
TARGETS = {n:('functions',False) for n in ('ttcCatalogReview','ttcCatalogPropose','ttcCatalogLookup','claimFreeIsbnScan','getExpiredLibraryPage','getSubscriptionAccess')}
TARGETS.update({n:('functions-push',False) for n in ('invalidateSubscriptionAccess','claimTesterApproval','betaAdministration')})
PUBLIC='ttcBookProviders'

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


def source_files(directory):
    if directory=='functions':
        stage=Path(os.environ['RUNNER_TEMP'])/'isolated114'/'functions'
        files={f.name:f.read_bytes() for f in stage.iterdir() if f.is_file() and (f.suffix=='.js' or f.name in ('package.json','package-lock.json'))}
        SOURCE.ensure({'admin-gateway.js','provider-policy.js','open-editions.js','community-cover-submissions.js','index.js','package-lock.json'}<=files.keys(),'Missing isolated source')
        SOURCE.ensure(b'defineSecret' not in files['index.js'] and b'privateAdmin(' in files['index.js'],'Wrong private admin package')
        return files
    tracked = SOURCE.command('git', 'ls-files', '-z', '--', directory+'/').decode().split('\0')
    files = {}
    for item in filter(None, tracked):
        path = Path(item)
        name = path.relative_to(directory).as_posix()
        if path.suffix == '.js' or name in ('package.json', 'package-lock.json'):
            files[name] = path.read_bytes()
    lockfile = Path(directory)/'package-lock.json'
    if lockfile.is_file():
        files['package-lock.json'] = lockfile.read_bytes()
    SOURCE.ensure({'index.js', 'package.json', 'admin-gateway.js'} <= files.keys(), 'Incomplete reviewed source upload')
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
    SOURCE.await_operation(operation['name'])
    after = live(name)
    SOURCE.ensure(after['serviceConfig']['revision'] != initial['serviceConfig']['revision'] and
                  SOURCE.config_hash(after) == SOURCE.config_hash(initial) and matches(name, files),
                  'Could not verify exact active source and unchanged configuration')
    return after


def projection(package):
    try:
        live(PUBLIC)
    except RuntimeError as ex:
        if str(ex)!='Google Cloud GET returned HTTP 404': raise
        print('Creating only the approved read-only provider availability function',flush=True)
        result=subprocess.run(['npx','--yes','firebase-tools@14','deploy','--non-interactive','--config','firebase.push.json','--project',SOURCE.PROJECT,'--only','functions:native-push:ttcBookProviders'],capture_output=True)
        if result.returncode:
            raw=(result.stdout+result.stderr).decode(errors='replace').lower()
            for category in ('permission','denied','iam','quota','billing','serviceusage','cloudbuild','artifactregistry','invoker','unauthorized','403','cannot find module','failed to load','account actas'):
                if category in raw: print('Deployment diagnostic:',category)
            raise RuntimeError('Projection creation failed')
    live(PUBLIC)
    SOURCE.ensure(matches(PUBLIC,package),'Unexpected live projection package')
    for i in range(8):
        try:
            with urllib.request.urlopen('https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcBookProviders',timeout=15) as r:
                data=json.load(r)
                SOURCE.ensure(r.status==200 and 'no-store' in r.headers.get('Cache-Control',''),'Bad cache policy')
            break
        except OSError:
            if i==7: raise
            time.sleep(8)
    SOURCE.ensure(set(data)=={'flags','revision'} and type(data['revision'])==int and data['revision']>=0 and
      set(data['flags'])==set('catalog enrich google open crossref finna poland dnb wikidata googleArt openArt otherArt publisherArt'.split()) and
      all(type(v)==bool for v in data['flags'].values()) and all(data['flags'][k] is False for k in ('google','googleArt','open','openArt','publisherArt')),'Provider holds not confirmed')
    print('Verified exact provider projection and all five holds',flush=True)

def deploy():
    SOURCE.ensure(os.environ.get('GITHUB_REF')=='refs/heads/backend-release' and os.environ.get('TTC_114')=='limited-beta-114','Wrong authorization')
    SOURCE.ensure(SOURCE.command('gcloud','projects','describe',SOURCE.PROJECT,'--format=value(projectNumber)').strip()==b'409262482559','Wrong project')
    os.chdir('reviewed')
    SOURCE.ensure(SOURCE.command('git','rev-parse','HEAD').decode().strip()=='577f32a00bb1ec263b45fd7511bd8fcc5ced0f4c','Wrong checked out candidate')
    SOURCE.command('git','diff','--exit-code','HEAD','--','functions/*.js','functions-push/*.js','functions/package.json','functions-push/package.json')
    baselines, changed = {}, []
    packages = {d:source_files(d) for d in ("functions","functions-push")}
    for name, (directory, _) in TARGETS.items():
        print('Checking '+name,flush=True)
        before = live(name)
        original = download(name)
        old = unpack(original)
        SOURCE.ensure('index.js' in old and 'package.json' in old, 'Unable to preserve verified prior source')
        baselines[name] = (before, original, old, packages[directory])
        SOURCE.ensure(SOURCE.capture(live(name)) == SOURCE.capture(before), 'Callable changed during preflight')
    print('Verified existing endpoints and rollback packages',flush=True)
    projection(packages['functions-push'])
    from concurrent.futures import ThreadPoolExecutor
    def update(name):
        before, original, old, files = baselines[name]
        if matches(name, files):
            print(f'{name}: reviewed source already active.', flush=True)
            return
        print(f'{name}: applying exact reviewed source only.', flush=True)
        after = apply_source(name, before, pack(files), files)
        changed.append((name, after))
        print(f'{name}: active source and configuration verified.', flush=True)
    batches=[('ttcCatalogReview','ttcCatalogPropose','ttcCatalogLookup'),
             ('invalidateSubscriptionAccess','getExpiredLibraryPage','claimFreeIsbnScan'),
             ('getSubscriptionAccess','claimTesterApproval'),('betaAdministration',)]
    SOURCE.ensure(sorted(n for batch in batches for n in batch)==sorted(baselines),'Incomplete endpoint groups')
    try:
        with ThreadPoolExecutor(max_workers=3) as pool:
            for batch in batches:
                futures=[pool.submit(update,n) for n in batch]
                for f in futures: f.result()
    except Exception:
        print('Cutover failed. Restoring only completed verified changes if still safe.', flush=True)
        for name, after in reversed(changed):
            try:
                before, original, old, _ = baselines[name]
                SOURCE.ensure(SOURCE.config_hash(after) == SOURCE.config_hash(before), 'Configuration drift; do not roll back automatically')
                apply_source(name, after, original, old)
                print(f'{name}: restored prior verified source.', flush=True)
            except Exception:
                print(f'{name}: automatic source restoration unavailable; inspect active state.', flush=True)
        raise
    print('All targeted endpoints are active with exact reviewed source and unchanged configuration.', flush=True)


if __name__ == '__main__':
    try:
        deploy()
    except RuntimeError as ex:
        if str(ex).startswith(('Google Cloud ','Expected existing active ','Unexpected ','Invalid ','Provider ','Projection ','Wrong ','Callable ','Bad cache','Could not verify','Active source','Unapproved ')):
            print(str(ex)[:135])
        raise SystemExit('Backend deployment stopped at the preceding verification.') from None
    except (subprocess.CalledProcessError, OSError, ValueError, KeyError, zipfile.BadZipFile):
        raise SystemExit('Beta backend cutover unsuccessful; inspect named deployment stages before proceeding.') from None
