"""Offline registration preflight. Never print account, key or client values."""
import argparse, json, plistlib, os, re
from pathlib import Path
root = Path(__file__).resolve().parent
app=json.loads((root.parent/'app.json').read_text())['expo']
parser=argparse.ArgumentParser()
parser.add_argument('--android',type=Path)
parser.add_argument('--ios',type=Path)
parser.add_argument('--sha1',default='')
args=parser.parse_args()
if not (args.android or args.ios):
    parser.error('Supply --android google-services.json and/or --ios GoogleService-Info.plist')
checks=[]
def check(name,result):
    checks.append(bool(result))
    print('PASS' if result else 'UNVERIFIED',name)
if args.android:
    config=json.loads(args.android.read_text())
    package=app['android']['package']
    check('Android Firebase project',config.get('project_info',{}).get('project_id')=='thousandth-chapter-dev')
    clients=[c for c in config['client'] if c['client_info'].get('android_client_info',{}).get('package_name')==package]
    check('private Android application ID',clients)
    web=os.getenv('EXPO_PUBLIC_TTC_GOOGLE_WEB_ID') or json.loads((root/'oauth.json').read_text())['webClientId']
    oauth=[o for c in clients for o in c.get('oauth_client',[])]
    check('Google web client',web and any(o.get('client_type')==3 and o.get('client_id')==web for o in oauth))
    fingerprint=args.sha1.replace(':','').lower()
    check('Android signing certificate',re.fullmatch('[0-9a-f]{40}',fingerprint) and any(
        o.get('client_type')==1 and o.get('android_info',{}).get('package_name')==package and
        o['android_info'].get('certificate_hash','').lower()==fingerprint for o in oauth))
if args.ios:
    cfg=plistlib.loads(args.ios.read_bytes())
    check('iOS Firebase project',cfg.get('PROJECT_ID')=='thousandth-chapter-dev')
    check('private iOS bundle ID',cfg.get('BUNDLE_ID')==app['ios']['bundleIdentifier'])
    client=os.getenv('EXPO_PUBLIC_TTC_GOOGLE_IOS_ID')
    check('iOS OAuth client and URL scheme',client and cfg.get('CLIENT_ID')==client and cfg.get('REVERSED_CLIENT_ID')=='.'.join(reversed(client.split('.'))))
raise SystemExit(0 if all(checks) else 1)
