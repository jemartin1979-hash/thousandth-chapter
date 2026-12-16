"""Read-only, aggregate TTC beta readiness checks. Never print document contents or IDs."""
import datetime as dt
import os
import urllib.error
import urllib.parse
import urllib.request
import json
from collections import Counter
project = "thousandth-chapter-dev"
root = "projects/"+project+"/databases/(default)/documents"
firestore = "https://firestore.googleapis.com/v1/"+root
try:
    from google.oauth2 import service_account
    from google.auth.transport.requests import Request
    credential=service_account.Credentials.from_service_account_file(os.environ["GOOGLE_APPLICATION_CREDENTIALS"],scopes=["https://www.googleapis.com/auth/cloud-platform"])
    credential.refresh(Request())
    if not credential.token: raise RuntimeError("Missing token")
except Exception as exc:
    print(json.dumps({"authentication":"unverified","error_type":type(exc).__name__}))
    raise SystemExit(1)
headers = {"Authorization":"Bearer "+credential.token,"Content-Type":"application/json"}
def request(url, data=None):
    try:
        req = urllib.request.Request(url,headers=headers,data=None if data is None else json.dumps(data).encode())
        with urllib.request.urlopen(req, timeout=40) as result:
            return json.loads(result.read())
    except urllib.error.HTTPError as e:
        raise RuntimeError("HTTP "+str(e.code)) from None
    except Exception:
        raise RuntimeError("Request or response unavailable") from None

def field(doc, key):
    value = doc.get("fields", {}).get(key, {})
    if "integerValue" in value:
        return int(value["integerValue"])
    return value.get("booleanValue",value.get("stringValue"))

def accounts():
    enabled = []
    count = 0
    token = None
    for _ in range(20):
        query = [("pageSize",100),("mask.fieldPaths","enabled")]
        if token: query.append(("pageToken",token))
        result = request(firestore+"/approvedUsers?"+urllib.parse.urlencode(query))
        for doc in result.get("documents",[]):
            count += 1
            if field(doc,"enabled") is True:
                uid = doc["name"].rsplit("/",1)[-1]
                enabled.append(root+"/subscriptionEntitlements/"+uid)
        token = result.get("nextPageToken")
        if not token: break
    else: raise RuntimeError("More than 2,000 approvals; bounded check stopped")
    metrics = Counter()
    now = int(dt.datetime.now(dt.timezone.utc).timestamp()*1000)
    for offset in range(0,len(enabled),100):
        batch = enabled[offset:offset+100]
        reply = request(firestore+":batchGet",{"documents":batch,"mask":{"fieldPaths":["plan","store","environment","source","revoked","paidThroughMs"]}})
        if not isinstance(reply,list) or len(reply)!=len(batch):
            raise RuntimeError("Incomplete entitlement response")
        for item in reply:
            if "missing" in item:
                metrics["missing_entitlement"] += 1
                continue
            doc = item.get("found",{})
            plan,store,env,source,revoked,paid = [field(doc,k) for k in ("plan","store","environment","source","revoked","paidThroughMs")]
            tester = store=="ttc-beta" and env=="production" and plan=="lifetime" and source=="billing"
            paid_active = store in ("app-store","google-play") and env=="production" and plan in ("monthly","annual","lifetime") and (plan=="lifetime" or isinstance(paid,int) and paid>now)
            if revoked is False and tester: metrics["beta_lifetime"] += 1
            elif revoked is False and paid_active: metrics["paid_premium"] += 1
            else: metrics["noneligible_or_expired"] += 1
    print(json.dumps({"approval_records":count,"enabled_approvals":len(enabled),"beta_lifetime":metrics["beta_lifetime"],"paid_premium":metrics["paid_premium"],"missing_entitlement":metrics["missing_entitlement"],"noneligible_or_expired":metrics["noneligible_or_expired"],"all_approved_cloud_eligible":len(enabled)>0 and metrics["beta_lifetime"]+metrics["paid_premium"]==len(enabled)}))
def feed():
    d=request(firestore+"/appConfig/bookChangesV1?"+urllib.parse.urlencode([("mask.fieldPaths","enabled"),("mask.fieldPaths","epoch")]))
    print(json.dumps({"book_change_feed_enabled":field(d,"enabled") is True,"feed_epoch_present":isinstance(field(d,"epoch"),str) and bool(field(d,"epoch"))}))
def rules():
    r=request("https://firebaserules.googleapis.com/v1/projects/"+project+"/releases/cloud.firestore")
    print(json.dumps({"deployed_firestore_rules_release_present":bool(r.get("rulesetName"))}))
def reads():
    end=dt.datetime.now(dt.timezone.utc)-dt.timedelta(minutes=5)
    start=end-dt.timedelta(hours=24)
    def iso(d): return d.isoformat(timespec="seconds").replace("+00:00","Z")
    query={"filter":'metric.type = "firestore.googleapis.com/document/read_count"',"interval.startTime":iso(start),"interval.endTime":iso(end),"aggregation.alignmentPeriod":"3600s","aggregation.perSeriesAligner":"ALIGN_SUM","aggregation.crossSeriesReducer":"REDUCE_SUM","view":"FULL","pageSize":100}
    result=request("https://monitoring.googleapis.com/v3/projects/"+project+"/timeSeries?"+urllib.parse.urlencode(query))
    points=[p for ts in result.get("timeSeries",[]) for p in ts.get("points",[])]
    if not points:
        print(json.dumps({"read_metrics":"no returned samples"}))
        return
    values=[int(p["value"]["int64Value"]) for p in points]
    print(json.dumps({"read_metric_window_hours":24,"document_reads_metric_total":sum(values),"hourly_sample_count":len(values),"current_beta_baseline_only":True}))
for name,fn in [("approved_accounts",accounts),("book_change_feed",feed),("rules_release",rules),("read_metrics",reads)]:
    try: fn()
    except Exception as e:
        print(json.dumps({"check":name,"status":"unverified","reason":str(e) if isinstance(e,RuntimeError) else "Unexpected response format"}))
