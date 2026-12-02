#!/bin/bash
# Turns the web app's 512px icon into a macOS .icns.
set -e
cd "$(dirname "$0")"
SRC=../public/icons/icon-512.png
SET=build/icon.iconset
rm -rf "$SET"; mkdir -p "$SET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$SRC" --out "$SET/icon_${s}x${s}.png" >/dev/null
  d=$((s*2)); [ $d -le 512 ] && sips -z $d $d "$SRC" --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
done
cp "$SRC" "$SET/icon_256x256@2x.png"
iconutil -c icns "$SET" -o build/icon.icns
