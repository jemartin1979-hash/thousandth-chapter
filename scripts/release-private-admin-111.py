"""Deploy only reviewed private-admin callable source; preserve live configuration.

The existing authorized Cloud Functions source-upload API is used in its normal
scope. No secrets are obtained or changed, no IAM changes, and no Firestore writes.
If a completed update fails, restore only revisions changed in this invocation
when the active revision and configuration can still be verified.
"""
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
TARGETS = {'ttcCatalogReview': ('functions', False),
           'adminTesterEmail': ('functions', True),
           'sendInvitation': ('functions', True),
           'betaAdministration': ('functions-push', False)}


def endpoint(name):
    SOURCE.ensure(name in TARGETS, 'Unapproved function target')
    return SOURCE.LOCATION + '/functions/' + name


def live(name):
    _, mail = TARGETS[name]
    current = SOURCE.api('GET', endpoint(name))
    expected = {f'projects/{p}/locations/us-central1/functions/{name}' for p in SOURCE.ALLOWED_PROJECTS}
    build, service = current.get('buildConfig', {}), current.get('serviceConfig', {})
    SOURCE.ensure(current.get('name') in expected and current.get('state') == 'ACTIVE' and
                  current.get('environment') == 'GEN_2' and build.get('entryPoint') == name and
                  build.get('runtime') == 'nodejs22' and not current.get('eventTrigger') and
                  service.get('revision') and service.get('serviceAccountEmail'),
                  f'Expected existing active Gen 2 Node 22 callable {name}')
    if mail:
        SOURCE.ensure(any(s.get('key') == 'RESEND_API_KEY' and s.get('secret') == 'RESEND_API_KEY'
                          and s.get('version') for s in service.get('secretEnvironmentVariables', [])),
                      f'Mail secret binding could not be confirmed for {name}')
    return current


def source_files(directory):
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


def deploy():
    baselines, changed = {}, []
    packages = {d:source_files(d) for d,_ in TARGETS.values()}
    for name, (directory, _) in TARGETS.items():
        before = live(name)
        original = download(name)
        old = unpack(original)
        SOURCE.ensure('index.js' in old and 'package.json' in old, 'Unable to preserve verified prior source')
        baselines[name] = (before, original, old, packages[directory])
        SOURCE.ensure(SOURCE.capture(live(name)) == SOURCE.capture(before), 'Callable changed during preflight')
    print('Four existing admin callables verified; preserving their runtime, secrets and source.', flush=True)
    try:
        for name, (before, original, old, files) in baselines.items():
            if matches(name, files):
                print(f'{name}: reviewed source already active.', flush=True)
                continue
            print(f'{name}: applying exact reviewed source only.', flush=True)
            after = apply_source(name, before, pack(files), files)
            changed.append((name, after))
            print(f'{name}: active source and configuration verified.', flush=True)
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
    print('All four private-admin callables are active with exact reviewed source and unchanged configuration.', flush=True)


if __name__ == '__main__':
    try:
        deploy()
    except (RuntimeError, subprocess.CalledProcessError, OSError, ValueError, KeyError, zipfile.BadZipFile):
        raise SystemExit('Private admin cutover unsuccessful; inspect named deployment stages before proceeding.') from None
