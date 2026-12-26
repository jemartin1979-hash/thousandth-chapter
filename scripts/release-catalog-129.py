"""Preserve exact live archives; update only the approved catalog identity and text cache helpers."""
import importlib.util, os, subprocess, tempfile, hashlib
from pathlib import Path
SPEC=importlib.util.spec_from_file_location('release_helper',Path(__file__).with_name('release-build117.py'))
R=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(R);S=R.SOURCE
BEFORE='347683f3640a40b2e4955148aca478c4486b43b4'
TRIGGER='notifySharedBookPush'
TARGETS={'ttcCatalogLookup':('functions','catalog'),TRIGGER:('functions-push','trigger')}
R.TARGETS.update({name:(cfg[0],False) for name,cfg in TARGETS.items()})
normal_live=R.live
def live(name):
    if name!=TRIGGER:return normal_live(name)
    result=S.api('GET',R.endpoint(name));cfg=result.get('buildConfig',{});service=result.get('serviceConfig',{});trigger=result.get('eventTrigger',{})
    expected={f'projects/{p}/locations/us-central1/functions/{TRIGGER}' for p in S.ALLOWED_PROJECTS}
    S.ensure(result.get('name') in expected and result.get('environment')=='GEN_2' and result.get('state')=='ACTIVE' and cfg.get('entryPoint')==name and cfg.get('runtime')=='nodejs22' and service.get('revision') and service.get('serviceAccountEmail') and service.get('allTrafficOnLatestRevision') is True,'Unexpected trigger runtime')
    S.ensure(trigger.get('eventType')=='google.cloud.firestore.document.v1.written' and any(x.get('attribute')=='document' and x.get('value')=='users/{uid}/books/{bookId}' and x.get('operator')=='match-path-pattern' for x in trigger.get('eventFilters',[])),'Unexpected trigger path')
    return result
R.live=live
def once(source,anchor,replacement):
    S.ensure(source.count(anchor)==1,'Live source differs from reviewed anchor')
    return source.replace(anchor,replacement,1)
def denial(name):
    if name==TRIGGER:return None
    data={'externalText':1,'queryMode':'author','author':'Danielle Steel','query':'Danielle Steel'} if name=='ttcCatalogLookup' else {'action':'list'}
    code,_,p=R.json_request(name,{'data':data})
    S.ensure(code in (401,403) and p.get('error',{}).get('status') in ('UNAUTHENTICATED','PERMISSION_DENIED'),'Signed-out denial changed')
    return code,p['error']['status']
def patch(name,old,mode):
    S.ensure(b'exports.'+name.encode()+b'=' in old['index.js'],'Unexpected export')
    new=dict(old)
    directory=TARGETS[name][0]
    modules=['catalog-candidates.js','open-library-text.js'] if mode=='catalog' else ['catalog-candidates.js']
    for module in modules:
        path=directory+'/'+module
        expected=subprocess.check_output(['git','show',BEFORE+':'+path])
        S.ensure(old.get(module)==expected,'Live helper differs from reviewed baseline: '+name+'/'+module)
        new[module]=Path(path).read_bytes()
    S.ensure({k for k in old if old[k]!=new[k]}==set(modules),'Unexpected source deltas')
    return new
def test(new,mode):
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp).resolve()
        for name,data in new.items():
            p=(root/name).resolve();S.ensure(p.is_relative_to(root),'Unsafe archive entry')
            if p.suffix not in ('.js','.cjs','.mjs','.json'):continue
            p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data)
        # Trigger helper must be identical to tested callable helper. Tests use a fake database.
        if mode=='trigger':
            S.ensure((root/'catalog-candidates.js').read_bytes()==Path('functions/catalog-candidates.js').read_bytes(),'Trigger candidate helper diverges')
            (root/'open-library-text.js').write_bytes(Path('functions/open-library-text.js').read_bytes())
        (root/'catalog-text.test.cjs').write_bytes(Path('functions/catalog-text.test.cjs').read_bytes())
        subprocess.check_call(['node',str(root/'catalog-text.test.cjs')])
def main():
    S.ensure(os.environ.get('GITHUB_REF')=='refs/heads/backend-release' and os.environ.get('GITHUB_RUN_ATTEMPT')=='1' and os.environ.get('TTC_CATALOG_129_GATE')=='verified-51894345609','Missing rollout gate')
    S.ensure(S.command('gcloud','projects','describe',S.PROJECT,'--format=value(projectNumber)').strip()==b'409262482559','Wrong project')
    S.ensure(subprocess.check_output(['git','rev-parse','HEAD^']).decode().strip()=='b6d321c45888df08c915c29b4ef80bcaf6d6e775','Unexpected predecessor')
    projection=R.projection();records={}
    for name,(_,mode) in TARGETS.items():
        before=R.live(name);archive=R.download(name);old=R.unpack(archive);new=patch(name,old,mode);test(new,mode)
        records[name]=(before,archive,old,new,denial(name))
    print('Both exact live archives preflighted; no provider policy or recipient grant changes.',flush=True)
    touched=[]
    try:
        for name,(before,archive,old,new,denied) in records.items():
            S.ensure(S.capture(R.live(name))==S.capture(before),'Live revision drifted during preflight')
            touched.append(name);R.apply_source(name,before,R.pack(new),new)
            S.ensure(R.unpack(R.download(name))==new and S.config_hash(R.live(name))==S.config_hash(before) and denial(name)==denied,'Live source/configuration/auth verification failed')
            print(name+' exact source and unchanged configuration verified.',flush=True)
        S.ensure(R.projection()==projection,'Provider policy unexpectedly changed')
        print('BUILD 129 BACKEND ACTIVE: ISBN-less candidate identities and coalesced cached text search only.',flush=True)
    except Exception:
        for name in reversed(touched):
            before,archive,old,new,denied=records[name]
            try:
                if name in R.PENDING:
                    op=S.api('GET',R.PENDING[name]);S.ensure(op.get('done') is True,'Update pending');R.PENDING.pop(name,None)
                cur=R.live(name);S.ensure(S.config_hash(cur)==S.config_hash(before),'Configuration drift')
                actual=R.unpack(R.download(name))
                if actual!=old:
                    S.ensure(actual==new,'Unexpected source drift');R.apply_source(name,cur,archive,old)
                S.ensure(R.unpack(R.download(name))==old and denial(name)==denied,'Rollback failed')
                print('Original archive restored: '+name,flush=True)
            except Exception:print('Rollback not confirmed: '+name,flush=True)
        raise
if __name__=='__main__':
    try:main()
    except Exception as e:
        if isinstance(e,RuntimeError):print(str(e)[:200],flush=True)
        else:print(type(e).__name__,flush=True)
        raise SystemExit('Scoped catalog rollout stopped; inspect gate result.') from None
