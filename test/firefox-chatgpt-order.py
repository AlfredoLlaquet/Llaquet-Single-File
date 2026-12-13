"""Check that Firefox saves every message once and revisits uncertain parts of a chat.

Run python3 test/firefox-chatgpt-order.py path/to/the-firefox-package.zip.
The same dependencies as firefox-chatgpt.py apply. All messages are invented.
"""

import json
import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))


def conversation():
    # In twelve turns, a total of nineteen additional prompts share their
    # turn with the first prompt. Two replies interrupt a run of prompts.
    extra_prompts = {10: 2, 15: 1, 20: 1, 32: 1, 34: 1, 45: 5,
                     51: 1, 60: 2, 77: 1, 80: 2, 92: 1, 97: 1}
    messages = []
    for number in range(1, 101):
        roles = ["user"] * (1 + extra_prompts.get(number, 0))
        if number == 10:
            roles = ["user", "assistant", "user", "assistant", "user"]
        elif number not in (18, 40, 91):
            roles.append("assistant")
        turn = f"message-{len(messages) + 1}"
        for index, role in enumerate(roles):
            identifier = f"message-{len(messages) + 1}"
            text = f"Reply {number}, part {index + 1}." if role == "assistant" else (
                "Say that again." if number in (10, 45, 80) else f"Prompt {number}, part {index + 1}.")
            messages.append(dict(turn=turn, index=index, role=role, identifier=identifier, text=text))
    return messages


HTML = """<!doctype html><meta charset="utf-8"><title>Messages that share a turn</title>
<style>
body { margin: 0; font: 16px/24px sans-serif }
#viewport { overflow-y: auto; overflow-anchor: none; height: 480px }
p { box-sizing: border-box; margin: 0; padding: 8px; height: 48px }
strong { color: #773311; font-weight: 700 }
em { color: #154e29; font-style: italic }
</style>
<main data-slot="conversation">
    <div id="viewport" data-app-action-timeline-scroll role="region">
        <div id="above"></div><div id="visible"></div><div id="below"></div>
    </div>
</main>
<script>
const messages = MESSAGES;
const viewport = document.getElementById("viewport");
const visible = document.getElementById("visible");
const rowHeight = 48;
window.maximumMounted = 0;
function render() {
    const first = Math.max(0, Math.floor(viewport.scrollTop / rowHeight) - 3);
    const last = Math.min(messages.length, Math.ceil((viewport.scrollTop + viewport.clientHeight) / rowHeight) + 3);
    document.getElementById("above").style.height = first * rowHeight + "px";
    document.getElementById("below").style.height = (messages.length - last) * rowHeight + "px";
    window.maximumMounted = Math.max(window.maximumMounted, last - first);
    visible.replaceChildren();
    let group;
    for (const {turn, index, role, identifier, text} of messages.slice(first, last)) {
        if (group?.dataset.turnKey !== turn) {
            group = document.createElement("section");
            group.dataset.turnKey = turn;
            visible.append(group);
        }
        const row = document.createElement("div");
        row.dataset.chatgptSearchUnitKey = turn + ":" + index + ":" + role;
        row.dataset.chatgptSearchMessageIds = identifier;
        if (role === "user") {
            row.dataset.acceptedPromptId = identifier;
            row.innerHTML = "<div data-user-message-bubble><p><strong></strong></p></div>";
        } else {
            row.innerHTML = "<div data-response-body><p><em></em></p></div>";
            row.firstChild.dataset.chatgptSelectionMessageId = identifier;
        }
        row.querySelector("strong,em").textContent = text;
        group.append(row);
    }
}
render();
viewport.scrollTop = viewport.scrollHeight;
render();
viewport.addEventListener("scroll", render);
</script>"""


def capture(package, root, downloads, messages):
    fixture = root / "conversation.html"
    fixture.write_text(HTML.replace("MESSAGES", json.dumps(messages)), encoding="utf-8")
    with common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver:
        extension = driver.install_web_extension(str(package), permanent=False)
        print(f"Firefox {driver.capabilities['browserVersion']}, {package.name}", flush=True)
        driver.get(f"https://chatgpt.com:{server.server_port}" + common["CHAT"])
        start = driver.execute_script("return viewport.scrollTop")
        assert start > 0
        common["click_toolbar"](driver, extension.id)
        filename = common["wait_for_file"](driver, downloads, set(), WebDriverWait(driver, 180), "shared turns")
        position, peak, notes = driver.execute_script("""
            const summary = document.querySelector("singlefile-conversation-summary")?.shadowRoot;
            return [viewport.scrollTop, window.maximumMounted,
                    Array.from(summary?.querySelectorAll("details li") || [], item => item.textContent)];
        """)
        assert position == start, "The extension did not restore the reading position."
        assert 10 <= peak <= 17, peak
        return filename, peak, notes


def verify(filename, downloads, messages, peak, notes):
    with common["start_browser"](downloads) as reader:
        with reader.context("chrome"):
            reader.execute_script("Services.io.offline = true")
        reader.get(filename.as_uri())
        rows, warnings = reader.execute_script("""
            const rows = Array.from(document.querySelectorAll("article[data-message-author-role]"), article => {
                const marked = article.querySelector("strong,em");
                const style = marked && getComputedStyle(marked);
                return [article.dataset.messageId, article.dataset.messageAuthorRole,
                        article.innerText.trim(), marked?.localName, style?.color,
                        style?.fontWeight, style?.fontStyle, marked?.getBoundingClientRect().top];
            });
            return [rows, Array.from(document.querySelectorAll("footer[data-capture-warnings] li"), li => li.textContent)];
        """)
        assert len(rows) == len(messages), (len(rows), len(messages), notes, warnings)
        assert not notes and not warnings, (notes, warnings)
        previous_top = None
        for row, expected in zip(rows, messages):
            assert row[:3] == [expected["identifier"], expected["role"], expected["text"]], (row, expected)
            if expected["role"] == "user":
                assert row[3:7] == ["strong", "rgb(119, 51, 17)", "700", "normal"], row
            else:
                assert row[3:7] == ["em", "rgb(21, 78, 41)", "400", "italic"], row
            assert previous_top is None or row[7] > previous_top, row
            previous_top = row[7]
        print(f"PASS {len(rows)} messages exactly once in order, at most {peak} mounted. "
              "Firefox preserved identical prompts, text formatting and the reading position without warnings.")


