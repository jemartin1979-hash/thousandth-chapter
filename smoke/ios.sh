#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"
device=""
cleanup(){ if [[ -n "$device" ]]; then xcrun simctl shutdown "$device" || true; xcrun simctl delete "$device" || true; fi; rm -rf "$TMP"; }
trap cleanup EXIT
node smoke/fixture.cjs make "$TMP/pages"
SDK="$(xcrun --sdk iphonesimulator --show-sdk-path)"
arch="$(uname -m)"
pkg=com.thethousandthchapter.app
xcrun simctl list runtimes -j > "$TMP/runtimes.json"
xcrun simctl list devicetypes -j > "$TMP/types.json"
runtime="$(python3 - "$TMP/runtimes.json" <<'PY'
import json,sys
r=[x for x in json.load(open(sys.argv[1]))['runtimes'] if x.get('isAvailable') and 'iOS' in x['name']]
assert r,'No installed iOS simulator runtime'
print(r[-1]['identifier'])
PY
)"
xcrun simctl list devices available -j > "$TMP/devices.json"
type="$(python3 - "$TMP/devices.json" "$TMP/types.json" "$runtime" <<'PY'
import json,sys
devices=json.load(open(sys.argv[1]))['devices'].get(sys.argv[3],[])
existing=[x['deviceTypeIdentifier'] for x in devices if x.get('isAvailable') and 'iPhone' in x.get('deviceTypeIdentifier','')]
if existing:
 print(existing[0]);raise SystemExit
r=[x for x in json.load(open(sys.argv[2]))['devicetypes'] if 'iPhone' in x['name']]
assert r,'No iPhone simulator device type'
print(max(r,key=lambda x:x.get('minRuntimeVersion',0))['identifier'])
PY
)"
device="$(xcrun simctl create TTCOfflineMigrationFixture "$type" "$runtime")"
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
make_app(){
  local phase="$1" build="$2" version="$3"
  dir="$TMP/$phase.app"; mkdir -p "$dir"
  xcrun swiftc -sdk "$SDK" -target "$arch-apple-ios15.1-simulator" -parse-as-library smoke/Fixture.swift -o "$dir/Fixture"
  cp "$TMP/pages/$phase.html" "$dir/page.html"
  python3 - "$dir/Info.plist" "$build" "$version" <<'PY'
import plistlib,sys
with open(sys.argv[1],'wb') as f: plistlib.dump({'CFBundleIdentifier':'com.thethousandthchapter.app','CFBundleExecutable':'Fixture','CFBundleName':'Offline Fixture','CFBundleVersion':sys.argv[2],'CFBundleShortVersionString':sys.argv[3],'CFBundlePackageType':'APPL','LSRequiresIPhoneOS':True,'MinimumOSVersion':'15.1','UIDeviceFamily':[1,2],'CFBundleSupportedPlatforms':['iPhoneSimulator'],'UIApplicationSceneManifest':{'UIApplicationSupportsMultipleScenes':False,'UISceneConfigurations':{'UIWindowSceneSessionRoleApplication':[{'UISceneConfigurationName':'Fixture','UISceneClassName':'UIWindowScene','UISceneDelegateClassName':'TTCFixtureScene'}]}}},f)
PY
  codesign --force --sign - "$dir"
}
get_result(){
 local phase="$1" data
 data="$(xcrun simctl get_app_container "$device" "$pkg" data)"
 for n in $(seq 1 40); do
  if test -s "$data/Documents/legacy-result.json"; then node smoke/fixture.cjs "$phase" "$data/Documents/legacy-result.json"; return; fi
  sleep 1
 done
 echo "Timed out waiting for $phase"; exit 1
}
make_app seed 79 1.24.4
make_app recover 81 1.25.0
xcrun simctl install "$device" "$TMP/seed.app"
xcrun simctl launch "$device" "$pkg"
get_result seed
xcrun simctl terminate "$device" "$pkg"
data="$(xcrun simctl get_app_container "$device" "$pkg" data)"
rm -f "$data/Documents/legacy-result.json"
xcrun simctl install "$device" "$TMP/recover.app"
xcrun simctl launch "$device" "$pkg"
get_result recover
echo "iOS same-bundle simulator upgrade test complete. No live account or cloud access."
