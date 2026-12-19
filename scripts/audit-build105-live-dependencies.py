#!/usr/bin/env python3
"""Only read live deployed source archives and compare SHA-256s to local reviewed history."""
import hashlib,runpy,subprocess,sys
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile
P="thousandth-chapter-dev"
L=f"projects/{P}/locations/us-central1"
libs=runpy.run_path("scripts/update-invitation-source.py")
api,storage=libs["api"],libs["storage"]
assert subprocess.check_output(["gcloud","projects","describe",P,"--format=value(projectNumber)"],text=True).strip()=="409262482559"
def git(*args):
    return subprocess.check_output(["git",*args],stderr=subprocess.DEVNULL)
def history(prefix,path,value):
    # Report only the newest matching committed revision, never source or env values.
    for ref in git("log","--all","--format=%H","--",f"{prefix}/{path}").decode().splitlines():
        try:
            if git("show",ref+":"+prefix+"/"+path)==value:return ref
        except subprocess.CalledProcessError:pass
    return "unknown"
for name in ["notifySharedBookPush","notifyLibraryConnectionPush","trackLibraryAlertPreferences","deliverSharedBookDigests","githubLibraryAlertTimer","getSubscriptionAccess"]:
    path=L+"/functions/"+name
    f=api("GET",path)
    assert f["state"]=="ACTIVE" and f["buildConfig"]["entryPoint"]==name
    raw=storage("GET",api("POST",path+":generateDownloadUrl",{})["downloadUrl"])
    prefix="functions" if name=="getSubscriptionAccess" else "functions-push"
    with ZipFile(BytesIO(raw)) as z:
        files={i.filename.removeprefix("./"):z.read(i) for i in z.infolist() if not i.is_dir() and "/" not in i.filename.removeprefix("./") and i.filename.endswith((".js",".json"))}
    print("AUDIT",name,"revision",f["serviceConfig"]["revision"],flush=True)
    for p,v in sorted(files.items()):
        target=Path(prefix,p)
        if target.exists() and target.read_bytes()==v:continue
        if p not in ("package.json","package-lock.json") and not p.endswith(".js"):continue
        print("DIFF",name,p,hashlib.sha256(v).hexdigest(),history(prefix,p,v),"candidate",hashlib.sha256(target.read_bytes()).hexdigest() if target.exists() else "absent",flush=True)
    if name=="getSubscriptionAccess":
        idx=files["index.js"]
        a=b"exports.getSubscriptionAccess = onCall(";b=b"exports.claimFreeIsbnScan = onCall("
        print("CALLABLE_LAYOUT",idx.count(a),idx.count(b),b"requireApprovedSession,requireApprovedRecord" in idx,flush=True)
        if idx.count(a)==idx.count(b)==1:
            block=idx[idx.index(a):idx.index(b)]
            for ref in ["6ca32b2b40321f3c2b8443d27e0a868506c9dd30","e277160cadafbf1637e8e525f0e3ed48e9a92dab"]:
                old=git("show",ref+":functions/index.js")
                print("CALLABLE_BLOCK",ref,block==old[old.index(a):old.index(b)],flush=True)
    print("END",name,flush=True)
print("PASS read-only dependency reconciliation; no source, config or DB writes.")
