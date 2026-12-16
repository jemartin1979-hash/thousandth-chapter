import json, plistlib, re, sys
from pathlib import Path
kind, filename=sys.argv[1:]
p=Path(filename)
if kind=="android":
    data=json.loads(p.read_text())
    assert data["project_info"]["project_id"]=="thousandth-chapter-dev", "Wrong Firebase project"
    clients=[x for x in data.get("client",[]) if x.get("client_info",{}).get("android_client_info",{}).get("package_name")=="com.thethousandthchapter.app"]
    assert clients, "Missing official Play app registration"
    web=json.loads(Path("native/oauth.json").read_text())["webClientId"]
    assert any(o.get("client_type")==3 and o.get("client_id")==web for c in clients for o in c.get("oauth_client",[])), "Google web credential mismatch"
else:
    data=plistlib.loads(p.read_bytes())
    assert data["PROJECT_ID"]=="thousandth-chapter-dev", "Wrong Firebase project"
    assert data["BUNDLE_ID"]=="com.thethousandthchapter.app", "Wrong TestFlight application"
    client=data["CLIENT_ID"]
    assert re.fullmatch(r'[a-z0-9-]+\.apps\.googleusercontent\.com',client), "Missing Google iOS client"
    assert data["REVERSED_CLIENT_ID"]==".".join(reversed(client.split("."))), "Google callback mismatch"
print("PASS verified existing Firebase registration without disclosing configuration.")
