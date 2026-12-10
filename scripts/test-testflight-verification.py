#!/usr/bin/env python3
"""Offline gate regression tests. All API responses below are explicit fixtures."""
import base64
from copy import deepcopy
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parent


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT/filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


with patch.dict(os.environ, {'RELEASE_VERSION':'1.21.0','IOS_BUILD_NUMBER':'39'}):
    checker = load('testflight_checker', 'check-testflight.py')
recovery = load('testflight_recovery', 'verify-testflight-release.py')
NOW = 2_000_000_000
UPLOADED = NOW-600


def resource(kind, ident, attributes=None):
    row = {'type':kind,'id':ident}
    if attributes is not None:
        row['attributes'] = attributes
    return row


def page(rows, total=None, next_url=None):
    result = {'data':rows,'links':{'next':next_url}}
    if total is not None:
        result['meta'] = {'paging':{'total':total}}
    return result


def availability_fixture():
    internal = resource('betaGroups','internal',{'isInternalGroup':True})
    external = resource('betaGroups','external',{'isInternalGroup':False,'publicLinkEnabled':False})
    build = resource('builds',recovery.ASC_BUILD_ID,{
        'version':'39','processingState':'VALID','expired':False,
        'usesNonExemptEncryption':False,
        'uploadedDate':datetime.fromtimestamp(UPLOADED, timezone.utc).isoformat()})
    build['relationships'] = {
        'preReleaseVersion':{'data':resource('preReleaseVersions','train')},
        'buildBetaDetail':{'data':resource('buildBetaDetails','detail')},
        'betaGroups':page([resource('betaGroups','internal')]),
    }
    builds = page([build])
    builds['included'] = [
        resource('preReleaseVersions','train',{'version':'1.21.0','platform':'IOS'}),
        resource('buildBetaDetails','detail',{
            'internalBuildState':'IN_BETA_TESTING','externalBuildState':'WAITING_FOR_BETA_REVIEW'}),
    ]
    return {
        '/v1/builds':builds,
        '/v1/apps/app/betaGroups':page([internal,external]),
        '/v1/betaGroups/external/relationships/betaTesters':page([],total=0),
        '/v1/betaGroups/external/relationships/builds':page([],total=0),
    }


