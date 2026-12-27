import importlib.util, os
from pathlib import Path
spec=importlib.util.spec_from_file_location('release',Path(__file__).with_name('release-build117.py'))
R=importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)
S=R.SOURCE
import hashlib
check=S.ensure
lookup="ttcCatalogLookup"
policy="provider-policy.js"
def probe():
    status,_,body=R.json_request(lookup,{'data':{}})
    check(status in (401,403) and body.get('error',{}).get('status') in ('PERMISSION_DENIED','UNAUTHENTICATED'),'Expected access denial')
def deploy():
    check(os.environ.get('GITHUB_REF')=='refs/heads/backend-release' and os.environ.get('GITHUB_RUN_ATTEMPT')=='1','Unexpected context')
    base=R.projection()
    print("Before",base,flush=True)
    check('finna' in base['flags'] and base['flags'].get('audioSilo') is not True,'Unexpected policy')
    probe()
    targets={}
    for name in [lookup,R.PUBLIC]:
        before=R.live(name)
        archive=R.download(name)
        old=R.unpack(archive)
        raw=old[policy]
        print(name,'policy digest',hashlib.sha256(raw).hexdigest(),flush=True)
        check(raw==Path('reviewed/functions/provider-policy.js').read_bytes(),'Different live policy')
        check(b'provider-policy' in old['index.js'] and name.encode() in old['index.js'],'Unknown handler')
        if name==lookup: check(b'state.flags[source]' in old['open-editions.js'],'Unknown routing')
        new=dict(old)
        new[policy]=Path('scripts/provider-audio-policy.cjs').read_bytes()
        check(new[policy]==raw.replace(b' return Object.defineProperty({revision,flags:result}',b' result.finna=false;\n result.audioSilo=!!(f.external&&f.imports);\n return Object.defineProperty({revision,flags:result}') and new[policy]!=raw,'Unexpected patch')
        targets[name]=(before,archive,old,new,None)
    expected={'revision':base['revision'],'flags':dict(base['flags'],finna=False,audioSilo=True)}
    attempted=[]
    try:
        for name,(before,archive,old,new,_) in targets.items():
            check(R.projection()==base,'Configuration changed')
            attempted.append(name)
            R.apply_source(name,before,R.pack(new),new)
            check(R.unpack(R.download(name))==new,'Live archive changed')
            probe()
            print('Verified',name,flush=True)
        print('After',R.projection(),flush=True)
        check(R.projection()==expected,'Unexpected public policy')
    except Exception:
        for name in reversed(attempted):
            before,archive,old,new,baseline=targets[name]
            if name in R.PENDING:
                S.ensure(S.api('GET',R.PENDING[name]).get('done') is True,'Pending operation requires inspection')
                R.PENDING.pop(name,None)
            live=R.live(name)
            actual=R.unpack(R.download(name))
            if actual==old: continue
            S.ensure(actual==new and S.config_hash(live)==S.config_hash(before),'Unexpected drift. Stop.')
            R.apply_source(name,live,archive,old)
            S.ensure(R.unpack(R.download(name))==old,'Rollback check failed')
        raise
if __name__=='__main__': deploy()
