#!/usr/bin/env python3
"""Re-use the exact live dependency lock for new isolated Build 105 trigger."""
import hashlib,io,runpy,sys
from pathlib import Path
from zipfile import ZipFile
P="projects/thousandth-chapter-dev/locations/us-central1/functions/"
libs=runpy.run_path("scripts/update-invitation-source.py")
api,storage=libs["api"],libs["storage"]
def fetch(name):
    f=api("GET",P+name)
    assert f["state"]=="ACTIVE" and f["environment"]=="GEN_2" and f["buildConfig"]["entryPoint"]==name
    raw=storage("GET",api("POST",P+name+":generateDownloadUrl",{})["downloadUrl"])
    return f,ZipFile(io.BytesIO(raw))
def check_source(z):
    for name in ("index.js","access-revision.js","discovery.js","push.js","release-alerts.js","wishlist-projection.js","shared-changes.js","package.json"):
        assert z.read(name)==Path("functions-push",name).read_bytes(), "Unexpected deployed source: "+name
def verify_trigger():
    f,z=fetch("invalidateSubscriptionAccess")
    t=f["eventTrigger"]
    assert f["buildConfig"]["runtime"]=="nodejs22" and t["eventType"]=="google.cloud.firestore.document.v1.written" and t["retryPolicy"]=="RETRY_POLICY_RETRY"
    assert any(x["attribute"]=="document" and x["value"]=="subscriptionEntitlements/{uid}" and x["operator"]=="match-path-pattern" for x in t["eventFilters"])
    check_source(z)
    print("PASS active exact entitlement invalidation trigger, retry enabled.")
if sys.argv[1]=="lock":
    f,z=fetch("notifySharedBookPush")
    check_source(z)
    lock=z.read("package-lock.json")
    assert hashlib.sha256(lock).hexdigest()=="e71cf3967a83e1a99d3d001181a05e707163675b3339da0998b7c709d712b0f3", "Live package lock differs from audited lock"
    dest=Path("functions-push/package-lock.json")
    assert not dest.exists() or dest.read_bytes()==lock
    dest.write_bytes(lock)
    print("PASS restored exact existing dependency lock locally; no cloud changes.")
elif sys.argv[1]=="state":
    try:
        api("GET",P+"invalidateSubscriptionAccess")
    except RuntimeError as error:
        if str(error)!="Google Cloud GET returned HTTP 404":raise
        print("absent")
    else:
        verify_trigger()
        print("active")
elif sys.argv[1]=="verify":
    verify_trigger()
else:
    raise RuntimeError("Unknown action")