class AvailabilityGates(unittest.TestCase):
    def run_summary(self, routes):
        def get(path, params):
            self.assertIn(path, routes)
            return deepcopy(routes[path])
        with patch.object(checker,'get',side_effect=get), patch.object(checker.time,'time',return_value=NOW), patch.dict(os.environ,{'EXPECTED_ASC_BUILD_ID':recovery.ASC_BUILD_ID}):
            return checker.summary('app')

    def test_only_proven_unused_external_group_is_excluded(self):
        state, code = self.run_summary(availability_fixture())
        self.assertEqual(code,0)
        self.assertEqual(state['excludedUnusedExternalGroups'],1)
        self.assertEqual(state['requiredGroupCount'],1)
        self.assertEqual(state['uploadedAt'],UPLOADED)
        self.assertTrue(state['allGroupsReady'])
        self.assertNotIn('external',json.dumps(state))

    def test_populated_or_pending_invite_external_group_remains_required(self):
        for tester_id in ('active-tester','pending-invitation'):
            with self.subTest(tester_id=tester_id):
                routes = availability_fixture()
                routes['/v1/betaGroups/external/relationships/betaTesters'] = page(
                    [resource('betaTesters',tester_id)], total=20, next_url='next-page')
                state, code = self.run_summary(routes)
                self.assertEqual(code,2)
                self.assertEqual(state['excludedUnusedExternalGroups'],0)
                self.assertEqual(state['requiredGroupCount'],2)

    def test_external_group_with_prior_builds_remains_required(self):
        routes = availability_fixture()
        routes['/v1/betaGroups/external/relationships/builds'] = page(
            [resource('builds','old-build')], total=20, next_url='next-page')
        self.assertEqual(self.run_summary(routes)[1],2)

    def test_public_empty_group_remains_required(self):
        routes = availability_fixture()
        routes['/v1/apps/app/betaGroups']['data'][1]['attributes']['publicLinkEnabled'] = True
        state, code = self.run_summary(routes)
        self.assertEqual(code,2)
        self.assertEqual(state['excludedUnusedExternalGroups'],0)

    def test_used_external_group_needs_membership_and_external_testing(self):
        routes = availability_fixture()
        routes['/v1/builds']['data'][0]['relationships']['betaGroups']['data'].append(resource('betaGroups','external'))
        # Current build membership overrides contradictory empty relationship responses.
        state, code = self.run_summary(routes)
        self.assertEqual(code,2)
        self.assertEqual(state['excludedUnusedExternalGroups'],0)
        routes['/v1/builds']['included'][1]['attributes']['externalBuildState'] = 'IN_BETA_TESTING'
        self.assertEqual(self.run_summary(routes)[1],0)

    def test_all_internal_groups_stay_required_even_if_empty(self):
        routes = availability_fixture()
        routes['/v1/apps/app/betaGroups']['data'].append(resource('betaGroups','other-internal',{'isInternalGroup':True}))
        state, code = self.run_summary(routes)
        self.assertEqual(code,2)
        self.assertEqual(state['requiredGroupCount'],2)

    def test_unknown_group_type_or_external_visibility_fails_closed(self):
        for field in ('isInternalGroup','publicLinkEnabled'):
            for value in (None,0,'false'):
                with self.subTest(field=field,value=value):
                    routes = availability_fixture()
                    routes['/v1/apps/app/betaGroups']['data'][1]['attributes'][field] = value
                    routes['/v1/builds']['data'][0]['relationships']['betaGroups']['data'].append(resource('betaGroups','external'))
                    with self.assertRaises(ValueError):
                        self.run_summary(routes)

    def test_unknown_empty_relationship_never_excludes_group(self):
        invalid = [
            {}, {'data':None,'links':{}}, {'data':[]},
            page([],next_url='more'), page([],total=1),
            {'data':[],'links':{'next':False}}, {'data':[],'links':{},'meta':None},
            {'data':[],'links':{},'meta':{'paging':{'total':None}}},
            {'data':[],'links':{},'meta':{'paging':{'limit':False}}},
            page([resource('wrong-type','item')]),
        ]
        for relation in ('betaTesters','builds'):
            for payload in invalid:
                with self.subTest(relation=relation,payload=payload):
                    routes = availability_fixture()
                    routes['/v1/betaGroups/external/relationships/'+relation] = payload
                    with self.assertRaises(ValueError):
                        self.run_summary(routes)

    def test_unknown_or_partial_app_and_build_group_membership_fails_closed(self):
        for location in ('app','build'):
            for change in ('next','total','malformed','missing'):
                with self.subTest(location=location,change=change):
                    routes = availability_fixture()
                    relation = routes['/v1/apps/app/betaGroups'] if location=='app' else routes['/v1/builds']['data'][0]['relationships']['betaGroups']
                    if change=='next':
                        relation['links']['next'] = 'more'
                    elif change=='total':
                        relation['meta'] = {'paging':{'total':100}}
                    elif change=='malformed':
                        relation['data'][0]['id'] = None
                    else:
                        del relation['data']
                    with self.assertRaises(ValueError):
                        self.run_summary(routes)

    def test_terminal_and_processing_encryption_expiry_gates_preserved(self):
        cases = [('processingState','INVALID',1),('processingState','FAILED',1),
                 ('processingState','PROCESSING',2),('expired',True,1),
                 ('expired',None,2),('usesNonExemptEncryption',True,2),
                 ('usesNonExemptEncryption',None,2)]
        for key,value,expected in cases:
            with self.subTest(key=key,value=value):
                routes = availability_fixture()
                routes['/v1/builds']['data'][0]['attributes'][key] = value
                self.assertEqual(self.run_summary(routes)[1],expected)
        for state,expected in [('EXPIRED',1),('PROCESSING_EXCEPTION',1),('READY_FOR_BETA_TESTING',2)]:
            routes = availability_fixture()
            routes['/v1/builds']['included'][1]['attributes']['internalBuildState'] = state
            self.assertEqual(self.run_summary(routes)[1],expected)

    def test_wrong_version_build_platform_and_asc_identity_fail(self):
        for target,key,value in [('build','version','40'),('train','version','1.21.1'),('train','platform','MAC_OS')]:
            routes = availability_fixture()
            attrs = routes['/v1/builds']['data'][0]['attributes'] if target=='build' else routes['/v1/builds']['included'][0]['attributes']
            attrs[key] = value
            self.assertEqual(self.run_summary(routes)[1],2)
        routes = availability_fixture()
        routes['/v1/builds']['data'][0]['id'] = 'another-build'
        with self.assertRaises(ValueError):
            self.run_summary(routes)

    def test_relationship_api_denial_is_not_treated_as_empty(self):
        routes = availability_fixture()
        def denied(path, params):
            if '/relationships/' in path:
                raise HTTPError('fixture',403,'Forbidden',None,None)
            return routes[path]
        with patch.object(checker,'get',side_effect=denied), patch.object(checker.time,'time',return_value=NOW):
            with self.assertRaises(HTTPError):
                checker.summary('app')


