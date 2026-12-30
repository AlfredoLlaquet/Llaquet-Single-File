#!/bin/bash
# Modified December 30, 2026 for Llaquet Single File. Build the two
# browser packages and the source archive from this same checkout.
set -euo pipefail

if [[ $# -gt 1 || ( $# -eq 1 && ${1:-} != --keyless ) ]]; then
    echo "Usage: ./build-extension.sh [--keyless]" >&2
    exit 2
fi
if ! command -v zip > /dev/null; then
    echo "zip is required, please install it" >&2
    exit 1
fi

cd "$(dirname "$0")"
npm ci --no-fund --no-audit
./build.sh
node chrome/assemble.mjs
node --test test/removed-destinations.test.js

notices=(LICENSE THIRD_PARTY_NOTICES.txt)
source_zip=singlefile-extension-source.zip
firefox_zip=singlefile-extension-firefox.zip
chrome_zip=singlefile-extension-chrome.zip
rm -f "$source_zip" "$firefox_zip" "$chrome_zip"
zip -qr "$source_zip" "${notices[@]}" manifest.json package.json package-lock.json \
    _locales src chrome upstream-revisions.json tools/sync-upstream.py tools/installation-files.json test rollup*.js eslint.config.mjs build-extension.sh build.sh node_modules/single-file-core node_modules/modern-screenshot \
    -x '*/__pycache__/*' '*.py[co]'

# zip -MM stops the build if any reviewed file is missing.
install_files() {
    node -e 'const list = require("./tools/installation-files.json");
        for (const path of list.shared.concat(list[process.argv[1]])) console.log(path)' "$1"
}
cp LICENSE THIRD_PARTY_NOTICES.txt .staging/chrome/
install_files chrome | (cd .staging/chrome && zip -q -MM "../../$chrome_zip" -@)
store_key=
if [[ $# -eq 0 ]]; then
    store_key=${WOLEET_API_KEY:-}
    if [[ -z $store_key && -f .woleet-key ]]; then
        store_key=$(cat .woleet-key)
    fi
fi
if [[ -z $store_key ]]; then
    install_files firefox | zip -q -MM "$firefox_zip" -@
else
    staging=$(mktemp -d)
    trap 'rm -rf "$staging"' EXIT
    install_files firefox | tar -cf - -T - | tar -xf - -C "$staging"
    background=lib/single-file-extension-background.js
    sed "s|WOLEET_API_KEY_PLACEHOLDER|$store_key|" "$background" > "$staging/$background"
    grep -Fq -- "$store_key" "$staging/$background"
    output=$PWD/$firefox_zip
    install_files firefox | (cd "$staging" && zip -q -MM "$output" -@)
fi
