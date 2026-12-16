#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
node smoke/fixture.cjs make "$TMP/pages"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
TOOLS="$(find "$SDK/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)"
JAR="$(find "$SDK/platforms" -name android.jar | sort -V | tail -1)"
test -f "$JAR"; test -x "$TOOLS/aapt2"
keytool -genkeypair -keystore "$TMP/test.jks" -storepass android -keypass android -alias fixture -keyalg RSA -keysize 2048 -dname CN=Fixture -validity 1 >/dev/null 2>&1
mkdir -p "$TMP/classes" "$TMP/dex"
javac -source 8 -target 8 -classpath "$JAR" -d "$TMP/classes" smoke/MainActivity.java
"$TOOLS/d8" --min-api 26 --lib "$JAR" --output "$TMP/dex" $(find "$TMP/classes" -name '*.class')
make_app() {
  local phase="$1" code="$2" version="$3"
  mkdir -p "$TMP/$phase/assets"
  cp "$TMP/pages/$phase.html" "$TMP/$phase/assets/page.html"
  cat > "$TMP/$phase/AndroidManifest.xml" <<EOF
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.thethousandthchapter.app" android:versionCode="$code" android:versionName="$version">
<uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
<uses-permission android:name="android.permission.INTERNET"/>
<application android:debuggable="true" android:label="Offline fixture" android:allowBackup="false"><activity android:name=".MainActivity" android:exported="true"/></application></manifest>
EOF
  "$TOOLS/aapt2" link -o "$TMP/$phase/unsigned.apk" -I "$JAR" --manifest "$TMP/$phase/AndroidManifest.xml" -A "$TMP/$phase/assets"
  (cd "$TMP/dex"; zip -q "$TMP/$phase/unsigned.apk" classes.dex)
  "$TOOLS/zipalign" -f 4 "$TMP/$phase/unsigned.apk" "$TMP/$phase/aligned.apk"
  "$TOOLS/apksigner" sign --ks "$TMP/test.jks" --ks-key-alias fixture --ks-pass pass:android --key-pass pass:android --out "$TMP/$phase.apk" "$TMP/$phase/aligned.apk"
}
make_app seed 124041 1.24.4
make_app recover 125002 1.25.0
pkg=com.thethousandthchapter.app
get_result(){
 local phase="$1"
 for n in $(seq 1 40); do
  if adb shell run-as "$pkg" cat files/legacy-result.json > "$TMP/$phase.json" 2>/dev/null && test -s "$TMP/$phase.json"; then
   node smoke/fixture.cjs "$phase" "$TMP/$phase.json"; return
  fi
  sleep 1
 done
 echo "Timed out waiting for $phase"; adb logcat -d -s AndroidRuntime chromium | tail -80; exit 1
}
adb install "$TMP/seed.apk"
adb shell am start -n "$pkg/.MainActivity"
get_result seed
adb shell am force-stop "$pkg"
# Remove only the test result marker, never the old origin storage, before installing.
adb shell run-as "$pkg" rm -f files/legacy-result.json
adb install -r "$TMP/recover.apk"
adb shell am start -n "$pkg/.MainActivity"
get_result recover
echo "Android same-package upgrade test complete. No live account or cloud access."
