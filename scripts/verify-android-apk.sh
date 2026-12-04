#!/usr/bin/env bash
set -euo pipefail
APK=android/app/build/outputs/apk/debug/app-debug.apk
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
TOOLS=$(find "$SDK/build-tools" -name apksigner -type f | sort -V | tail -1 | xargs dirname)
"$TOOLS/apksigner" verify --verbose --print-certs "$APK" | tee apk-signing-verification.txt
grep -Eiq '^Number of signers: 1[[:space:]]*
"$TOOLS/aapt" dump badging "$APK" > apk-badging.txt
grep -F "package: name='com.thousandthchapter.library' versionCode='10805' versionName='1.8.5'" apk-badging.txt
python - <<'PY'
from zipfile import ZipFile
from pathlib import Path
from PIL import Image
import io, re
apk='android/app/build/outputs/apk/debug/app-debug.apk'
badging=Path('apk-badging.txt').read_text()
paths=re.findall(r"application-icon-\d+:'([^']+)'",badging)
assert paths, 'No launcher icons reported by aapt'
with ZipFile(apk) as z:
    source=Image.open('icon-512.png').convert('RGBA')
    for path in set(paths):
        assert path.endswith('.png'), f'Unexpected launcher icon resource {path}'
        actual=Image.open(io.BytesIO(z.read(path))).convert('RGBA')
        expected=source.resize(actual.size,Image.Resampling.LANCZOS)
        # AAPT may change RGB values for fully transparent pixels. Compare composited pixels.
        from PIL import ImageChops
        for bg in [(0,0,0,255),(255,255,255,255)]:
            a=Image.alpha_composite(Image.new('RGBA',actual.size,bg),actual).convert('RGB')
            b=Image.alpha_composite(Image.new('RGBA',actual.size,bg),expected).convert('RGB')
            assert all(hi<=3 for lo,hi in ImageChops.difference(a,b).getextrema()), f'Wrong packaged artwork: {path}'
        print('Verified launcher:',path)
PY
 apk-signing-verification.txt
grep -Eiq '^(Signer #1|V[1-4](\.[0-9]+)? Signer):? certificate SHA-256 digest: dcf6a6c6dba6b2004414b7de733a1452624e7686926ece7b02d45340be1ea017[[:space:]]*
"$TOOLS/aapt" dump badging "$APK" > apk-badging.txt
grep -F "package: name='com.thousandthchapter.library' versionCode='10805' versionName='1.8.5'" apk-badging.txt
python - <<'PY'
from zipfile import ZipFile
from pathlib import Path
from PIL import Image
import io, re
apk='android/app/build/outputs/apk/debug/app-debug.apk'
badging=Path('apk-badging.txt').read_text()
paths=re.findall(r"application-icon-\d+:'([^']+)'",badging)
assert paths, 'No launcher icons reported by aapt'
with ZipFile(apk) as z:
    source=Image.open('icon-512.png').convert('RGBA')
    for path in set(paths):
        assert path.endswith('.png'), f'Unexpected launcher icon resource {path}'
        actual=Image.open(io.BytesIO(z.read(path))).convert('RGBA')
        expected=source.resize(actual.size,Image.Resampling.LANCZOS)
        # AAPT may change RGB values for fully transparent pixels. Compare composited pixels.
        from PIL import ImageChops
        for bg in [(0,0,0,255),(255,255,255,255)]:
            a=Image.alpha_composite(Image.new('RGBA',actual.size,bg),actual).convert('RGB')
            b=Image.alpha_composite(Image.new('RGBA',actual.size,bg),expected).convert('RGB')
            assert all(hi<=3 for lo,hi in ImageChops.difference(a,b).getextrema()), f'Wrong packaged artwork: {path}'
        print('Verified launcher:',path)
PY
 apk-signing-verification.txt
"$TOOLS/aapt" dump badging "$APK" > apk-badging.txt
grep -F "package: name='com.thousandthchapter.library' versionCode='10805' versionName='1.8.5'" apk-badging.txt
python - <<'PY'
from zipfile import ZipFile
from pathlib import Path
from PIL import Image
import io, re
apk='android/app/build/outputs/apk/debug/app-debug.apk'
badging=Path('apk-badging.txt').read_text()
paths=re.findall(r"application-icon-\d+:'([^']+)'",badging)
assert paths, 'No launcher icons reported by aapt'
with ZipFile(apk) as z:
    source=Image.open('icon-512.png').convert('RGBA')
    for path in set(paths):
        assert path.endswith('.png'), f'Unexpected launcher icon resource {path}'
        actual=Image.open(io.BytesIO(z.read(path))).convert('RGBA')
        expected=source.resize(actual.size,Image.Resampling.LANCZOS)
        # AAPT may change RGB values for fully transparent pixels. Compare composited pixels.
        from PIL import ImageChops
        for bg in [(0,0,0,255),(255,255,255,255)]:
            a=Image.alpha_composite(Image.new('RGBA',actual.size,bg),actual).convert('RGB')
            b=Image.alpha_composite(Image.new('RGBA',actual.size,bg),expected).convert('RGB')
            assert all(hi<=3 for lo,hi in ImageChops.difference(a,b).getextrema()), f'Wrong packaged artwork: {path}'
        print('Verified launcher:',path)
PY
