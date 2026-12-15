#!/bin/sh
# Builds the online demo: the real index.html plus demo.js, which plays the role of FreshRSS.
# Usage: demo/build.sh [output folder] (default: _site)
set -eu
cd "$(dirname "$0")/.."
out="${1:-_site}"
mkdir -p "$out"
cp -r fonts icon-192.png icon-512.png demo/demo.js "$out/"
v=$(git describe --tags --match 'v[0-9]*' --abbrev=0 2>/dev/null || true)
# - demo.js runs before the app's script
# - no manifest: the demo is not meant to be installed
# - no usage statistics, so no consent banner either
# - version badge: last release
sed -e 's#^<link rel="manifest".*#<script src="demo.js"></script>#' \
    -e 's#<title>Lightning RSS Reader</title>#<title>Lightning RSS Reader demo</title>#' \
    -e "s#const GA='[^']*'#const GA=''#" \
    ${v:+-e "s#<small id=\"ver\">v\([0-9]*\)</small>#<small id=\"ver\" title=\"Build \1\">$v</small>#"} \
    index.html > "$out/index.html"
# stop here if index.html changed and a replacement no longer applies
grep -q '<script src="demo.js"></script>' "$out/index.html"
grep -q "const GA=''" "$out/index.html"
! grep -q 'rel="manifest"' "$out/index.html"
