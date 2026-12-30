"""Run the shared conversation checks in an isolated Chrome session.

The tests use only the files in the release ZIP. WebDriver installs its unpacked
contents. Chrome itself dispatches the toolbar action on the tab under test.
Run the shortcut and clipboard checks on a private X display, as in check-chrome.sh.
"""

import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile

from selenium import webdriver
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.support.ui import WebDriverWait


def start_chrome(downloads, local_port=None):
    options = webdriver.ChromeOptions()
    binary = os.environ.get("CHROME_BINARY") or shutil.which("google-chrome") or shutil.which("chromium")
    if binary:
        options.binary_location = binary
    # ChromeDriver uses a private pipe to install the unpacked extension.
    options.enable_bidi = True
    options.enable_webextensions = True
    options.add_experimental_option("enableExtensionTargets", True)
    options.accept_insecure_certs = True
    for argument in (
        "--lang=en-US", "--window-size=1280,960", "--force-device-scale-factor=1",
        "--no-proxy-server", "--no-first-run", "--disable-background-networking",
        "--host-resolver-rules=MAP chatgpt.com 127.0.0.1" + (f":{local_port}" if local_port else "") + ", MAP * ~NOTFOUND, EXCLUDE localhost",
    ):
        options.add_argument(argument)
    options.add_experimental_option("prefs", {
        "download.default_directory": str(downloads.resolve()),
        "download.prompt_for_download": False,
        "profile.default_content_setting_values.automatic_downloads": 1,
        "intl.accept_languages": "en-US,en",
    })
    service = Service(executable_path=os.environ.get("CHROMEDRIVER") or shutil.which("chromedriver"))
    driver = webdriver.Chrome(service=service, options=options)
    driver.test_directory = downloads.parent
    return driver


def browser_command(method, **params):
    # Chrome handles extension commands in the browser, outside the page's
    # debugging session. Omitting the session routes the request to the browser.
    reply = yield {"method": "goog:cdp.sendCommand", "params": {"method": method, "params": params}}
    return reply["result"]


def install_chrome_extension(driver, package):
    folder = Path(tempfile.mkdtemp(dir=driver.test_directory, prefix="unpacked-"))
    with ZipFile(package) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest["manifest_version"] == 3 and manifest["name"] == "Llaquet Single File"
        archive.extractall(folder)
    extension = driver.install_web_extension(str(folder))
    installed = driver.execute(browser_command("Extensions.getExtensions"))["extensions"]
    entry, = [item for item in installed if item["id"] == extension.id]
    assert entry["enabled"] and entry["version"] == manifest["version"], entry
    assert Path(entry["path"]).resolve() == folder.resolve(), entry
    # Chrome lists a new extension before it finishes creating its profile.
    # Check the real worker once before opening a short, instantly loaded chat.
    driver.get(f"chrome-extension://{extension.id}/src/ui/pages/help.html")
    WebDriverWait(driver, 10).until(lambda browser: browser.execute_script("""
        return chrome.runtime.sendMessage({method: "config.get"}).then(
            config => config?.maxParallelWorkers > 0, () => false);
    """), "The Chrome extension did not finish loading its settings.")
    print(f"Chrome {driver.capabilities['browserVersion']} loaded {package.name}, version {entry['version']}", flush=True)
    return extension


def click_chrome_toolbar(driver, extension_id):
    # Chrome distinguishes the tab from its page, so the WebDriver window
    # handle is not the identifier that Extensions.triggerAction accepts.
    driver.execute_cdp_cmd("Page.bringToFront", {})
    WebDriverWait(driver, 5).until(lambda browser: browser.execute_script(
        'return document.visibilityState === "visible" && document.readyState === "complete"'))
    url = driver.current_url

    def displayed_tab(browser):
        tabs = browser.execute(browser_command("Target.getTargets", filter=[{"type": "tab"}]))["targetInfos"]
        matching = [tab["targetId"] for tab in tabs if tab["url"] == url]
        if len(matching) == 1:
            return matching[0]
        if not matching and len(tabs) == 1:
            return tabs[0]["targetId"]

    tab = WebDriverWait(driver, 10).until(displayed_tab, f"Could not identify Chrome's test tab at {url}")
    driver.execute(browser_command("Extensions.triggerAction", id=extension_id, targetId=tab))


def press_chrome_shortcut(driver):
    # Keys delivered to the web page by Selenium skip Chrome's own shortcuts.
    # Limit the X11 search to the synthetic conversation on the test display.
    assert driver.title == "Conversation capture fixture", driver.title
    title = "^Conversation capture fixture"
    found = subprocess.check_output(["xdotool", "search", "--onlyvisible", "--name", title], text=True)
    window, = found.splitlines()
    subprocess.run(["xdotool", "windowfocus", "--sync", window, "key", "--clearmodifiers", "ctrl+shift+e"],
                   timeout=10, check=True)


def set_chrome_offline(driver, value):
    previous = not driver.execute_script("return navigator.onLine")
    driver.execute_cdp_cmd("Network.enable", {})
    driver.execute_cdp_cmd("Network.setCacheDisabled", {"cacheDisabled": value})
    driver.execute_cdp_cmd("Network.emulateNetworkConditions", {
        "offline": value, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1,
    })
    WebDriverWait(driver, 5).until(lambda browser: browser.execute_script("return !navigator.onLine") == value)
    return previous
