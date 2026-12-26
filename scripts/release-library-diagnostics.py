"""Install the two diagnostic modules in the exact active archives only."""
import importlib.util, os, subprocess
from pathlib import Path
spec=importlib.util.spec_from_file_location('release',Path(__file__).with_name('release-build117.py'))
R=importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)
S=R.SOURCE
R.TARGETS['reportBetaAppActivity']=('functions',False)
prior='1543aefdeacfef3b99014fdc561ae8d5e8c2dcf9'
review='ac3fb45009caf97df4db6a21617919eeed2fc055'
def probe(name):
    admin=name=='betaAdministration'
    code,_,body=R.json_request(name,{'data':{'action':'libraryDownloads'} if admin else {}})
    S.ensure(code in (401,403) and body.get('error',{}).get('status') in ('PERMISSION_DENIED','UNAUTHENTICATED'), 'Expected unauthenticated denial: '+name)
    if admin:
        S.ensure(body['error']['message']=='Private administration console required.', 'Gateway failed')
        status,_,result=R.json_request(name,{'data':{'action':'getFeatureAvailability'}})
        S.ensure(status==200 and isinstance(result.get('result'),dict),'Feature projection unavailable')
        return result['result']
def deploy():
    S.ensure(os.environ.get('GITHUB_REF')=='refs/heads/backend-release' and os.environ.get('TTC_DIAGNOSTICS_QA')=='51875715970' and os.environ.get('GITHUB_RUN_ATTEMPT')=='1','Unexpected deployment context')
    for directory,sha in [('prior',prior),('reviewed',review)]:
        S.ensure(subprocess.check_output(['git','-C',directory,'rev-parse','HEAD']).decode().strip()==sha,'Unexpected source')
        subprocess.check_call(['git','-C',directory,'diff','--exit-code','HEAD','--','functions','functions-push'])
    targets={}
    for name,directory,file in [('betaAdministration','functions-push','beta.js'),('reportBetaAppActivity','functions','member-activity.js')]:
        before=R.live(name)
        archive=R.download(name)
        old=R.unpack(archive)
        S.ensure(old.get(file)==Path('prior',directory,file).read_bytes(),'Live source differs: '+file)
        S.ensure(name.encode() in old['index.js'] and (b'adminGateway' if name=='betaAdministration' else b'requireApprovedRecord') in old['index.js'],'Unexpected active handler')
        new=dict(old)
        new[file]=Path('reviewed',directory,file).read_bytes()
        S.ensure(new[file]!=old[file],'No delta')
        targets[name]=(before,archive,old,new,probe(name))
        print('Verified live baseline and denial',name,flush=True)
    attempted=[]
    try:
        for name,(before,archive,old,new,baseline) in targets.items():
            attempted.append(name)
            R.apply_source(name,before,R.pack(new),new)
            S.ensure(R.unpack(R.download(name))==new and probe(name)==baseline,'Active verification failed')
            print('Verified isolated deployment and existing protections',name,flush=True)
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
if __name__=='__main__':
    try: deploy()
    except Exception as e:
        if isinstance(e,RuntimeError): print(str(e)[:120])
        raise SystemExit('Stopped isolated deployment: '+type(e).__name__) from None
