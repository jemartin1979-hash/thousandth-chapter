#!/usr/bin/env python3
"""Build 113 exact reviewed backend source-only cutover. Readers remain disabled."""
import io,json,os,runpy,subprocess,sys,time,zipfile
from pathlib import Path

BASE="2b2e78eb447cd6982207baf504cc90289258454b"
CANDIDATE="f956164658185caef3dbbcf705b0927d2fe8730c"
PROJECT="thousandth-chapter-dev"
LOCATION=f"projects/{PROJECT}/locations/us-central1"
FLAG="TTC_DB_112_PROJECTIONS"
TARGETS={
 "notifySharedBookPush":("functions-push","users/{uid}/books/{bookId}"),
 "notifyLibraryConnectionPush":("functions-push","libraryConnectionsV1/{id}"),
 "trackLibraryAlertPreferences":("functions-push","users/{uid}/preferences/{preferenceId}"),
 "deliverSharedBookDigests":("functions-push",None),
 "githubLibraryAlertTimer":("functions-push",None),
 "libraryProfileConnections":("functions-push",None),
 "getSubscriptionAccess":("functions",None)
}
def ensure(ok,msg):
 if not ok: raise RuntimeError(msg)
def git(root,*args):
 return subprocess.check_output(["git","-C",str(root),*args])
def unpack(raw):
 ensure(len(raw)<100_000_000,"Unexpected source archive size")
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  out={}
  for i in z.infolist():
   if i.is_dir(): continue
   name=i.filename.removeprefix("./")
   ensure(name not in out and not name.startswith("/") and ".." not in name.split("/"),"Unexpected source path")
   out[name]=z.read(i)
  return out
def pack(files):
 out=io.BytesIO()
 with zipfile.ZipFile(out,"w",compression=zipfile.ZIP_DEFLATED) as z:
  for n,v in sorted(files.items()): z.writestr(n,v)
 return out.getvalue()
def files(root):
 return {p.name:p.read_bytes() for p in root.iterdir() if p.is_file() and (p.suffix==".js" or p.name in ("package.json","package-lock.json"))}
