"""Check the permissions and current mode for the development registration migration."""
import json
import subprocess
from urllib.error import HTTPError
from urllib.request import Request, urlopen

project = 'thousandth-chapter-dev'
token = subprocess.check_output(['gcloud', 'auth', 'print-access-token'], text=True).strip()


def api(url, body=None, authenticated=True):
    headers = {'Authorization': 'Bearer ' + token} if authenticated else {}
    headers['Content-Type'] = 'application/json'
    data = json.dumps(body).encode() if body is not None else None
    with urlopen(Request(url, data=data, headers=headers), timeout=20) as response:
        return json.load(response)


permissions = ['datastore.entities.get', 'datastore.entities.list', 'datastore.entities.update', 'datastore.entities.create']
capabilities = api(f'https://cloudresourcemanager.googleapis.com/v1/projects/{project}:testIamPermissions', {'permissions':permissions})
print('Registration data permissions:', sorted(capabilities.get('permissions', [])))
url = f'https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents/appConfig/registration'
try:
    config = api(url, authenticated=False).get('fields', {})
    print('Beta registration mode:', config.get('mode', {}).get('stringValue', 'unset'))
except HTTPError as e:
    print('Registration mode GET status:', e.code)
