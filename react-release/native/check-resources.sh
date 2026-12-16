#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK}"
: "${JAVA_HOME:?Set JAVA_HOME to JDK 17}"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
src=modules/ttc-scan-feedback/android/src/main
aapt="$ANDROID_HOME/build-tools/36.0.0/aapt2"
"$aapt" compile --dir "$src/res" -o "$out/tones.zip"
for tone in ttc_success ttc_invalid; do
 cmp "$src/res/raw/$tone.wav" "modules/ttc-scan-feedback/ios/$tone.wav"
done
"$JAVA_HOME/bin/javac" -cp "$ANDROID_HOME/platforms/android-36/android.jar" -d "$out" "$src/java/ttc/feedback/ScanPlayer.java"
echo "PASS Android audio helper, compiled sound resources and identical iOS tones"
if test -d android/app/src/main/res; then
 "$aapt" compile --dir android/app/src/main/res -o "$out/app.zip"
 echo "PASS Android app resource compilation"
fi
