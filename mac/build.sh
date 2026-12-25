#!/bin/zsh
set -eu
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/帧记.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>FrameBoard</string>
<key>CFBundleIdentifier</key><string>app.frameboard.portable</string>
<key>CFBundleName</key><string>帧记</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>18</string>
<key>CFBundleShortVersionString</key><string>0.7.0</string>
<key>CFBundleIconFile</key><string>Icon</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
<key>NSDocumentsFolderUsageDescription</key><string>读取审片视频，在本机保存本机批注和帧图。</string>
</dict></plist>
PLIST
srcdir=$stage
cp mac/App.swift "$srcdir/main.swift"
swiftc -O -file-prefix-map "$PWD"=. -file-prefix-map "$stage"=./mac -target arm64-apple-macosx14.0 "$srcdir/main.swift" mac/Notify.swift -o "$app/MacOS/FrameBoard"
tempdir=$stage
mkdir "$tempdir/App.iconset"
for side in 16 32 128 256 512; do
 for scale in 1 2; do
  suffix=""
  if [[ $scale == 2 ]]; then suffix="@2x"; fi
  sips -s format png -z $((side * scale)) $((side * scale)) web/logo.svg --out "$tempdir/App.iconset/icon_${side}x${side}$suffix.png" >/dev/null
 done
done
iconutil -c icns "$tempdir/App.iconset" -o "$app/Resources/Icon.icns"
python3 build_mac.py "$app/Resources"
codesign --force --sign - "$stage/帧记.app"
codesign --verify --strict "$stage/帧记.app"
mkdir -p dist
out="dist/FrameBoard-macOS-arm64.zip"
ditto -c -k --norsrc --keepParent "$stage/帧记.app" "$out"
(cd dist; shasum -a 256 FrameBoard-macOS-arm64.zip > FrameBoard-macOS-arm64.zip.sha256)
