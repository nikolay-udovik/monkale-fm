#!/bin/sh
# Ad-hoc signs the .app inside each given mac zip with rcodesign (apple-codesign) and rewrites the zip. Needs unzip and zip.
# Usage: sign-mac.sh <rcodesign> <zip>...
set -eu
RC=$1; shift
for z in "$@"; do
  zabs=$(cd "$(dirname "$z")" && pwd)/$(basename "$z")
  tmp=$(mktemp -d)
  unzip -q "$zabs" -d "$tmp"
  app=$(find "$tmp" -maxdepth 1 -name '*.app' | head -n1)
  [ -n "$app" ] || { echo "sign-mac: no .app in $z" >&2; rm -rf "$tmp"; exit 1; }
  "$RC" sign "$app" >"$tmp/rcodesign.log" 2>&1 || { cat "$tmp/rcodesign.log" >&2; rm -rf "$tmp"; exit 1; }
  (cd "$tmp" && zip -qry "$tmp/new.zip" "$(basename "$app")") # symlinks kept; the original zip stays until this succeeds
  mv "$tmp/new.zip" "$zabs"
  rm -rf "$tmp"
  echo "ad-hoc signed $(basename "$z")"
done
