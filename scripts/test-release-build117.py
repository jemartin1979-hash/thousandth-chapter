import importlib.util, pathlib, unittest, json
from unittest.mock import patch
S=importlib.util.spec_from_file_location('release117',pathlib.Path(__file__).with_name('release-build117.py'))
M=importlib.util.module_from_spec(S)
S.loader.exec_module(M)
class Gate(unittest.TestCase):
 def baseline(self):
  flags={k: True for k in M.LEGACY}
  flags.update({k:False for k in M.HOLDS}); flags['datacite']=False
  return {'revision':2,'flags':flags}
 def test_projection(self):
  before=self.baseline(); after={'revision':2,'flags':dict(before['flags'],openLibraryCoverDisplay=False)}
  M.validate_projection(before,after)
  after['flags']['openLibraryCoverDisplay']=True
  with self.assertRaises(RuntimeError): M.validate_projection(before,after)
  after['flags']['openLibraryCoverDisplay']=False;after['flags']['datacite']=True
  with self.assertRaises(RuntimeError): M.validate_projection(before,after)
  after['flags']['datacite']=False;after['flags']['openArt']=True
  with self.assertRaises(RuntimeError): M.validate_projection(before,after)
 def test_archive(self):
  data={'index.js':b'abc','package.json':b'{}','package-lock.json':b'{}'}
  self.assertEqual(M.unpack(M.pack(data)),data)
  M.exact_old(data,data)
  with self.assertRaises(RuntimeError): M.exact_old(dict(data,**{'extra.js':b'xyz'}),data)
  with self.assertRaises(RuntimeError): M.exact_old(dict(data,**{'index.js':b'xyz'}),data)
  with self.assertRaises(RuntimeError): M.exact_old(dict(data,**{'package-lock.json':b'{"changed":true}'}),data)
 def test_scope(self):
  self.assertEqual(set(M.TARGETS),{'ttcCatalogLookup','betaAdministration','ttcBookProviders'})
  for target in M.TARGETS: self.assertTrue(M.endpoint(target).endswith('/functions/'+target))
  with self.assertRaises(RuntimeError): M.endpoint('sendInvitation')
 def test_source_only_patch(self):
  initial={'name':'expected','serviceConfig':{'revision':'old'}}
  after={'name':'expected','serviceConfig':{'revision':'new'}}
  with patch.object(M,'live',side_effect=[initial,initial,after]),patch.object(M.SOURCE,'capture',return_value='same'),patch.object(M.SOURCE,'config_hash',return_value='same'),patch.object(M,'matches',return_value=True),patch.object(M.SOURCE,'api',side_effect=[{'uploadUrl':'mock','storageSource':{'object':'mock'}},{'name':'operation'}]) as api, patch.object(M.SOURCE,'storage'),patch.object(M.SOURCE,'await_operation'):
   self.assertEqual(M.apply_source('ttcCatalogLookup',initial,b'archive',{}),after)
   self.assertEqual(api.call_args_list[1].args,('PATCH',M.endpoint('ttcCatalogLookup')+'?updateMask=buildConfig.source',{'name':'expected','buildConfig':{'source':{'storageSource':{'object':'mock'}}}}))
 def test_drift_before_write(self):
  with patch.object(M,'live',return_value={}),patch.object(M.SOURCE,'capture',side_effect=['changed','original']),patch.object(M.SOURCE,'api') as api:
   with self.assertRaises(RuntimeError): M.apply_source('ttcCatalogLookup',{},b'archive',{})
   api.assert_not_called()
 def test_no_authorized_gate_no_api(self):
  with patch.object(M.SOURCE,'api') as api:
   with self.assertRaises(RuntimeError): M.deploy()
   api.assert_not_called()
if __name__=='__main__': unittest.main()
