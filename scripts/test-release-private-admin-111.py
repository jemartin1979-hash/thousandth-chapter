import importlib.util
from pathlib import Path
from unittest import TestCase, main, mock
import copy

spec = importlib.util.spec_from_file_location('cutover', Path(__file__).with_name('release-private-admin-111.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class Cutover(TestCase):
    def setUp(self):
        self.functions = {}
        self.old = {'index.js':b'old','package.json':b'{}'}
        self.new = {'index.js':b'new','package.json':b'{}','admin-gateway.js':b'public-key-gate'}
        self.archives = {}
        self.patches = []
        self.pending = {}
        for name, (_,mail) in m.TARGETS.items():
            self.functions[name] = {'name':m.endpoint(name),'state':'ACTIVE','environment':'GEN_2','updateTime':'before',
                                    'buildConfig':{'entryPoint':name,'runtime':'nodejs22','serviceAccount':'existing-build'},
                                    'serviceConfig':{'revision':'before','serviceAccountEmail':'existing-runtime',
                                                     'secretEnvironmentVariables':[{'key':'RESEND_API_KEY','secret':'RESEND_API_KEY','version':'3'}] if mail else []}}
            self.archives[name]=m.pack(self.old)
        self.addCleanup(mock.patch.stopall)
        mock.patch.object(m.SOURCE,'command',return_value=b'commit').start()
        mock.patch.object(m.SOURCE,'api',side_effect=self.api).start()
        mock.patch.object(m.SOURCE,'storage',side_effect=self.storage).start()
        mock.patch.object(m.SOURCE,'await_operation',return_value=None).start()
        mock.patch.object(m,'source_files',return_value=self.new).start()

    def api(self, method,path,body=None):
        name=path.split('/functions/')[-1].split(':')[0].split('?')[0]
        if method=='GET':return copy.deepcopy(self.functions[name])
        if path.endswith(':generateDownloadUrl'):return {'downloadUrl':name}
        if path.endswith(':generateUploadUrl'):return {'uploadUrl':'write','storageSource':{'bucket':'b','object':'new'}}
        if method=='PATCH':
            self.assertEqual(path,m.endpoint(name)+'?updateMask=buildConfig.source')
            self.assertEqual(set(body),{'name','buildConfig'})
            self.assertEqual(set(body['buildConfig']),{'source'})
            self.patches.append(name)
            self.archives[name]=self.pending['zip']
            self.functions[name]['serviceConfig']['revision']+='-updated'
            return {'name':m.SOURCE.LOCATION+'/operations/fixture'}
        raise AssertionError(path)

    def storage(self,method,url,body=None):
        if method=='GET':return self.archives[url]
        self.pending['zip']=body
        return b''

    def test_only_four_source_updates(self):
        before={k:m.SOURCE.config_hash(v) for k,v in self.functions.items()}
        m.deploy()
        self.assertEqual(self.patches,list(m.TARGETS))
        self.assertEqual({k:m.SOURCE.config_hash(v) for k,v in self.functions.items()},before)
        self.assertTrue(all(m.matches(name,self.new) for name in m.TARGETS))

    def test_missing_mail_binding_stops_before_modification(self):
        self.functions['adminTesterEmail']['serviceConfig']['secretEnvironmentVariables']=[]
        with self.assertRaisesRegex(RuntimeError,'Mail secret binding'):
            m.deploy()
        self.assertEqual(self.patches,[])

    def test_noncallable_and_unknown_target_denied(self):
        self.functions['ttcCatalogReview']['eventTrigger']={'eventType':'unexpected'}
        with self.assertRaises(RuntimeError):m.deploy()
        self.assertEqual(self.patches,[])
        with self.assertRaises(RuntimeError):m.endpoint('sendAccountEmail')

    def test_failure_restores_completed_update(self):
        actual=m.apply_source
        def fail(name,*args):
            if name=='adminTesterEmail':raise RuntimeError('fixture failure')
            return actual(name,*args)
        with mock.patch.object(m,'apply_source',side_effect=fail):
            with self.assertRaisesRegex(RuntimeError,'fixture failure'):m.deploy()
        self.assertEqual(self.patches,['ttcCatalogReview','ttcCatalogReview'])
        self.assertEqual(m.unpack(self.archives['ttcCatalogReview']),self.old)


if __name__=='__main__':main()
