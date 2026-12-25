"""Scoped shared-change read reduction and anonymous new-ISBN candidate indexing."""
import importlib.util, os, subprocess, tempfile
from pathlib import Path
SPEC=importlib.util.spec_from_file_location('release_helper',Path(__file__).with_name('release-build117.py'))
R=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(R);S=R.SOURCE
NAME='notifySharedBookPush'
BEFORE='783113e738f75f41be14b2708a9616ab0b5cf471'
R.TARGETS[NAME]=('functions-push',False)
def live(name):
    S.ensure(name==NAME,'Unexpected trigger target')
    result=S.api('GET',R.endpoint(name))
    cfg=result.get('buildConfig',{});service=result.get('serviceConfig',{});trigger=result.get('eventTrigger',{})
    expected={f'projects/{p}/locations/us-central1/functions/{NAME}' for p in S.ALLOWED_PROJECTS}
    S.ensure(result.get('name') in expected and result.get('environment')=='GEN_2' and result.get('state')=='ACTIVE'
        and cfg.get('entryPoint')==NAME and cfg.get('runtime')=='nodejs22'
        and service.get('revision') and service.get('serviceAccountEmail') and service.get('allTrafficOnLatestRevision') is True,
        'Unexpected trigger runtime or revision')
    S.ensure(trigger.get('eventType')=='google.cloud.firestore.document.v1.written' and
        any(x.get('attribute')=='document' and x.get('value')=='users/{uid}/books/{bookId}' and x.get('operator')=='match-path-pattern'
        for x in trigger.get('eventFilters',[])),'Unexpected trigger path')
    return result
R.live=live
def main():
    S.ensure(os.environ.get('GITHUB_REF')=='refs/heads/backend-release' and os.environ.get('GITHUB_RUN_ATTEMPT')=='1' and os.environ.get('TTC_SHARED_READ_GATE')=='owner-priority-read-budget-126','Missing authorized bounded read gate')
    S.ensure(S.command('gcloud','projects','describe',S.PROJECT,'--format=value(projectNumber)').strip()==b'409262482559','Wrong project')
    S.ensure(subprocess.check_output(['git','rev-parse','HEAD^']).decode().strip()==BEFORE,'Unexpected backend predecessor')
    before=R.live(NAME);archive=R.download(NAME);old=R.unpack(archive)
    updated=dict(old);source=old['shared-changes.js'];index=old['index.js']
    reviewed=Path('functions-push/shared-changes.js').read_bytes()
    head=b'function sharedEvents({db,serverTimestamp}){'
    check=b' function book(event,readOwnerLinks){\n  const before=event.data?.before?.data(),after=event.data?.after?.data();\n'
    end=b'module.exports={sharedHead,sharedEvents,grantFor};'
    S.ensure(source.count(head)==1 and source.count(check)==1 and source.count(end)==1 and b'guestVisibleChange' not in source,'Live sharing source differs from reviewed anchors')
    start=reviewed.index(b'// Only an actual guest-visible change');endpos=reviewed.index(head,start)
    inject=reviewed[start:endpos]
    patched=source.replace(head,inject+head,1).replace(check,check+b'  if(!guestVisibleChange(before,after))return;\n',1).replace(end,b'module.exports={sharedHead,sharedEvents,grantFor,guestVisibleChange};',1)
    S.ensure(patched.rstrip()==reviewed.rstrip(),'Actual sharing module would differ from the reviewed and tested patch')
    anchor=b'const indexBookMatch=matchingEvent(getFirestore);\n'
    call=b'recordBookChange(event),indexBookMatch(event),alerts.bookEvent(event,readOwnerLinks)'
    S.ensure(index.count(anchor)==1 and index.count(call)==1 and b'exports.notifySharedBookPush=' in index and b'indexCatalogCandidate' not in index,'Live notification trigger differs from reviewed anchors')
    updated['shared-changes.js']=patched
    updated['index.js']=index.replace(anchor,anchor+b"const indexCatalogCandidate=require('./catalog-candidates').candidateEvent({db:getFirestore,serverTimestamp:()=>FieldValue.serverTimestamp()});\n",1).replace(call,b'recordBookChange(event),indexBookMatch(event),indexCatalogCandidate(event),alerts.bookEvent(event,readOwnerLinks)',1)
    S.ensure('catalog-candidates.js' not in old,'Unexpected existing candidate module')
    updated['catalog-candidates.js']=Path('functions-push/catalog-candidates.js').read_bytes()
    S.ensure({k for k,v in old.items() if updated[k]!=v}=={'shared-changes.js','index.js'},'Unexpected live source delta')
    with tempfile.TemporaryDirectory() as tmp:
        for name in ('index.js','shared-changes.js','catalog-candidates.js'):
            p=Path(tmp,name);p.write_bytes(updated[name]);subprocess.check_call(['node','--check',str(p)])
    subprocess.check_call(['node','functions-push/shared-change-read-budget.test.cjs'])
    subprocess.check_call(['node','functions/catalog-text.test.cjs'])
    S.ensure(S.capture(R.live(NAME))==S.capture(before),'Live trigger changed after preflight')
    try:
        R.apply_source(NAME,before,R.pack(updated),updated)
        S.ensure(R.unpack(R.download(NAME))==updated and S.config_hash(R.live(NAME))==S.config_hash(before),'Live source/runtime configuration verification failed')
        print('READ REDUCTION ACTIVE: guest-visible changes only; new ISBN/title/author identity creates one anonymous catalog candidate, no per-recipient backfill; unchanged Eventarc trigger and configuration.',flush=True)
    except Exception:
        try:
            if NAME in R.PENDING:
                op=S.api('GET',R.PENDING[NAME]);S.ensure(op.get('done') is True,'Trigger update still pending')
                R.PENDING.pop(NAME,None)
            current=R.live(NAME);actual=R.unpack(R.download(NAME))
            S.ensure(S.config_hash(current)==S.config_hash(before),'Runtime configuration drift')
            if actual==updated:R.apply_source(NAME,current,archive,old)
            else:S.ensure(actual==old,'Unexpected source drift')
            S.ensure(R.unpack(R.download(NAME))==old,'Rollback verification failed')
            print('Exact original trigger archive restored.',flush=True)
        except Exception:print('Trigger rollback not confirmed; inspect before retry.',flush=True)
        raise
if __name__=='__main__':
    try:main()
    except Exception as e:
        if isinstance(e,RuntimeError):print(str(e)[:200],flush=True)
        else:print(type(e).__name__,flush=True)
        raise SystemExit('Scoped shared-read and catalog event rollout stopped; inspect gate result.') from None
