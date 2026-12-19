#!/usr/bin/env bash
set -euo pipefail
umask 077
for key in CERTIFICATE CERT_PASSWORD PROFILE APPLE_TEAM_ID TTC_IOS_BUILD_NUMBER TTC_PREVIOUS_IOS_BUILD_NUMBER;do test -n "${!key:-}";done
[[ "$TTC_IOS_BUILD_NUMBER" =~ ^[1-9][0-9]{0,8}$ && "$TTC_PREVIOUS_IOS_BUILD_NUMBER" =~ ^[1-9][0-9]{0,8}$ ]]
(( TTC_IOS_BUILD_NUMBER > TTC_PREVIOUS_IOS_BUILD_NUMBER ))
# Verify the explicitly pinned candidate version before importing signing material.
TTC_RELEASE_VERSION="$(node ci/release-version.cjs)"
export TTC_RELEASE_VERSION
WORK="$(mktemp -d)"
KEYCHAIN="$WORK/signing.keychain-db"
PASSWORD="$(uuidgen)"
PROFILE1=""
PROFILE2=""
cleanup() { security delete-keychain "$KEYCHAIN" >/dev/null 2>&1 || true; [[ -z "$PROFILE1" ]] || rm -f "$PROFILE1"; [[ -z "$PROFILE2" ]] || rm -f "$PROFILE2"; rm -rf "$WORK"; }
trap cleanup EXIT
printf '%s' "$CERTIFICATE" | base64 -D > "$WORK/cert.p12"
printf '%s' "$PROFILE" | base64 -D > "$WORK/profile.mobileprovision"
security create-keychain -p "$PASSWORD" "$KEYCHAIN"
security set-keychain-settings -lut 21600 "$KEYCHAIN"
security unlock-keychain -p "$PASSWORD" "$KEYCHAIN"
curl --fail --silent --show-error --location https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer -o "$WORK/AppleWWDRCAG3.cer"
security import "$WORK/AppleWWDRCAG3.cer" -k "$KEYCHAIN"
security import "$WORK/cert.p12" -k "$KEYCHAIN" -P "$CERT_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security
security set-key-partition-list -S apple-tool:,apple: -s -k "$PASSWORD" "$KEYCHAIN" >/dev/null
security list-keychains -d user -s "$KEYCHAIN"
security find-identity -v -p codesigning "$KEYCHAIN" | grep -F "Apple Distribution" >/dev/null
security cms -D -i "$WORK/profile.mobileprovision" > "$WORK/profile.plist"
python3 - "$WORK/profile.plist" <<'PY'
import sys,plistlib,os,datetime
p=plistlib.load(open(sys.argv[1],"rb"))
assert p["ExpirationDate"]>datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
e=p["Entitlements"]
assert e["application-identifier"]==os.environ["APPLE_TEAM_ID"]+".com.thethousandthchapter.app"
assert e["aps-environment"]=="production"
assert "Default" in e["com.apple.developer.applesignin"]
if os.environ.get("EXPO_PUBLIC_TTC_NATIVE_APP_CHECK_MODE")=="monitor":
    allowed=e.get("com.apple.developer.devicecheck.appattest-environment")
    assert allowed=="production" or isinstance(allowed,list) and "production" in allowed, "Missing production App Attest provisioning permission"
    print("PASS profile permits production App Attest")
PY
UUID="$(/usr/libexec/PlistBuddy -c 'Print UUID' "$WORK/profile.plist")"
PROFILE_NAME="$(/usr/libexec/PlistBuddy -c 'Print Name' "$WORK/profile.plist")"
mkdir -p "$HOME/Library/MobileDevice/Provisioning Profiles" "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
PROFILE1="$HOME/Library/MobileDevice/Provisioning Profiles/$UUID.mobileprovision"
PROFILE2="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles/$UUID.mobileprovision"
cp "$WORK/profile.mobileprovision" "$PROFILE1";cp "$WORK/profile.mobileprovision" "$PROFILE2"
export PROFILE_NAME
ruby - <<'RB'
require 'xcodeproj'
project=Xcodeproj::Project.open('ios/TheThousandthChapter.xcodeproj')
target=project.targets.find{|t| t.name=='TheThousandthChapter'} or abort 'Missing app target'
target.build_configurations.each do |c|
 c.build_settings['CODE_SIGN_STYLE']='Manual'
 c.build_settings['DEVELOPMENT_TEAM']=ENV.fetch('APPLE_TEAM_ID')
 c.build_settings['CODE_SIGN_IDENTITY']='Apple Distribution'
 c.build_settings['PROVISIONING_PROFILE_SPECIFIER']=ENV.fetch('PROFILE_NAME')
