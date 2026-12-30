#!/usr/bin/env bash
# Run one part of the Firefox checks, or all parts in order on a clean desktop.
set -euo pipefail
cd "$(dirname "$0")/.."
package=singlefile-extension-firefox.zip

case ${1:-all} in
    build)
        ./build-extension.sh --keyless
        git diff --exit-code HEAD -- lib
        npx --no-install eslint .
        if [[ ${2:-all} == deletion ]]; then
            node --test test/batch-urls.test.js test/chatgpt-recovery.test.js test/browser-packages.test.js
        else
            npm test
            python3 -B test/upstream-sync.py
        fi
        if [[ $(LC_ALL=C tr -d '\11\12\15\40-\176' < lib/single-file-zip.min.js | wc -c) -ne 0 ]]; then
            echo "The ZIP reader embedded in saved pages must contain only ASCII characters." >&2
            exit 1
        fi
        grep -q WOLEET_API_KEY_PLACEHOLDER src/lib/woleet/woleet.js
        grep -q WOLEET_API_KEY_PLACEHOLDER lib/single-file-extension-background.js
        if git grep -q 'eyJhbGciOiJIUzI1NiJ9' -- ':!.github' ':!test/check-firefox.sh'; then
            echo "A tracked file appears to contain a private token." >&2
            exit 1
        fi
        unzip -p "$package" lib/single-file-extension-background.js | grep WOLEET_API_KEY_PLACEHOLDER >/dev/null
        unzip -tq "$package"
        unzip -tq singlefile-extension-chrome.zip
        unzip -tq singlefile-extension-source.zip
        python3 test/installation-packages.py
        echo "Rebuilding the Firefox and Chrome extensions from the source ZIP"
        comparison=$(mktemp -d)
        trap 'rm -rf "$comparison"' EXIT
        unzip -q singlefile-extension-source.zip -d "$comparison/source"
        "$comparison/source/build-extension.sh" --keyless
        unzip -q "$package" -d "$comparison/original"
        unzip -q "$comparison/source/$package" -d "$comparison/rebuilt"
        diff -qr "$comparison/original" "$comparison/rebuilt"
        unzip -q singlefile-extension-chrome.zip -d "$comparison/chrome-original"
        unzip -q "$comparison/source/singlefile-extension-chrome.zip" -d "$comparison/chrome-rebuilt"
        diff -qr "$comparison/chrome-original" "$comparison/chrome-rebuilt"
        echo "The source ZIP reproduced every file in both browser packages."
        sha256sum "$package" singlefile-extension-chrome.zip singlefile-extension-source.zip | tee SHA256SUMS
        ;;
    batch)
        python3 test/batch-save.py "$package"
        ;;
    conversations)
        CONVERSATION_GROUP="${2:-}" python3 test/firefox-chatgpt.py "$package"
        ;;
    history)
        python3 test/firefox-chatgpt-history.py "$package"
        ;;
    controls|pictures)
        if [[ $1 == controls ]]; then
            checks=(references order fixed-width debug controls shared-icons startup)
        else
            checks=(tab-icon media placeholders image-layout appearance)
        fi
        failed=()
        for check in "${checks[@]}"; do
            echo "Running the Firefox $check checks"
            python3 "test/firefox-chatgpt-$check.py" "$package" || failed+=("$check")
        done
        if (( ${#failed[@]} )); then
            echo "The following Firefox checks failed: ${failed[*]}" >&2
            exit 1
        fi
        ;;
    upgrade)
        python3 test/firefox-upgrade.py "$package" ../upstream
        ;;
    functional|unpacked)
        suite=../single-file-tests
        expected=244f548c02f105c93b68b5769015d65ed5447f91
        if [[ $(git -C "$suite" rev-parse HEAD) != "$expected" ]]; then
            echo "Use the single-file-tests revision listed in README-BUILD.md." >&2
            exit 1
        fi
        patches=("$PWD/test/upstream-singlefile-variables.patch" "$PWD/test/upstream-batch-retention.patch")
        cd "$suite"
        for patch in "${patches[@]}"; do
            if ! git apply --reverse --check --unidiff-zero "$patch" 2>/dev/null; then
                git apply --unidiff-zero "$patch"
            fi
        done
        export SF_FIREFOX_PATH="${FIREFOX_BINARY:-${SF_FIREFOX_PATH:-}}"
        arguments=(--browser=firefox --shard="${2:-1/1}")
        if [[ $1 == functional ]]; then
            arguments+=(--release)
        fi
        node extension/run.mjs "${arguments[@]}"
        ;;
    all)
        for group in build upgrade batch conversations controls history pictures functional unpacked; do
            bash test/check-firefox.sh "$group"
        done
        ;;
    *)
        echo "Choose build, upgrade, batch, conversations, controls, history, pictures, functional, unpacked or all." >&2
        exit 2
        ;;
esac
