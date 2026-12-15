"""Press Ctrl+Alt+E while Firefox delays the capture script in a temporary profile.

Run python3 test/firefox-chatgpt-startup.py path/to/the-firefox-package.zip.
The fixture uses the local HTTPS server and browser from firefox-chatgpt.py.
"""

import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait


common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
PANEL = "singlefile-conversation-progress"
CHAT = """<!doctype html><meta charset="UTF-8"><title>Shortcut</title>
<main data-slot="conversation">
  <section data-testid="conversation-turn-1" data-turn="user">
    <div data-user-message-bubble>How long is the <strong>mountain trail</strong>?</div>
  </section>
  <section data-testid="conversation-turn-2" data-turn="assistant">
    <div data-assistant-markdown>It is seven miles long.
      <svg aria-busy="true" aria-label="Elevation at each mile along the mountain trail"
           width="270" height="140"></svg></div>
  </section>
</main>"""


def delay_capture_script(driver, extension_id):
    # Hold the main capture script until the test has inspected the tab. This
    # works even on a fast machine and leaves the installed package unchanged.
    with driver.context("chrome"):
        options = driver.execute_script(
            'return WebExtensionPolicy.getByID(arguments[0]).getURL("src/ui/pages/options.html")', extension_id)
    driver.get(options)
    driver.execute_script("""
        const tabs = browser.extension.getBackgroundPage().browser.tabs;
        const execute = tabs.executeScript;
        tabs.executeScript = async (id, options) => {
            if (options.runAt !== "document_idle" || !options.code) return execute(id, options);
            const [action] = await execute(id, {code: `new Promise(resolve => {
                const state = document.documentElement.dataset;
                state.captureScriptWaiting = "yes";
                const observer = new MutationObserver(() => {
                    if (state.releaseCaptureScript) {
                        observer.disconnect();
                        resolve(state.releaseCaptureScript);
                    }
                });
                observer.observe(document.documentElement, {attributes:true});
            })`});
            if (action === "fail") throw new Error("Test failure while loading the capture script");
            const result = await execute(id, options);
            await execute(id, {code: 'document.documentElement.dataset.captureScriptLoaded = "yes"'});
            return result;
        };
    """)
    # Keep the options tab alive for the lifetime of the test hook.
    driver.switch_to.new_window("tab")


def open_page(driver, url):
    driver.get(url)
    driver.execute_script("""
        window.panelsOpened = 0;
        new MutationObserver(changes => {
            for (const change of changes) {
                for (const node of change.addedNodes) {
                    if (node.localName === "singlefile-conversation-progress") window.panelsOpened++;
                }
            }
        }).observe(document.documentElement, {childList:true, subtree:true});
    """)


def start(driver):
    driver.execute_script("""
        const state = document.documentElement.dataset;
        delete state.captureScriptWaiting;
        delete state.releaseCaptureScript;
        delete state.captureScriptLoaded;
    """)
    common["press_save_shortcut"](driver)
    WebDriverWait(driver, 15, poll_frequency=0.1).until(
        lambda d: d.execute_script("return document.documentElement.dataset.captureScriptWaiting"),
        "Firefox did not receive the capture script")


def release(driver, action="load"):
    driver.execute_script("document.documentElement.dataset.releaseCaptureScript = arguments[0]", action)
    if action == "load":
        WebDriverWait(driver, 15).until(lambda d: d.execute_script(
            "return document.documentElement.dataset.captureScriptLoaded"))


def click(driver, label):
    button = driver.execute_script("""
        const panel = document.querySelector(arguments[0]).shadowRoot;
        return [...panel.querySelectorAll("button")].find(button => button.textContent === arguments[1]);
    """, PANEL, label)
    assert button.is_displayed() and button.is_enabled(), label
    button.click()


def measure(driver, expected):
    # Read the physical order, including the space between buttons. A hidden
    # column between Pause and Cancel would otherwise escape the order check.
    panel = driver.execute_script("""
        const root = document.querySelector(arguments[0])?.shadowRoot;
        if (!root) return null;
        const aside = root.querySelector("aside");
        if (!aside.checkVisibility()) return null;
        const style = getComputedStyle(aside);
        const buttons = [...root.querySelectorAll("button")].filter(button => button.checkVisibility());
        const positions = buttons.map(button => {
            const {left, top, right, bottom} = button.getBoundingClientRect();
            return [button.textContent, [left, top, right, bottom].map(Math.round)];
        }).sort((a, b) => a[1][0] - b[1][0]);
        return {status: root.querySelector("[role=status]").innerText, positions,
                gap: parseFloat(getComputedStyle(buttons[0].parentElement).columnGap),
                right: aside.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth)};
    """, PANEL)
    assert panel, "No progress panel appeared before Firefox loaded the capture script"
    assert panel["status"] == expected, panel
    positions = dict(panel["positions"])
    labels = ["Resume" if expected == "Capture paused" else "Pause", "Cancel"]
    if expected.startswith("Waiting"):
        labels.insert(0, "Skip")
    assert list(positions) == labels, panel
    assert abs(positions["Cancel"][2] - panel["right"]) < 1, panel
    for first, second in zip(labels, labels[1:]):
        assert abs(positions[second][0] - positions[first][2] - panel["gap"]) <= 1, panel
    return positions[labels[-2]], positions["Cancel"]


