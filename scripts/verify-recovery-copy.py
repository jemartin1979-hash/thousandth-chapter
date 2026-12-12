"""Read-only comparison of the TTC pre-release copy with the exact PITR source.

Run on the existing deployment identity. Do not export data or record identifiers.
No request may make changes. Errors are reduced to operation names and HTTP codes.
"""
import datetime
import hashlib
import json
import subprocess
import sys
import time
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError

PROJECT = "thousandth-chapter-dev"
SNAPSHOT = "2026-12-12T21:05:00Z"
CLONE = "ttc-rollback-12212-20261212"
SOURCE = "(default)"
ROOT = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/"
RULES = "https://firebaserules.googleapis.com/v1/projects/" + PROJECT
TOKEN = None


def read(url, public=False):
    global TOKEN
    if not public and TOKEN is None:
        TOKEN = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    req = Request(url, headers={} if public else {"Authorization": "Bearer " + TOKEN})
    try:
        with urlopen(req, timeout=45) as response:
            return response.status, json.load(response)
    except HTTPError as exc:
        try:
            data = json.load(exc).get("error", {})
        except Exception:
            data = {}
        message = str(data.get("message", "")).lower()
        reason = next((item for item in ("cloning", "being created", "being restored", "permission", "not ready", "index", "read time", "rules") if item in message), "other")
        if public:
            # These are anonymous requests on fixed paths only. Never print a response body or record.
            description = " ".join(message.split())[:260] if exc.code == 400 else reason
            print("Anonymous status", exc.code, data.get("status", "unknown"), description)
        return exc.code, {"reason": reason}


