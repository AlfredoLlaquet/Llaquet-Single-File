"""Check Chrome's debug panel, manual copy and offline archive in a disposable profile.

The test selects debug capture through the extension's existing profile messages.
It exercises the toolbar, the report and its controls. It does not automate the
native context menu or the Chrome permission prompt. Use a private clipboard.
"""

import os
import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait

debug = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt-debug.py")))
common = debug["common"]


def copy_report(driver):
    debug["button"](driver, "Copy report").click()
    wait = WebDriverWait(driver, 10)
    wait.until(lambda browser: "Report copied" in debug["panel"](browser).find_element(
        By.CSS_SELECTOR, "[role=status]").text)
    # Pasting into an empty field requires no clipboard-read permission.
    field = driver.execute_script("""
        const field = document.createElement('textarea');
        document.body.append(field);
        return field;
    """)
    field.send_keys(Keys.CONTROL, "v")
    text = field.get_property("value")
    driver.execute_script("arguments[0].remove()", field)
    assert "Full live page HTML at the stop" in text
    assert "Live page / shadow root" in text and "Live page / frame" in text
    return debug["report_state"](text)


def main():
    os.environ["SINGLEFILE_TEST_BROWSER"] = "chrome"
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        fixture = root / "conversation.html"
        fixture.write_text(debug["FIXTURE"], encoding="utf-8")
        with common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver:
            extension_id = common["install_extension"](driver, package).id
            url = f"https://chatgpt.com:{server.server_port}" + common["CHAT"]
            settings = {"conversationDebug": True, "debugAutomaticCopy": False}
            debug["change_test_profile"](driver, extension_id, settings)
            debug["open_conversation_with_empty_message"](driver, url)
            common["click_toolbar"](driver, extension_id)
            first = debug["stop"](driver, 1)
            assert "Automatic copying is unavailable" in first.find_element(By.CSS_SELECTOR, "[role=status]").text
            assert copy_report(driver)["reason"] == "unready"
            debug["button"](driver, "Continue").click()
            debug["stop"](driver, 2)
            report = copy_report(driver)
            assert report["reason"] == "empty"
            assert len(report["capture"]["messagesCollected"]) == 2
            debug["button"](driver, "Continue").click()
            path = common["wait_for_file"](driver, downloads, set(), WebDriverWait(driver, 60), "debug")
            common["set_offline"](driver, True)
            driver.get(path.as_uri())
            assert [r.text for r in driver.find_elements(By.CSS_SELECTOR, "article p")] == [
                "First verified reply.", "Second verified reply."]
            assert "1 message stayed empty" in driver.find_element(By.TAG_NAME, "footer").text
            archive = path.read_text(encoding="utf-8")
            for excluded in ("Full live page HTML at the stop", "Shadow evidence", "Inner frame evidence"):
                assert excluded not in archive, excluded
            print("PASS Chrome copied both reports and saved only the two replies and the warning.", flush=True)


if __name__ == "__main__":
    main()
