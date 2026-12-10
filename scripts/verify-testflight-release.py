#!/usr/bin/env python3
"""Targeted recovery of build 39 confirmation; never compiles or uploads an app.

The only writable operation is publishing missing, immutable readiness refs after
the workflow's fresh App Store Connect check. The timestamp is the actual upload
date, so this recovery cannot restart the backend's conservative 85-day window.
"""
import argparse
import base64
import json
import os
from pathlib import Path
import re
import sys
import time
from urllib import error, request

REPOSITORY = 'jemartin1979-hash/thousandth-chapter'
VERSION = '1.21.0'
BUILD = 39
UPLOAD_SHA = '522b9cbf788f5a29f3ae73a949fb58ea294db1a9'
RUN_ID = 48442334270
RUN_ATTEMPT = 1
WORKFLOW_ID = 443482910
COMPILE_JOB_ID = 148797002622
ASC_BUILD_ID = '6d97b6ad-255b-4b3c-97bb-034c1663af63'
UPLOAD_BRANCH = 'ios-testflight-v'+VERSION
VERIFY_BRANCH = 'verify-testflight-v'+VERSION+'-b'+str(BUILD)
UPLOAD_WORKFLOW = '.github/workflows/ios-testflight.yml'
VERIFY_WORKFLOW = '.github/workflows/verify-testflight-delivery.yml'
REQUIRED_STEPS = (
    'Verify the release candidate passed catalog and client checks',
    'Select approved Xcode and enforce minimum iOS SDK',
    'Run npm install',
    'Run npm run check',
    'Run node scripts/test-ios-startup.cjs',
    'Run npm run build',
    'Run python3 scripts/prepare-ios.py',
    'Run npx cap add ios',
    'Configure Apple target',
    'Resolve sign-in dependencies in fresh generated project',
    'Compile unsigned iOS simulator build',
    'Archive, sign and verify (upload only on TestFlight branch)',
)


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def github(path, method='GET', payload=None, missing_ok=False):
    token = os.environ.get('GH_TOKEN')
    if not token:
        raise ValueError('The workflow token is missing.')
    data = None if payload is None else json.dumps(payload).encode()
    req = request.Request('https://api.github.com/repos/'+REPOSITORY+path,
                          data=data, method=method, headers={
                              'Authorization':'Bearer '+token,
                              'Accept':'application/vnd.github+json',
                              'Content-Type':'application/json',
                              'X-GitHub-Api-Version':'2022-11-28'})
    try:
        with request.build_opener(NoRedirect()).open(req, timeout=30) as response:
            return json.load(response)
    except error.HTTPError as exc:
        if missing_ok and exc.code == 404:
            return None
        raise


def verify_context(environ=None):
    env = os.environ if environ is None else environ
    expected = {
        'GITHUB_REPOSITORY':REPOSITORY,
        'GITHUB_REF':'refs/heads/'+VERIFY_BRANCH,
        'GITHUB_EVENT_NAME':'push',
        'GITHUB_WORKFLOW_REF':REPOSITORY+'/'+VERIFY_WORKFLOW+'@refs/heads/'+VERIFY_BRANCH,
    }
    if any(env.get(key) != value for key, value in expected.items()):
        raise ValueError('This repair is limited to the approved verification branch.')


def validate_release_branch(branch):
    if (branch.get('ref') != 'refs/heads/'+UPLOAD_BRANCH or
            branch.get('object', {}).get('type') != 'commit' or
            branch['object'].get('sha') != UPLOAD_SHA):
        raise ValueError('The signed release branch changed after this repair was prepared.')


def validate_upload(run, jobs, package, branch):
    expected = {
        'id':RUN_ID, 'run_number':BUILD, 'run_attempt':RUN_ATTEMPT,
        'workflow_id':WORKFLOW_ID, 'path':UPLOAD_WORKFLOW,
        'head_sha':UPLOAD_SHA, 'head_branch':UPLOAD_BRANCH,
        'event':'push', 'status':'completed',
    }
    if any(type(run.get(key)) is not type(value) or run[key] != value for key, value in expected.items()):
        raise ValueError('The original signed upload run does not match the approved target.')
    if run.get('conclusion') not in ('success', 'failure'):
        raise ValueError('The original workflow did not finish normally.')
    if any(run.get(key, {}).get('full_name') != REPOSITORY for key in ('repository','head_repository')):
        raise ValueError('The upload repository does not match.')
    if package.get('version') != VERSION:
        raise ValueError('The uploaded source version does not match.')
    validate_release_branch(branch)
    rows = jobs.get('jobs')
    if (not isinstance(rows, list) or type(jobs.get('total_count')) is not int or
            jobs['total_count'] != len(rows)):
        raise ValueError('The original jobs response is incomplete.')
    compile_jobs = [job for job in rows if isinstance(job, dict) and job.get('name') == 'compile']
    if len(compile_jobs) != 1:
        raise ValueError('The original compile job is missing or ambiguous.')
    job = compile_jobs[0]
    job_expected = {'id':COMPILE_JOB_ID,'run_id':RUN_ID,'run_attempt':RUN_ATTEMPT,
                    'head_sha':UPLOAD_SHA,'status':'completed','conclusion':'success'}
    if any(type(job.get(key)) is not type(value) or job[key] != value for key, value in job_expected.items()):
        raise ValueError('The original signed upload job did not succeed.')
    steps = job.get('steps')
    if not isinstance(steps, list):
        raise ValueError('The original job steps are unavailable.')
    for name in REQUIRED_STEPS:
        matches = [step for step in steps if isinstance(step, dict) and step.get('name') == name]
        if len(matches) != 1 or matches[0].get('status') != 'completed' or matches[0].get('conclusion') != 'success':
            raise ValueError('A required candidate, compile, test, or signed upload step did not succeed.')


