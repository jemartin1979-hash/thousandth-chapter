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
from android_manifest_privacy import validate_merged_manifest, release_manifest_path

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
    (root / 'app/src/main/AndroidManifest.xml').write_text('''<manifest xmlns:android="http://schemas.android.com/apk/res/android">
        <uses-permission android:name="android.permission.INTERNET" />
        <uses-permission android:name="android.permission.CAMERA" />
        <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
        <uses-permission android:name="com.google.android.gms.permission.AD_ID" />
        <uses-feature android:name="android.hardware.camera" android:required="false" />
        <application>
            <activity android:name=".MainActivity" android:windowSoftInputMode="adjustResize" />
            <meta-data android:name="firebase_messaging_auto_init_enabled" android:value="false" />
            <property android:name="com.thethousandthchapter.fixture" android:value="unchanged" />
            <uses-library android:name="android.test.runner" android:required="false" />
        </application>
    </manifest>''')
    configure_android_facebook(root, fixture)
    doc = ET.parse(root / 'app/src/main/AndroidManifest.xml')
    attr = '{http://schemas.android.com/apk/res/android}'
    values = {x.get(attr+'name'): x.get(attr+'value') for x in doc.findall('./application/meta-data')}
    assert values['com.facebook.sdk.AutoLogAppEventsEnabled'] == 'false'
    assert values['com.facebook.sdk.AdvertiserIDCollectionEnabled'] == 'false'
    assert values['firebase_messaging_auto_init_enabled'] == 'false'
    assert doc.find('./application/activity').get(attr+'windowSoftInputMode') == 'adjustResize'
    tools_attr = '{http://schemas.android.com/tools}'
    removals = {entry.get(attr+'name') for entry in doc.findall('./uses-permission') if entry.get(tools_attr+'node') == 'remove'}
    expected_removals = {
        'com.google.android.gms.permission.AD_ID',
        'android.permission.ACCESS_ADSERVICES_ATTRIBUTION',
        'android.permission.ACCESS_ADSERVICES_AD_ID',
        'android.permission.ACCESS_ADSERVICES_CUSTOM_AUDIENCE',
    }
    assert removals == expected_removals
    assert len(doc.findall('./uses-permission')) == 7, 'An original ad declaration survived or an ordinary permission changed'
    allowed = {entry.get(attr+'name') for entry in doc.findall('./uses-permission') if entry.get(tools_attr+'node') != 'remove'}
    assert allowed == {'android.permission.INTERNET', 'android.permission.CAMERA', 'android.permission.POST_NOTIFICATIONS'}
    assert doc.find('./uses-feature').get(attr+'required') == 'false'
    properties = {entry.get(attr+'name'): entry for entry in doc.findall('./application/property')}
    assert properties['android.adservices.AD_SERVICES_CONFIG'].get(tools_attr+'node') == 'remove'
    assert properties['com.thethousandthchapter.fixture'].get(attr+'value') == 'unchanged'
    libraries = {entry.get(attr+'name'): entry for entry in doc.findall('./application/uses-library')}
    assert libraries['android.ext.adservices'].get(tools_attr+'node') == 'remove'
    assert libraries['android.test.runner'].get(attr+'required') == 'false'
    strings = {x.get('name'): x.text for x in ET.parse(root / 'app/src/main/res/values/ttc_auth.xml').getroot()}
    assert strings['facebook_app_id'] == fixture['TTC_FACEBOOK_APP_ID']
    assert 'rgcfaIncludeFacebook = true' in (root / 'variables.gradle').read_text()

    # Independently exercise the validator used after the actual AGP library merge.
    # A surviving ad declaration must fail even if ordinary permissions remain intact.
    merged = root / 'app/build/intermediates/packaged_manifests/release/processReleaseManifestForPackage/AndroidManifest.xml'
    merged.parent.mkdir(parents=True)
    clean_merged = '''<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.thethousandthchapter.app">
        <uses-permission android:name="android.permission.INTERNET" />
        <uses-permission android:name="android.permission.CAMERA" />
        <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
        <application>
            <meta-data android:name="com.facebook.sdk.AutoLogAppEventsEnabled" android:value="false" />
            <meta-data android:name="com.facebook.sdk.AdvertiserIDCollectionEnabled" android:value="false" />
            <meta-data android:name="firebase_messaging_auto_init_enabled" android:value="false" />
            <activity android:name="com.thethousandthchapter.app.MainActivity" />
        </application>
    </manifest>'''
    merged.write_text(clean_merged)
    assert release_manifest_path(root / 'app') == merged
    validate_merged_manifest(merged)

    def reject_merged(label, change):
        invalid = ET.fromstring(clean_merged)
        change(invalid)
        ET.ElementTree(invalid).write(merged, encoding='unicode')
        try:
            validate_merged_manifest(merged)
            raise AssertionError('Invalid merged manifest accepted: ' + label)
        except ValueError:
            pass

    for tag in ('uses-permission', 'uses-permission-sdk-23', 'uses-permission-sdk-m'):
        for name in expected_removals:
            reject_merged(name, lambda doc, tag=tag, name=name: ET.SubElement(doc, tag, {attr+'name': name}))
    for tag, name in [('property', 'android.adservices.AD_SERVICES_CONFIG'), ('uses-library', 'android.ext.adservices')]:
        reject_merged(name, lambda doc, tag=tag, name=name: ET.SubElement(doc.find('application'), tag, {attr+'name': name}))
    for index in (0, 1):
        reject_merged('Facebook collection enabled', lambda doc, index=index: doc.findall('./application/meta-data')[index].set(attr+'value', 'true'))
        reject_merged('Facebook privacy flag absent', lambda doc, index=index: doc.find('application').remove(doc.findall('./application/meta-data')[index]))
    reject_merged('Wrong merged app', lambda doc: doc.set('package', 'unrelated.application'))
    merged.write_text(clean_merged)
    other = merged.parent.parent / 'another/AndroidManifest.xml'
    other.parent.mkdir()
    other.write_text(clean_merged)
    for label in ('ambiguous', 'missing'):
        if label == 'missing':
            merged.unlink()
            other.unlink()
        try:
            release_manifest_path(root / 'app')
            raise AssertionError('Accepted ' + label + ' package-stage manifest')
        except ValueError:
            pass
print('PASS: generated manifest preserves ordinary permissions and callbacks; merged-manifest gate rejects advertising permissions/configuration and enabled collection')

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
    assert "bridge?.registerPluginInstance(TTCBilling())" in delegate
    assert "enum TTCCatalog" in delegate and "TTCCatalog.purchase(" in delegate
    assert "SKTestSession" not in delegate and not list(app.rglob('*.storekit'))
    assert "TTCBridgeViewController" in (app / "Base.lproj/Main.storyboard").read_text()
    assert 'import FBSDKCoreKit' in delegate
    assert delegate.index('if ApplicationDelegate.shared.application(app, open: url') < delegate.index('return ApplicationDelegateProxy.shared.application(app, open: url')
    assert 'didRegisterForRemoteNotificationsWithDeviceToken' in delegate
    roles = result['UIApplicationSceneManifest']['UISceneConfigurations']['UIWindowSceneSessionRoleApplication']
    assert roles[0]['UISceneDelegateClassName'] == '$(PRODUCT_MODULE_NAME).TTCSceneDelegate'
    assert 'class TTCSceneDelegate:' in delegate and 'UIWindow(windowScene: windowScene)' in delegate
    assert 'appWindow.makeKeyAndVisible()' in delegate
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
