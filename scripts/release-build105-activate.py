#!/usr/bin/env python3
"""Build 105 narrow source-only activation; preserve existing cloud configuration."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import time
import zipfile

PROJECT = "thousandth-chapter-dev"
REGION = "us-central1"
TARGETS = {
    "notifySharedBookPush": ("users/{uid}/books/{bookId}", "goals.bookEvent(event)"),
    "notifyLibraryConnectionPush": ("libraryConnectionsV1/{id}", "discovery.connectionEvent(event)"),
    "trackLibraryAlertPreferences": ("users/{uid}/preferences/{preferenceId}", "discovery.preferenceEvent(event)"),
    "deliverSharedBookDigests": (None, "processDueAlerts"),
    "githubLibraryAlertTimer": (None, "processDueAlerts"),
}
BASELINE = "6ca32b2b40321f3c2b8443d27e0a868506c9dd30"
KNOWN = (BASELINE, "e974b477dfc714aeef7de2cf056c8854a6d47101", "2f32939581b2b1f92f13bd7f80df909683b3e06f", "1ca66a72d44c3229e385a1fd151d085928f333eb", "9f452c61fcf5f73145a74dba2d18729764346812", "762b5d8cdfadf5c4f20af4c538096b61eddae6ea", "a248b9491abd502239090f045cf404200a084147")
SOURCES = ("index.js", "push.js", "discovery.js", "shared-changes.js", "release-alerts.js", "wishlist-projection.js", "access-revision.js")

def ensure(condition, message):
    if not condition:
        raise RuntimeError(message)

def unpack(raw):
    ensure(len(raw) <= 100_000_000, "Unexpected source archive size")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        out = {}
        for info in archive.infolist():
            if info.is_dir():
                continue
            name = info.filename.removeprefix("./")
            ensure(name not in out and not name.startswith("/") and ".." not in name.split("/"), "Unexpected archive paths")
            out[name] = archive.read(info)
        return out

def rewrite(raw, old, new):
    original = unpack(raw)
    ensure(old.keys() == new.keys() and all(original.get(k) == v for k,v in old.items()), "Deployed source differs from reviewed baseline")
    result = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw)) as zin, zipfile.ZipFile(result, "w") as zout:
        for info in zin.infolist():
            name = info.filename.removeprefix("./")
            value = b"" if info.is_dir() else zin.read(info)
            if not info.is_dir() and name in new:
                value = new[name]
            zout.writestr(info, value)
        for name,value in new.items():
            if name not in original:
                zout.writestr(name,value)
    after = unpack(result.getvalue())
    ensure(after=={**original,**new}, "Archive changed beyond reviewed sources")
    return result.getvalue()

def self_test():
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("index.js", b"old")
        z.writestr("push.js", b"old2")
        z.writestr("package-lock.json", b"lock")
    old={"index.js":b"old","push.js":b"old2"}
    new={"index.js":b"new","push.js":b"new2"}
    assert unpack(rewrite(b.getvalue(),old,new)) == {**new,"package-lock.json":b"lock"}
    try:
        rewrite(b.getvalue(),{**old,"index.js":b"wrong"},new)
    except RuntimeError:
        pass
    else:
        raise AssertionError("Mismatched live source was not rejected")
    print("PASS exact approved source replacement and fail-closed source mismatch")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--candidate-dir", type=Path)
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    ensure(args.apply and args.candidate_dir, "Explicit --apply and exact candidate checkout required")
    ensure(os.environ.get("TTC_BUILD105_ACTIVATE_APPROVED") == "build105-verified-2026-12-18", "Missing release authorization")
    repo = Path.cwd()
    candidate = args.candidate_dir.resolve()
    def git(*cmd, cwd=repo):
        return subprocess.check_output(["git", *cmd], cwd=cwd)
    commit=git("rev-parse","HEAD",cwd=candidate).decode().strip()
    ensure(commit==os.environ.get("GITHUB_SHA"), "Candidate changed")
    ensure(git("rev-parse","HEAD^",cwd=candidate).decode().strip()=="17d54bb9b46465fae5ca0307cc50336804ca2370", "Candidate parent changed")
    ensure(not git("diff","--name-only","e277160cadafbf1637e8e525f0e3ed48e9a92dab",commit,"--","functions-push").strip(),"Reviewed source changed after audit")
    changed=git("diff","--name-only",BASELINE,commit,"--","functions-push").decode().splitlines()
    ensure(set(changed)=={"functions-push/"+n for n in SOURCES if n!="shared-changes.js"}, "Unexpected changed function sources")
    new={n:(candidate/"functions-push"/n).read_bytes() for n in SOURCES}
    ensure(all(new[n]==git("show",commit+":functions-push/"+n) for n in SOURCES),"Candidate source mismatch")
    def known(ref,name):
        proc=subprocess.run(["git","show",ref+":functions-push/"+name],cwd=repo,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
        return proc.stdout if proc.returncode==0 else None
    libs = runpy.run_path(str(repo/"scripts/update-invitation-source.py"))
    api, storage, config_hash = (libs[k] for k in ("api","storage","config_hash"))
    project_number = subprocess.check_output(["gcloud","projects","describe",PROJECT,"--format=value(projectNumber)"],text=True).strip()
    ensure(project_number == "409262482559", "Wrong cloud project")
    location = f"projects/{PROJECT}/locations/{REGION}"
    def path(name):
        return location+"/functions/"+name
    def live(name):
        f=api("GET",path(name))
        config=f.get("serviceConfig",{})
        build=f.get("buildConfig",{})
        trigger=f.get("eventTrigger")
        expected_names = {path(name),f"projects/409262482559/locations/{REGION}/functions/{name}"}
        ensure(f.get("name") in expected_names and f.get("state")=="ACTIVE" and f.get("environment")=="GEN_2" and build.get("entryPoint")==name and build.get("runtime")=="nodejs22","Unexpected live function identity: "+name)
        ensure(config.get("revision") and config.get("serviceAccountEmail") and config.get("allTrafficOnLatestRevision") is True,"Unexpected live service configuration: "+name)
        doc,_=TARGETS[name]
        if doc:
            filters=(trigger or {}).get("eventFilters",[])
            ensure(trigger and trigger.get("eventType")=="google.cloud.firestore.document.v1.written" and len([x for x in filters if x.get("attribute")=="document" and x.get("value")==doc and x.get("operator")=="match-path-pattern"])==1,"Unexpected book/preferences trigger: "+name)
        else:
            ensure(not trigger,"Unexpected worker trigger: "+name)
        return f
    def source(name):
        info=api("POST",path(name)+":generateDownloadUrl",{})
        return storage("GET",info["downloadUrl"])
    def identity(fn):
        return (fn["serviceConfig"]["revision"],fn.get("updateTime"),config_hash(fn))
    def stage(name,fn,raw):
        upload=api("POST",location+"/functions:generateUploadUrl",{"environment":"GEN_2",**({"kmsKeyName":fn["kmsKeyName"]} if fn.get("kmsKeyName") else {})})
        storage("PUT",upload["uploadUrl"],raw)
        return upload["storageSource"]
    saved={}
    dependencies=("live-work.js","alert-channels.js","milestones.js","run-alert-work.js")
    # The live read-only audit matched the one older worker dependency to this
    # exact historical source. Roll forward its already reviewed milestone fix
    # only in the one stale function archive, preserving all other files.
    audited_revisions = {
        "notifySharedBookPush": "notifysharedbookpush-00032-duv",
        "notifyLibraryConnectionPush": "notifylibraryconnectionpush-00030-hed",
        "trackLibraryAlertPreferences": "tracklibraryalertpreferences-00027-dam",
        "deliverSharedBookDigests": "deliversharedbookdigests-00026-cug",
        "githubLibraryAlertTimer": "githublibraryalerttimer-00026-lom",
    }
    audited_milestone = known("bcedb7015007bf47e4962d1cf3b16bc34f5e04a9","milestones.js")
    ensure(audited_milestone is not None and hashlib.sha256(audited_milestone).hexdigest()=="7a0ce9ccc179ba2bd36f7e0ea950ca17bf26acdd35fcdb53cc14127e96c53883","Audited historical milestone source not verified")
    milestone = (candidate/"functions-push/milestones.js").read_bytes()
    ensure(hashlib.sha256(milestone).hexdigest()=="783dd91270b70521126acf3bb4466c630b8e8edf37805bd93451a137e82323dc","Approved milestone source changed")
    # Match every affected live source file to a known exact deployed git snapshot.
    # Do not accept arbitrary live changes or overwrite unknown dependencies.
    for name in TARGETS:
        fn=live(name)
        raw=source(name)
        items=unpack(raw)
        ensure(TARGETS[name][1].encode() in items.get("index.js",b"") and b"exports."+name.encode()+b"=" in items.get("index.js",b""),"Unexpected source entry: "+name)
        ensure(fn["serviceConfig"]["revision"]==audited_revisions[name],"Live function revision changed since reconciliation: "+name)
        target_new={**new,**({"milestones.js":milestone} if name=="notifyLibraryConnectionPush" else {})}
        if all(items.get(n)==v for n,v in target_new.items()):
            patched=raw
            already=True
        else:
            matches=[ref for ref in KNOWN if all(items.get(n)==known(ref,n) for n in SOURCES)]
            ensure(matches, "Live source not an exact reviewed baseline: "+name)
            for n in dependencies:
                expected=(candidate/"functions-push"/n).read_bytes()
                if name=="notifyLibraryConnectionPush" and n=="milestones.js":
                    ensure(items.get(n)==audited_milestone,"Live stale milestone no longer matches audited source")
                else:
                    ensure(items.get(n)==expected,"Reviewed worker dependency differs: "+name+" "+n)
            old={n:items.get(n) for n in target_new}
            patched=rewrite(raw,old,target_new)
            already=False
        ensure(identity(live(name))==identity(fn),"Live function changed during preflight: "+name)
        saved[name]={"fn":fn,"original":raw,"patched":patched,"already":already}
        print("VERIFIED live source/config:",name,"already updated" if already else "ready",flush=True)
    # Prepare each upload, then re-check every active revision before patching.
    for name,v in saved.items():
        if not v["already"]:
            v["staged"]=stage(name,v["fn"],v["patched"])
            # Preserve the original approved archive for rollback without uploading it to CI artifacts.
            v["rollback"]=stage(name,v["fn"],v["original"])
    for name,v in saved.items():
        ensure(identity(live(name))==identity(v["fn"]),"Live function changed while staging: "+name)
    operations={}
    # Submit exact source-only updates; no rules, users, IAM, service config or database operation.
    def patch(name,fn,storage_source):
        body={"name":fn["name"],"buildConfig":{"source":{"storageSource":storage_source}}}
        operation=api("PATCH",path(name)+"?updateMask=buildConfig.source",body)
        op=operation["name"]
        ensure(op.startswith(location+"/operations/") or op.startswith("projects/409262482559/locations/us-central1/operations/"),"Unexpected operation path")
        return op
    submit_error=None
    for name,v in saved.items():
        if v["already"]:
            continue
        try:
            ensure(identity(live(name))==identity(v["fn"]),"Function changed before update: "+name)
            operations[name]=patch(name,v["fn"],v["staged"])
            print("Submitted source-only update:",name,flush=True)
        except Exception as exc:
            submit_error=type(exc).__name__
            print("Stopped additional submissions; awaiting known operations.",flush=True)
            break
    def await_all(ops):
        pending=dict(ops)
        failures=set()
        for _ in range(120):
            if not pending:
                return failures
            for name,op in list(pending.items()):
                status=api("GET",op)
                if status.get("done"):
                    if status.get("error"):
                        failures.add(name)
                    del pending[name]
                    print("Operation completed:",name,"FAILED" if name in failures else "OK",flush=True)
            if pending:
                time.sleep(10)
        raise RuntimeError("Cloud update still processing. Inspect operations before any retry or rollback.")
    failures=await_all(operations)
    verified={}
    for name,v in saved.items():
        fn=live(name)
        actual=unpack(source(name))
        ensure(config_hash(fn)==config_hash(v["fn"]),"Function configuration changed unexpectedly; inspect before any further updates: "+name)
        if actual==unpack(v["patched"]) and (v["already"] or identity(fn)!=identity(v["fn"])):
            verified[name]=fn
            print("VERIFIED active patched source and unchanged function configuration:",name,flush=True)
        elif actual!=unpack(v["original"]):
            raise RuntimeError("Unexpected live source; inspect before any further updates: "+name)
    if not failures and not submit_error and len(verified)==len(TARGETS):
        print("PASS all reviewed alert endpoints ACTIVE on exact patched source. No rules, data migration or enforcement changes.")
        return
    # If an operation definitively failed, reverse only our verified successful updates.
    # If submission or operation status is uncertain, do not risk racing an in-flight update.
    ensure(not submit_error,"Source submission uncertain; inspect active operations before retry or rollback.")
    rollback={}
    for name,fn in verified.items():
        v=saved[name]
        if v["already"]:
            continue
        ensure(identity(live(name))==identity(fn),"Function changed before rollback: "+name)
        rollback[name]=patch(name,fn,v["rollback"])
    errors=await_all(rollback)
    for name in rollback:
        ensure(config_hash(live(name))==config_hash(saved[name]["fn"]) and unpack(source(name))==unpack(saved[name]["original"]),"Rollback not verified: "+name)
    ensure(not errors,"Rollback operation failed; inspect live revisions")
    raise RuntimeError("Source rollout did not fully succeed. Any verified successful updates were rolled back.")
if __name__=="__main__":
    main()
