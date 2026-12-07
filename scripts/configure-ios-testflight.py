"""Configure the generated iOS target for Google authentication and TestFlight."""
import json
import os
import plistlib
import re
from pathlib import Path

root = Path('ios/App')
app = root / 'App'
version = json.loads(Path('package.json').read_text())['version']
base = int(''.join(f'{int(x):02d}' for x in version.split('.')))
build = os.environ.get('TTC_IOS_BUILD_NUMBER', str(base))
assert build.isdigit() and int(build) > 0
p = app / 'Info.plist'
info = plistlib.loads(p.read_bytes())
info.update({
    'CFBundleDisplayName': 'The Thousandth Chapter',
    'NSCameraUsageDescription': 'Scan ISBN barcodes and take photos of book covers and signed pages.',
    'NSPhotoLibraryUsageDescription': 'Choose book cover and signature photographs for your personal library.',
})
google = app / 'GoogleService-Info.plist'
if google.exists():
    cfg = plistlib.loads(google.read_bytes())
    assert cfg.get('PROJECT_ID') == 'thousandth-chapter-dev', 'Unexpected Firebase project'
    assert cfg.get('BUNDLE_ID') == 'com.thethousandthchapter.app', 'Unexpected iOS bundle ID'
    assert cfg.get('CLIENT_ID') and cfg.get('REVERSED_CLIENT_ID'), 'Download the updated Firebase plist after enabling Google sign-in'
    schemes = info.setdefault('CFBundleURLTypes', [])
    schemes.append({'CFBundleTypeRole': 'Editor', 'CFBundleURLSchemes': [cfg['REVERSED_CLIENT_ID']]})
    info['GIDClientID'] = cfg['CLIENT_ID']
p.write_bytes(plistlib.dumps(info))
project = root / 'App.xcodeproj/project.pbxproj'
s = project.read_text()
for key, val in [('MARKETING_VERSION', version), ('CURRENT_PROJECT_VERSION', build), ('IPHONEOS_DEPLOYMENT_TARGET', '15.0')]:
    s, n = re.subn(r'\b' + key + r' = [^;]+;', f'{key} = {val};', s)
    assert n, f'Missing {key}'
project.write_text(s)
# Capacitor v7 uses CocoaPods by default. The Google SDK is an opt-in subspec.
podfile = root / 'Podfile'
s = podfile.read_text()
marker = '  capacitor_pods'
assert marker in s, 'Unexpected Capacitor Podfile'
s = re.sub(r"platform :ios, '[^']+'", "platform :ios, '15.0'", s)
s = s.replace(marker, marker + "\n  pod 'CapacitorFirebaseAuthentication/Google', :path => '../../node_modules/@capacitor-firebase/authentication'", 1)
podfile.write_text(s)
delegate = app / 'AppDelegate.swift'
s = delegate.read_text()
if 'import FirebaseCore' not in s:
    s = s.replace('import Capacitor', 'import Capacitor\nimport FirebaseCore', 1)
# The Firebase configuration is only available for the registered app. Never
# fabricate a firebase project or credentials for the compile-only build.
marker = '        return true'
assert marker in s
s = s.replace(marker, '''        if FirebaseApp.app() == nil, Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil {
            FirebaseApp.configure()
        }
''' + marker, 1)
delegate.write_text(s)
print(f'iOS version {version}, build {build}; Firebase configuration present: {google.exists()}')
