#!/usr/bin/env python3
"""Isolated TTC event fanout read-efficiency source update. No database/rules writes."""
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
TARGETS = {"getSubscriptionAccess": (None, "exports.getSubscriptionAccess = onCall(")}
BASELINE = "6ca32b2b40321f3c2b8443d27e0a868506c9dd30"
SOURCES = ("index.js",)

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
    ensure(old.keys() == new.keys() and all(original.get(k) == v for k,v in old.items()), "Deployed fanout source differs from reviewed baseline")
    ensure(all(old[k] != new[k] for k in old), "Empty source correction")
    result = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw)) as zin, zipfile.ZipFile(result, "w") as zout:
        for info in zin.infolist():
            name = info.filename.removeprefix("./")
            value = b"" if info.is_dir() else zin.read(info)
            if not info.is_dir() and name in new:
                value = new[name]
            zout.writestr(info, value)
    after = unpack(result.getvalue())
    ensure(after.keys() == original.keys() and all(after[k] == new.get(k,v) for k,v in original.items()), "Archive changed beyond reviewed fanout sources")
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
    ensure(os.environ.get("TTC_BUILD105_SIGNAL_APPROVED") == "build105-signal-canary-verified", "Missing release authorization")
    repo = Path.cwd()
    candidate = args.candidate_dir.resolve()
    def git(*cmd, cwd=repo):
        return subprocess.check_output(["git", *cmd], cwd=cwd)
    commit=git("rev-parse","HEAD",cwd=candidate).decode().strip()
    ensure(commit==os.environ.get("GITHUB_SHA"), "Candidate changed")
    ensure(git("rev-parse","HEAD^",cwd=candidate).decode().strip()=="622b89d09667a501a69b9ad9070bc9f76a3f1432", "Candidate parent changed")
    ensure(not git("diff","--name-only","e277160cadafbf1637e8e525f0e3ed48e9a92dab",commit,"--","functions").strip(),"Reviewed callable changed after audit")
    changed=git("diff","--name-only",BASELINE,commit,"--","functions").decode().splitlines()
    ensure(changed==["functions/index.js"], "Unexpected changed callable sources")
    old_source=git("show",BASELINE+":functions/index.js")
    new_source=(candidate/"functions/index.js").read_bytes()
    start=b"exports.getSubscriptionAccess = onCall("
    end=b"exports.claimFreeIsbnScan = onCall("
    def block(data):
        ensure(data.count(start)==data.count(end)==1,"Unknown subscription callable source layout")
        return data[data.index(start):data.index(end)]
    old_block=block(old_source)
    new_block=block(new_source)
    # Source archive patch below substitutes only the exact reviewed callable.
    # The reviewed candidate contains one additional terminal LF, not a runtime change.
    reviewed=old_source.replace(old_block,new_block)
    ensure(new_source==reviewed or new_source==reviewed+b"\n","Unreviewed callable changes")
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
    for name in TARGETS:
        fn=live(name)
        ensure(fn["serviceConfig"]["revision"]=="getsubscriptionaccess-00014-kot","Live callable changed after read-only audit")
        raw=source(name)
        items=unpack(raw)
        index=items["index.js"]
        ensure(b"requireApprovedSession,requireApprovedRecord" in index,"Missing reviewed approval helper")
        for n in ("live-session.js","free-scan-usage.js","subscription-access.js"):
            ensure(items.get(n)==(candidate/"functions"/n).read_bytes(),"Live callable dependency differs: "+n)
        if block(index)==new_block:
            patched=raw
            already=True
        else:
            ensure(block(index)==old_block,"Live access callable differs from reviewed baseline")
            new_index=index.replace(old_block,new_block)
            patched=rewrite(raw,{"index.js":index},{"index.js":new_index})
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
        print("PASS getSubscriptionAccess ACTIVE on exact capability response; rules unchanged. No rules, data migration or enforcement changes.")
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
