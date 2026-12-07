"""Prepare generated Capacitor iOS project without signing credentials."""
from pathlib import Path
import json
import plistlib
import re
version = json.loads(Path('package.json').read_text())['version']
major, minor, patch = map(int, version.split('.'))
build = major*10000 + minor*100 + patch
plist = Path('ios/App/App/Info.plist')
data = plistlib.loads(plist.read_bytes())
data.update({
    'CFBundleDisplayName': 'The Thousandth Chapter',
    'NSPhotoLibraryAddUsageDescription': 'Allow camera photos to be saved to Photos if you choose.',
    'NSCameraUsageDescription': 'Scan ISBN barcodes and take photos of book covers and signed pages.',
    'NSPhotoLibraryUsageDescription': 'Choose book cover and signature photographs for your personal library.'
})
plist.write_bytes(plistlib.dumps(data))
project = Path('ios/App/App.xcodeproj/project.pbxproj')
s = project.read_text()
s, n = re.subn(r'MARKETING_VERSION = [^;]+;', f'MARKETING_VERSION = {version};', s)
assert n, 'Missing iOS marketing version setting'
s, n = re.subn(r'CURRENT_PROJECT_VERSION = [^;]+;', f'CURRENT_PROJECT_VERSION = {build};', s)
assert n, 'Missing iOS build version setting'
project.write_text(s)
print(f'iOS development project: {version} ({build}); camera/photo declarations configured. Signing is not included.')
