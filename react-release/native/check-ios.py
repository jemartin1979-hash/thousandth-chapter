"""Inspect generated iOS settings and optional Release products without uploading."""
import argparse
import os
from pathlib import Path
import plistlib
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = 'com.saltforkdigital.ttc.migration'
TARGET = 'TTCMigration'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_info(info, client):
    require(info.get('NSCameraUsageDescription', '').strip(), 'Missing camera explanation')
    require(info.get('NSPhotoLibraryUsageDescription', '').strip(), 'Missing photo library explanation')
    require('NSMicrophoneUsageDescription' not in info, 'Unexpected microphone permission')
    require(re.fullmatch(r'[a-z0-9-]+\.apps\.googleusercontent\.com', client), 'Set the private iOS Google client')
    callback = '.'.join(reversed(client.split('.')))
    schemes = [scheme for item in info.get('CFBundleURLTypes', [])
               for scheme in item.get('CFBundleURLSchemes', [])]
    require([s for s in schemes if s.startswith('com.googleusercontent.apps.')] == [callback],
            'Missing, duplicate or mismatched Google callback')


def project(ios, client):
    folder = ios / TARGET
    xcode = ios / (TARGET + '.xcodeproj')
    config = (xcode / 'project.pbxproj').read_text()
    ids = re.findall(r'PRODUCT_BUNDLE_IDENTIFIER\s*=\s*"?([^";]+)"?;', config)
    require(len(ids) >= 2 and set(ids) == {BUNDLE}, 'Private bundle ID required for all configurations')
    require((xcode / 'xcshareddata/xcschemes/TTCMigration.xcscheme').is_file(), 'Missing shared scheme')
    check_info(plistlib.loads((folder / 'Info.plist').read_bytes()), client)
    ent = plistlib.loads((folder / (TARGET + '.entitlements')).read_bytes())
    require('Default' in ent.get('com.apple.developer.applesignin', []), 'Apple sign-in capability missing')


def check_pods(lock):
    for pod in ('VisionCamera', 'react-native-worklets-core', 'vision-camera-resize-plugin',
                'TTCScanFeedback', 'RNGoogleSignin', 'ExpoModulesCore', 'ExpoImagePicker'):
        require(re.search(r'^  - ' + re.escape(pod) + r'(?:/[^ ]+)? \(', lock, re.M),
                'Missing CocoaPod ' + pod)


def product(app, client, platform):
    info = plistlib.loads((app / 'Info.plist').read_bytes())
    check_info(info, client)
    require(info['CFBundleIdentifier'] == BUNDLE, 'Wrong built app identity')
    require(info['DTPlatformName'] == platform, 'Incorrect build destination')
    executable = app / info['CFBundleExecutable']
    arches = subprocess.check_output(['xcrun', 'lipo', '-archs', str(executable)], text=True).split()
    require('arm64' in arches if platform == 'iphoneos' else bool(arches), 'Missing architecture')
    with (app / 'main.jsbundle').open('rb') as stream:
        require(stream.read(8) == bytes.fromhex('c61fbc03c103191f'), 'Missing embedded Hermes bytecode')
    for sound in ('ttc_success.wav', 'ttc_invalid.wav'):
        require((app / sound).read_bytes() == (ROOT / 'modules/ttc-scan-feedback/ios' / sound).read_bytes(),
                'Missing or altered scan feedback ' + sound)
    font = (ROOT / 'node_modules/@expo-google-fonts/great-vibes/400Regular/GreatVibes_400Regular.ttf').read_bytes()
    require(any(p.read_bytes() == font for p in app.rglob('*.ttf')), 'Missing branded font')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--ios', type=Path, default=ROOT / 'ios')
    parser.add_argument('--pods', action='store_true')
    parser.add_argument('--app', type=Path)
    parser.add_argument('--platform', choices=['iphonesimulator', 'iphoneos'])
    args = parser.parse_args()
    if bool(args.app) != bool(args.platform):
        parser.error('Supply --app and --platform together')
    client = os.environ.get('EXPO_PUBLIC_TTC_GOOGLE_IOS_ID', '')
    project(args.ios, client)
    print('PASS generated iOS identity, shared scheme, camera permission and sign-in configuration')
    if args.pods or args.app:
        check_pods((args.ios / 'Podfile.lock').read_text())
        print('PASS native iOS module entries in Podfile.lock')
    if args.app:
        product(args.app, client, args.platform)
        print('PASS Release product checks for', args.platform)
