"""Recover a named development mail function source update after a Firebase CLI secret metadata lookup fails.

Run "capture BASELINE" before the usual named Firebase deploy. Only on failure run
"recover BASELINE FIREBASE_LOG" from the same checkout/job with the same WIF credentials.
Both paths are local files in RUNNER_TEMP. No credentials or service environment values are logged.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

PROJECT = "thousandth-chapter-dev"
LOCATION = f"projects/{PROJECT}/locations/us-central1"
MAIL_ENDPOINTS = ("sendInvitation", "libraryConnections", "notifyAdminIssue", "notifyAccountApproval", "submitFeedback",
                  "sendAccountEmail", "notifyAccessRequest", "notifyInvitationResponse", "notifyAdminEmailLimit")
FUNCTION = f"{LOCATION}/functions/sendInvitation"
ALLOWED_PROJECTS = {PROJECT, "409262482559"}
API = "https://cloudfunctions.googleapis.com/v2/"


def ensure(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def command(*args):
    return subprocess.check_output(args, stderr=subprocess.DEVNULL)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def request(method, url, body=None, headers=None):
    req = urllib.request.Request(url, data=body, headers=headers or {}, method=method)
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=60) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"Google Cloud {method} returned HTTP {error.code}") from None
    except urllib.error.URLError:
        raise RuntimeError(f"Network error during Google Cloud {method}") from None


def api(method, path, data=None):
    token = command("gcloud", "auth", "print-access-token").decode().strip()
    body = json.dumps(data).encode() if data is not None else None
    headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
    return json.loads(request(method, API + path, body, headers))


def storage(method, url, body=None):
    parts = urllib.parse.urlsplit(url)
    ensure(parts.scheme == "https" and (parts.hostname == "storage.googleapis.com" or
           (parts.hostname or "").endswith(".storage.googleapis.com")),
           "Google Cloud returned an unexpected storage destination")
    return request(method, url, body, {"Content-Type": "application/zip"} if body is not None else {})


def live():
    result = api("GET", FUNCTION)
    endpoint = FUNCTION.rsplit('/', 1)[1]
    ensure(endpoint in MAIL_ENDPOINTS, "Expected a named development mail endpoint")
    expected = {f"projects/{project}/locations/us-central1/functions/{endpoint}" for project in ALLOWED_PROJECTS}
    build = result.get("buildConfig", {})
    service = result.get("serviceConfig", {})
    trigger = result.get("eventTrigger")
    if endpoint == "notifyAdminIssue":
        ensure(trigger and trigger.get("eventType") == "google.cloud.firestore.document.v1.written" and
               any(f.get("attribute") == "document" and f.get("value") == "adminEmailIssues/{issue}" and
                   f.get("operator") == "match-path-pattern" for f in trigger.get("eventFilters", [])),
               "Existing optional email delivery trigger does not match adminEmailIssues/{issue}")
    elif endpoint == "notifyAccountApproval":
        filters = trigger.get("eventFilters") if isinstance(trigger, dict) else None
        ensure(isinstance(filters, list) and all(isinstance(item, dict) for item in filters),
               "Existing account approval trigger does not match approvedUsers/{uid}")
        documents = [item for item in filters if item.get("attribute") == "document"]
        ensure(trigger.get("eventType") == "google.cloud.firestore.document.v1.written" and
               len(documents) == 1 and documents[0].get("value") == "approvedUsers/{uid}" and
               documents[0].get("operator") == "match-path-pattern",
               "Existing account approval trigger does not match approvedUsers/{uid}")
    elif endpoint in ("notifyAccessRequest", "notifyInvitationResponse", "notifyAdminEmailLimit"):
        expected_path = {
            "notifyAccessRequest": "accessRequests/{uid}",
            "notifyInvitationResponse": "invitations/{email}",
            "notifyAdminEmailLimit": "invitationEmailLimits/{id}",
        }[endpoint]
        filters = trigger.get("eventFilters") if isinstance(trigger, dict) else None
        ensure(isinstance(filters, list) and all(isinstance(item, dict) for item in filters),
               "Existing email trigger is missing filters")
        documents = [item for item in filters if item.get("attribute") == "document"]
        ensure(trigger.get("eventType") == "google.cloud.firestore.document.v1.written" and
               len(documents) == 1 and documents[0].get("value") == expected_path and
               documents[0].get("operator") == "match-path-pattern",
               "Existing email trigger does not match its reviewed document path")
    else:
        ensure(not trigger, "Expected a callable mail function")
    ensure(result.get("name") in expected and result.get("environment") == "GEN_2" and
           result.get("state") == "ACTIVE" and
           build.get("entryPoint") == endpoint and build.get("runtime") == "nodejs22",
           f"Expected an active Gen 2 Node 22 {endpoint} function")
    ensure(service.get("revision") and service.get("serviceAccountEmail") and
           any(s.get("key") == "RESEND_API_KEY" and s.get("secret") == "RESEND_API_KEY" and s.get("version")
               for s in service.get("secretEnvironmentVariables", [])),
           "Existing revision, runtime identity, or mail-secret binding could not be confirmed")
    return result


def config_hash(fn):
    # Revision/build/source identifiers change on each update. Runtime configuration,
    # identity, plain environment and secret bindings are compared entirely in memory.
    service = {k: v for k, v in fn['serviceConfig'].items() if k != 'revision'}
    build = {k: fn['buildConfig'].get(k) for k in
             ('runtime', 'entryPoint', 'environmentVariables', 'serviceAccount', 'workerPool', 'dockerRepository')}
    labels = {k: v for k, v in fn.get('labels', {}).items() if k != 'firebase-functions-hash'}
    trigger = dict(fn.get('eventTrigger') or {})
    if 'eventFilters' in trigger:
        # All filters must match. The API may serialize them in any order.
        trigger['eventFilters'] = sorted(trigger['eventFilters'], key=digest)
    return digest([service, build, labels, fn.get('kmsKeyName'), trigger])


def capture(fn):
    return {"revision": fn['serviceConfig']['revision'], "updated": fn['updateTime'],
            "config": config_hash(fn), "commit": command("git", "rev-parse", "HEAD").decode().strip()}


def runtime_sources():
    tracked = command('git', 'ls-files', '-z', '--', 'functions/').decode().split('\0')
    sources = {}
    for item in filter(None, tracked):
        path = Path(item)
        name = path.relative_to('functions').as_posix()
        # Only runtime module source and package manifests go to the Cloud Build job.
        if path.suffix == '.js' or name in ('package.json', 'package-lock.json'):
            sources[name] = path.read_bytes()
    lockfile = Path('functions/package-lock.json')
    if lockfile.is_file():
        sources['package-lock.json'] = lockfile.read_bytes()
    ensure('index.js' in sources and 'package.json' in sources, "Function source is incomplete")
    return sources


def deployed_matches(sources):
    remote = api("POST", FUNCTION + ":generateDownloadUrl", {})
    with zipfile.ZipFile(io.BytesIO(storage("GET", remote["downloadUrl"]))) as archive:
        names = {n.removeprefix('./'): n for n in archive.namelist()}
        return all(k in names and archive.read(names[k]) == v for k, v in sources.items())


def await_operation(name):
    ensure(re.fullmatch(r'projects/[^/]+/locations/us-central1/operations/[A-Za-z0-9._-]+', name) and
           name.split('/')[1] in ALLOWED_PROJECTS, "Unexpected operation identifier")
    for _ in range(120):
        status = api("GET", name)
        if status.get("done"):
            ensure('error' not in status, "Cloud Functions reported a failed source update. See Cloud Build.")
            return
        time.sleep(10)
    raise RuntimeError("Source update is still processing. Inspect its operation before retrying.")


def recover(baseline, log):
    metadata_error = re.search(r'secretmanager\.(?:secrets|versions)\.get\b', log, re.I)
    ensure(metadata_error and 'RESEND_API_KEY' in log and re.search(r'403|PERMISSION_DENIED|permission denied|denied', log, re.I),
           "Firebase failure did not identify a mail-secret metadata denial")
    fn = live()
    sources = runtime_sources()
    state = capture(fn)
    ensure(baseline['commit'] == state['commit'], "The deploy checkout changed")
    if deployed_matches(sources):
        ensure(state['config'] == baseline['config'], 'The active function configuration changed during the primary deploy.')
        print("The active mail revision already contains this source. Skipping the update.")
        return
    differences = [key for key in baseline if baseline[key] != state.get(key)]
    ensure(not differences, "The active mail function changed during the primary deploy (" +
           ", ".join(differences) + "). Inspect it first.")
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as zipfile_out:
        for name, data in sources.items():
            zipfile_out.writestr(name, data)
    options = {'environment': 'GEN_2'}
    if fn.get('kmsKeyName'):
        options['kmsKeyName'] = fn['kmsKeyName']
    upload = api('POST', LOCATION + '/functions:generateUploadUrl', options)
    storage('PUT', upload['uploadUrl'], archive.getvalue())
    ensure(capture(live()) == state, "The live function changed while staging the source")
    update = {'name': fn['name'], 'buildConfig': {'source': {'storageSource': upload['storageSource']}}}
    operation = api('PATCH', FUNCTION + '?updateMask=buildConfig.source', update)
    print("Mail function source update submitted. Waiting for the build and rollout.", flush=True)
    await_operation(operation['name'])
    after = live()
    ensure(after['serviceConfig']['revision'] != baseline['revision'] and
           config_hash(after) == baseline['config'] and deployed_matches(sources),
           "Could not verify the new active revision, configuration and source")
    print("Verified the active mail revision, updated source, runtime identity and mail-secret binding.")


def main():
    global FUNCTION
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--function', choices=MAIL_ENDPOINTS, default='sendInvitation')
    stages = parser.add_subparsers(dest='stage', required=True)
    stages.add_parser('capture').add_argument('baseline', type=Path)
    recovery = stages.add_parser('recover')
    recovery.add_argument('baseline', type=Path)
    recovery.add_argument('firebase_log', type=Path)
    args = parser.parse_args()
    FUNCTION = f"{LOCATION}/functions/{args.function}"
    if args.stage == 'capture':
        args.baseline.write_text(json.dumps(capture(live())))
        return
    recover(json.loads(args.baseline.read_text()), args.firebase_log.read_text(errors='replace'))


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, subprocess.CalledProcessError, OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        raise SystemExit(f"Mail function deployment unavailable: {exc}") from None
