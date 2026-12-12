"""Verify fixture-only native compilation; never emit a release-ready marker."""
from pathlib import Path
from android_manifest_privacy import release_manifest_path, validate_merged_manifest

app = Path('android/app')
validate_merged_manifest(release_manifest_path(app))
classes = app / 'build/intermediates/javac/release/compileReleaseJavaWithJavac/classes/com/thethousandthchapter/app'
for name in ('MainActivity', 'TTCUpdater', 'TTCPlayUpdater', 'TTCBilling', 'TTCAccountAuth'):
    path = classes / (name + '.class')
    if not path.is_file() or path.read_bytes()[:4] != b'\xca\xfe\xba\xbe':
        raise ValueError('Expected compiled native class missing: ' + name)
for pattern in ('*.apk', '*.aab'):
    if any((app / 'build/outputs').rglob(pattern)):
        raise ValueError('Source-only validation must not create an installable or uploadable application.')
print('PASS: Java bridges compiled and merged manifest verified with synthetic configuration; no APK or AAB created.')