def main():
 repo=Path.cwd()
 candidate=Path(sys.argv[1]).resolve()
 isolated=Path(sys.argv[2]).resolve()
 baseline_isolated=Path(sys.argv[3]).resolve()
 ensure(os.environ.get("TTC_BUILD113_BACKEND_APPROVED")=="writers-first-2026-12-21","Missing deployment authorization")
 ensure(git(candidate,"rev-parse","HEAD").decode().strip()==CANDIDATE,"Wrong review checkout")
 ensure(git(repo,"rev-parse","HEAD^").decode().strip()=="2a5c1f6ca5043ed8475acbd29e991146c2c35ef3" and git(repo,"rev-parse","HEAD^^^^").decode().strip()==BASE,"Unexpected backend branch parent")
 ensure(git(candidate,"diff","--name-only",BASE,CANDIDATE,"--","functions","functions-push").decode().splitlines()==[
 "functions-push/connections.js","functions-push/discovery.js","functions-push/finished-preview.js","functions-push/index.js","functions-push/package.json","functions-push/shared-changes.js","functions/free-scan-usage.js","functions/package.json","functions/test-free-scan-usage.cjs"],"Unexpected source diff")
 expected={"functions-push":files(candidate/"functions-push"),"functions":files(isolated/"functions")}
 for directory,package in expected.items():
  ensure({"index.js","package.json","package-lock.json"}<=package.keys(),"Missing reviewed source or audited lock")
  ensure(json.loads(package["package.json"])["overrides"]["uuid"]=="11.1.1","Wrong UUID override")
 # Ensure installed source equals exact reviewed tracked JS and manifests. The lock is generated and audited in the gate.
 for k,v in expected["functions-push"].items():
  if k!="package-lock.json": ensure(v==git(candidate,"show",CANDIDATE+":functions-push/"+k),"Unexpected reviewed source: "+k)
 ensure(b"exports.getSubscriptionAccess" in expected["functions"]["index.js"] and b"defineSecret" not in expected["functions"]["index.js"],"Invalid isolated subscription package")
 ensure(unpack(pack(expected["functions-push"]))==expected["functions-push"],"Source bundling check failed")
 libs=runpy.run_path(str(repo/"scripts/update-invitation-source.py"))
 api,storage,config_hash,await_operation=(libs[k] for k in ("api","storage","config_hash","await_operation"))
 ensure(subprocess.check_output(["gcloud","projects","describe",PROJECT,"--format=value(projectNumber)"],text=True).strip()=="409262482559","Wrong project")
 def endpoint(n): return LOCATION+"/functions/"+n
 def live(n):
  f=api("GET",endpoint(n)); b=f.get("buildConfig",{}); s=f.get("serviceConfig",{}); t=f.get("eventTrigger")
  ensure(f.get("name") in {endpoint(n),f"projects/409262482559/locations/us-central1/functions/{n}"} and f.get("state")=="ACTIVE" and f.get("environment")=="GEN_2" and b.get("entryPoint")==n and b.get("runtime")=="nodejs22","Wrong function identity: "+n)
  ensure(s.get("revision") and s.get("serviceAccountEmail") and s.get("allTrafficOnLatestRevision") is True,"Unexpected traffic/runtime identity: "+n)
  ensure(s.get("environmentVariables",{}).get(FLAG,"") in ("","disabled"),"Projection flag is not disabled: "+n)
  doc=TARGETS[n][1]
  if doc:
   ensure(t and t.get("eventType")=="google.cloud.firestore.document.v1.written" and any(x.get("attribute")=="document" and x.get("value")==doc and x.get("operator")=="match-path-pattern" for x in t.get("eventFilters",[])),"Unexpected trigger: "+n)
  else: ensure(not t,"Unexpected event trigger: "+n)
  return f
 def source(n): return storage("GET",api("POST",endpoint(n)+":generateDownloadUrl",{})["downloadUrl"])
 def identity(f): return (f["serviceConfig"]["revision"],f.get("updateTime"),config_hash(f))
 def stage(n,f,raw):
  upload=api("POST",LOCATION+"/functions:generateUploadUrl",{"environment":"GEN_2",**({"kmsKeyName":f["kmsKeyName"]} if f.get("kmsKeyName") else {})})
  storage("PUT",upload["uploadUrl"],raw)
  return upload["storageSource"]
 def patch(n,f,src):
  return api("PATCH",endpoint(n)+"?updateMask=buildConfig.source",{"name":f["name"],"buildConfig":{"source":{"storageSource":src}}})["name"]
 # The existing source can lag the canonical branch after earlier isolated deployments.
 # Accept only JS known in reviewed source history, or the previously generated isolated index.
 # Unknown live hotfixes are a hard stop before *any* mutation.
 known={}
 for directory in ("functions-push","functions"):
  for path in expected[directory]:
   if not path.endswith(".js"): continue
   if directory=="functions" and path=="index.js":
    known[(directory,path)]={(baseline_isolated/"functions"/path).read_bytes().rstrip(b"\n"),expected[directory][path].rstrip(b"\n")}
    continue
   versions={expected[directory][path].rstrip(b"\n")}
   rel=directory+"/"+path
   history=git(repo,"log","--format=%H",BASE,"--",rel).decode().splitlines()
   for commit in history:
    try: versions.add(git(repo,"show",commit+":"+rel).rstrip(b"\n"))
    except subprocess.CalledProcessError: pass
   known[(directory,path)]=versions
 saved={}
 for n,(directory,_) in TARGETS.items():
  f=live(n); raw=source(n); old=unpack(raw); new=expected[directory]
  ensure("index.js" in old and "package.json" in old and ("exports."+n).encode() in old["index.js"],"Unexpected active source package: "+n)
  if n=="getSubscriptionAccess":
   # Preserve the actual deployed isolated index (previously patched by 105).
   # Compare precisely the active export and all of its runtime access dependencies.
   start=b"exports.getSubscriptionAccess = onCall("
   end=b"exports.claimFreeIsbnScan = onCall("
   def block(data):
    ensure(data.count(start)==data.count(end)==1,"Unknown live subscription callable layout")
    return data[data.index(start):data.index(end)].rstrip(b"\n")
   ensure(block(old["index.js"])==block(new["index.js"]),"Live entitlement callable differs from reviewed source")
   for path in ("live-session.js","subscription-access.js","maintenance.js","beta-owner.js"):
    ensure(old.get(path,b"").rstrip(b"\n")==new[path].rstrip(b"\n"),"Live entitlement dependency differs: "+path)
   ensure(old.get("free-scan-usage.js",b"").rstrip(b"\n") in {git(repo,"show",BASE+":functions/free-scan-usage.js").rstrip(b"\n"),new["free-scan-usage.js"].rstrip(b"\n")},"Unknown live scan-usage dependency")
   live_manifest=json.loads(old["package.json"]); reviewed_manifest=json.loads(new["package.json"])
   # 105 shipped this callable from the older isolated runtime package before
   # 111 added jpeg-js for the catalog. Only the known historical or current
   # reviewed dependency map is accepted; all other differences stop the rollout.
   prior_manifest=json.loads(git(repo,"show","622b89d09667a501a69b9ad9070bc9f76a3f1432:functions/package.json"))
   ensure(live_manifest.get("dependencies") in (prior_manifest["dependencies"],reviewed_manifest["dependencies"]),"Live entitlement dependencies differ from both verified packages")
   for key in ("engines","main"):
    ensure(live_manifest.get(key)==reviewed_manifest.get(key),"Live entitlement manifest differs: "+key)
   ensure(live_manifest.get("name")==prior_manifest["name"],"Unexpected live entitlement package identity")
   new={**old,**{k:new[k] for k in ("free-scan-usage.js","package.json","package-lock.json")}}
  else:
   for path,v in old.items():
    if path.endswith(".js") and not path.startswith("node_modules/"):
     ensure(path in new and v.rstrip(b"\n") in known[(directory,path)],"Unreviewed live source "+n+"/"+path)
  # Package identity and runtime are checked, but lock resolution changes are allowed only to the newly audited override.
  manifest=json.loads(old["package.json"])
  ensure(manifest.get("name")==json.loads(new["package.json"]).get("name") and manifest.get("engines",{}).get("node")=="22","Unexpected runtime manifest: "+n)
  ensure(identity(live(n))==identity(f),"Live revision changed during source verification: "+n)
  already=all(old.get(k)==v for k,v in new.items())
  # Retain original archive for scoped rollback while this job runs.
  saved[n]={"fn":f,"original":raw,"new":new,"already":already}
  print("VERIFIED live target, source history, disabled projection flag and config:",n,"already active" if already else "ready",flush=True)
 # Stage all sources and rollback archives before sending any source update.
 for n,v in saved.items():
  if v["already"]: continue
  v["source"]=stage(n,v["fn"],pack(v["new"]))
  v["rollback"]=stage(n,v["fn"],v["original"])
 for n,v in saved.items(): ensure(identity(live(n))==identity(v["fn"]),"Live revision changed while staging: "+n)
 def verify(n,v):
  current=live(n)
  ensure(config_hash(current)==config_hash(v["fn"]),"Unexpected config drift: "+n)
  actual=unpack(source(n))
  ensure(all(actual.get(k)==b for k,b in v["new"].items()),"Active source mismatch: "+n)
  ensure(v["already"] or identity(current)!=identity(v["fn"]),"Revision did not change: "+n)
  return current
 # Writer first, and leave every projection reader disabled until separate approval.
 writer="notifySharedBookPush"
 v=saved[writer]
 if not v["already"]:
  operation=patch(writer,v["fn"],v["source"])
  print("Submitted writer update:",writer,operation.rsplit("/",1)[-1],flush=True)
  await_operation(operation)
 verify(writer,v)
 print("VERIFIED active exact invalidation writer, projection readers disabled. Draining previous trigger revision.",flush=True)
 time.sleep(250)
 verify(writer,v)
 remaining={n:v for n,v in saved.items() if n!=writer and not v["already"]}
 operations={}
 # Reconfirm all remaining live targets before parallel source updates.
 for n,v in remaining.items(): ensure(identity(live(n))==identity(v["fn"]),"Concurrent deployment: "+n)
 submission_error=False
 for n,v in remaining.items():
  try:
   ensure(identity(live(n))==identity(v["fn"]),"Concurrent deployment: "+n)
   operation=patch(n,v["fn"],v["source"]); operations[n]=operation
   print("Submitted exact reviewed source (readers disabled):",n,operation.rsplit("/",1)[-1],flush=True)
  except Exception:
   submission_error=True
   print("Stopped additional submissions; inspect live operations before any retry.",flush=True)
   break
 failures=[]
 for n,op in operations.items():
  try: await_operation(op)
  except Exception: failures.append(n); print("Operation did not verify:",n,flush=True)
 ensure(not submission_error and not failures,"Partial or uncertain cutover; do not activate readers or retry without inspecting operations")
 for n,v in saved.items():
  verify(n,v)
  print("VERIFIED active exact source and unchanged service config:",n,flush=True)
 print("PASS Build 113 reviewed backend writer and compatibility sources ACTIVE; readers remain disabled; no rules, user, IAM, or data migration operations.",flush=True)

if __name__=="__main__":
 try: main()
 except Exception as exc: raise SystemExit("Build 113 source-only deployment stopped: "+str(exc)) from None
