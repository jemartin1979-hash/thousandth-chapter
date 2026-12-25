"""Source-only rollout of the owner's numerical rating on already-authorized shared books."""
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile

SPEC = importlib.util.spec_from_file_location('release_helper', Path(__file__).with_name('release-build117.py'))
R = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(R)
S = R.SOURCE
TARGETS = {
    'libraryConnections': {
        'dir': 'functions', 'export': 'projectBook',
        'anchor': b'function projectBook(book,collections){\n const result={},held=book.owned===true&&!book.borrowed;\n',
        'inject': b" if(typeof book.rating==='number'&&Number.isInteger(book.rating*4)&&book.rating>0&&book.rating<=5)result.sharedOwnerRating=book.rating;\n",
    },
    'libraryProfileConnections': {
        'dir': 'functions-push', 'export': 'homeSharedProjection',
        'anchor': b" if(shareReading&&book.status==='Reading')out.sharedReading=true;\n",
        'inject': b" if(typeof book.rating==='number'&&Number.isInteger(book.rating*4)&&book.rating>0&&book.rating<=5)out.sharedOwnerRating=book.rating;\n",
    },
}
R.TARGETS.update({name: (cfg['dir'], False) for name,cfg in TARGETS.items()})
BEFORE = '213c5edb8d136e6460d20894559c78fbe14c07ed'

def signed_out(name):
    status,_,body=R.json_request(name,{'data':{'action':'list'}})
    error=body.get('error',{})
    S.ensure(status in (401,403) and error.get('status') in ('UNAUTHENTICATED','PERMISSION_DENIED'), 'Signed-out shared-library denial not confirmed')
    return status,error.get('status')

def project_test(code,cfg,archive=None):
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp).resolve()
        if archive is not None:
            # Preserve actual local imports used by the running source. Only
            # source/JSON files needed by Node's module loader are materialized.
            for name,data in archive.items():
                p=(root/name).resolve()
                S.ensure(p.is_relative_to(root), 'Unsafe archive entry')
                if p.suffix not in ('.js','.cjs','.mjs','.json'): continue
                p.parent.mkdir(parents=True,exist_ok=True)
                p.write_bytes(data)
            p=root/'connections.js'
            p.write_bytes(code)
        else:
            p=Path(cfg['dir'],'connections.js').resolve()
            S.ensure(p.read_bytes()==code,'Reviewed file changed')
        # Test the actual archived projection, not a separate reimplementation.
        js="""const assert=require('node:assert/strict');
const f=require(process.argv[1])[process.argv[2]];
assert.equal(typeof f,'function');
for(const rating of [undefined,null,0,-1,5.25,'4',4.33,0.25,3.75,5]){
 const b={title:'Fixture',owned:true,tbr:true,wishlist:true,status:'Reading',rating,notes:'private',position:42,readings:[{finished:'2026-12-24'}]};
 const expected=[0.25,3.75,5].includes(rating)?rating:undefined;
 for(const scope of process.argv[2]==='projectBook'?[['owned'],['tbr'],['wishlist']]:['recent','finished','reading','tbr','wishlist']){
  const x=f(b,scope);
  assert.equal(x.sharedOwnerRating,expected);
  assert.equal(Object.hasOwn(x,'sharedOwnerRating'),expected!==undefined);
  for(const key of ['rating','notes','position','readings'])assert(!Object.hasOwn(x,key));
 }
}"""
        subprocess.check_call(['node','-e',js,str(p),cfg['export']])

def patched(old,cfg):
    if cfg['inject'] in old:
        S.ensure(old.count(cfg['inject'])==1,'Ambiguous existing shared rating')
        return old
    S.ensure(b'sharedOwnerRating' not in old and old.count(cfg['anchor'])==1,'Live projection differs from expected anchor; no overwrite')
    if cfg['export']=='projectBook':
        return old.replace(cfg['anchor'],cfg['anchor']+cfg['inject'],1)
    return old.replace(cfg['anchor'],cfg['inject']+cfg['anchor'],1)

def main():
    S.ensure(os.environ.get('GITHUB_REF')=='refs/heads/backend-release' and os.environ.get('GITHUB_RUN_ATTEMPT')=='1' and os.environ.get('TTC_SHARED_RATING_GATE')=='owner-approved-build124', 'Missing authorized rollout gate')
    S.ensure(S.command('gcloud','projects','describe',S.PROJECT,'--format=value(projectNumber)').strip()==b'409262482559','Wrong project')
    S.ensure(subprocess.check_output(['git','rev-parse','HEAD^']).decode().strip()==BEFORE,'Unexpected backend predecessor')
    records={}
    # Preflight both targets before writing either. Preserve the exact current
    # active archives including independent security and optimization changes.
    for name,cfg in TARGETS.items():
        before=R.live(name)
        archive=R.download(name)
        old=R.unpack(archive)
        S.ensure(b'exports.'+name.encode()+b'=' in old['index.js'],'Wrong active callable export')
        code=patched(old['connections.js'],cfg)
        project_test(code,cfg,old)
        expected=Path(cfg['dir'],'connections.js').read_bytes()
        project_test(expected,cfg)
        S.ensure(cfg['inject'] in expected,'Reviewed repository projection not updated')
        updated=dict(old)
        updated['connections.js']=code
        S.ensure({n for n in updated if updated[n]!=old[n]}<= {'connections.js'},'Unexpected source delta')
        denial=signed_out(name)
        records[name]=(before,archive,old,updated,denial)
    print('Both archived projections passed valid/range/private-field checks; no new reads are added.',flush=True)
    touched=[]
    try:
        for name,(before,archive,old,updated,denial) in records.items():
            if updated==old:
                print(name+' already has the exact rating projection.',flush=True)
                continue
            S.ensure(S.capture(R.live(name))==S.capture(before),'Active callable changed after preflight')
            touched.append(name)
            R.apply_source(name,before,R.pack(updated),updated)
            S.ensure(R.unpack(R.download(name))==updated and S.config_hash(R.live(name))==S.config_hash(before),'Active source/configuration mismatch')
            S.ensure(signed_out(name)==denial,'Signed-out access protection changed')
            print(name+' verified: only connections.js changed; existing callable configuration preserved.',flush=True)
        print('SHARED OWNER RATING VERIFIED: both live projections active, existing grants unchanged, no extra reads or writes.',flush=True)
    except Exception:
        for name in reversed(touched):
            before,archive,old,updated,denial=records[name]
            try:
                if name in R.PENDING:
                    op=S.api('GET',R.PENDING[name])
                    S.ensure(op.get('done') is True,'Update still in progress; inspect before rollback')
                    R.PENDING.pop(name,None)
                cur=R.live(name)
                S.ensure(S.config_hash(cur)==S.config_hash(before),'Configuration drift; do not overwrite')
                actual=R.unpack(R.download(name))
                if actual==old: continue
                S.ensure(actual==updated,'Unexpected live source; do not overwrite')
                R.apply_source(name,cur,archive,old)
                S.ensure(R.unpack(R.download(name))==old and signed_out(name)==denial,'Rollback verification failed')
                print('Exact prior '+name+' archive restored.',flush=True)
            except Exception:
                print('Inspect '+name+' before retry; safe rollback not confirmed.',flush=True)
        raise
if __name__=='__main__':
    try: main()
    except Exception as exc:
        if isinstance(exc,RuntimeError): print(str(exc)[:150],flush=True)
        else:
            import traceback
            print('Gate exception: '+type(exc).__name__+' at '+str(traceback.extract_tb(exc.__traceback__)[-1].lineno),flush=True)
        raise SystemExit('Shared rating source-only rollout stopped; inspect gate result.') from None
