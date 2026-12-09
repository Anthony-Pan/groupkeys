#!/bin/sh
# Build the Chrome Web Store upload: dist/groupkeys-<version>.zip
set -eu
cd "$(dirname "$0")/.."
version=$(node -p "require('./manifest.json').version")
out="dist/groupkeys-$version.zip"
mkdir -p dist
rm -f "$out"
zip -q -X "$out" manifest.json background.js settings.js groups.js instant-keys.js \
  options.html options.css options.js popup.html popup.css popup.js \
  icons/icon16.png icons/icon32.png icons/icon48.png icons/icon128.png
echo "$out"
unzip -l "$out"
