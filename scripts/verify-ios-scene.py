"""Fail closed when a compiled iOS app lacks the mandatory scene lifecycle."""
import plistlib
import sys
from pathlib import Path
app = Path(sys.argv[1])
with (app / 'Info.plist').open('rb') as stream:
    info = plistlib.load(stream)
roles = info.get('UIApplicationSceneManifest', {}).get('UISceneConfigurations', {}).get('UIWindowSceneSessionRoleApplication', [])
assert isinstance(roles, list) and roles, 'Missing UIWindowScene session configuration'
classes = [entry.get('UISceneDelegateClassName', '') for entry in roles]
assert any(name.endswith('.TTCSceneDelegate') and '$(' not in name for name in classes), 'Missing resolved native TTCSceneDelegate class'
exe = app / info['CFBundleExecutable']
assert exe.is_file(), 'App binary missing'
assert b'TTCSceneDelegate' in exe.read_bytes(), 'Scene delegate not compiled into executable'
print('PASS: compiled iOS bundle contains scene manifest, resolved delegate and native scene class')

version = info.get('CFBundleShortVersionString')
if version in ('1.23.1','1.23.2','1.23.3','1.23.4','1.23.5','1.23.6','1.24.0','1.24.1','1.24.2','1.24.3','1.24.4'):
    source = (app / 'public' / 'app.js').read_text()
    assert "const storePurchasesEnabled=false;" in source, 'Unexpected checkout in tester build'
    assert f"const nativeUpdateVersion='{version}';" in source
    assert not list(app.rglob('*.storekit')), 'Local StoreKit data in tester app'
    print('PASS: purchase-disabled tester client, no simulator product files')
