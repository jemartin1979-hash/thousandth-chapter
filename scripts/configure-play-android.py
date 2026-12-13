"""Configure a staged Play-only project."""
import json, re, shutil, sys
from pathlib import Path
from native_auth_config import configure_android_facebook
PACKAGE = 'com.thethousandthchapter.app'
phase, config_path = sys.argv[1:]
config = json.loads(Path(config_path).read_text(encoding='utf-8-sig'))
assert config['project_info']['project_id'] == 'thousandth-chapter-dev', 'Wrong Firebase project'
clients = [c for c in config['client'] if c['client_info'].get('android_client_info', {}).get('package_name') == PACKAGE]
assert len(clients) == 1, 'Register the new Play package in Firebase and download its JSON'
oauth = clients[0].get('oauth_client', [])
assert any(c.get('client_type') == 3 and c.get('client_id') for c in oauth), 'Missing web OAuth client; download a refreshed Firebase configuration'
# Google Play re-signs the delivered APK with its app-signing key. The upload
# key alone is insufficient: reject the original upload-key-only configuration.
fingerprints = set()
for client in oauth:
    android_info = client.get('android_info', {})
    if client.get('client_type') != 1 or android_info.get('package_name') != PACKAGE:
        continue
    fingerprint = re.sub(r'[:\s]', '', android_info.get('certificate_hash', '')).lower()
    if client.get('client_id') and re.fullmatch(r'[0-9a-f]{40}', fingerprint):
        fingerprints.add(fingerprint)
assert len(fingerprints) >= 2, (
    'Firebase configuration needs distinct Android OAuth clients for both the upload key '
    'and Google Play app-signing key. Confirm both SHA-1/SHA-256 pairs in Firebase, '
    'then replace google-services-play.json with a fresh download for ' + PACKAGE
)
# Verified Play Console certificate set (classical, post-quantum, previous) and upload key.
# Review this list against Play Console if app signing keys are rotated later.
required_fingerprints = {
    '52e268026e90775413f2ab0cf6fb22c61f5278b7',
    'd19dbfcfb7e69b812c8d5b04fc135af5ca498657',
    'b125c32b42e22bf273ff64f2aeb0090ebf87214f',
    'ddf1b3e9a525001c195db091eaac9536ac87eb0c',
}
assert required_fingerprints <= fingerprints, (
    'Missing registered Play SHA-1 OAuth fingerprints: ' +
    ', '.join(sorted(required_fingerprints - fingerprints)) +
    '. Download the refreshed Firebase Android configuration; if keys were rotated, review the Play Console.'
)
print('Firebase Play OAuth preflight passed: all four known signing fingerprints and web client found.')
version = json.loads(Path('package.json').read_text())['version']
major, minor, patch = map(int, version.split('.'))
assert 0 <= minor < 100 and 0 <= patch < 100
code = (major*10000 + minor*100 + patch)*10 + (2 if version=="1.23.1" else 1)
def replace_once(path, pattern, replacement):
    s, n = re.subn(pattern, replacement, path.read_text(encoding='utf-8'))
    assert n == 1, f'Unexpected template in {path}: {pattern} ({n} matches)'
    path.write_text(s, encoding='utf-8')
if phase == 'prepare':
    p = Path('capacitor.config.json')
    cap = json.loads(p.read_text())
    cap['appId'] = PACKAGE
    cap['appName'] = 'The Thousandth Chapter'
    p.write_text(json.dumps(cap, indent=2), encoding='utf-8')
    p = Path('app.js')
    replace_once(p, r'const playDistribution=false;', 'const playDistribution=true;')
