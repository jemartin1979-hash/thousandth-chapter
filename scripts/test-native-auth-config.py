"""Validate native provider configuration without real provider credentials."""
import plistlib
import shutil
import subprocess
import sys
import tarfile
import tempfile
import os
from pathlib import Path
from xml.etree import ElementTree as ET
from native_auth_config import facebook_config, configure_android_facebook, configure_ios_facebook

fixture = {'TTC_FACEBOOK_APP_ID': '123456789000000', 'TTC_FACEBOOK_CLIENT_TOKEN': 'fixture_client_token_not_a_real_credential'}
for invalid in [{}, {'TTC_FACEBOOK_APP_ID': 'invalid'}, {**fixture, 'TTC_FACEBOOK_CLIENT_TOKEN': ''}]:
    try:
        facebook_config(invalid)
        raise AssertionError('Invalid config accepted')
    except ValueError:
        pass
info = {'CFBundleURLTypes': [{'CFBundleURLSchemes': ['google-existing']}], 'LSApplicationQueriesSchemes': ['itms-beta']}
configure_ios_facebook(info, fixture)
assert info['FacebookAutoLogAppEventsEnabled'] is False and info['FacebookAdvertiserIDCollectionEnabled'] is False
assert info['CFBundleURLTypes'][0]['CFBundleURLSchemes'] == ['google-existing']
assert info['CFBundleURLTypes'][1]['CFBundleURLSchemes'] == ['fb123456789000000']
assert 'itms-beta' in info['LSApplicationQueriesSchemes']
with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    (root / 'app/src/main').mkdir(parents=True)
    (root / 'variables.gradle').write_text('ext { minSdkVersion = 24 }\n')
    (root / 'app/src/main/AndroidManifest.xml').write_text('<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application><activity android:name=".MainActivity" android:windowSoftInputMode="adjustResize"/></application></manifest>')
    configure_android_facebook(root, fixture)
    doc = ET.parse(root / 'app/src/main/AndroidManifest.xml')
    attr = '{http://schemas.android.com/apk/res/android}'
    values = {x.get(attr+'name'): x.get(attr+'value') for x in doc.findall('./application/meta-data')}
    assert values['com.facebook.sdk.AutoLogAppEventsEnabled'] == 'false'
    assert values['com.facebook.sdk.AdvertiserIDCollectionEnabled'] == 'false'
    assert doc.find('./application/activity').get(attr+'windowSoftInputMode') == 'adjustResize'
    strings = {x.get('name'): x.text for x in ET.parse(root / 'app/src/main/res/values/ttc_auth.xml').getroot()}
    assert strings['facebook_app_id'] == fixture['TTC_FACEBOOK_APP_ID']
    assert 'rgcfaIncludeFacebook = true' in (root / 'variables.gradle').read_text()

# Exercise the real generated iOS template when npm dependencies are installed.
repo = Path(__file__).resolve().parents[1]
template = repo / 'node_modules/@capacitor/cli/assets/ios-pods-template.tar.gz'
assert template.is_file(), 'Install the project dependencies before native config verification.'
with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    (root / 'ios').mkdir()
    with tarfile.open(template) as archive:
        archive.extractall(root / 'ios', filter='data')
    shutil.copyfile(repo / 'package.json', root / 'package.json')
    project = root / 'ios/App/App.xcodeproj/project.pbxproj'
    project.write_text(project.read_text().replace('com.getcapacitor.App', 'com.thethousandthchapter.app'))
    # Capacitor replaces the template app identifier during `cap add`.
    source = project.read_text()
    import re
    source = re.sub(r'PRODUCT_BUNDLE_IDENTIFIER = [^;]+;', 'PRODUCT_BUNDLE_IDENTIFIER = com.thethousandthchapter.app;', source)
    project.write_text(source)
    env = {**os.environ, **fixture, 'TTC_IOS_TESTFLIGHT': 'true', 'TTC_IOS_BUILD_NUMBER': '999'}
    subprocess.run([sys.executable, str(repo / 'scripts/configure-ios-testflight.py')], cwd=root, env=env, check=True, capture_output=True, text=True)
    app = root / 'ios/App/App'
    result = plistlib.loads((app / 'Info.plist').read_bytes())
    assert result['FacebookAppID'] == fixture['TTC_FACEBOOK_APP_ID']
    assert result['FirebaseMessagingAutoInitEnabled'] is False
    assert 'itms-beta' in result['LSApplicationQueriesSchemes']
    entitlements = plistlib.loads((app / 'App.entitlements').read_bytes())
    assert entitlements == {'aps-environment': 'production', 'com.apple.developer.applesignin': ['Default']}
    privacy = plistlib.loads((app / 'PrivacyInfo.xcprivacy').read_bytes())
    assert any(row['NSPrivacyAccessedAPIType'] == 'NSPrivacyAccessedAPICategoryFileTimestamp' and 'C617.1' in row['NSPrivacyAccessedAPITypeReasons'] for row in privacy['NSPrivacyAccessedAPITypes'])
    assert 'CapacitorFirebaseAuthentication/Facebook' in (root / 'ios/App/Podfile').read_text()
    delegate = (app / 'AppDelegate.swift').read_text()
    assert 'import FBSDKCoreKit' in delegate
    assert delegate.index('if ApplicationDelegate.shared.application(app, open: url') < delegate.index('return ApplicationDelegateProxy.shared.application(app, open: url')
    assert 'didRegisterForRemoteNotificationsWithDeviceToken' in delegate
print('PASS: required provider config, native callback/dependency setup, analytics opt-out, Apple entitlement and Filesystem privacy reason with existing push/TestFlight controls')

from datetime import datetime, timezone, timedelta
import importlib.util
spec = importlib.util.spec_from_file_location('verify_profile', repo / 'scripts/verify-ios-profile.py')
verify_profile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify_profile)
now = datetime.now(timezone.utc)
profile = {'Entitlements': {'application-identifier': 'FIXTURETEAM.com.thethousandthchapter.app', 'aps-environment': 'production', 'com.apple.developer.applesignin': ['Default'], 'get-task-allow': False}, 'ExpirationDate': now + timedelta(days=1)}
verify_profile.validate_profile(profile, 'FIXTURETEAM', now)
import copy
for change in [lambda p: p['Entitlements'].pop('com.apple.developer.applesignin'), lambda p: p['Entitlements'].update({'aps-environment': 'development'}), lambda p: p['Entitlements'].update({'application-identifier': 'OTHER.app'}), lambda p: p.update({'ExpirationDate': now - timedelta(days=1)}), lambda p: p.update({'ProvisionedDevices': ['fixture-device']})]:
    invalid = copy.deepcopy(profile)
    change(invalid)
    try:
        verify_profile.validate_profile(invalid, 'FIXTURETEAM', now)
        raise AssertionError('Invalid signing profile accepted')
    except ValueError:
        pass
print('PASS: read-only signing preflight rejects missing Apple capability, wrong app/push mode, expired and non-App-Store profiles')
