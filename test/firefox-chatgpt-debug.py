"""Exercise the debug command in desktop Firefox, including the actual clipboard.

Run python3 test/firefox-chatgpt-debug.py path/to/the-firefox-package.zip.
The private Firefox profile visits only a synthetic conversation on loopback.
"""
import json
import runpy
import sys
import tempfile
from pathlib import Path

from selenium.common.exceptions import NoSuchElementException, StaleElementReferenceException
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
COMMAND = "Save conversation in debug mode"
FIXTURE = """<!doctype html><html lang="en"><head><title>Debug capture fixture</title></head>
<body><p id="menu-target">Debug fixture</p><main>
<section data-testid="conversation-turn-1" data-turn="assistant" data-turn-id="original-turn">
<p>First verified reply.</p></section>
<section data-testid="conversation-turn-2" data-turn="assistant" data-turn-id="second-turn"><p>Second verified reply.</p></section>
</main><div id="test-shadow"></div><iframe title="Extra evidence" srcdoc="<p>Inner frame evidence</p>"></iframe>
<script>document.querySelector("#test-shadow").attachShadow({mode:"open"}).innerHTML="<p>Shadow evidence</p>";</script>
</body></html>"""


def clipboard(driver):
    with driver.context("chrome"):
        return driver.execute_script("""
            const data = Cc["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
            data.init(null);
            data.addDataFlavor("text/plain");
            Services.clipboard.getData(data, Ci.nsIClipboard.kGlobalClipboard);
            const value = {};
            try { data.getTransferData("text/plain", value); return value.value.QueryInterface(Ci.nsISupportsString).data; }
            catch { return ""; }
        """)


def permission_prompt(driver, grant):
    with driver.context("chrome"):
        script = """
            const win = Services.wm.getMostRecentWindow("navigator:browser");
            const note = win.document.getElementById("addon-webext-permissions-notification");
            if (!note || !note.button || !note.button.getClientRects().length) return false;
            (arguments[0] ? note.button : note.secondaryButton).click();
            return true;
        """
        WebDriverWait(driver, 10).until(lambda d: d.execute_script(script, grant))


def start(driver):
    common["click_context_command"](driver, COMMAND, driver.find_element(By.ID, "menu-target"))


def panel(driver):
    return driver.find_element(By.CSS_SELECTOR, "singlefile-conversation-debug").shadow_root


def button(driver, label):
    return next(b for b in panel(driver).find_elements(By.CSS_SELECTOR, "button") if b.text == label)


def stop(driver, number):
    def current(d):
        root = panel(d)
        if root.find_element(By.CSS_SELECTOR, "strong").text.endswith("· " + str(number)) and button(d, "Continue").is_enabled():
            return root
    return WebDriverWait(driver, 75, ignored_exceptions=(NoSuchElementException, StaleElementReferenceException)).until(current)


def report_state(report):
    return json.loads(report.split("\n\nFull live page HTML at the stop\n\n", 1)[0].split("\n\n", 1)[1])


def change_test_profile(driver, extension_id, settings):
    common["open_options"](driver, extension_id)
    result = driver.execute_async_script("""
        const profile = arguments[0], done = arguments[arguments.length - 1];
        (async () => {
            const {DEFAULT_PROFILE_NAME: profileName} = await browser.runtime.sendMessage({method: "config.getConstants"});
            await browser.runtime.sendMessage({method: "config.updateProfile", profileName, profile});
            return "updated";
        })().then(done, error => done(String(error)));
    """, settings)
    assert result == "updated", result