def upload_fixture():
    run = {'id':recovery.RUN_ID,'run_number':39,'run_attempt':1,
           'workflow_id':recovery.WORKFLOW_ID,'path':recovery.UPLOAD_WORKFLOW,
           'head_sha':recovery.UPLOAD_SHA,'head_branch':recovery.UPLOAD_BRANCH,
           'event':'push','status':'completed','conclusion':'failure',
           'repository':{'full_name':recovery.REPOSITORY},
           'head_repository':{'full_name':recovery.REPOSITORY}}
    job = {'id':recovery.COMPILE_JOB_ID,'run_id':recovery.RUN_ID,'run_attempt':1,
           'name':'compile','head_sha':recovery.UPLOAD_SHA,'status':'completed','conclusion':'success',
           'steps':[{'name':name,'status':'completed','conclusion':'success'} for name in recovery.REQUIRED_STEPS]}
    jobs = {'total_count':2,'jobs':[job,{'name':'confirm-testflight','conclusion':'failure'}]}
    package = {'version':'1.21.0'}
    branch = {'ref':'refs/heads/'+recovery.UPLOAD_BRANCH,'object':{'type':'commit','sha':recovery.UPLOAD_SHA}}
    return run,jobs,package,branch


class UploadIdentityGates(unittest.TestCase):
    def test_successful_upload_survives_later_confirmation_failure(self):
        recovery.validate_upload(*upload_fixture())

    def test_wrong_run_sha_branch_version_build_and_workflow_are_rejected(self):
        changes = {'id':recovery.RUN_ID+1,'run_number':40,'run_attempt':True,
                   'workflow_id':1,'path':'.github/workflows/other.yml',
                   'head_sha':'a'*40,'head_branch':'main','event':'workflow_dispatch',
                   'status':'in_progress','conclusion':'cancelled'}
        for key,value in changes.items():
            with self.subTest(key=key):
                data = upload_fixture()
                data[0][key] = value
                with self.assertRaises(ValueError):
                    recovery.validate_upload(*data)
        for part in ('repository','head_repository'):
            data = upload_fixture()
            data[0][part]['full_name'] = 'other/repository'
            with self.assertRaises(ValueError):
                recovery.validate_upload(*data)
        data = upload_fixture()
        data[2]['version'] = '1.21.1'
        with self.assertRaises(ValueError):
            recovery.validate_upload(*data)

    def test_changed_release_ref_or_failed_compile_job_is_rejected(self):
        for part,key,value in [('branch','sha','a'*40),('job','conclusion','failure'),
                               ('job','id',1),('job','head_sha','a'*40),
                               ('job','run_id',1),('job','run_attempt',2)]:
            data = upload_fixture()
            target = data[3]['object'] if part=='branch' else data[1]['jobs'][0]
            target[key] = value
            with self.assertRaises(ValueError):
                recovery.validate_upload(*data)

    def test_every_required_step_must_have_succeeded_exactly_once(self):
        for name in recovery.REQUIRED_STEPS:
            for result in ('failure','skipped','missing','duplicate'):
                with self.subTest(name=name,result=result):
                    data = upload_fixture()
                    steps = data[1]['jobs'][0]['steps']
                    step = next(s for s in steps if s['name']==name)
                    if result=='missing':
                        steps.remove(step)
                    elif result=='duplicate':
                        steps.append(deepcopy(step))
                    else:
                        step['conclusion'] = result
                    with self.assertRaises(ValueError):
                        recovery.validate_upload(*data)

    def test_incomplete_or_ambiguous_jobs_are_rejected(self):
        data = upload_fixture()
        data[1]['total_count'] = 3
        with self.assertRaises(ValueError):
            recovery.validate_upload(*data)
        data = upload_fixture()
        data[1]['jobs'].append(deepcopy(data[1]['jobs'][0]))
        data[1]['total_count'] = 3
        with self.assertRaises(ValueError):
            recovery.validate_upload(*data)

    def test_api_reads_pinned_attempt_and_original_source(self):
        run,jobs,package,branch = upload_fixture()
        routes = {
            '/actions/runs/'+str(recovery.RUN_ID):run,
            '/actions/runs/'+str(recovery.RUN_ID)+'/attempts/1/jobs?per_page=100':jobs,
            '/contents/package.json?ref='+recovery.UPLOAD_SHA:{'encoding':'base64','content':base64.b64encode(json.dumps(package).encode()).decode()},
            '/git/ref/heads/'+recovery.UPLOAD_BRANCH:branch,
        }
        recovery.verify_upload(api=lambda path:deepcopy(routes[path]))

    def test_only_approved_push_workflow_context_is_allowed(self):
        env = {'GITHUB_REPOSITORY':recovery.REPOSITORY,
               'GITHUB_REF':'refs/heads/'+recovery.VERIFY_BRANCH,'GITHUB_EVENT_NAME':'push',
               'GITHUB_WORKFLOW_REF':recovery.REPOSITORY+'/'+recovery.VERIFY_WORKFLOW+'@refs/heads/'+recovery.VERIFY_BRANCH}
        recovery.verify_context(env)
        for key in env:
            altered = dict(env)
            altered[key] = 'another-context'
            with self.assertRaises(ValueError):
                recovery.verify_context(altered)


