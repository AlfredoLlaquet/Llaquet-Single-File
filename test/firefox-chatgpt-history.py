"""Check how Firefox handles ChatGPT's warning about missing earlier messages.

Run python3 test/firefox-chatgpt-history.py path/to/the-firefox-package.zip.
See firefox-chatgpt.py for dependencies. The debug case writes a report about
the synthetic conversation to the clipboard.
"""

import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
debug = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt-debug.py")))

HTML = """<!doctype html><meta charset="utf-8"><title>Earlier messages</title>
<style>
body { margin: 0; font: 16px/24px sans-serif }
#viewport { overflow-y: auto; overflow-anchor: none; height: 360px }
section { height: 90px }
p { margin: 0 }
#notice { color: #b42318 }
#notice button { color: #b42318; background: white }
</style>
<p id="menu-target">Test conversation</p>
<main data-slot="conversation">
    <div id="viewport" data-app-action-timeline-scroll role="region">
        <div id="notice"></div><div id="rows"></div>
    </div>
</main>
<script>
const scenario = new URLSearchParams(location.search).get("case");
const viewport = document.getElementById("viewport");
const rows = document.getElementById("rows");
const notice = document.getElementById("notice");
const alertMarkup = '<div role="alert">Could not load earlier messages. <button>Retry</button></div>';
window.outcome = {retries: 0, wrongClicks: 0, reachedStart: false, phases: [], warnings: [], delays: []};

function messages(first, last) {
    const group = document.createDocumentFragment();
    for (let number = first; number <= last; number++) {
        const row = document.createElement("section");
        row.dataset.messageAuthorRole = number % 2 ? "user" : "assistant";
        row.dataset.messageId = "message-" + number;
        row.innerHTML = "<p>Message " + number + ".</p>";
        // An answer quotes the entire warning, including a working button.
        if (number === 6) row.insertAdjacentHTML("beforeend", alertMarkup);
        group.append(row);
    }
    return group;
}

rows.append(messages(5, 16));
rows.addEventListener("click", () => outcome.wrongClicks++);
viewport.scrollTop = viewport.scrollHeight - viewport.clientHeight - 33;
viewport.addEventListener("scroll", () => {
    if (viewport.scrollTop > 1 || outcome.reachedStart) return;
    outcome.reachedStart = true;
    if (scenario === "quoted") {
        notice.innerHTML = '<div hidden>' + alertMarkup + '</div>' +
            '<div role="alert">Could not load the uploaded images. <button>Retry</button></div>';
        notice.addEventListener("click", () => outcome.wrongClicks++);
    } else {
        setTimeout(showFailure, 300);
    }
});

function showFailure() {
    const shown = performance.now();
    if (scenario === "recovers") {
        // A red notice without a special role, beside two buttons. Dismiss
        // cannot load earlier messages and must never receive the click.
        notice.innerHTML = '<span>The rest of the chat could not be loaded.</span>' +
            '<div><button id="dismiss">Dismiss</button><button aria-label="Retry loading the conversation">Retry</button></div>';
        notice.querySelector("#dismiss").onclick = () => outcome.wrongClicks++;
    } else if (scenario === "disappears") {
        notice.innerHTML = '<div role="alert"><span>Could not load earlier messages</span><button>Retry</button></div>';
    } else if (scenario === "missing") {
        notice.innerHTML = '<div role="alert">Could not load earlier messages</div>';
        return;
    } else if (scenario === "ambiguous") {
        notice.innerHTML = '<div role="alert">Could not load earlier messages<button>Retry</button><button>Try again</button></div>';
        notice.onclick = () => outcome.wrongClicks++;
        return;
    } else {
        notice.innerHTML = alertMarkup;
    }
    notice.querySelector("button:not(#dismiss)").onclick = () => {
        outcome.retries++;
        outcome.delays.push(performance.now() - shown);
        if (scenario === "disappears") {
            notice.replaceChildren();
        } else if (scenario === "busy" && outcome.retries === 1) {
            // The button stays enabled, but the history request is in progress.
            notice.querySelector("button").onclick = () => outcome.wrongClicks++;
            notice.insertAdjacentHTML("beforeend", '<div role="status">Loading earlier messages…</div>');
            setTimeout(showFailure, 4500);
        } else if (scenario === "twice" && outcome.retries === 3) {
            // A new failure can arrive with the next batch. Its retry allowance
            // must start over, even if the warning never left the screen.
            rows.prepend(messages(3, 4));
            viewport.scrollTop += 2 * 90;
            showFailure();
        } else if ((["recovers", "busy"].includes(scenario) && outcome.retries === 2) ||
                   (scenario === "twice" && outcome.retries === 6)) {
            notice.replaceChildren();
            // The notice goes away before the first batch of messages arrives.
            setTimeout(() => {
                const count = scenario === "twice" ? 2 : 4;
                rows.prepend(messages(1, count));
                viewport.scrollTop += count * 90;
            }, 550);
        } else {
            // ChatGPT replaces the button after each unsuccessful request.
            showFailure();
        }
    };
}

setInterval(() => {
    const panel = document.querySelector("singlefile-conversation-progress")?.shadowRoot;
    const phase = panel?.querySelector("[role=status]")?.textContent;
    if (phase && !outcome.phases.includes(phase)) outcome.phases.push(phase);
    if (scenario === "skip" && panel && !outcome.skipped) {
        const skip = [...panel.querySelectorAll("button")].find(button => button.textContent === "Skip" &&
            button.getClientRects().length && !button.disabled);
        if (skip) {
            outcome.skipped = true;
            skip.click();
        }
    }
    const warning = panel?.querySelector('details[open]:not([hidden]) li[role=alert]')?.textContent;
    if (warning && !outcome.warnings.includes(warning)) outcome.warnings.push(warning);
}, 25);
</script>"""