end
project.save
RB
xcodebuild -workspace ios/TheThousandthChapter.xcworkspace -scheme TheThousandthChapter -configuration Release -destination 'generic/platform=iOS' -archivePath "$WORK/TTC.xcarchive" archive
app="$WORK/TTC.xcarchive/Products/Applications/TheThousandthChapter.app"
codesign --verify --deep --strict "$app"
codesign -d --entitlements :- "$app" > "$WORK/entitlements.plist" 2>/dev/null
python3 - "$app" "$WORK/entitlements.plist" <<'PY'
from pathlib import Path
import plistlib,sys,os
app=Path(sys.argv[1])
info=plistlib.loads((app/"Info.plist").read_bytes())
assert info["CFBundleIdentifier"]=="com.thethousandthchapter.app"
assert info["CFBundleVersion"]==os.environ["TTC_IOS_BUILD_NUMBER"]
assert info["CFBundleShortVersionString"]==os.environ["TTC_RELEASE_VERSION"]
assert info["ITSAppUsesNonExemptEncryption"] is False
assert info.get("NSLocationWhenInUseUsageDescription"), "Missing location purpose string"
assert info["UIApplicationSceneManifest"]["UISceneConfigurations"]["UIWindowSceneSessionRoleApplication"][0]["UISceneDelegateClassName"]=="TTCSceneDelegate"
assert info["UIApplicationSceneManifest"]["UIApplicationSupportsMultipleScenes"] is False
e=plistlib.load(open(sys.argv[2],"rb"))
assert e["aps-environment"]=="production" and "Default" in e["com.apple.developer.applesignin"]
if os.environ.get("EXPO_PUBLIC_TTC_NATIVE_APP_CHECK_MODE")=="monitor":
    assert e.get("com.apple.developer.devicecheck.appattest-environment")=="production", "Missing production App Attest signed entitlement"
    print("PASS signed iOS production App Attest entitlement")
assert (app/"main.jsbundle").read_bytes()[:8]==bytes.fromhex("c61fbc03c103191f")
assert list(app.rglob("*.xcprivacy"))
print("PASS signed iOS beta application identity, entitlements, version, privacy and embedded Hermes bundle")
PY
otool -ov "$app/TheThousandthChapter" | grep -F TTCSceneDelegate > "$WORK/scene-symbols.txt"
test -s "$WORK/scene-symbols.txt"
echo "PASS signed native TTCSceneDelegate Objective-C runtime metadata"
mkdir -p release-output
# Export the already verified archive as an App Store Connect distribution IPA.
# This does not upload to App Store Connect and does not change tester availability.
python3 - "$WORK/export-options.plist" <<'PYTHON'
import os,plistlib,sys
opts={"method":"app-store-connect","destination":"export","signingStyle":"manual",
      "teamID":os.environ["APPLE_TEAM_ID"],"signingCertificate":"Apple Distribution",
      "provisioningProfiles":{"com.thethousandthchapter.app":os.environ["PROFILE_NAME"]},
      "manageAppVersionAndBuildNumber":False,"stripSwiftSymbols":True}
with open(sys.argv[1],"wb") as out:plistlib.dump(opts,out)
PYTHON
xcodebuild -exportArchive -archivePath "$WORK/TTC.xcarchive" -exportOptionsPlist "$WORK/export-options.plist" -exportPath "$WORK/exported"
find "$WORK/exported" -maxdepth 1 -type f -name '*.ipa' -print
ipa="$(find "$WORK/exported" -maxdepth 1 -type f -name '*.ipa' -print -quit)"
test -n "$ipa"
cp "$ipa" "release-output/TTC-React-${TTC_RELEASE_VERSION}-${TTC_IOS_BUILD_NUMBER}-candidate.ipa"
python3 - <<'PYTHON'
from pathlib import Path
import zipfile,plistlib,os
p=Path('release-output/TTC-React-'+os.environ['TTC_RELEASE_VERSION']+'-'+os.environ['TTC_IOS_BUILD_NUMBER']+'-candidate.ipa')
with zipfile.ZipFile(p) as z:
    assert z.testzip() is None
    names=[n for n in z.namelist() if n.startswith('Payload/') and n.count('/')==2 and n.endswith('.app/Info.plist')]
    assert len(names)==1
    info=plistlib.loads(z.read(names[0]))
    assert info['CFBundleIdentifier']=='com.thethousandthchapter.app'
    assert info['CFBundleShortVersionString']==os.environ['TTC_RELEASE_VERSION'] and info['CFBundleVersion']==os.environ['TTC_IOS_BUILD_NUMBER']
    assert info['UIApplicationSceneManifest']['UISceneConfigurations']['UIWindowSceneSessionRoleApplication'][0]['UISceneDelegateClassName']=='TTCSceneDelegate'
print('PASS exported App Store Connect IPA identity and version')
PYTHON
if [[ "${EXPO_PUBLIC_TTC_NATIVE_APP_CHECK_MODE:-}" == "monitor" ]]; then
  ditto -x -k "release-output/TTC-React-${TTC_RELEASE_VERSION}-${TTC_IOS_BUILD_NUMBER}-candidate.ipa" "$WORK/ipa-verify"
  codesign --verify --deep --strict "$WORK/ipa-verify/Payload/TheThousandthChapter.app"
  codesign -d --entitlements :- "$WORK/ipa-verify/Payload/TheThousandthChapter.app" > "$WORK/ipa-entitlements.plist" 2>/dev/null
  python3 - "$WORK/ipa-entitlements.plist" <<'PY'
import plistlib,sys
e=plistlib.load(open(sys.argv[1],"rb"))
assert e.get("com.apple.developer.devicecheck.appattest-environment")=="production"
assert e["aps-environment"]=="production" and "Default" in e["com.apple.developer.applesignin"]
print("PASS exported IPA includes production App Attest, push and Apple Sign-In entitlements")
PY
fi
shasum -a 256 "release-output/TTC-React-${TTC_RELEASE_VERSION}-${TTC_IOS_BUILD_NUMBER}-candidate.ipa"
printf 'TTC React %s (%s): original TestFlight profile, signed archive and exported distribution IPA verified. No TestFlight upload.\n' "$TTC_RELEASE_VERSION" "$TTC_IOS_BUILD_NUMBER" > release-output/ios-verification.txt
