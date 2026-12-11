#!/usr/bin/env bash
set -euo pipefail
umask 077
for name in CERTIFICATE CERT_PASSWORD PROFILE API_KEY API_KEY_ID API_ISSUER_ID APPLE_TEAM_ID; do
  if [[ -z "${!name:-}" ]]; then
    echo "::error::Missing signing or upload configuration: $name"
    exit 1
  fi
done
test -s ios/App/App/GoogleService-Info.plist || { echo "::error::Firebase iOS configuration is required"; exit 1; }
WORK="$(mktemp -d)"
KEYCHAIN="$WORK/signing.keychain-db"
PASSWORD="$(openssl rand -hex 24)"
PROFILE_PATH=""
KEY_FILE=""
cleanup() {
  security delete-keychain "$KEYCHAIN" >/dev/null 2>&1 || true
  [[ -z "$PROFILE_PATH" ]] || rm -f "$PROFILE_PATH"
  [[ -z "$KEY_FILE" ]] || rm -f "$KEY_FILE"
  rm -rf "$WORK"
}
trap cleanup EXIT
printf '%s' "$CERTIFICATE" | base64 -D > "$WORK/cert.p12"
printf '%s' "$PROFILE" | base64 -D > "$WORK/profile.mobileprovision"
security create-keychain -p "$PASSWORD" "$KEYCHAIN"
security set-keychain-settings -lut 21600 "$KEYCHAIN"
security unlock-keychain -p "$PASSWORD" "$KEYCHAIN"
# Windows exports the leaf certificate and private key. Supply Apple's
# official G3 intermediate (do not override the OS trust policy).
curl --fail --silent --show-error --location https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer -o "$WORK/AppleWWDRCAG3.cer"
security import "$WORK/AppleWWDRCAG3.cer" -k "$KEYCHAIN"
security import "$WORK/cert.p12" -k "$KEYCHAIN" -P "$CERT_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security
security set-key-partition-list -S apple-tool:,apple: -s -k "$PASSWORD" "$KEYCHAIN" >/dev/null
security list-keychains -d user -s "$KEYCHAIN"
security find-identity -v -p codesigning "$KEYCHAIN" | grep -F "Apple Distribution" >/dev/null || { echo "::error::Apple Distribution certificate and matching private key were not recognized"; exit 1; }
security cms -D -i "$WORK/profile.mobileprovision" > "$WORK/profile.plist"
python3 scripts/verify-ios-profile.py --plist "$WORK/profile.plist"
UUID="$(/usr/libexec/PlistBuddy -c 'Print UUID' "$WORK/profile.plist")"
PROFILE_NAME="$(/usr/libexec/PlistBuddy -c 'Print Name' "$WORK/profile.plist")"
APP_IDENTIFIER="$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:application-identifier' "$WORK/profile.plist")"
[[ "$APP_IDENTIFIER" == "$APPLE_TEAM_ID.com.thethousandthchapter.app" ]] || { echo "::error::Provisioning profile has the wrong app identifier"; exit 1; }
PUSH_ENV="$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:aps-environment' "$WORK/profile.plist" 2>/dev/null || true)"
[[ "$PUSH_ENV" == production ]] || { echo "::error::Regenerate the App Store profile with Push Notifications enabled and update TTC_IOS_PROFILE_BASE64."; exit 1; }
APPLE_SIGN_IN="$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:com.apple.developer.applesignin:0' "$WORK/profile.plist" 2>/dev/null || true)"
[[ "$APPLE_SIGN_IN" == Default ]] || { echo "::error::The existing App Store profile does not include Sign in with Apple. An account holder must update the capability/profile before this release can be signed."; exit 1; }
mkdir -p "$HOME/Library/MobileDevice/Provisioning Profiles" "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
PROFILE_PATH="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles/$UUID.mobileprovision"
cp "$WORK/profile.mobileprovision" "$PROFILE_PATH"
cp "$WORK/profile.mobileprovision" "$HOME/Library/MobileDevice/Provisioning Profiles/$UUID.mobileprovision"
# Set signing on the application target only; avoid imposing a profile on Pods.
APPLE_TEAM_ID="$APPLE_TEAM_ID" PROFILE_NAME="$PROFILE_NAME" ruby - <<'RB'
require 'xcodeproj'
p = Xcodeproj::Project.open('ios/App/App.xcodeproj')
t = p.targets.find { |target| target.name == 'App' } or abort 'Missing App target'
t.build_configurations.each do |c|
  c.build_settings['CODE_SIGN_STYLE'] = 'Manual'
  c.build_settings['DEVELOPMENT_TEAM'] = ENV.fetch('APPLE_TEAM_ID')
  c.build_settings['CODE_SIGN_IDENTITY'] = 'Apple Distribution'
  c.build_settings['PROVISIONING_PROFILE_SPECIFIER'] = ENV.fetch('PROFILE_NAME')
