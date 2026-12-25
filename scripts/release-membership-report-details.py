"""Install only the owner-only membership report snapshot identity fields."""
import importlib.util
import os
from pathlib import Path
import subprocess

HELPER = Path(__file__).with_name('release-build117.py')
SPEC = importlib.util.spec_from_file_location('reviewed_release_helper', HELPER)
R = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(R)
S = R.SOURCE
NAME = 'betaAdministration'
PRIOR = '24b12297db0c63f0eaa1a4b0a8ebdcf0599e2958'
REVIEWED = '1543aefdeacfef3b99014fdc561ae8d5e8c2dcf9'
CHANGED = {'beta.js','admin-plans.js'}

def verify_git(path, sha):
    S.ensure(subprocess.check_output(['git','-C',str(path),'rev-parse','HEAD']).decode().strip()==sha,'Wrong exact reviewed source')
    subprocess.check_call(['git','-C',str(path),'diff','--exit-code','HEAD','--','functions-push/beta.js','functions-push/admin-plans.js'])

def probes():
    code,_,payload=R.json_request(NAME,{'data':{'action':'membershipReport'}})
    S.ensure(code==403 and payload.get('error',{}).get('status')=='PERMISSION_DENIED' and payload['error'].get('message')=='Private administration console required.','Private membership gateway protection not confirmed')
    code,_,payload=R.json_request(NAME,{'data':{'action':'getFeatureAvailability'}})
    S.ensure(code==200 and isinstance(payload.get('result'),dict),'Existing feature availability projection not confirmed')
    return {'feature':payload['result'],'providers':R.projection()}

def deploy():
    S.ensure(os.environ.get('GITHUB_EVENT_NAME')=='push' and os.environ.get('GITHUB_RUN_ATTEMPT')=='1' and os.environ.get('GITHUB_REF')=='refs/heads/backend-release' and os.environ.get('TTC_MEMBERSHIP_DETAILS_GATE')=='verified-51717589154-51717665402','Exact private report authorization gate missing')
    S.ensure(S.command('gcloud','projects','describe',S.PROJECT,'--format=value(projectNumber)').strip()==b'409262482559','Wrong project')
    workspace=Path(os.environ['GITHUB_WORKSPACE'])
    prior,reviewed=workspace/'prior-reviewed',workspace/'reviewed'
    verify_git(prior,PRIOR); verify_git(reviewed,REVIEWED)
    before=R.live(NAME); archive=R.download(NAME); old=R.unpack(archive)
    for f in CHANGED|{'index.js','admin-gateway.js'}:
        S.ensure(old.get(f)==(prior/'functions-push'/f).read_bytes(),'Actual private callable source differs from the reviewed live baseline; no write')
    updated=dict(old)
    for f in CHANGED: updated[f]=(reviewed/'functions-push'/f).read_bytes()
    S.ensure(b'approveTesterEmailOnce' in updated['beta.js'] and b'testerInviteDeduplicationVersion:1' in updated['beta.js'] and b'membershipMembersVersion:1' in updated['admin-plans.js'],'Previously deployed invitation guard or report contract missing')
    S.ensure({n for n in updated if updated[n]!=old[n]}==CHANGED,'Unexpected runtime source modifications')
    S.ensure(S.capture(R.live(NAME))==S.capture(before),'Active callable changed during preflight')
    baseline=probes()
    print('Exact live source and gate confirmed; only beta.js and admin-plans.js will change.',flush=True)
    try:
        R.apply_source(NAME,before,R.pack(updated),updated)
        S.ensure(R.unpack(R.download(NAME))==updated,'Exact complete active archive does not match isolated change')
        S.ensure(S.config_hash(R.live(NAME))==S.config_hash(before) and probes()==baseline,'Existing gateway, configuration or public projections changed')
        print('MEMBERSHIP REPORT DETAILS VERIFIED: exact two-file source delta active; all other archive bytes/config unchanged; private membership denial and public projections preserved. No live member details read or changed.',flush=True)
    except Exception:
        print('Inspecting isolated attempted update for safe rollback.',flush=True)
        try:
            if NAME in R.PENDING:
                op=S.api('GET',R.PENDING[NAME])
                S.ensure(op.get('done') is True,'Update still running; inspect before retry')
                R.PENDING.pop(NAME,None)
            cur=R.live(NAME)
            S.ensure(S.config_hash(cur)==S.config_hash(before),'Configuration drift prevents rollback')
            actual=R.unpack(R.download(NAME))
            if actual==old:
                print('Original source still active.',flush=True)
            else:
                S.ensure(actual==updated,'Unexpected source; do not overwrite')
                R.apply_source(NAME,cur,archive,old)
                S.ensure(R.unpack(R.download(NAME))==old,'Exact rollback verification failed')
                print('Exact previous callable archive restored.',flush=True)
        except Exception:
            print('Cannot confirm safe rollback; inspect operation and active revision before retry.',flush=True)
        raise

if __name__=='__main__':
    try: deploy()
    except Exception as exc:
        if isinstance(exc,RuntimeError): print(str(exc)[:150],flush=True)
        raise SystemExit('Private membership report source-only deployment halted; inspect preceding stage before retry.') from None
