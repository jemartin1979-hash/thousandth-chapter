#!/usr/bin/env bash
# Exercise the embed commands without producing an installer.
set -euo pipefail
export CI=1 EXPO_OFFLINE=1 NODE_ENV=production
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
for platform in android ios; do
 dir="$out/$platform"
 mkdir -p "$dir/assets"
 node_modules/.bin/expo export:embed --entry-file native/index.js --platform "$platform" --dev false --max-workers 2 --bundle-output "$dir/main.jsbundle" --assets-dest "$dir/assets" --reset-cache
 test -s "$dir/main.jsbundle"
 find "$dir/assets" -iname '*greatvibes*' |grep -qi 'greatvibes'
 echo "PASS $platform production bundle and branded font export"
done