def debug_capture(driver):
    debug["start"](driver)
    debug["permission_prompt"](driver, True)
    for stop, attempts in ((1, []), (2, [1, 2, 3, 4, 5])):
        debug["stop"](driver, stop)
        report = debug["report_state"](debug["clipboard"](driver))
        assert report["reason"] == "history", report["reason"]
        history = report["capture"]["history"]
        assert len(history) == 1
        episode = history[0]
        assert "Could not load earlier messages" in episode["noticeHTML"]
        assert episode["startingMessage"] and [item["attempt"] for item in episode["attempts"]] == attempts, episode
        assert all("Retry" in item["noticeHTML"] for item in episode["attempts"])
        assert all(item["waitedMilliseconds"] >= 4000 for item in episode["attempts"])
        debug["button"](driver, "Continue").click()


def capture(driver, extension_id, url, downloads, scenario):
    driver.get(url + "?case=" + scenario)
    before = set(downloads.glob("*.html"))
    initial_position = driver.execute_script('return document.querySelector("[data-message-id=message-13]").getBoundingClientRect().top')
    if scenario == "debug":
        debug_capture(driver)
    else:
        common["click_toolbar"](driver, extension_id)
    wait = WebDriverWait(driver, 90)
    filename = common["wait_for_file"](driver, downloads, before, wait, scenario)
    wait.until(lambda browser: browser.execute_script("return !document.querySelector('singlefile-conversation-progress')"))
    result = driver.execute_script("""
        const panel = document.querySelector("singlefile-conversation-summary")?.shadowRoot;
        const summary = Array.from(panel?.querySelectorAll('details[open] li[role=alert]') || [], item => item.textContent);
        const position = document.querySelector("[data-message-id=message-13]").getBoundingClientRect().top;
        return {...outcome, summary, position};
    """)
    assert result["reachedStart"] and result["wrongClicks"] == 0, result
    assert abs(result["position"] - initial_position) <= 1, (initial_position, result)
    return filename, result


def verify(reader, filename, result, scenario):
    reader.get(filename.as_uri())
    saved = reader.execute_script("""
        const rows = [...document.querySelectorAll("article[data-message-author-role]")];
        const alert = document.querySelector("[role=alert][data-chatgpt-history-warning]");
        const footer = document.querySelector("footer[data-capture-warnings]");
        return {
            messages: rows.map(row => [row.dataset.messageId, row.querySelector("p")?.textContent]),
            alert: alert?.textContent, notes: Array.from(footer?.querySelectorAll("li") || [], item => item.textContent),
            surrounds: alert?.getBoundingClientRect().bottom <= rows[0].getBoundingClientRect().top &&
                       footer?.getBoundingClientRect().top >= rows.at(-1).getBoundingClientRect().bottom
        };
    """)
    expected = 1 if scenario in ("recovers", "busy", "twice") else 5
    assert saved["messages"] == [[f"message-{i}", f"Message {i}."] for i in range(expected, 17)], (saved, result)
    retries = {"recovers": 2, "disappears": 1, "persistent": 5, "debug": 5, "quoted": 0, "busy": 2, "twice": 6,
               "missing": 0, "ambiguous": 0, "skip": 0}[scenario]
    assert result["retries"] == retries, (result, saved)
    assert not any("undefined" in phase for phase in result["phases"]), result
    assert all(delay >= 3900 for delay in result["delays"]), result
    if retries:
        assert any("Retrying in 4 seconds" in phase for phase in result["phases"]), result
        assert any("Retrying in 1 second" in phase for phase in result["phases"]), result
    for attempt in range(1, (3 if scenario == "twice" else retries) + 1):
        assert any(f"{attempt} of 5" in phase for phase in result["phases"]), result
    if scenario == "twice":
        assert not any("4 of 5" in phase for phase in result["phases"]), result
    if scenario == "skip":
        assert result.get("skipped"), result
    reasons = {"persistent": "5 times", "debug": "5 times", "disappears": "once", "missing": "could not find",
               "ambiguous": "could not tell", "skip": "skipped"}
    if scenario in reasons:
        warning = saved["alert"]
        assert warning and "earlier messages" in warning.lower() and saved["surrounds"], saved
        assert reasons[scenario] in warning, saved
        assert [warning] == saved["notes"] == result["warnings"] == result["summary"], (result, saved)
    else:
        assert not (saved["alert"] or saved["notes"] or result["warnings"] or result["summary"]), (result, saved)
    noun = "retry" if retries == 1 else "retries"
    print(f"PASS {scenario}. Firefox saved {len(saved['messages'])} messages in order after "
          f"{retries} {noun} and returned to the original reading position.", flush=True)


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        fixture = root / "conversation.html"
        fixture.write_text(HTML, encoding="utf-8")
        with common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver, \
                common["start_browser"](downloads) as reader:
            extension = driver.install_web_extension(str(package), permanent=False)
            print(f"Firefox {driver.capabilities['browserVersion']}, {package.name}", flush=True)
            url = f"https://chatgpt.com:{server.server_port}" + common["CHAT"]
            with reader.context("chrome"):
                reader.execute_script("Services.io.offline = true")
            for scenario in sys.argv[2:] or ("persistent", "recovers", "disappears", "quoted", "busy", "twice",
                                              "missing", "ambiguous", "skip", "debug"):
                filename, result = capture(driver, extension.id, url, downloads, scenario)
                verify(reader, filename, result, scenario)


if __name__ == "__main__":
    main()
