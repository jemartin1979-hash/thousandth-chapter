"""Stage only the unpublished Android catalog draft on a disposable build runner."""
from pathlib import Path
from xml.etree import ElementTree as ET
import sys

def replace(path, old, new):
    p = Path(path)
    before = p.read_text()
    if old not in before:
        raise ValueError('Unexpected build metadata in '+path)
    p.write_text(before.replace(old,new))

if sys.argv[1]=='version':
    for name in ('app.js','package.json','package-lock.json','index.html','sw.js'):
        replace(name,'1.22.12','1.23.0')
elif sys.argv[1]=='code':
    replace('android/app/build.gradle','versionCode 123001','versionCode 123000')
elif sys.argv[1]=='check':
    from android_manifest_privacy import release_manifest_path
    android = '{http://schemas.android.com/apk/res/android}'
    root = ET.parse(release_manifest_path()).getroot()
    if root.get('package')!='com.thethousandthchapter.app' or root.get(android+'versionCode')!='123000':
        raise ValueError('Wrong billing bundle')
    if 'com.android.vending.BILLING' not in {n.get(android+'name') for n in root.findall('uses-permission')}:
        raise ValueError('Missing billing permission')
    print('Verified TTC draft version 123000 with Google Play BILLING permission')
else:
    raise ValueError('Unexpected step')
