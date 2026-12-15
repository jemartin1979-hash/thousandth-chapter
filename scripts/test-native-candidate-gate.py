"""Exercise release promotion against mocked Actions results, without network access."""
import copy
import json
import os
from pathlib import Path
import subprocess
import tempfile

SCRIPT = Path(__file__).with_name('verify-client-candidate.sh').resolve()
SHA = 'a' * 40
BRANCH = 'candidate-v1.21.0'
CLIENT = {
    'id': 100, 'path': '.github/workflows/camera-catalog-check.yml',
    'head_sha': SHA, 'head_branch': BRANCH, 'event': 'push',
    'status': 'completed', 'conclusion': 'success',
}
NATIVE = {
    **CLIENT, 'id': 101, 'path': '.github/workflows/native-candidate-check.yml',
}
JOBS = [
    {'name': name, 'head_sha': SHA, 'status': 'completed', 'conclusion': 'success'}
    for name in ('Android candidate compile', 'iOS candidate compile')
]


def check(label, expected, change=None, subscriptions_only=False):
    for version in ('1.21.0', '1.21.1', '1.21.2', '1.21.3', '1.22.0', '1.22.1', '1.22.2', '1.22.3', '1.22.5', '1.22.6', '1.22.7', '1.22.8', '1.22.9', '1.22.10', '1.22.11', '1.22.12', '1.23.0','1.23.1','1.23.2','1.23.3','1.23.4','1.23.5','1.23.6','1.24.0','1.24.1','1.24.2','1.24.3','1.24.4'):
        if subscriptions_only and version not in ('1.23.0','1.23.1','1.23.2','1.23.3','1.23.4','1.23.5','1.23.6','1.24.0','1.24.1','1.24.2','1.24.3','1.24.4'):
            continue
        branch = 'candidate-v' + version + ('-app' if version=='1.23.1' else '')
        fixture = {'workflow_runs': [{**copy.deepcopy(CLIENT), 'head_branch': branch}, {**copy.deepcopy(NATIVE), 'head_branch': branch}],
                   'jobs': copy.deepcopy(JOBS)}
        if version in ('1.23.0','1.23.1','1.23.2','1.23.3','1.23.4','1.23.5','1.23.6','1.24.0','1.24.1','1.24.2','1.24.3','1.24.4'):
            for idx, name in enumerate(('subscription-security','v122-candidate-checks'), 102):
                fixture['workflow_runs'].append({**CLIENT, 'id':idx, 'head_branch':branch,
                    'path':'.github/workflows/'+name+'.yml'})
        if change:
            change(fixture)
        with tempfile.TemporaryDirectory(prefix='ttc-native-gate-') as folder:
            root = Path(folder)
            (root / 'package.json').write_text(json.dumps({'version': version}))
            (root / 'fixture.json').write_text(json.dumps(fixture))
            bin_dir = root / 'bin'
            bin_dir.mkdir()
            gh = bin_dir / 'gh'
            gh.write_text('''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
assert sys.argv[1] == 'api'
endpoint = sys.argv[2]
data = json.loads(Path(os.environ['TTC_GATE_FIXTURE']).read_text())
if '/jobs?' in endpoint:
    assert endpoint.endswith('/101/jobs?per_page=100'), endpoint
    print(json.dumps({'jobs': data['jobs']}))
else:
    assert 'branch=candidate-v' + os.environ['TTC_GATE_VERSION'] in endpoint, endpoint
    assert 'head_sha=' + 'a' * 40 in endpoint, endpoint
    assert '&event=push&' in endpoint, endpoint
    print(json.dumps({'workflow_runs': data['workflow_runs']}))
''')
            gh.chmod(0o700)
            # Tests fail immediately if promotion waits for a missing or wrong-SHA
            # run; real release jobs retain the bounded polling in the gate.
            sleeper = bin_dir / 'sleep'
            sleeper.write_text('#!/usr/bin/env bash\nexit 97\n')
            sleeper.chmod(0o700)
            env = {**os.environ, 'PATH': str(bin_dir) + os.pathsep + os.environ['PATH'],
                   'GITHUB_REPOSITORY': 'test/release', 'GITHUB_REF_NAME': 'play-v' + version,
                   'GITHUB_SHA': SHA, 'TTC_GATE_FIXTURE': str(root / 'fixture.json'), 'TTC_GATE_VERSION': version}
            run = subprocess.run(['bash', str(SCRIPT)], cwd=root, env=env,
                                 text=True, capture_output=True, timeout=10)
            assert (run.returncode == 0) is expected, (label, run.returncode, run.stdout, run.stderr)
            print('PASS:', version, label)


check('A matching successful browser run and both native builds permit promotion', True)
check('A failed browser candidate still blocks promotion', False,
      lambda d: d['workflow_runs'][0].update(conclusion='failure'))
check('A failed native workflow blocks promotion', False,
      lambda d: d['workflow_runs'][1].update(conclusion='failure'))
check('A successful native run for another SHA cannot authorize promotion', False,
      lambda d: d['workflow_runs'][1].update(head_sha='b' * 40))
check('A successful native run on another branch cannot authorize promotion', False,
      lambda d: d['workflow_runs'][1].update(head_branch='candidate-v1.20.5'))
check('A skipped iOS build cannot authorize promotion', False,
      lambda d: d['jobs'][1].update(conclusion='skipped'))
check('A missing Android build cannot authorize promotion', False,
      lambda d: d['jobs'].pop(0))
check('A successful job for another SHA cannot authorize promotion', False,
      lambda d: d['jobs'][0].update(head_sha='b' * 40))
check('Duplicate Android jobs cannot substitute for the iOS build', False,
      lambda d: d['jobs'][1].update(name='Android candidate compile'))
check('A synthetic-configuration source workflow cannot replace the actual native candidate', False,
      lambda d: d['workflow_runs'][1].update(path='.github/workflows/android-source-compile.yml'))
check('A synthetic source-compilation job cannot substitute for Android candidate verification', False,
      lambda d: d['jobs'][0].update(name='Android source compile (synthetic config only)'))


def synthetic_success_after_real_failure(data):
    data['workflow_runs'][1]['conclusion'] = 'failure'
    data['workflow_runs'].append({
        **data['workflow_runs'][1], 'id': 999, 'conclusion': 'success',
        'path': '.github/workflows/android-source-compile.yml',
    })


check('A newer successful synthetic source run cannot override a failed actual native candidate', False,
      synthetic_success_after_real_failure)

check('Failed subscription checks stop release', False,
      lambda d: d['workflow_runs'][2].update(conclusion='failure'), True)
check('Success on the working branch does not verify a candidate', False,
      lambda d: d['workflow_runs'][2].update(head_branch='work-v1.23.0'), True)
check('No subscription verification means no release', False,
      lambda d: d['workflow_runs'].pop(2), True)
check('Skipped regression checks stop release', False,
      lambda d: d['workflow_runs'][3].update(conclusion='skipped'), True)
check('Wrong SHA does not verify cloud library migration', False,
      lambda d: d['workflow_runs'][2].update(head_sha='b' * 40), True)