class MarkerGates(unittest.TestCase):
    def confirmation(self):
        state,code = AvailabilityGates().run_summary(availability_fixture())
        self.assertEqual(code,0)
        return state

    def test_confirmation_requires_exact_build_and_every_availability_gate(self):
        state = self.confirmation()
        self.assertEqual(recovery.validate_confirmation(state,NOW),UPLOADED)
        for key in ('version','build','processing','internalState','usesNonExemptEncryption',
                    'expired','internalGroupConfirmed','allGroupsReady'):
            altered = dict(state)
            altered[key] = None
            with self.assertRaises(ValueError):
                recovery.validate_confirmation(altered,NOW)

    def test_marker_timestamp_cannot_restart_or_exceed_upload_lifetime(self):
        for stamp in (None,True,str(UPLOADED),NOW+1,NOW-85*86400,0):
            with self.subTest(stamp=stamp):
                with self.assertRaises(ValueError):
                    recovery.validate_timestamp(stamp,NOW)

    def api(self, refs, calls):
        def call(path,method='GET',payload=None,missing_ok=False):
            calls.append((method,path,payload))
            if path=='/git/ref/heads/'+recovery.UPLOAD_BRANCH:
                return upload_fixture()[3]
            if path.startswith('/git/matching-refs/tags/'):
                prefix = path.split('/tags/',1)[1]
                return [value for name,value in refs.items() if name.startswith(prefix)]
            if path.startswith('/git/ref/tags/'):
                return refs.get(path.split('/tags/',1)[1])
            self.assertEqual((method,path),('POST','/git/refs'))
            tag = payload['ref'].split('refs/tags/',1)[1]
            refs[tag] = {'ref':payload['ref'],'object':{'type':'commit','sha':payload['sha']}}
            return refs[tag]
        return call

    def test_both_markers_use_original_sha_and_upload_timestamp_idempotently(self):
        refs,calls = {},[]
        api = self.api(refs,calls)
        recovery.publish_markers(recovery.UPLOAD_SHA,UPLOADED,api,NOW)
        self.assertEqual(set(refs),{'testflight-ready-v1.21.0','testflight-ready-v1.21.0-b39-t'+str(UPLOADED)})
        self.assertTrue(all(ref['object']['sha']==recovery.UPLOAD_SHA for ref in refs.values()))
        self.assertEqual(sum(method=='POST' for method,_,_ in calls),2)
        recovery.publish_markers(recovery.UPLOAD_SHA,UPLOADED,api,NOW)
        self.assertEqual(sum(method=='POST' for method,_,_ in calls),2)
        self.assertTrue(all(method in ('GET','POST') for method,_,_ in calls))

    def test_conflicting_generic_or_build_markers_block_all_writes(self):
        targets = ['testflight-ready-v1.21.0','testflight-ready-v1.21.0-b39-t'+str(UPLOADED),
                   'testflight-ready-v1.21.0-b39-t'+str(UPLOADED+1)]
        for tag in targets:
            with self.subTest(tag=tag):
                refs = {tag:{'ref':'refs/tags/'+tag,'object':{'type':'commit','sha':'a'*40}}}
                calls = []
                with self.assertRaises(ValueError):
                    recovery.publish_markers(recovery.UPLOAD_SHA,UPLOADED,self.api(refs,calls),NOW)
                self.assertFalse(any(method!='GET' for method,_,_ in calls))

    def test_tooling_sha_never_becomes_release_marker(self):
        calls = []
        with self.assertRaises(ValueError):
            recovery.publish_markers('a'*40,UPLOADED,self.api({},calls),NOW)
        self.assertEqual(calls,[])

    def test_changed_release_branch_blocks_marker_publication(self):
        calls = []
        api = self.api({},calls)
        def changed(path,**kwargs):
            result = api(path,**kwargs)
            if '/git/ref/heads/' in path:
                result['object']['sha'] = 'a'*40
            return result
        with self.assertRaises(ValueError):
            recovery.publish_markers(recovery.UPLOAD_SHA,UPLOADED,changed,NOW)
        self.assertFalse(any(method!='GET' for method,_,_ in calls))


if __name__ == '__main__':
    unittest.main()
