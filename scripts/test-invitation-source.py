"""Offline contract tests for the named mail function source updates, with the REST operations mocked."""
import copy
import importlib.util
import io
from pathlib import Path
import unittest
from unittest.mock import patch
import zipfile

filename = Path(__file__).with_name('update-invitation-source.py')
spec = importlib.util.spec_from_file_location('update_invitation_source', filename)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
DENIAL = "403 Permission secretmanager.versions.get denied for RESEND_API_KEY"
SOURCE = {'index.js': b'new', 'package.json': b'{}'}

def archive(files):
    target = io.BytesIO()
    with zipfile.ZipFile(target, 'w') as writer:
        for key, value in files.items():
            writer.writestr(key, value)
    return target.getvalue()

class Recovery(unittest.TestCase):
    def setUp(self):
        self.fn = {
            'name': module.FUNCTION, 'state': 'ACTIVE', 'environment': 'GEN_2', 'updateTime': 'start',
            'buildConfig': {'entryPoint':'sendInvitation', 'runtime':'nodejs22', 'serviceAccount':'build'},
            'serviceConfig': {'revision':'r1', 'serviceAccountEmail':'runtime', 'environmentVariables':{'A':'alpha'},
                              'secretEnvironmentVariables':[{'key':'RESEND_API_KEY','secret':'RESEND_API_KEY','version':'3'}]}
        }
        self.remote = archive({'index.js':b'old'})
        self.calls = []
        self.uploaded = None
        for key,replacement in [('command',lambda *args:b'sha'),('api',self.api),
                                ('storage',self.storage),('runtime_sources',lambda:SOURCE)]:
            mock = patch.object(module,key,replacement)
            mock.start()
            self.addCleanup(mock.stop)
        self.baseline = module.capture(module.live())

    def api(self, method, path, body=None):
        self.calls.append((method, path, body))
        if method == 'GET' and path == module.FUNCTION:
            return copy.deepcopy(self.fn)
        if path.endswith(':generateDownloadUrl'):
            return {'downloadUrl':'read'}
        if path.endswith(':generateUploadUrl'):
            return {'uploadUrl':'write', 'storageSource':{'bucket':'b','object':'o'}}
        if method == 'PATCH':
            self.assertEqual(body,{'name':module.FUNCTION,'buildConfig':{'source':{'storageSource':{'bucket':'b','object':'o'}}}})
            self.assertEqual(path,module.FUNCTION+'?updateMask=buildConfig.source')
            self.fn['serviceConfig']['revision']='r2'
            self.remote = self.uploaded
            return {'name':module.LOCATION+'/operations/op-1'}
        if '/operations/' in path:
            return {'done':True}
        raise AssertionError(path)

    def storage(self,method,url,body=None):
        if method == 'GET' and url == 'read': return self.remote
        if method == 'PUT' and url == 'write': self.uploaded = body; return b''
        raise AssertionError((method,url))

    def test_patch(self):
        module.recover(self.baseline,DENIAL)
        self.assertEqual(self.fn['serviceConfig']['revision'],'r2')
        self.assertTrue(any('/operations/' in path for _,path,_ in self.calls))
        with zipfile.ZipFile(io.BytesIO(self.uploaded)) as packed: self.assertEqual(sorted(packed.namelist()),sorted(SOURCE))

    def test_library_connections_binding_is_preserved(self):
        name = module.LOCATION + '/functions/libraryConnections'
        with patch.object(module, 'FUNCTION', name):
            self.fn.update(name=name)
            self.fn['buildConfig']['entryPoint'] = 'libraryConnections'
            baseline = module.capture(module.live())
            module.recover(baseline, DENIAL)
            self.assertEqual(self.fn['serviceConfig']['revision'], 'r2')
            self.assertEqual(self.fn['serviceConfig']['secretEnvironmentVariables'][0]['version'], '3')

    def test_admin_mail_trigger_is_preserved(self):
        name = module.LOCATION + '/functions/notifyAdminIssue'
        with patch.object(module, 'FUNCTION', name):
            self.fn.update(name=name, eventTrigger={
                'eventType':'google.cloud.firestore.document.v1.written',
                'eventFilters':[{'attribute':'document','value':'adminEmailIssues/{issue}','operator':'match-path-pattern'},
                                {'attribute':'database','value':'(default)'}]})
            self.fn['buildConfig']['entryPoint'] = 'notifyAdminIssue'
            baseline = module.capture(module.live())
            self.fn['eventTrigger']['eventFilters'].reverse()
            module.recover(baseline, DENIAL)
            self.assertEqual(self.fn['serviceConfig']['revision'], 'r2')
            self.fn['eventTrigger']['eventFilters'][0]['value'] = 'different-database'
            self.assertNotEqual(module.capture(module.live())['config'], baseline['config'])
            self.fn['eventTrigger']['eventFilters'][1]['value'] = 'unrelated/{id}'
            with self.assertRaisesRegex(RuntimeError, 'does not match'):
                module.live()

    def test_phase_one_new_targets_require_exact_trigger_and_existing_binding(self):
        targets = {"notifyAccessRequest":"accessRequests/{uid}",
                   "notifyInvitationResponse":"invitations/{email}",
                   "notifyAdminEmailLimit":"invitationEmailLimits/{id}"}
        for endpoint, path in targets.items():
            with self.subTest(endpoint=endpoint), patch.object(module, 'FUNCTION', module.LOCATION + '/functions/' + endpoint):
                self.fn.update(name=module.FUNCTION, eventTrigger={
                    'eventType':'google.cloud.firestore.document.v1.written',
                    'eventFilters':[{'attribute':'document','value':path,'operator':'match-path-pattern'}]})
                self.fn['buildConfig']['entryPoint'] = endpoint
                module.live()
                self.fn['eventTrigger']['eventFilters'][0]['value'] = 'unrelated/{id}'
                with self.assertRaisesRegex(RuntimeError, 'does not match'):
                    module.live()
        with patch.object(module, 'FUNCTION', module.LOCATION + '/functions/sendAccountEmail'):
            self.fn.update(name=module.FUNCTION)
            self.fn['buildConfig']['entryPoint'] = 'sendAccountEmail'
            self.fn.pop('eventTrigger', None)
            module.live()

    def approval_function(self):
        name = module.LOCATION + '/functions/notifyAccountApproval'
        mock = patch.object(module, 'FUNCTION', name)
        mock.start()
        self.addCleanup(mock.stop)
        self.fn.update(name=name, eventTrigger={
            'eventType':'google.cloud.firestore.document.v1.written',
            'eventFilters':[{'attribute':'document','value':'approvedUsers/{uid}','operator':'match-path-pattern'},
                            {'attribute':'database','value':'(default)'},
                            {'attribute':'namespace','value':'(default)'}],
            'serviceAccountEmail':'existing-trigger-identity', 'retryPolicy':'RETRY_POLICY_RETRY'})
        self.fn['buildConfig']['entryPoint'] = 'notifyAccountApproval'
        return module.capture(module.live())

    def test_account_approval_source_only_update_preserves_trigger_and_bindings(self):
        baseline = self.approval_function()
        self.fn['eventTrigger']['eventFilters'].reverse()
        original = copy.deepcopy(self.fn)
        module.recover(baseline, DENIAL)
        self.assertEqual(self.fn['serviceConfig']['revision'], 'r2')
        self.assertEqual(module.config_hash(self.fn), baseline['config'])
        self.assertEqual(self.fn['eventTrigger'], original['eventTrigger'])
        self.assertEqual(self.fn['buildConfig'], original['buildConfig'])
        self.assertEqual(self.fn['serviceConfig']['serviceAccountEmail'], original['serviceConfig']['serviceAccountEmail'])
        self.assertEqual(self.fn['serviceConfig']['secretEnvironmentVariables'], original['serviceConfig']['secretEnvironmentVariables'])
        self.assertEqual(sum(method == 'PATCH' for method, *_ in self.calls), 1)
        with zipfile.ZipFile(io.BytesIO(self.uploaded)) as packed:
            self.assertEqual({name:packed.read(name) for name in packed.namelist()}, SOURCE)

    def test_account_approval_requires_exact_unambiguous_written_document_trigger(self):
        self.approval_function()
        expected = copy.deepcopy(self.fn['eventTrigger'])
        cases = [None, {}, [], {**expected,'eventType':'google.cloud.firestore.document.v1.created'},
                 {**expected,'eventFilters':None}, {**expected,'eventFilters':[None]},
                 {**expected,'eventFilters':expected['eventFilters'][1:]},
                 {**expected,'eventFilters':expected['eventFilters']+[expected['eventFilters'][0]]}]
        for change in ({'value':'unrelated/{uid}'}, {'value':'approvedUsers/{other}'},
                       {'operator':'equal'}, {'operator':None}):
            trigger = copy.deepcopy(expected)
            trigger['eventFilters'][0].update(change)
            cases.append(trigger)
        for trigger in cases:
            with self.subTest(trigger=trigger):
                self.fn['eventTrigger'] = trigger
                with self.assertRaisesRegex(RuntimeError, r'does not match approvedUsers/\{uid\}'):
                    module.live()
        self.assertFalse(any(method != 'GET' for method, *_ in self.calls))

    def test_account_approval_refuses_runtime_secret_or_trigger_drift_before_update(self):
        baseline = self.approval_function()
        original = copy.deepcopy(self.fn)
        for change in ('runtime', 'secret', 'trigger'):
            with self.subTest(change=change):
                self.fn = copy.deepcopy(original)
                self.calls.clear()
                if change == 'runtime':
                    self.fn['serviceConfig']['serviceAccountEmail'] = 'other-runtime'
                elif change == 'secret':
                    self.fn['serviceConfig']['secretEnvironmentVariables'][0]['version'] = '4'
                else:
                    self.fn['eventTrigger']['serviceAccountEmail'] = 'other-trigger-identity'
                with self.assertRaisesRegex(RuntimeError, 'changed during the primary deploy'):
                    module.recover(baseline, DENIAL)
                self.assertIsNone(self.uploaded)
                self.assertFalse(any(method == 'PATCH' for method, *_ in self.calls))

    def test_already_updated(self):
        self.remote = archive(SOURCE)
        self.fn['serviceConfig']['revision']='r2'
        module.recover(self.baseline,DENIAL)
        self.assertFalse(any(method == 'PATCH' for method,*_ in self.calls))

    def test_ambiguous_partial(self):
        self.fn['serviceConfig']['revision']='r2'
        with self.assertRaisesRegex(RuntimeError,'changed during'):
            module.recover(self.baseline,DENIAL)
        self.assertIsNone(self.uploaded)

    def test_refuse_permission_and_config_change(self):
        with self.assertRaisesRegex(RuntimeError,'did not identify'):
            module.recover(self.baseline,'403 cloudfunctions.functions.update denied')
        self.fn['serviceConfig']['serviceAccountEmail']='other'
        self.remote = archive(SOURCE)
        with self.assertRaisesRegex(RuntimeError,'configuration changed'):
            module.recover(self.baseline,DENIAL)
        self.assertIsNone(self.uploaded)

    def test_secret_binding_required(self):
        self.fn['serviceConfig']['secretEnvironmentVariables']=[]
        with self.assertRaisesRegex(RuntimeError,'mail-secret binding'):
            module.recover(self.baseline,DENIAL)

if __name__ == '__main__':
    unittest.main()
