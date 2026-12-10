#!/bin/sh
# Builds build/NashMaxCapture.app with swiftc (arm64, no Xcode project).
#   ./build.sh            build + bundle + sign + static checks
#   ./build.sh --verify   also renders the real app's web view in every state into .impeccable/review/
set -eu
cd "$(dirname "$0")"
ROOT=$(pwd)
APP="$ROOT/build/NashMaxCapture.app"
TMP="$ROOT/build/tmp"
SDK=$(xcrun --show-sdk-path --sdk macosx)

echo "==> clean"
rm -rf "$APP" "$TMP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$TMP"

echo "==> app icon"
if [ ! -f assets/nashmax-app-icon-1024.png ] || [ tools/make_icon.swift -nt assets/nashmax-app-icon-1024.png ]; then
  xcrun swiftc -O -sdk "$SDK" tools/make_icon.swift -o "$TMP/make_icon"
  "$TMP/make_icon" assets/nashmax-app-icon-1024.png 1024
fi
sips -z 512 512 assets/nashmax-app-icon-1024.png --out assets/nashmax-app-icon-512.png >/dev/null
ICONSET="$TMP/AppIcon.iconset"
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s assets/nashmax-app-icon-1024.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  d=$((s * 2))
  sips -z $d $d assets/nashmax-app-icon-1024.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

echo "==> swiftc"
xcrun swiftc -O -swift-version 5 -warnings-as-errors \
  -sdk "$SDK" -target arm64-apple-macos14.0 \
  -framework AppKit -framework WebKit -framework ScreenCaptureKit \
  -framework Security -framework AuthenticationServices -framework CryptoKit \
  Sources/*.swift -o "$APP/Contents/MacOS/NashMaxCapture"

echo "==> resources"
cp Info.plist "$APP/Contents/Info.plist"
cp -R ui "$APP/Contents/Resources/ui"
find "$APP/Contents/Resources/ui" -name '.DS_Store' -delete

echo "==> sign (ad hoc, so Screen Recording permission sticks to a stable identity)"
codesign --force --deep --sign - --identifier com.nashmax.capture "$APP"

echo "==> checks"
plutil -lint "$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Print :CFBundleURLTypes:0:CFBundleURLSchemes:0" "$APP/Contents/Info.plist" | grep -qx nashmax && echo "url scheme: nashmax:// registered"
codesign --verify --strict "$APP" && echo "codesign: ok"
file "$APP/Contents/MacOS/NashMaxCapture"
test -f "$APP/Contents/Resources/ui/index.html"
test -f "$APP/Contents/Resources/ui/fonts/doto.woff2"
echo "bundle: $(du -sh "$APP" | cut -f1)"

if [ "${1:-}" = "--verify" ]; then
  echo "==> render every state through the real web view"
  OUT="$ROOT/.impeccable/review"
  mkdir -p "$OUT"
  # With NASHMAX_SNAPSHOT_AUTH_EMAIL / _PASSWORD (and an auth server at NASHMAX_AUTH_BASE or 127.0.0.1:8788)
  # the snapshot run also signs in for real and walks the PKCE hand-off; otherwise it renders a sample account.
  "$APP/Contents/MacOS/NashMaxCapture" --snapshot "$OUT" &
  PID=$!
  i=0
  while kill -0 $PID 2>/dev/null && [ $i -lt 90 ]; do sleep 1; i=$((i + 1)); done
  kill $PID 2>/dev/null || true
  cat "$OUT/snapshot-log.txt"
fi
rm -rf "$TMP"
echo "==> built $APP"
