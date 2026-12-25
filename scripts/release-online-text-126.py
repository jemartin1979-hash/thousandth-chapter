"""Owner-approved, isolated online text discovery. No legacy provider switch changes."""
import importlib.util, os, json, subprocess, urllib.request, urllib.error, tempfile
from pathlib import Path
SPEC=importlib.util.spec_from_file_location('release_helper',Path(__file__).with_name('release-build117.py'))
R=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(R);S=R.SOURCE
NAME='ttcCatalogLookup'
CONFIG='https://firestore.googleapis.com/v1/projects/thousandth-chapter-dev/databases/(default)/documents/appConfig/openLibraryTextSearchV1'
BEFORE='2f74a82a2478cce3df41a5a5fd2c3267ee59aa65'
def config(method='GET',suffix='',data=None):
    token=S.command('gcloud','auth','print-access-token').decode().strip()
    req=urllib.request.Request(CONFIG+suffix,method=method,data=json.dumps(data).encode() if data is not None else None,
        headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'})
    try:
        with urllib.request.build_opener(S.NoRedirect).open(req,timeout=30) as rr:
            return rr.status,json.load(rr) if rr.status!=204 else {}
    except urllib.error.HTTPError as e:
        return e.code,{}

def denial():
    code,_,p=R.json_request(NAME,{'data':{'externalText':1,'queryMode':'author','author':'Danielle Steel','query':'Danielle Steel'}})
    S.ensure(code in (401,403) and p.get('error',{}).get('status') in ('UNAUTHENTICATED','PERMISSION_DENIED'),'Signed-out route must be denied')
    return code,p['error']['status']

def main():
    S.ensure(os.environ.get('GITHUB_REF')=='refs/heads/backend-release' and os.environ.get('GITHUB_RUN_ATTEMPT')=='1' and os.environ.get('TTC_TEXT_GATE')=='owner-approved-limited-online-text-126','Missing authorized gate')
    S.ensure(S.command('gcloud','projects','describe',S.PROJECT,'--format=value(projectNumber)').strip()==b'409262482559','Wrong project')
    S.ensure(subprocess.check_output(['git','rev-parse','HEAD^']).decode().strip()==BEFORE,'Unexpected backend predecessor')
    state,doc=config()
    S.ensure(state==404,'New gate must not exist; inspect config/permissions before retry')
    projection=R.projection();before=R.live(NAME);archive=R.download(NAME);old=R.unpack(archive)
    S.ensure(b'exports.ttcCatalogLookup=' in old['index.js'] and b'communityCatalog.lookup' in old['index.js'],'Unexpected live callable export')
    source=old['community-catalog.js'];module_anchor=b"const coverSubmissions=require('./community-cover-submissions');"
    lookup_anchor=b"  const flags=providerPolicy?(await providerPolicy()).flags:null;\n  if(flags&&!flags.catalog)return {books:[]};\n  if(isbn){const book=readerEdition((await editions.doc(isbn).get()).data(),flags,allowSharedCovers);return {books:book?[book]:[]}}"
    S.ensure(source.count(module_anchor)==1 and source.count(lookup_anchor)==1,'Live catalog differs from reviewed anchor; stop without deploy')
    S.ensure(b'externalText' not in source and b'candidatePage' not in source and b'await approved(request)' in source and b'await readAccess(request)' in source,'Unexpected catalog route/authorization')
    updated=dict(old)
    updated['community-catalog.js']=source.replace(module_anchor,module_anchor+b"\nconst candidateCatalog=require('./catalog-candidates');\nconst openLibraryText=require('./open-library-text');",1).replace(lookup_anchor,b"  if(d.externalText===1&&!isbn)return openLibraryText.lookup({db,request,fail,fetcher:fetch,now,isbn13});\n"+lookup_anchor.replace(b"  if(isbn){",b"  if(d.candidatePage===1&&!isbn)return candidateCatalog.textPage({db,documentId,request,publicEdition:raw=>readerEdition(raw,flags,allowSharedCovers),fail});\n  if(isbn){",1),1)
    for name in ('catalog-candidates.js','open-library-text.js'):
        S.ensure(name not in old,'New runtime module is already present; inspect first')
        updated[name]=Path('functions',name).read_bytes()
    S.ensure({k for k,v in old.items() if updated[k]!=v}=={'community-catalog.js'},'Unexpected existing source delta')
    with tempfile.TemporaryDirectory() as tmp:
        for name in ('community-catalog.js','catalog-candidates.js','open-library-text.js'):
            path=Path(tmp,name);path.write_bytes(updated[name]);subprocess.check_call(['node','--check',str(path)])
        for name in ('catalog-candidates.js','open-library-text.js'):
            S.ensure(Path(tmp,name).read_bytes()==Path('functions',name).read_bytes(),'Reviewed module changed')
    subprocess.check_call(['node','functions/catalog-text.test.cjs'])
    signed_out=denial()
    S.ensure(S.capture(R.live(NAME))==S.capture(before) and R.projection()==projection,'Live source/policy changed during preflight')
    attempted=False; created=None
    try:
        attempted=True
        R.apply_source(NAME,before,R.pack(updated),updated)
        S.ensure(R.unpack(R.download(NAME))==updated and R.projection()==projection and denial()==signed_out,'Post-deploy verification failed')
        # One new feature-specific document, with an existence precondition.
        status,created=config('PATCH','?currentDocument.exists=false',{'fields':{'enabled':{'booleanValue':True}}})
        S.ensure(status==200 and created.get('fields',{}).get('enabled',{}).get('booleanValue') is True,'Separate beta text gate could not be activated')
        check,doc=config()
        S.ensure(check==200 and doc.get('fields',{}).get('enabled',{}).get('booleanValue') is True and R.projection()==projection,'Activation verification failed')
        print('ONLINE TEXT GATE ENABLED: exact live lookup patch verified; old Google/Open Library flags unchanged, signed-out access denied.',flush=True)
    except Exception:
        # If activation was confirmed, do not blindly roll back or change other features.
        current_status,current=config()
        if current_status==200:
            print('Gate document exists; inspect before any rollback.',flush=True)
        elif current_status==404 and attempted:
            try:
                if NAME in R.PENDING:
                    op=S.api('GET',R.PENDING[NAME]);S.ensure(op.get('done') is True,'Function update still pending')
                    R.PENDING.pop(NAME,None)
                cur=R.live(NAME);actual=R.unpack(R.download(NAME))
                S.ensure(S.config_hash(cur)==S.config_hash(before),'Configuration drift')
                if actual==updated:R.apply_source(NAME,cur,archive,old)
                else:S.ensure(actual==old,'Unexpected live source; stop')
                S.ensure(R.unpack(R.download(NAME))==old and denial()==signed_out,'Rollback verification failed')
                print('Original source restored; separate gate remains disabled.',flush=True)
            except Exception:
                print('Rollback not confirmed; inspect before retry.',flush=True)
        raise
if __name__=='__main__':
    try:main()
    except Exception as e:
        if isinstance(e,RuntimeError):print(str(e)[:200],flush=True)
        else:print(type(e).__name__,flush=True)
        raise SystemExit('Isolated online text activation stopped; inspect gate output.') from None