elif phase == 'android':
    from PIL import Image
    root = Path('android/app')
    shutil.copyfile(config_path, root/'google-services.json')
    gradle = root/'build.gradle'
    assert PACKAGE in gradle.read_text()
    with gradle.open('a', encoding='utf-8') as f:
        f.write("\ndependencies { implementation 'com.google.android.play:app-update:2.1.0' }\n")
        f.write("\ndependencies { implementation 'com.android.billingclient:billing:8.3.0' }\n")
    replace_once(gradle, r'(?m)^\s*versionCode\s+\d+\s*$', f'\n        versionCode {code}')
    replace_once(gradle, r'(?m)^\s*versionName\s+["\'][^"\']+["\']\s*$', f'\n        versionName "{version}"')
    replace_once(Path('android/variables.gradle'), r'(?m)(\bminSdkVersion\s*=\s*)\d+', r'\g<1>24')
    for name in ('compileSdkVersion', 'targetSdkVersion'):
        replace_once(Path('android/variables.gradle'), rf'(?m)(\b{name}\s*=\s*)\d+', r'\g<1>36')
    replace_once(Path('android/build.gradle'), r'com\.android\.tools\.build:gradle:[0-9.]+', 'com.android.tools.build:gradle:8.10.1')
    replace_once(Path('android/gradle/wrapper/gradle-wrapper.properties'), r'gradle-[0-9.]+-(all|bin)\.zip', r'gradle-8.11.1-\1.zip')
    dest = root/'src/main/java/com/thethousandthchapter/app'
    dest.mkdir(parents=True, exist_ok=True)
    for name in ('MainActivity.java', 'TTCUpdater.java', 'TTCPlayUpdater.java', 'TTCBilling.java', 'TTCAccountAuth.java'):
        s = (Path('native/android')/name).read_text().replace('com.thousandthchapter.library', PACKAGE)
        if name == 'MainActivity.java':
            assert 'registerPlugin(TTCUpdater.class);' in s
            s = s.replace('registerPlugin(TTCUpdater.class);', 'registerPlugin(TTCUpdater.class);\n        registerPlugin(TTCPlayUpdater.class);\n        registerPlugin(TTCBilling.class);')
        if name == 'TTCUpdater.java':
            marker = '    @PluginMethod\n    public void openDownload'
            assert marker in s
            s = s.split(marker)[0] + '}\n'
        (dest/name).write_text(s, encoding='utf-8')
    manifest = root/'src/main/AndroidManifest.xml'
    s = manifest.read_text()
    if 'android.permission.CAMERA' not in s:
        s = s.replace('</manifest>', '    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n</manifest>')
        manifest.write_text(s, encoding='utf-8')
    # Do not generate FCM registration tokens until user opts in.
    s = manifest.read_text()
    # Enforce adjustResize for Android keyboard geometry.
    s, count = re.subn(r'android:windowSoftInputMode="[^"]*"', 'android:windowSoftInputMode="adjustResize"', s, count=1)
    if not count:
        s, count = re.subn(r'<activity\b', '<activity android:windowSoftInputMode="adjustResize"', s, count=1)
    assert count == 1, 'Main activity missing keyboard configuration'
    assert '</application>' in s
    s = s.replace('</application>', '<meta-data android:name="firebase_messaging_auto_init_enabled" android:value="false" />\n    </application>')
    s = s.replace('</application>', '<meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="ttc_library_alerts" />\n        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_ttc_notification" />\n    </application>')
    manifest.write_text(s)
    configure_android_facebook()
    with gradle.open('a', encoding='utf-8') as f:
        f.write("\ndependencies { implementation 'com.google.firebase:firebase-auth:23.1.0' }\n")
    res = root/'src/main/res'
    for folder in list(res.glob('mipmap-*')) + list(res.glob('drawable*')):
        for p in folder.glob('ic_launcher*'):
            if p.is_file(): p.unlink()
    icon = res/'drawable'/'ic_ttc_notification.xml'
    icon.parent.mkdir(parents=True, exist_ok=True)
    icon.write_text('<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24"><path android:fillColor="#FFFFFF" android:pathData="M3,4 L10,4 L12,6 L14,4 L21,4 L21,19 L14,19 L12,21 L10,19 L3,19 Z M5,6 L5,17 L10,17 L11,18 L11,8 L9,6 Z M19,6 L15,6 L13,8 L13,18 L14,17 L19,17 Z" android:fillType="evenOdd"/></vector>')
    im = Image.open('icon-512.png').convert('RGBA')
    for density, size in [('mdpi',48),('hdpi',72),('xhdpi',96),('xxhdpi',144),('xxxhdpi',192)]:
        folder = res/('mipmap-'+density)
        folder.mkdir(parents=True,exist_ok=True)
        for name in ('ic_launcher.png','ic_launcher_round.png'):
            im.resize((size,size), Image.Resampling.LANCZOS).save(folder/name)
    print(f'Play release: {PACKAGE} {version} ({code}), minimum API 24, target API 36')
else:
    raise ValueError('Unknown phase')