def verify_upload(api=github):
    run = api('/actions/runs/'+str(RUN_ID))
    jobs = api('/actions/runs/'+str(RUN_ID)+'/attempts/'+str(RUN_ATTEMPT)+'/jobs?per_page=100')
    content = api('/contents/package.json?ref='+UPLOAD_SHA)
    if content.get('encoding') != 'base64' or not isinstance(content.get('content'), str):
        raise ValueError('The uploaded source package could not be read.')
    package = json.loads(base64.b64decode(content['content'], validate=False))
    branch = api('/git/ref/heads/'+UPLOAD_BRANCH)
    validate_upload(run, jobs, package, branch)


def validate_timestamp(value, now=None):
    stamp = int(time.time()) if now is None else now
    if type(value) is not int or value <= 0 or value > stamp or stamp-value >= 85*86400:
        raise ValueError('The confirmed upload is outside the conservative readiness lifetime.')
    return value


def validate_confirmation(state, now=None):
    expected = {'version':VERSION,'build':str(BUILD),'processing':'VALID',
                'internalState':'IN_BETA_TESTING','usesNonExemptEncryption':False,
                'expired':False,'internalGroupConfirmed':True,'allGroupsReady':True}
    for key, value in expected.items():
        if type(state.get(key)) is not type(value) or state[key] != value:
            raise ValueError('The exact build has not passed every required availability gate.')
    return validate_timestamp(state.get('uploadedAt'), now)


def matching_ref(value, tag):
    return (isinstance(value, dict) and value.get('ref') == 'refs/tags/'+tag and
            value.get('object', {}).get('type') == 'commit' and
            value['object'].get('sha') == UPLOAD_SHA)


def publish_markers(sha, uploaded_at, api=github, now=None):
    if sha != UPLOAD_SHA:
        raise ValueError('A readiness marker cannot point at the verification tooling commit.')
    stamp = validate_timestamp(uploaded_at, now)
    validate_release_branch(api('/git/ref/heads/'+UPLOAD_BRANCH))
    build_prefix = 'testflight-ready-v'+VERSION+'-b'+str(BUILD)+'-t'
    tags = [build_prefix+str(stamp), 'testflight-ready-v'+VERSION]
    existing_builds = api('/git/matching-refs/tags/'+build_prefix)
    if not isinstance(existing_builds, list):
        raise ValueError('Existing build readiness markers could not be verified.')
    for ref in existing_builds:
        if not matching_ref(ref, tags[0]):
            raise ValueError('An existing build readiness marker needs review; it will not be moved.')
    existing = [api('/git/ref/tags/'+tag, missing_ok=True) for tag in tags]
    # Check both targets before creating either; never PATCH/DELETE/force a ref.
    for tag, ref in zip(tags, existing):
        if ref is not None and not matching_ref(ref, tag):
            raise ValueError('An existing readiness marker points elsewhere; it will not be moved.')
    for tag, ref in zip(tags, existing):
        if ref is not None:
            continue
        try:
            created = api('/git/refs', method='POST', payload={'ref':'refs/tags/'+tag,'sha':UPLOAD_SHA})
        except error.HTTPError as exc:
            # A concurrent creator is safe only when its immutable result is identical.
            if exc.code != 422 or not matching_ref(api('/git/ref/tags/'+tag), tag):
                raise
        else:
            if not matching_ref(created, tag):
                raise ValueError('The created readiness marker did not match the verified upload.')


def write_pairs(path, values):
    if not path:
        raise ValueError('The GitHub workflow output file is missing.')
    with open(path, 'a', encoding='utf-8') as stream:
        for key, value in values.items():
            stream.write(key+'='+str(value)+'\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('verify-upload','confirm-availability','publish'))
    action = parser.parse_args().action
    verify_context()
    if json.loads((Path(__file__).resolve().parents[1]/'package.json').read_text()).get('version') != VERSION:
        raise ValueError('The verification checkout has the wrong release version.')
    if action == 'verify-upload':
        verify_upload()
        write_pairs(os.environ.get('GITHUB_ENV'), {'RELEASE_VERSION':VERSION,'IOS_BUILD_NUMBER':BUILD,
                                                  'EXPECTED_ASC_BUILD_ID':ASC_BUILD_ID})
        print('Verified the original candidate checks, tests, compile, signing and upload for 1.21.0 build 39.')
    elif action == 'confirm-availability':
        state = json.loads(Path(os.environ['CONFIRMATION_JSON']).read_text())
        stamp = validate_confirmation(state)
        write_pairs(os.environ.get('GITHUB_OUTPUT'), {'upload_sha':UPLOAD_SHA,'uploaded_at':stamp})
        print('Confirmed exact build availability; readiness lifetime starts at its original upload date.')
    else:
        value = os.environ.get('VERIFIED_UPLOAD_TIMESTAMP', '')
        if not re.fullmatch(r'[1-9][0-9]{0,11}', value):
            raise ValueError('The verified upload timestamp is missing.')
        publish_markers(os.environ.get('VERIFIED_UPLOAD_SHA'), int(value))
        print('Verified immutable version and build readiness markers at the original uploaded source SHA.')


if __name__ == '__main__':
    try:
        main()
    except error.HTTPError as exc:
        print('GitHub verification API returned HTTP '+str(exc.code)+'.', file=sys.stderr)
        sys.exit(1)
    except (OSError, ValueError, KeyError, TypeError, error.URLError) as exc:
        # Never print a token, request/response body, tester identity, or private key.
        print('TestFlight recovery failed ('+type(exc).__name__+').', file=sys.stderr)
        sys.exit(1)