def collection(db, path):
    params = {"pageSize": 12}
    if db == SOURCE:
        params["readTime"] = SNAPSHOT
    hashes, sizes, enabled = {}, 0, set()
    for _ in range(1200):
        code, page = read(ROOT + db + "/documents/" + quote(path, safe="/") + "?" + urlencode(params))
        if code != 200:
            raise ValueError(f"Record comparison unavailable ({'source' if db == SOURCE else 'copy'}), HTTP {code}, " + str(page.get("reason")))
        for row in page.get("documents", []):
            key = row["name"].split("/")[-1]
            if key in hashes:
                raise ValueError("Duplicate record in response")
            fields = row.get("fields", {})
            if path == "approvedUsers" and fields.get("enabled", {}).get("booleanValue"):
                enabled.add(key)
            payload = json.dumps(fields, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
            hashes[key] = hashlib.sha256(payload).digest()
            sizes += len(payload)
        if not page.get("nextPageToken"):
            return hashes, sizes, enabled
        params["pageToken"] = page["nextPageToken"]
    raise ValueError("Verification exceeded its page budget")


def verify():
    print("Recovery timestamp UTC", SNAPSHOT)
    if datetime.datetime.now(datetime.timezone.utc) > datetime.datetime.fromisoformat(SNAPSHOT.replace("Z","+00:00")) + datetime.timedelta(days=7):
        raise ValueError("Source timestamp outside retention")
    code, info = read(ROOT + SOURCE)
    if code == 200:
        if info.get("pointInTimeRecoveryEnablement") != "POINT_IN_TIME_RECOVERY_ENABLED" or info.get("versionRetentionPeriod") != "604800s":
            raise ValueError("Point-in-time retention changed")
        print("Point-in-time protection:", info.get("pointInTimeRecoveryEnablement"),
              "window:", info.get("versionRetentionPeriod"))
    code, info = read(ROOT + CLONE)
    print("Copy metadata HTTP", code)
    if code == 200:
        if (info.get("sourceInfo", {}).get("pitrSnapshot", {}).get("snapshotTime") != SNAPSHOT or
                info.get("locationId") != "nam5"):
            raise ValueError("Copy origin or region changed")
        print("Copy region", info.get("locationId"), "source time",
              info.get("sourceInfo", {}).get("pitrSnapshot", {}).get("snapshotTime", "not provided"))
    code, response = read(ROOT + SOURCE + "/backupSchedules")
    print("Backup schedule lookup HTTP", code)
    if code == 200:
        daily = [s.get("retention") for s in response.get("backupSchedules", []) if "dailyRecurrence" in s]
        print("Daily schedule retention", daily)
    code, response = read("https://firestore.googleapis.com/v1/projects/" + PROJECT + "/locations/nam5/backups")
    if code == 200:
        states = [b.get("state") for b in response.get("backups", []) if b.get("database", "").endswith("/databases/(default)")]
        print("Daily backup states:", states)
    else:
        print("Backup inventory HTTP", code)
    # Only try the private database when Firestore can read a known config path.
    # Cloning a database is asynchronous and can return a failed precondition.
    for attempt in range(31):
        code, response = read(ROOT + CLONE + "/documents/appConfig?pageSize=1")
        if code == 200:
            break
        if attempt == 30 or code not in (400, 404, 409, 429, 500, 503):
            raise ValueError(f"Copy not ready, HTTP {code}, " + str(response.get("reason")))
        print("Waiting for the recovery database", code, response.get("reason"), flush=True)
        time.sleep(15)
    explicit_denial = True
    for path in ("appConfig/registration", "approvedUsers", "subscriptionEntitlements"):
        code, response = read(ROOT + CLONE + "/documents/" + path, public=True)
        if code < 400:
            raise ValueError("Anonymous request was not rejected, review the clone")
        if code not in (401, 403):
            explicit_denial = False
    if explicit_denial:
        print("Anonymous access denied on copy, including otherwise public registration config")
    else:
        print("All anonymous reads rejected. Checking the actual client policy separately.")
    code, release = read(RULES + "/releases/cloud.firestore/" + CLONE)
    if code == 200:
        name = release["rulesetName"]
        if not name.startswith("projects/" + PROJECT + "/rulesets/"):
            raise ValueError("Unexpected ruleset")
        status, response = read("https://firebaserules.googleapis.com/v1/" + name)
        if status != 200:
            raise ValueError("Cannot verify named ruleset")
        import re
        files = response["source"]["files"]
        if len(files) != 1:
            raise ValueError("Check named ruleset manually")
        source = re.sub(r"//[^\n]*", "", files[0]["content"])
        grants = re.findall(r"\ballow\b([^;]*);", source)
        if len(grants) != len(re.findall(r"\ballow\b", source)):
            raise ValueError("Unparsed named rules")
        if any(not re.search(r":\s*if\s+false\s*$", line) for line in grants):
            raise ValueError("Review named database rules")
        print("No client allow grants in copy rules")
    elif code == 404:
        print("No client rules release on named recovery database")
    else:
        raise ValueError(f"Named rules lookup HTTP {code}")
    total = 0
    def compare(path, label):
        nonlocal total
        source, size, enabled = collection(SOURCE, path)
        saved, saved_size, saved_enabled = collection(CLONE, path)
        if source != saved or size != saved_size or enabled != saved_enabled:
            raise ValueError("Copy mismatch: " + label)
        total += size
        return len(saved), enabled

    approved, users = compare("approvedUsers", "approvals")
    if len(users) != 6:
        raise ValueError("Review approved cohort changes")
    grants, _ = compare("subscriptionEntitlements", "plans")
    if grants != 6:
        raise ValueError("Review grant count")
    for path in ("appConfig", "betaTesterRoster", "billingPurchases", "invitations", "accessRequests"):
        compare(path, "enrollment and plan record")
    print("Matched all approval records:", approved, "active:", len(users), "plans:", grants)
    books, prefs = 0, 0
    for uid in sorted(users):
        if not uid or uid in (".","..") or "/" in uid:
            raise ValueError("Unexpected identifier")
        books += compare("users/" + uid + "/books", "books")[0]
        prefs += compare("users/" + uid + "/preferences", "preferences")[0]
    if not books or not prefs:
        raise ValueError("No library records found")
    print("Matched all fields and IDs for", books, "books and", prefs, "preference documents")
    print("Checked payload MiB (serialized fields, excludes indexes):", round(total/1048576, 2))
    print("PASS: recovery copy matches the point-in-time source for approved libraries")


if __name__ == "__main__":
    try:
        verify()
    except ValueError as exc:
        sys.exit(str(exc) if type(exc) == ValueError else "Review database response")
    except Exception as exc:
        sys.exit("Verification failed: " + type(exc).__name__)
