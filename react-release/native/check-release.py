"""Check the private Android merged manifest and app classes before packaging."""
from pathlib import Path
from xml.etree import ElementTree
import json

root = Path(__file__).resolve().parents[1]
build = root / 'android/app/build'
package = json.loads((root / 'app.json').read_text())['expo']['android']['package']
if package != 'com.saltforkdigital.ttc.migration':
    raise ValueError('Expected the isolated migration package')
path, = (build / 'intermediates/merged_manifests/release').glob('*/AndroidManifest.xml')
manifest = ElementTree.parse(path).getroot()
android = '{http://schemas.android.com/apk/res/android}'
application = manifest.find('application')
if manifest.get('package') != package or application.get(android+'allowBackup') != 'false':
    raise ValueError('Unsafe application ID or backup configuration')
if application.get(android+'debuggable', 'false') != 'false':
    raise ValueError('Debuggable release')
permissions = {node.get(android+'name') for node in manifest if node.tag.startswith('uses-permission')}
required = {'android.permission.'+p for p in ('INTERNET','CAMERA','VIBRATE')}
blocked = {'android.permission.'+p for p in ('READ_EXTERNAL_STORAGE','WRITE_EXTERNAL_STORAGE','SYSTEM_ALERT_WINDOW','RECORD_AUDIO')}
if required - permissions or blocked & permissions:
    raise ValueError((required - permissions, blocked & permissions))
print('PASS merged private Android manifest, backup, release flags and permission checks')
for name in ('MainApplication','MainActivity'):
    f = build / 'tmp/kotlin-classes/release' / package.replace('.', '/') / (name+'.class')
    if f.read_bytes()[:4] != bytes.fromhex('cafebabe'):
        raise ValueError(name)
print('PASS private Android release application and activity class files')
for module, name in [
    ('@react-native-google-signin/google-signin','RNGoogleSigninPackage'),
    ('react-native-vision-camera','CameraPackage'),
    ('vision-camera-resize-plugin','VisionCameraResizePluginPackage'),
]:
    folder = root / 'node_modules' / module / 'android/build'
    if not any('release' in f.parts and f.read_bytes()[:4] == bytes.fromhex('cafebabe')
               for f in folder.rglob(name+'.class')):
        raise ValueError(name)
print('PASS Android Google sign-in, VisionCamera and resize release classes')
bundle = build / 'generated/assets/createBundleReleaseJsAndAssets/index.android.bundle'
with bundle.open('rb') as stream:
    if stream.read(8) != bytes.fromhex('c61fbc03c103191f'):
        raise ValueError('Invalid Hermes bytecode header')
font, = (build / 'intermediates/packaged_res/release').glob('*/raw/*greatvibes*.ttf')
original = root / 'node_modules/@expo-google-fonts/great-vibes/400Regular/GreatVibes_400Regular.ttf'
if font.read_bytes() != original.read_bytes():
    raise ValueError('Changed or missing brand font')
print('PASS Android Hermes bytecode header and unchanged Great Vibes font')
