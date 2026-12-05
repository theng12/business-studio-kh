#!/usr/bin/env bash
# Local KH Updater installer; publishing remains a separate step.
set -euo pipefail
cd "$(dirname "$0")/.."
unset ELECTRON_RUN_AS_NODE
VERSION="$(node -p "require('./package.json').version")"
APP="dist/mac-arm64/Business Studio KH.app"
DMG="dist/Business Studio KH-$VERSION.dmg"
STAGE="$(mktemp -d -t media-updater)"
trap 'npm run native:host' EXIT
npm run build:sparkle
npm run webclient:bundle
npm run build
./node_modules/.bin/electron-builder --dir --arm64 --publish never
# electron-builder signs nested code and the bundle via build.mac.sign (scripts/sign-mac.js).
codesign --verify --deep --strict "$APP"
codesign -dvv "$APP" 2>&1 | grep -x "Authority=${MEDIA_SIGNING_IDENTITY:-KH Studio Local Signing}" >/dev/null
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Contents/Info.plist")" = 'com.terranash.mediastudiokh'
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")" = "$VERSION"
ditto "$APP" "$STAGE/Business Studio KH.app"
ln -s /Applications "$STAGE/Applications"
if [ -e "$DMG" ]; then
  # Owner 2026-11-12: a superseded build rotates into the one Desktop trash
  # (owner 2026-11-18: no `_trash` inside a checkout).
  ROTATE="$HOME/Desktop/_trash/business-studio-kh/$(date +%Y-%m-%d) retention"
  mkdir -p "$ROTATE"
  mv "$DMG" "$ROTATE/$(basename "$DMG" .dmg) $(date +%H-%M-%S).dmg"
fi
hdiutil create -volname "Business Studio KH $VERSION" -srcfolder "$STAGE" -format UDZO "$DMG"
codesign --sign - "$DMG"
codesign --verify --strict "$DMG"
hdiutil verify "$DMG"
# A public download must not carry the owner's network or machine identity.
node scripts/scan-dmg-leaks.js "$DMG"
STAGING="$HOME/Desktop/_trash/business-studio-kh/$(date +%Y-%m-%d) updater-staging"
mkdir -p "$STAGING"
mv "$STAGE" "$STAGING/$(basename "$STAGE")"
# Owner 2026-11-12: retention is automatic — keep the newest two installers,
# move anything older to the one Desktop trash (guards and receipt in the script).
node scripts/retain-dist.js
printf 'Built %s (com.terranash.mediastudiokh, %s)\n' "$DMG" "$VERSION"