end
p.save
RB
xcodebuild -workspace ios/App/App.xcworkspace -scheme App -configuration Release -destination 'generic/platform=iOS' -archivePath "$WORK/App.xcarchive" archive
# Verify the actual signed archive before any upload.
python3 scripts/check-ios-sdk.py "$WORK/App.xcarchive/Products/Applications/App.app/Info.plist"
python3 scripts/verify-ios-scene.py "$WORK/App.xcarchive/Products/Applications/App.app"
# Verify the archived binary metadata, not merely project settings.
python3 - "$WORK/App.xcarchive/Products/Applications/App.app/Info.plist" <<'PYTHON'
import os, plistlib, sys
with open(sys.argv[1], "rb") as source:
    info = plistlib.load(source)
minimum = info.get("MinimumOSVersion", "0")
assert tuple(map(int, minimum.split("."))) >= (15, 0), f"Unexpected minimum OS: {minimum}"
if os.environ.get("TTC_IOS_EXPORT_EXEMPT", "true") == "true":
    assert info.get("ITSAppUsesNonExemptEncryption") is False, "Missing approved export declaration"
print(f"Verified archived iOS minimum: {minimum}; SDK: {info.get('DTSDKName', 'unknown')}; export declaration present: {'ITSAppUsesNonExemptEncryption' in info}")
PYTHON
python3 - "$WORK/export.plist" "$PROFILE_NAME" "$APPLE_TEAM_ID" <<'PY'
import plistlib, sys
with open(sys.argv[1], 'wb') as f:
    plistlib.dump({'method':'app-store-connect','destination':'export','signingStyle':'manual','teamID':sys.argv[3],'signingCertificate':'Apple Distribution','provisioningProfiles':{'com.thethousandthchapter.app':sys.argv[2]}},f)
PY
codesign -d --entitlements :- "$WORK/App.xcarchive/Products/Applications/App.app" > "$WORK/signed-entitlements.plist" 2>/dev/null
[[ "$(/usr/libexec/PlistBuddy -c 'Print :aps-environment' "$WORK/signed-entitlements.plist")" == production ]] || { echo "::error::Signed app missing production push entitlement."; exit 1; }
[[ "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.applesignin:0' "$WORK/signed-entitlements.plist")" == Default ]] || { echo "::error::Signed app missing approved Sign in with Apple entitlement."; exit 1; }
test -s "$WORK/App.xcarchive/Products/Applications/App.app/PrivacyInfo.xcprivacy" || { echo "::error::Signed app missing required Filesystem privacy manifest."; exit 1; }
if [[ "${TTC_IOS_SKIP_UPLOAD:-false}" == true ]]; then echo "Signed candidate verified; TestFlight upload intentionally skipped."; exit 0; fi
xcodebuild -exportArchive -archivePath "$WORK/App.xcarchive" -exportOptionsPlist "$WORK/export.plist" -exportPath "$WORK/export"
mkdir -p "$HOME/.appstoreconnect/private_keys"
KEY_FILE="$HOME/.appstoreconnect/private_keys/AuthKey_$API_KEY_ID.p8"
printf '%s' "$API_KEY" > "$KEY_FILE"
IPA="$(find "$WORK/export" -name '*.ipa' -print -quit)"
test -n "$IPA"
xcrun altool --upload-app -f "$IPA" --type ios --apiKey "$API_KEY_ID" --apiIssuer "$API_ISSUER_ID"
