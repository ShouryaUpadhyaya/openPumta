#!/usr/bin/env bash
# Build an installable release APK on this machine (no EAS account needed).
#   bash scripts/build-apk.sh                      # 64-bit phones, https://openpumta.com
#   ABIS=arm64-v8a,armeabi-v7a bash scripts/build-apk.sh   # also old 32-bit phones
#   EXPO_PUBLIC_WEB_URL=https://staging.example bash scripts/build-apk.sh
# Memory is capped so it also builds on a machine that is busy with other things.
set -euo pipefail
cd "$(dirname "$0")/.."

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export NODE_ENV=production

# Metro caches compiled files with EXPO_PUBLIC_* values baked in, so an old address could survive
rm -rf "${TMPDIR:-/tmp}/metro-cache"

npx expo prebuild -p android --no-install --clean

cd android
./gradlew assembleRelease --no-daemon \
  -PreactNativeArchitectures="${ABIS:-arm64-v8a}" \
  -Dorg.gradle.workers.max=4 \
  -Dorg.gradle.jvmargs="-Xmx2g -XX:MaxMetaspaceSize=768m"

echo "APK: $PWD/app/build/outputs/apk/release/app-release.apk"