def wait_for_close(driver):
    WebDriverWait(driver, 10).until(lambda d: not d.find_elements("css selector", PANEL))


def test_handoff(driver, url, downloads):
    open_page(driver, url)
    start(driver)
    original = measure(driver, "Preparing to save…")
    click(driver, "Pause")
    assert measure(driver, "Capture paused") == original
    release(driver)
    # The message count appears only after the collector has claimed the
    # panel. Resuming sooner could mask a lost pause during the handoff.
    WebDriverWait(driver, 15, poll_frequency=0.1).until(lambda d: d.execute_script("""
        return document.querySelector(arguments[0])?.shadowRoot.querySelector("[data-count]")?.checkVisibility();
    """, PANEL))
    assert measure(driver, "Capture paused") == original
    click(driver, "Resume")
    waiting = "Waiting for an inline visualization to render (“Elevation at each mile along the mountain trail”)"
    WebDriverWait(driver, 15, poll_frequency=0.1).until(lambda d: d.execute_script("""
        return document.querySelector(arguments[0])?.shadowRoot.querySelector("[role=status]")?.textContent.startsWith("Waiting for an inline visualization");
    """, PANEL))
    assert measure(driver, waiting) == original
    assert driver.execute_script("return window.panelsOpened") == 1
    click(driver, "Skip")
    saved = common["wait_for_file"](driver, downloads, set(), WebDriverWait(driver, 30), "shortcut")
    wait_for_close(driver)
    assert driver.execute_script("return window.panelsOpened") == 1
    driver.get(saved.as_uri())
    assert len(driver.find_elements("css selector", "article[data-message-author-role]")) == 2
    assert not driver.find_elements("css selector", PANEL)
    print("PASS One panel from preparation through capture. Pause, Resume and Cancel stayed in place as Skip appeared.")


def test_cleanup(driver, url, downloads):
    before = set(downloads.glob("*.html"))
    open_page(driver, url)
    start(driver)
    measure(driver, "Preparing to save…")
    release(driver, "fail")
    wait_for_close(driver)
    # ChatGPT can switch conversations without loading a new document.
    start(driver)
    measure(driver, "Preparing to save…")
    driver.execute_script('history.pushState({}, "", "/c/another-conversation")')
    release(driver)
    wait_for_close(driver)
    start(driver)
    click(driver, "Cancel")
    wait_for_close(driver)
    release(driver)
    assert set(downloads.glob("*.html")) == before
    assert driver.execute_script("return window.panelsOpened") == 3
    # Keep the same tab, document and observer alive for the next save. A
    # pending job from the canceled attempt must not reopen the panel.
    driver.execute_script('getSelection().selectAllChildren(document.querySelector("strong"))')
    start(driver)
    release(driver)
    saved = common["wait_for_file"](driver, downloads, before, WebDriverWait(driver, 30), "selection after cancellation")
    assert driver.execute_script("return window.panelsOpened") == 3
    assert set(downloads.glob("*.html")) == before | {saved}
    driver.get(saved.as_uri())
    assert driver.execute_script("return document.body.innerText.trim()") == "mountain trail"
    print("PASS Script failure, switching conversations and early cancellation each closed the panel.")
    print("PASS The next shortcut saved only the selected words.")


def test_ordinary_page(driver, url, downloads):
    before = set(downloads.glob("*.html"))
    open_page(driver, url)
    start(driver)
    release(driver)
    saved = common["wait_for_file"](driver, downloads, before, WebDriverWait(driver, 30), "ordinary page")
    assert driver.execute_script("return window.panelsOpened") == 0
    driver.get(saved.as_uri())
    text = driver.execute_script("return document.body.innerText.trim()")
    assert "First ordinary paragraph" in text and "Second ordinary paragraph" in text, text
    print("PASS No conversation panel while saving an ordinary page.")


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        fixture = root / "conversation.html"
        fixture.write_text(CHAT, encoding="utf-8")
        downloads = root / "downloads"
        downloads.mkdir()
        with common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver:
            extension = driver.install_web_extension(str(package), permanent=False)
            delay_capture_script(driver, extension.id)
            origin = f"https://chatgpt.com:{server.server_port}"
            url = origin + common["CHAT"]
            test_handoff(driver, url, downloads)
            test_cleanup(driver, url, downloads)
            test_ordinary_page(driver, origin + "/ordinary-page", downloads)


if __name__ == "__main__":
    main()