# The first sweep sees a missing connection or two different orders for
# messages 4 and 5. Only a return visit can supply the missing evidence.
REVIEW_HTML = """<!doctype html><meta charset="utf-8"><title>Rechecking the order of eight messages</title>
<style>
body { margin: 0 }
#viewport { overflow-y: auto; overflow-anchor: none; height: 360px }
#rows { height: 960px }
p { margin: 0; height: 120px }
</style>
<main data-slot="conversation">
    <div id="viewport" data-app-action-timeline-scroll role="region">
        <div id="rows" data-turn-key="shared" data-turn-id="shared" data-turn="user"></div>
    </div>
</main>
<script>
const scenario = new URLSearchParams(location.search).get("case");
const viewport = document.getElementById("viewport");
const rows = document.getElementById("rows");
let sawStart = false, finishedSweep = false;
window.reviewPositions = [];
function render() {
    const top = viewport.scrollTop;
    if (top === 0) sawStart = true;
    if (sawStart && top === 600) finishedSweep = true;
    const reviewing = finishedSweep && top < 600;
    if (reviewing) window.reviewPositions.push(top);

    const messages = [1, 2, 3, 4, 5, 6, 7, 8];
    if (scenario.startsWith("gap")) {
        // Leave the empty rows in place so the scrollbar does not move.
        if (!reviewing || scenario === "gap-remains") {
            const hiddenStart = top < 300 ? 4 : 0;
            messages.fill(0, hiddenStart, hiddenStart + 4);
        }
    } else {
        // Both rows end the initial pass with the same last known position.
        // Another reading at just one point cannot detect a continuing reversal.
        const reversed = reviewing ? scenario === "conflict-remains" && top !== window.reviewPositions[0]
                                   : top > 300 && top < 500;
        if (reversed) messages.splice(3, 2, 5, 4);
    }
    rows.innerHTML = messages.map(number => number ?
        '<div data-chatgpt-search-message-ids="message-' + number + '">' +
        '<div data-user-message-bubble><p>Prompt ' + number + '</p></div></div>' : '<p></p>').join("");
}
viewport.scrollTop = viewport.scrollHeight;
render();
viewport.addEventListener("scroll", render);
</script>"""


def verify_review(package, root, downloads, scenario, warning):
    fixture = root / "review.html"
    fixture.write_text(REVIEW_HTML, encoding="utf-8")
    before = set(downloads.glob("*.html"))
    with common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver:
        extension = driver.install_web_extension(str(package), permanent=False)
        driver.get(f"https://chatgpt.com:{server.server_port}" + common["CHAT"] + "?case=" + scenario)
        common["click_toolbar"](driver, extension.id)
        wait = WebDriverWait(driver, 90)
        filename = common["wait_for_file"](driver, downloads, before, wait, scenario)
        wait.until(lambda d: d.execute_script("return !document.querySelector('singlefile-conversation-progress')"))
        position, reviews, notes = driver.execute_script("""
            const summary = document.querySelector("singlefile-conversation-summary")?.shadowRoot;
            return [viewport.scrollTop, window.reviewPositions,
                    Array.from(summary?.querySelectorAll("details li") || [], item => item.textContent)];
        """)
        assert position == 600, (scenario, position)
        position_count = len(set(reviews))
        assert position_count >= (2 if scenario.startswith("conflict") else 1), (scenario, reviews)

        with driver.context("chrome"):
            driver.execute_script("Services.io.offline = true")
        driver.get(filename.as_uri())
        rows, warnings = driver.execute_script("""
            return [Array.from(document.querySelectorAll("article"), item => [item.dataset.messageId, item.innerText.trim()]),
                    Array.from(document.querySelectorAll("footer[data-capture-warnings] li"), item => item.textContent)];
        """)
        assert notes == warnings, (scenario, notes, warnings)
        if warning:
            assert len(warnings) == 1 and warning in warnings[0], (scenario, warnings)
        else:
            assert not warnings, (scenario, warnings)
        if scenario == "conflict-remains":
            # Only the relative order of these two prompts is unknown.
            rows[3:5] = sorted(rows[3:5])
        expected = [[f"message-{number}", f"Prompt {number}"] for number in range(1, 9)]
        assert rows == expected, (scenario, rows)
        places = "position" if position_count == 1 else "positions"
        outcome = "with one warning" if warnings else "without warnings"
        print(f"PASS {scenario}. Firefox revisited {position_count} {places} "
              f"and saved all eight messages {outcome}.", flush=True)


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    messages = conversation()
    assert len(messages) == 217 and sum(row["role"] == "user" for row in messages) == 119
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        filename, peak, notes = capture(package, root, downloads, messages)
        verify(filename, downloads, messages, peak, notes)
        verify_review(package, root, downloads, "gap-recovered", None)
        verify_review(package, root, downloads, "gap-remains", "enough messages together")
        verify_review(package, root, downloads, "conflict-resolved", None)
        verify_review(package, root, downloads, "conflict-remains", "conflicting orders")


if __name__ == "__main__":
    main()