def open_conversation_with_empty_message(driver, url):
    driver.get(url)
    # An action bar may appear before the message. Its words and icons must not count as a reply.
    driver.execute_script("""
        document.querySelector("main").insertAdjacentHTML("beforeend",
            '<section data-testid="conversation-turn-3" data-turn="user" style="height:25px">' +
            '<div data-user-message-bubble></div><div role="toolbar">' +
            '<button><svg aria-hidden="true" width="12" height="12"></svg>Copy prompt</button></div></section>');
    """)


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        fixture = root / "conversation.html"
        fixture.write_text(FIXTURE)
        with common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver:
            extension_id = driver.install_web_extension(str(package), permanent=False).id
            url = f"https://chatgpt.com:{server.server_port}" + common["CHAT"]
            open_conversation_with_empty_message(driver, url)
            driver.execute_script("""
                const block = document.createElement('template');
                block.innerHTML = '<p>' + 'q'.repeat(1024 * 1024) + ' End of the large document sample</p>';
                document.body.append(block);
            """)
            start(driver)
            permission_prompt(driver, False)
            first = stop(driver, 1)
            assert "Automatic copying is unavailable" in first.find_element(By.CSS_SELECTOR, "[role=status]").text
            button(driver, "Copy report").click()
            first_report = WebDriverWait(driver, 8).until(lambda d: (value if "Full live page HTML at the stop" in (value := clipboard(d)) else None))
            assert report_state(first_report)["reason"] == "unready", first_report[:700]
            assert first_report.count("q" * (1024 * 1024)) == 1 and "End of the large document sample" in first_report
            assert "<html" in first_report and "Live page / shadow root" in first_report and "Live page / frame" in first_report
            button(driver, "Cancel").click()
            WebDriverWait(driver, 10).until(lambda d: not d.find_elements(By.CSS_SELECTOR, "singlefile-conversation-debug,singlefile-conversation-progress"))
            assert not list(downloads.glob("*.html"))
            print("Passed: right-click command, denied permission, manual copy, empty message and cancellation", flush=True)

            driver.get(url)
            driver.execute_script("""
                document.querySelector("section").insertAdjacentHTML("beforeend", '<div data-d-component="image" style="height:40px"><img alt="Late picture"></div>');
            """)
            start(driver)
            permission_prompt(driver, True)
            # Start the second wait later so the collector has to inspect the
            # reply again after Firefox recognizes the first picture as an icon.
            WebDriverWait(driver, 10, poll_frequency=0.05).until(lambda d: d.execute_script("""
                const panel = document.querySelector("singlefile-conversation-progress")?.shadowRoot;
                return panel && [...panel.querySelectorAll("button")].some(b => b.textContent === "Skip" && !b.hidden);
            """))
            driver.execute_async_script("""
                const ready = arguments[0];
                setTimeout(() => {
                    document.querySelector("section").insertAdjacentHTML("beforeend",
                        '<div data-d-component="image" style="height:40px"><img alt="Second missing picture"></div>');
                    ready();
                }, 750);
            """)
            stop(driver, 1)
            first_report = WebDriverWait(driver, 8).until(lambda d: (value if "Full live page HTML at the stop" in (value := clipboard(d)) else None))
            state = report_state(first_report)
            assert state["reason"] == "reply-image-loading" and state["details"]["pictureNumber"] == 1, state["reason"]
            assert state["details"]["waitedMilliseconds"] == 3000, state["details"]
            driver.execute_script("""
                const image = document.querySelector("section img");
                image.src = "/fixture.svg";
                image.dataset.afterDebugStop = "yes";
            """)
            WebDriverWait(driver, 8).until(lambda d: "graphic changed while paused" in panel(d).find_element(By.CSS_SELECTOR, "aside").text)
            WebDriverWait(driver, 8).until(lambda d: d.execute_script("return document.querySelector('section img').naturalWidth === 8"))
            assert clipboard(driver) == first_report
            button(driver, "Copy report").click()
            updated = WebDriverWait(driver, 8).until(lambda d: (value if "Changes observed while paused" in (value := clipboard(d)) else None))
            assert updated.startswith(first_report) and '"imageWidth": 8' in updated[len(first_report):]
            # A resize alone must leave the panel quiet. A manual copy still records
            # the resize, even when it happens just before the click.
            driver.execute_script('document.querySelector("section img").width = 38')
            driver.execute_async_script("setTimeout(arguments[0], 950)")
            assert "graphic changed while paused" not in panel(driver).find_element(By.CSS_SELECTOR, "aside").text
            assert clipboard(driver) == updated
            driver.execute_script("""
                document.querySelector("section img").width = 42;
                arguments[0].click();
            """, button(driver, "Copy report"))
            latest = WebDriverWait(driver, 8).until(lambda d: (value if (value := clipboard(d)) != updated else None))
            assert latest.startswith(first_report)
            changes = json.loads(latest.split("Changes observed while paused\n", 1)[1])
            assert changes[-1]["sizeOnly"]
            assert any(change["sizeOnly"] and any(item["width"] == 38 for item in change["artwork"]["picturesAndGraphics"])
                       for change in changes)
            pictures = changes[-1]["artwork"]["picturesAndGraphics"]
            assert any(item.get("imageWidth") == 8 and item["width"] == 42 for item in pictures)
            button(driver, "Continue").click()
            stop(driver, 2)
            state = report_state(clipboard(driver))
            assert state["reason"] == "reply-image-loading" and state["details"]["pictureNumber"] == 2, state["reason"]
            assert state["details"]["waitedMilliseconds"] == 3000, state["details"]
            assert "Second missing picture" in state["details"]["pictureHTML"]
            driver.execute_script('document.querySelector("section").dataset.turnId = "replacement-turn";')
            button(driver, "Continue").click()
            stop(driver, 3)
            state = report_state(clipboard(driver))
            assert state["reason"] == "interrupted" and state["details"]["previousTurnId"] == "original-turn", state
            assert state["details"]["currentTurnId"] == "replacement-turn"
            assert 'data-turn-id="original-turn"' in state["previousMessages"][0]["html"]
            assert 'data-turn-id="replacement-turn"' in state["currentMessage"]["html"]
            button(driver, "Continue").click()
            stop(driver, 4)
            assert report_state(clipboard(driver))["reason"] == "reply-images"
            button(driver, "Continue").click()
            saved = common["wait_for_file"](driver, downloads, set(), WebDriverWait(driver, 30), "debug")
            driver.get(saved.as_uri())
            assert "First verified reply." in driver.find_element(By.TAG_NAME, "body").text
            assert "identities" in driver.find_element(By.TAG_NAME, "footer").text
            assert "Full live page HTML at the stop" not in saved.read_text()
            print("Passed: automatic copy, two pictures in one reply, late artwork, old and new identity, offline partial archive", flush=True)

            driver.get(url)
            driver.execute_script("""
                for (const turn of document.querySelectorAll("section")) turn.removeAttribute("data-testid");
                const gap = document.createElement("div");
                gap.style.height = "160vh";
                document.querySelector("section").after(gap);
            """)
            start(driver)
            stop(driver, 1)
            state = report_state(clipboard(driver))
            assert state["reason"] == "order", state["reason"]
            assert state["details"]["proposedOrder"] == ["assistant:original-turn", "assistant:second-turn"]
            assert len(state["previousMessages"]) == 2 and len(state["observedWindows"]) > 1
            button(driver, "Continue").click()
            ordered = common["wait_for_file"](driver, downloads, {saved}, WebDriverWait(driver, 30), "ordering")
            driver.get(ordered.as_uri())
            assert [row.text for row in driver.find_elements(By.CSS_SELECTOR, "article p")] == ["First verified reply.", "Second verified reply."]
            print("Passed: disjoint scroll windows, proposed order and reopened archive", flush=True)

            open_conversation_with_empty_message(driver, url)
            start(driver)
            stop(driver, 1)
            assert report_state(clipboard(driver))["reason"] == "unready"
            button(driver, "Continue").click()
            stop(driver, 2)
            final_report = clipboard(driver)
            state = report_state(final_report)
            assert state["reason"] == "empty" and "1 message stayed empty" in state["message"], state["message"]
            assert 'data-testid="conversation-turn-3"' in state["previousMessages"][0]["html"]
            assert len(state["capture"]["messagesCollected"]) == 2
            before = set(downloads.glob("*.html"))
            button(driver, "Continue").click()
            partial = common["wait_for_file"](driver, downloads, before, WebDriverWait(driver, 30), "empty message")
            driver.get(partial.as_uri())
            assert "1 message stayed empty" in driver.find_element(By.TAG_NAME, "footer").text

            # The next ordinary save of the same page must leave the report on the clipboard.
            open_conversation_with_empty_message(driver, url)
            before = set(downloads.glob("*.html"))
            common["click_toolbar"](driver, extension_id)
            normal = common["wait_for_file"](driver, downloads, before, WebDriverWait(driver, 65), "ordinary save")
            assert clipboard(driver) == final_report
            driver.get(normal.as_uri())
            assert "1 message stayed empty" in driver.find_element(By.TAG_NAME, "footer").text
            assert len(driver.find_elements(By.CSS_SELECTOR, "article")) == 2
            print("Passed: final empty-message evidence and the next toolbar save without a pause", flush=True)

            driver.get(url)
            # Neither the table overlay nor an empty rectangle is evidence of a drawing.
            driver.execute_script("""
                document.querySelector("section").insertAdjacentHTML("beforeend", `
                    <div data-response-body>
                        <div data-d-component="table" style="position:relative;width:578px">
                            <div data-d-table-viewport="true">
                                <table style="width:100%;height:147px">
                                    <tr><th>Fruit</th><th>Count</th></tr>
                                    <tr><td>Apples</td><td>11</td></tr>
                                    <tr><td>Pears</td><td>8</td></tr>
                                    <tr><td>Plums</td><td>9</td></tr>
                                </table>
                            </div>
                            <div aria-hidden="true" style="position:absolute;left:0;top:0;width:578px;height:147px"></div>
                        </div>
                        <p>The chart follows the table.</p>
                        <div aria-hidden="true" id="possible-chart" style="width:200px;height:110px"></div>
                    </div>`);
            """)
            before = set(downloads.glob("*.html"))
            start(driver)
            table = common["wait_for_file"](driver, downloads, before, WebDriverWait(driver, 10), "table and empty space")
            driver.get(table.as_uri())
            assert [cell.text for cell in driver.find_elements(By.CSS_SELECTOR, "article table :is(th,td)")] == [
                "Fruit", "Count", "Apples", "11", "Pears", "8", "Plums", "9"]
            assert not driver.find_elements(By.CSS_SELECTOR, "footer[data-capture-warnings]")
            print("Passed: no pause for the blank after the table, and the archive kept every cell", flush=True)

            driver.get(url)
            driver.execute_script("""
                document.querySelector("section p").insertAdjacentHTML("beforeend",
                    '<img src="/favicon.ico" alt="Unavailable illustration inside the reply" width="32" height="32">');
            """)
            start(driver)
            stop(driver, 1)
            state = report_state(clipboard(driver))
            assert state["reason"] == "archive-resource", state["reason"]
            assert state["details"]["url"].endswith("/favicon.ico") and state["details"]["httpStatus"] == 404
            button(driver, "Cancel").click()
            WebDriverWait(driver, 10).until(lambda d: not d.find_elements(By.CSS_SELECTOR, "singlefile-conversation-debug"))
            print("Passed: a missing picture inside a reply still pauses capture even when its address is /favicon.ico", flush=True)

            # The loopback server rejects WebDAV writes and never contacts an account.
            change_test_profile(driver, extension_id, {"saveWithWebDAV": True, "webDAVURL": f"https://chatgpt.com:{server.server_port}/refused/"})
            driver.get(url)
            previous_files = set(downloads.glob("*.html"))
            start(driver)
            stop(driver, 1)
            state = report_state(clipboard(driver))
            assert state["reason"] == "Firefox reported a save error" and "WebDAV" in state["message"], state["message"]
            assert state["phase"] == "Saving the completed HTML file"
            button(driver, "Continue").click()
            WebDriverWait(driver, 10).until(lambda d: not d.find_elements(By.CSS_SELECTOR, "singlefile-conversation-progress"))
            assert set(downloads.glob("*.html")) == previous_files
            assert not driver.find_elements(By.CSS_SELECTOR, "singlefile-conversation-debug")
            recovery = driver.find_element(By.CSS_SELECTOR, "singlefile-conversation-summary").shadow_root
            assert "Save recovery copy" in [item.text for item in recovery.find_elements(By.CSS_SELECTOR, "button")]
            change_test_profile(driver, extension_id, {"saveWithWebDAV": False})
            print("Passed: one stop for a rejected destination, then the recovery button", flush=True)

            driver.get(url)
            start(driver)
            WebDriverWait(driver, 10).until(lambda d: d.find_elements(By.CSS_SELECTOR, "singlefile-conversation-progress"))
            original_tab = driver.current_window_handle
            start(driver)
            other = WebDriverWait(driver, 15).until(lambda d: next((tab for tab in d.window_handles if tab != original_tab), None))
            driver.switch_to.window(other)
            WebDriverWait(driver, 10).until(lambda d: "Report copied" in d.find_element(By.ID, "status").text)
            startup_report = clipboard(driver)
            assert "already saving this tab" in startup_report and "First verified reply." in startup_report
            print("Passed: startup failure, local report tab and automatic copy", flush=True)


if __name__ == "__main__":
    main()
