#!/usr/bin/env python3
"""Isolated TTC notification opt-out fix. No database, rules, account or token writes."""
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
PRIMARY = {
    "notifySharedBookPush": ("users/{uid}/books/{bookId}", "alerts.bookEvent(event"),
    "notifyLibraryConnectionPush": ("libraryConnectionsV1/{id}", "service().event(event)"),
    "trackLibraryAlertPreferences": ("users/{uid}/preferences/{preferenceId}", "goals.preferencesEvent(event)"),
    "deliverSharedBookDigests": (None, "goals.flush()"),
    "githubLibraryAlertTimer": (None, "goals.flush()"),
}
SECONDARY = {
    "notifyLoanWork": ("libraryLoanWorkV1/{id}", "service().deliverAlert"),
    "notifyNewTesterRequest": ("accessRequests/{id}", "service().deliverAlert"),
}
BASELINE = "2ec2737a9f1a7b312a2ed96b77693ce68210f181"
SOURCE = "functions-push/alert-channels.js"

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
    ensure(original.get("alert-channels.js") == old, "Deployed notification source differs from reviewed baseline")
    ensure(old != new, "Empty notification correction")
    result = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw)) as zin, zipfile.ZipFile(result, "w") as zout:
        for info in zin.infolist():
            value = b"" if info.is_dir() else zin.read(info)
            if info.filename.removeprefix("./") == "alert-channels.js" and not info.is_dir():
                value = new
            zout.writestr(info, value)
    after = unpack(result.getvalue())
    ensure(after.keys() == original.keys() and all(after[k] == (new if k == "alert-channels.js" else v) for k,v in original.items()),
           "Archive changed beyond alert-channels.js")
    return result.getvalue()

def self_test():
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("alert-channels.js", b"old")
        z.writestr("index.js", b"keep")
        z.writestr("package-lock.json", b"lock")
    data = rewrite(b.getvalue(), b"old", b"new")
    assert unpack(data) == {"alert-channels.js":b"new", "index.js":b"keep", "package-lock.json":b"lock"}
    try:
        rewrite(b.getvalue(), b"wrong", b"new")
    except RuntimeError:
        pass
    else:
        raise AssertionError("Mismatched live source was not rejected")
    print("PASS exact notification module replacement and fail-closed source mismatch")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--candidate-dir", type=Path)
    parser.add_argument("--group", choices=["primary","secondary"], default="primary")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    ensure(args.apply and args.candidate_dir, "Explicit --apply and exact candidate checkout required")
    TARGETS = PRIMARY if args.group=="primary" else SECONDARY
    ensure(os.environ.get("TTC_NOTIFICATION_HOTFIX_APPROVED") == "opt-out-2026-12-19", "Missing release authorization")
    repo = Path.cwd()
    candidate = args.candidate_dir.resolve()
    def git(*cmd, cwd=repo):
        return subprocess.check_output(["git", *cmd], cwd=cwd)
    commit = git("rev-parse","HEAD",cwd=candidate).decode().strip()
    ensure(commit == os.environ.get("GITHUB_SHA"), "Candidate changed")
    ensure(git("rev-parse","HEAD^",cwd=candidate).decode().strip() == BASELINE, "Candidate parent changed")
    ensure(git("diff","--name-only",BASELINE,commit,"--","functions-push").decode().splitlines()==[SOURCE],"Unexpected changed native-push source")
    old = git("show", BASELINE+":"+SOURCE)
    new = (candidate/SOURCE).read_bytes()
    ensure(new == git("show",commit+":"+SOURCE) and new != old, "Candidate code mismatch")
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
            ensure(trigger and trigger.get("eventType")=="google.cloud.firestore.document.v1.written" and len([x for x in filters if x.get("attribute")=="document" and x.get("value")==doc and x.get("operator")=="match-path-pattern"])==1,"Unexpected notification trigger: "+name)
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

    # Validate every live function + source before any source-update request.
    for name in TARGETS:
        fn=live(name)
        raw=source(name)
        items=unpack(raw)
        ensure(items.get("alert-channels.js") in (old,new),"Notification source differs from verified baseline: "+name)
        ensure(TARGETS[name][1].encode() in items.get("index.js",b"") and b"exports."+name.encode()+b"=" in items.get("index.js",b""),"Notification entry point differs: "+name)
        if items.get("alert-channels.js")==new:
            patched=raw
            already=True
        else:
            patched=rewrite(raw,old,new)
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
        print("PASS all scoped notification endpoints active on exact patched source. No rules, data migration or enforcement changes.")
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
