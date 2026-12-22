#!/usr/bin/env python3
"""Activate only the reviewed read-saving consumers after the verified writer drain."""
import copy,io,json,os,runpy,subprocess,sys,zipfile
from pathlib import Path
PROJECT="thousandth-chapter-dev"
LOCATION=f"projects/{PROJECT}/locations/us-central1"
CANDIDATE="f956164658185caef3dbbcf705b0927d2fe8730c"
PARENT="36c3f08f3486283b9ccc0ec06141244d09f1b391"
FLAG="TTC_DB_112_PROJECTIONS"
WRITER="notifySharedBookPush"
READERS=("deliverSharedBookDigests","githubLibraryAlertTimer","libraryProfileConnections")
OTHERS=("notifyLibraryConnectionPush","trackLibraryAlertPreferences")
def ensure(ok,msg):
 if not ok: raise RuntimeError(msg)
def main():
 repo=Path.cwd(); source=Path(sys.argv[1]).resolve()
 ensure(os.environ.get("TTC_BUILD113_ACTIVATION_APPROVED")=="verified-writer-activate-113","Missing separate activation authorization")
 for root,rev,sha in ((repo,"HEAD^",PARENT),(source,"HEAD",CANDIDATE)):
  ensure(subprocess.check_output(["git","-C",str(root),"rev-parse",rev],text=True).strip()==sha,"Incorrect checkout")
 libs=runpy.run_path(str(repo/"scripts/update-invitation-source.py"))
 api,storage,config_hash,await_operation=(libs[x] for x in ("api","storage","config_hash","await_operation"))
 ensure(subprocess.check_output(["gcloud","projects","describe",PROJECT,"--format=value(projectNumber)"],text=True).strip()=="409262482559","Wrong deployment project")
 package={p.name:p.read_bytes() for p in (source/"functions-push").iterdir() if p.is_file() and (p.suffix==".js" or p.name=="package.json")}
 ensure({"index.js","discovery.js","connections.js","finished-preview.js","package.json"}<=package.keys(),"Incomplete reviewed sources")
 def path(n): return LOCATION+"/functions/"+n
 def live(n):
  f=api("GET",path(n)); b=f.get("buildConfig",{}); s=f.get("serviceConfig",{})
  ensure(f.get("name") in {path(n),f"projects/409262482559/locations/us-central1/functions/{n}"} and f.get("state")=="ACTIVE" and f.get("environment")=="GEN_2" and b.get("entryPoint")==n and b.get("runtime")=="nodejs22","Wrong function identity: "+n)
  ensure(s.get("revision") and s.get("allTrafficOnLatestRevision") is True and s.get("serviceAccountEmail"),"Unexpected revision/traffic config: "+n)
  if n==WRITER:
   t=f.get("eventTrigger",{})
   ensure(t.get("eventType")=="google.cloud.firestore.document.v1.written" and any(x.get("attribute")=="document" and x.get("value")=="users/{uid}/books/{bookId}" and x.get("operator")=="match-path-pattern" for x in t.get("eventFilters",[])),"Unexpected writer trigger")
  elif n in READERS: ensure(not f.get("eventTrigger"),"Unexpected reader trigger")
  return f
 def archive(n):
  data=storage("GET",api("POST",path(n)+":generateDownloadUrl",{})["downloadUrl"])
  with zipfile.ZipFile(io.BytesIO(data)) as z:
   out={}
   for i in z.infolist():
    if i.is_dir():continue
    k=i.filename.removeprefix("./")
    ensure(k not in out and not k.startswith("/") and ".." not in k.split("/"),"Unexpected source paths")
    out[k]=z.read(i)
  return out
 def identity(f):return (f["serviceConfig"]["revision"],f.get("updateTime"),config_hash(f))
 def env(f):return f["serviceConfig"].get("environmentVariables",{})
 def without_flag(f):
  f=copy.deepcopy(f)
  f["serviceConfig"].get("environmentVariables",{}).pop(FLAG,None)
  return config_hash(f)
 initial={}
 for n in (WRITER,*READERS,*OTHERS):
  f=live(n); old=archive(n)
  ensure(all(old.get(k)==v for k,v in package.items()),"Live source is not exact reviewed runtime: "+n)
  ensure("package-lock.json" in old,"Missing deployed dependency lock: "+n)
  lock=json.loads(old["package-lock.json"])
  uuids=[x.get("version") for p,x in lock.get("packages",{}).items() if p.endswith("/uuid")]
  ensure(uuids and all(v=="11.1.1" for v in uuids),"Live UUID dependency differs from reviewed override: "+n)
  ensure(env(f).get(FLAG,"") in ("","disabled"),"Unverified prior projection flag state: "+n)
  ensure(identity(live(n))==identity(f),"Live revision drift during preflight: "+n)
  initial[n]=(f,old)
  print("VERIFIED exact active source, identity and disabled flag:",n,flush=True)
 # All sources and config verified before any flag updates. Only the actual readers
 # get this flag; the writer invalidates regardless. Other handlers only enqueue.
 def update(n,f,values):
  return api("PATCH",path(n)+"?updateMask=serviceConfig.environmentVariables",{"name":f["name"],"serviceConfig":{"environmentVariables":values}})["name"]
 for n in initial: ensure(identity(live(n))==identity(initial[n][0]),"Concurrent backend update: "+n)
 ops={}; submit_error=False
 for n in READERS:
  try:
   f,_=initial[n]; ensure(identity(live(n))==identity(f),"Reader changed before activation: "+n)
   ops[n]=update(n,f,{**env(f),FLAG:"enabled"})
   print("Submitted exact one-variable reader activation:",n,ops[n].rsplit("/",1)[-1],flush=True)
  except Exception:
   submit_error=True; print("Stopped further submissions: "+n,flush=True); break
 failures=[]
 for n,op in ops.items():
  try: await_operation(op)
  except Exception: failures.append(n); print("Operation not verified:",n,flush=True)
 ensure(not submit_error and not failures,"Partial or uncertain activation; inspect operations before any retry")
 for n in READERS:
  f,old=initial[n]; after=live(n)
  ensure(env(after)=={**env(f),FLAG:"enabled"} and without_flag(after)==without_flag(f) and archive(n)==old and identity(after)!=identity(f),"Activation verification failed: "+n)
  print("VERIFIED active reader source and sole flag change:",n,flush=True)
 for n in (WRITER,*OTHERS):
  ensure(identity(live(n))==identity(initial[n][0]),"Non-reader changed during activation: "+n)
 print("PASS exact matching readers active on verified writer. No unrelated environment, rules, IAM, or data changes.",flush=True)
if __name__=="__main__":
 try:main()
 except Exception as exc:raise SystemExit("Build 113 activation stopped: "+str(exc)) from None
