#!/usr/bin/env bash
# Run in a private desktop session. The shortcut tests send real keystrokes to
# Chrome and the debug test replaces the clipboard with a synthetic report.
# Example: xvfb-run -a -s '-screen 0 1600x1200x24' bash test/check-chrome.sh all
set -euo pipefail
cd "$(dirname "$0")/.."
package=singlefile-extension-chrome.zip
export SINGLEFILE_TEST_BROWSER=chrome PYTHONDONTWRITEBYTECODE=1
unset CONVERSATION_GROUP

failed=()
check_capture() {
    local script=$1
    shift
    echo "Running $script in Chrome with $package $*"
    python3 "test/$script.py" "$package" "$@" || failed+=("$script $*")
}

basic_cases=(window ordinary shortcut-window shortcut-selection)
case ${1:-all} in
    smoke)
        check_capture firefox-chatgpt "${basic_cases[@]}"
        ;;
    batch)
        check_capture batch-save
        check_capture chat-deletion
        ;;
    conversations)
        check_capture chrome-viewer
        check_capture firefox-chatgpt "${basic_cases[@]}"
        check_capture firefox-chatgpt shells hydrate reverse transcript gap empty busy incomplete completing
        ;;
    streaming)
        check_capture firefox-chatgpt anonymous tool accessories stream stream-late disclosure mixed
        check_capture firefox-chatgpt no-messages cancel navigate navigate-late branch
        ;;
    window-500|reverse-500)
        check_capture firefox-chatgpt "$1"
        ;;
    long)
        check_capture firefox-chatgpt long
        check_capture firefox-chatgpt-order
        ;;
    graphics)
        check_capture firefox-chatgpt bar-chart
        check_capture firefox-chatgpt reply-images reply-images-unavailable
        check_capture firefox-chatgpt visuals missing-visual
        check_capture firefox-chatgpt graphic-colors
        check_capture chrome-fallback
        ;;
    frames)
        check_capture firefox-chatgpt renderer-content renderer-many
        ;;
    delayed)
        check_capture firefox-chatgpt lazy-visuals-30 portal-visuals
        ;;
    controls)
        check_capture firefox-chatgpt-appearance controls
        check_capture firefox-chatgpt-appearance light dark column
        check_capture firefox-chatgpt-media
        check_capture firefox-chatgpt-placeholders
        check_capture chrome-debug
        ;;
    history)
        check_capture firefox-chatgpt-history persistent recovers disappears quoted \
            busy twice missing ambiguous skip
        ;;
    layout)
        check_capture firefox-chatgpt attachments deleted-images
        check_capture firefox-chatgpt-fixed-width
        check_capture firefox-chatgpt-image-layout
        check_capture firefox-chatgpt-references
        check_capture firefox-chatgpt-shared-icons
        ;;
    all)
        for group in batch conversations streaming window-500 reverse-500 long graphics frames delayed controls history layout; do
            bash test/check-chrome.sh "$group" || failed+=("$group")
        done
        ;;
    *)
        echo "Choose smoke, batch, conversations, streaming, window-500, reverse-500, long, graphics, frames, delayed, controls, history, layout or all." >&2
        exit 2
        ;;
esac

if (( ${#failed[@]} )); then
    printf 'Chrome checks failed for %s\n' "${failed[@]}" >&2
    exit 1
fi
