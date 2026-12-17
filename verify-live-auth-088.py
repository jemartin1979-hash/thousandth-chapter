"""Read-only gate: real Firebase authenticated sessions, no grants or maintenance changes."""
import base64
import json
import os
import re
import sys
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError

PROJECT = "thousandth-chapter-dev"
CALL = f"https://us-central1-{PROJECT}.cloudfunctions.net/betaAdministration"
DOCS = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"

def read(url, token=None, data=None):
    headers={"Content-Type":"application/json"} if data is not None else {}
    if token: headers["Authorization"]="Bearer "+token
    body=json.dumps(data).encode() if data is not None else None
    try:
        with urlopen(Request(url, data=body, headers=headers), timeout=25) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        try: return error.code, json.load(error)
        except ValueError: return error.code, {}

def check(condition, message):
    if not condition: raise RuntimeError(message)

def admin(token=None):
    return read(CALL, token, {"data":{"action":"getMaintenance"}})

def denied(response):
    code, body=response
    return code in (401,403) and body.get("error",{}).get("status") in ("UNAUTHENTICATED","PERMISSION_DENIED")

check(denied(admin()), "Signed-out request was not rejected by live admin endpoint.")
check(denied(admin("invalid-session")), "Invalid session was not rejected by live admin endpoint.")
print("PASS live signed-out and invalid-session owner endpoint denial.")
code, data=read(DOCS+"/appConfig/maintenance")
check(code in (200,404),"Maintenance policy read failed.")
if code==200:
    check(data.get("fields",{}).get("enabled",{}).get("booleanValue") is not True,"Maintenance is enabled; release held.")
print("PASS maintenance is not enabled.")

if sys.argv[1:] == ["--beta-deferred-authenticated-check"]:
    print("DEFERRED by owner: authenticated owner and standard-tester end-to-end checks; not a PASS.")
    sys.exit(0)

owner=os.environ.pop("OWNER_SESSION","")
tester=os.environ.pop("TESTER_SESSION","")
check(owner and tester, "Live authenticated verification requires two current, existing approved user sessions; no upload attempted.")

def uid(token):
    try:
        piece=token.split(".")[1]
        claims=json.loads(base64.urlsafe_b64decode(piece+"="*((-len(piece))%4)))
        sub=claims.get("sub")
        check(claims.get("aud")==PROJECT and claims.get("exp",0)>time.time()+60 and isinstance(sub,str) and re.fullmatch(r"[A-Za-z0-9_-]+",sub),"Wrong, expired, or malformed session.")
        return sub
    except Exception:
        raise RuntimeError("Session is malformed or expired.") from None

owner_uid=uid(owner)
tester_uid=uid(tester)
check(owner_uid!=tester_uid,"Separate authenticated owner and tester accounts are required.")
# Firestore validates the Firebase ID token and the actual current approval.
for token, own, other in ((owner,owner_uid,tester_uid),(tester,tester_uid,owner_uid)):
    code, data=read(DOCS+"/approvedUsers/"+own,token)
    check(code==200 and data.get("fields",{}).get("enabled",{}).get("booleanValue") is True,"Current authenticated approval could not be confirmed.")
    code, data=read(DOCS+"/approvedUsers/"+other,token)
    check(code==403 and data.get("error",{}).get("status")=="PERMISSION_DENIED","Cross-account approval read was not denied.")
code,data=admin(owner)
result=data.get("result",{})
check(code==200 and isinstance(result,dict) and result.get("enabled") is False and isinstance(result.get("revision"),int),"Live owner authorization or disabled policy not verified.")
check(denied(admin(tester)),"Approved standard tester was not denied by owner-only endpoint.")
print("PASS live authorized owner, approved standard-user denial, cross-account access isolation; no writes.")
