from pathlib import Path
import os, json, re, shutil
from PIL import Image
from launcher_artwork import development_launcher
from native_auth_config import configure_android_facebook

root=Path('android/app')
gradle=root/'build.gradle'
s=gradle.read_text()
s,n=re.subn(r'(?m)^\s*versionCode\s+\d+\s*$', '\n        versionCode 11205',s)
assert n==1, 'Expected one versionCode'
s,n=re.subn(r'(?m)^\s*versionName\s+["\'][^"\']+["\']\s*$', '\n        versionName "1.12.5"',s)
assert n==1, 'Expected one versionName'
# Explicitly override the default debug signing config, including runner-specific defaults.
# This is appended after the generated Android block and uses the existing persistent key.
s += '''
android {
    signingConfigs {
        debug {
            storeFile file(System.getenv("TTC_SIGNING_KEYSTORE"))
            storePassword "android"
            keyAlias "androiddebugkey"
            keyPassword "android"
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
    }
}
'''
gradle.write_text(s)
config=json.loads((root/'google-services.json').read_text())
expected='fa ae 3b 7c 23 9d 31 33 bc 01 0a 4f a0 c0 34 d8 aa 95 ca d7'.replace(' ','')
clients=[c for c in config['client'] if c['client_info'].get('android_client_info',{}).get('package_name')=='com.thousandthchapter.library']
assert config['project_info']['project_id']=='thousandth-chapter-dev' and len(clients)==1
oauth=clients[0].get('oauth_client',[])
assert any(c.get('client_type')==1 and c.get('android_info',{}).get('package_name')=='com.thousandthchapter.library' and c.get('android_info',{}).get('certificate_hash','').replace(':','').lower()==expected for c in oauth), 'Firebase Android OAuth client missing registered persistent SHA-1; refresh google-services.json'
assert any(c.get('client_type')==3 for c in oauth), 'Firebase web OAuth client missing; refresh google-services.json'
res=root/'src/main/res'
# Remove default adaptive icon overrides so Android uses the exact approved legacy artwork.
# Explicitly remove competing resource variants in all density/version directories.
for p in res.glob('mipmap-*'):
    for f in p.glob('ic_launcher*'):
        if f.is_file(): f.unlink()
for p in res.glob('drawable*'):
    for f in p.glob('ic_launcher*'):
        if f.is_file(): f.unlink()
im=development_launcher()
for density,size in [('mdpi',48),('hdpi',72),('xhdpi',96),('xxhdpi',144),('xxxhdpi',192)]:
    p=res/('mipmap-'+density)
    p.mkdir(parents=True,exist_ok=True)
    for name in ['ic_launcher.png','ic_launcher_round.png']:
        im.resize((size,size),Image.Resampling.LANCZOS).save(p/name)
print('Explicit persistent signing, OAuth configuration and DEV launcher icons configured.')

configure_android_facebook()
with gradle.open('a') as target:
    target.write("\ndependencies { implementation 'com.google.firebase:firebase-auth:23.1.0' }\n")
