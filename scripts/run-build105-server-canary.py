#!/usr/bin/env python3
"""One-run, signed workflow canary using the existing server runtime. Always restore exact archive."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

PROJECT="thousandth-chapter-dev"
LOCATION=f"projects/{PROJECT}/locations/us-central1"
TARGET=LOCATION+"/functions/githubLibraryAlertTimer"
URL="https://us-central1-thousandth-chapter-dev.cloudfunctions.net/githubLibraryAlertTimer"
AUDIENCE=URL+"/build105-canary"
BASELINE="e277160cadafbf1637e8e525f0e3ed48e9a92dab"
PRIOR="cbe183a795f8ab89c198615c3ab3dc7044e55990"
def ensure(condition,message):
    if not condition:raise RuntimeError(message)
def git(*args):
    return subprocess.check_output(["git",*args]).decode().strip()
def unpack(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        out={}
        for item in z.infolist():
            if item.is_dir():continue
            name=item.filename.removeprefix("./")
            ensure(name not in out and not name.startswith("/") and ".." not in name.split("/"),"Unexpected archive path")
            out[name]=z.read(item)
        return out
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):return None
def http(req,timeout):
    return urllib.request.build_opener(NoRedirect).open(req,timeout=timeout)
def oidc():
    url=os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
    parts=urllib.parse.urlsplit(url)
    ensure(parts.scheme=="https" and parts.hostname.endswith(".actions.githubusercontent.com"),"Unexpected GitHub token issuer")
    qs=urllib.parse.parse_qsl(parts.query,keep_blank_values=True)
    qs=[(k,v) for k,v in qs if k!="audience"]+[("audience",AUDIENCE)]
    url=urllib.parse.urlunsplit((parts.scheme,parts.netloc,parts.path,urllib.parse.urlencode(qs),""))
    req=urllib.request.Request(url,headers={"Authorization":"Bearer "+os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
    with http(req,30) as r:return json.load(r)["value"]
def invoke(action,token=None,body=b"",timeout=290):
    headers={"x-ttc-build105-canary":action,"Content-Type":"application/octet-stream"}
    if token:headers["Authorization"]="Bearer "+token
    req=urllib.request.Request(URL,data=body,headers=headers,method="POST")
    try:
        with http(req,timeout) as r:return r.status
    except urllib.error.HTTPError as e:return e.code
def absent(uid):
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    for collection in ("approvedUsers","subscriptionEntitlements"):
        url=f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/{collection}/{uid}"
        req=urllib.request.Request(url,headers={"Authorization":"Bearer "+token})
        try:
            with http(req,30) as r:raise RuntimeError("Synthetic record still exists: "+collection)
        except urllib.error.HTTPError as e:
            ensure(e.code==404,"Synthetic absence read returned HTTP "+str(e.code))
    print("VERIFIED both synthetic records absent using independent read-only identity.",flush=True)
def main():
    ensure(os.environ.get("TTC_BUILD105_SERVER_CANARY")=="one-run-synthetic-only","Explicit canary authorization required")
    sha=git("rev-parse","HEAD")
    ensure(sha==os.environ["GITHUB_SHA"] and git("rev-parse","HEAD^")==PRIOR,"Unexpected source revision")
    ensure(not git("diff","--name-only",BASELINE,sha,"--","functions","functions-push","functions-account","functions-billing","functions-pricing","firestore.subscriptions.rules","firebase.push.json"),"Released application/backend source changed")
    expected={"sha":sha,"runId":os.environ["GITHUB_RUN_ID"],"attempt":os.environ["GITHUB_RUN_ATTEMPT"]}
    ensure(re.fullmatch(r"[a-f0-9]{40}",sha) and all(re.fullmatch(r"[0-9]+",expected[name]) for name in ("runId","attempt")),"Unexpected run identity")
    tag=hashlib.sha256((sha+":"+expected["runId"]+":"+expected["attempt"]).encode()).hexdigest()
    uid="ttc-build105-canary-"+tag[:48]
    libs=runpy.run_path("scripts/update-invitation-source.py")
    api,storage,config_hash=(libs[k] for k in ("api","storage","config_hash"))
    ensure(subprocess.check_output(["gcloud","projects","describe",PROJECT,"--format=value(projectNumber)"],text=True).strip()=="409262482559","Wrong project")
    def live():
        f=api("GET",TARGET)
        ensure(f["state"]=="ACTIVE" and f["environment"]=="GEN_2" and f["buildConfig"]["entryPoint"]=="githubLibraryAlertTimer" and f["buildConfig"]["runtime"]=="nodejs22" and not f.get("eventTrigger") and f["serviceConfig"]["allTrafficOnLatestRevision"] is True,"Unexpected timer identity")
        return f
    def download():
        return storage("GET",api("POST",TARGET+":generateDownloadUrl",{})["downloadUrl"])
    def identity(f):
        return f["serviceConfig"]["revision"],f["updateTime"],config_hash(f)
    def stage(raw,f):
        u=api("POST",LOCATION+"/functions:generateUploadUrl",{"environment":"GEN_2",**({"kmsKeyName":f["kmsKeyName"]} if f.get("kmsKeyName") else {})})
        storage("PUT",u["uploadUrl"],raw)
        return u["storageSource"]
    def patch(f,src):
        p=api("PATCH",TARGET+"?updateMask=buildConfig.source",{"name":f["name"],"buildConfig":{"source":{"storageSource":src}}})
        op=p["name"]
        ensure(op.startswith(LOCATION+"/operations/") or op.startswith("projects/409262482559/locations/us-central1/operations/"),"Unexpected operation")
        for _ in range(120):
            r=api("GET",op)
            if r.get("done"):
                ensure(not r.get("error"),"Source update operation failed")
                return
            time.sleep(10)
        raise RuntimeError("Source update still processing; inspect before retry")
    original_fn=live()
    original_raw=download()
    original=unpack(original_raw)
    for name in ("index.js","github-alert-timer.js","access-revision.js","discovery.js","push.js","release-alerts.js","wishlist-projection.js","shared-changes.js","package.json"):
        ensure(original.get(name)==Path("functions-push",name).read_bytes(),"Live timer differs from reviewed source: "+name)
    ensure("build105-live-canary.js" not in original,"Temporary canary already exists")
    idx=original["index.js"]
    start=b"exports.githubLibraryAlertTimer=onRequest({...workerOptions,invoker:'public'},githubAlertTimer("
    stop=b"}));"
    ensure(idx.count(start)==1,"Unexpected timer export layout")
    tail=idx[idx.index(start):]
    ensure(tail.rstrip().endswith(stop),"Unexpected timer export ending")
    # Wrap only the existing handler; preserve the normal scheduled/release/cleanup handler.
    prefix=idx[:idx.index(start)]
    wrapped=tail.replace(start,b"exports.githubLibraryAlertTimer=onRequest({...workerOptions,invoker:'public'},require('./build105-live-canary').wrapCanary(githubAlertTimer(",1)
    i=wrapped.rfind(stop)
    wrapper_end=b"}),{getDb:getFirestore,getAuth,project:()=>process.env.GCLOUD_PROJECT,expected:"+json.dumps(expected,separators=(",",":")).encode()+b"}));"
    wrapped=wrapped[:i]+wrapper_end+wrapped[i+len(stop):]
    new_idx=prefix+wrapped
    new_module=Path("scripts/build105-live-canary-wrapper.js").read_bytes()
    # Check syntax of the generated exact temporary handler before uploading.
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        Path(d,"index.js").write_bytes(new_idx)
        Path(d,"build105-live-canary.js").write_bytes(new_module)
        for f in ("index.js","build105-live-canary.js"):
            subprocess.run(["node","--check",str(Path(d,f))],check=True)
    temp=io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(original_raw)) as zin,zipfile.ZipFile(temp,"w",zipfile.ZIP_DEFLATED) as zout:
        for info in zin.infolist():
            data=b"" if info.is_dir() else zin.read(info)
            if info.filename.removeprefix("./")=="index.js":data=new_idx
            zout.writestr(info,data)
        zout.writestr("build105-live-canary.js",new_module)
    temp_raw=temp.getvalue()
    temporary={**original,"index.js":new_idx,"build105-live-canary.js":new_module}
    ensure(unpack(temp_raw)==temporary,"Unexpected archive change beyond two canary files")
    absent(uid)
    staged=stage(temp_raw,original_fn)
    rollback=stage(original_raw,original_fn)
    ensure(identity(live())==identity(original_fn),"Live worker changed during preflight")
    # Stop on unexpected or uncertain revisions. Always restore the known original
    # if the temporary source is verified active, even when the canary fails.
    canary_pass=False
    failure=None
    try:
        patch(original_fn,staged)
        active=live()
        ensure(config_hash(active)==config_hash(original_fn) and unpack(download())==temporary,"Temporary source or config differs")
        print("VERIFIED temporary one-run canary source active; configuration unchanged.",flush=True)
        ensure(invoke("one-run")==401,"Unauthenticated canary was not rejected")
        token=oidc()
        ensure(invoke("one-run",token,b"unexpected")==400,"Nonempty canary input was not rejected")
        started=time.monotonic()
        try:
            status=invoke("one-run",token)
        except (OSError,TimeoutError):
            # Wait for the maximum existing function timeout before cleanup.
            time.sleep(max(0,310-(time.monotonic()-started)))
            status=0
        if status!=204:
            ensure(invoke("cleanup",oidc())==204,"Server-side synthetic cleanup failed")
            absent(uid)
            raise RuntimeError("Server-runtime live canary failed, HTTP "+str(status))
        absent(uid)
        canary_pass=True
        print("PASS live access revision changed on grant/revoke; disabled approval remained protected; synthetic data removed.",flush=True)
    except Exception as exc:
        failure=exc
    finally:
        current=live()
        actual=unpack(download())
        ensure(config_hash(current)==config_hash(original_fn),"Worker configuration changed unexpectedly; inspect immediately")
        if actual==temporary:
            patch(current,rollback)
        elif actual!=original:
            raise RuntimeError("Unexpected live timer archive; inspect before restoring")
        ensure(unpack(download())==original and config_hash(live())==config_hash(original_fn),"Original source restoration not verified")
        print("VERIFIED original live timer source restored exactly; no temporary canary code remains.",flush=True)
    if failure:raise failure
    ensure(canary_pass,"Canary did not pass")
    print("PASS Build 105 all live canary and cleanup gates.",flush=True)
if __name__=="__main__":main()
