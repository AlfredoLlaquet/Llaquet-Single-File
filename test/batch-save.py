"""Check the batch page and reopen two saved, virtualized conversations offline.

The browser maps chatgpt.com to the local test server in a temporary profile.
No real conversations or accounts take part in the test.
"""
import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))


def check_selected_tabs(driver, wait, page):
    # Keep the batch page active while highlighting two additional tabs.
    # Chrome's extension facade exposes query but not highlight.
    driver.set_script_timeout(90)
    result = driver.execute_async_script("""
        const [page, done] = arguments, api = globalThis.browser || chrome;
        const tabs = api.tabs.highlight ? api.tabs : chrome.tabs;
        (async () => {
            const [start] = await api.tabs.query({currentWindow: true, active: true});
            const first = await api.tabs.create({url: page + "?one", active: false});
            const second = await api.tabs.create({url: page + "?two", active: false});
            for (const tab of [first, second]) {
                while ((await api.tabs.get(tab.id)).status != "complete") {
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
            }
            await tabs.highlight({windowId: start.windowId, tabs: [start.index, first.index, second.index]});
            document.querySelector("#addSelectedTabs").click();
            return [first.id, second.id];
        })().then(done, error => done({error: String(error)}));
    """, page)
    assert isinstance(result, list), result
    wait.until(lambda d: d.execute_script("return document.querySelectorAll('.result-url-title').length") == 2)
    urls = driver.execute_script("return [...document.querySelectorAll('.result-url-title')].map(e => e.textContent)")
    assert urls == [page + "?one", page + "?two"], urls
    driver.execute_script("""
        document.querySelector("#removeAllButton").click();
        return (globalThis.browser || chrome).tabs.remove(arguments[0]);
    """, result)
    wait.until(lambda d: d.execute_script("return !!document.querySelector('.no-result')"))
    print("PASS Added two selected tabs in order and excluded the full batch tab.", flush=True)


def check_list(driver, batch, urls):
    wait = WebDriverWait(driver, 90)
    driver.get(batch)
    wait.until(lambda d: d.execute_script("return !!document.querySelector('.no-result')"))
    assert driver.execute_script("return !document.querySelector('#addCurrentTab') && !!document.querySelector('#addSelectedTabs')")
    driver.execute_script("document.querySelector('#addSelectedTabs').click()")
    wait.until(lambda d: d.execute_script("return document.querySelector('#batchNotice').textContent"))
    assert not driver.execute_script("return !!document.querySelector('.result-url-title')"), "The batch listed itself"
    check_selected_tabs(driver, wait, urls[-2])
    driver.execute_script("""
        const form = document.getElementById("addUrlForm");
        for (const address of arguments[0]) {
            document.getElementById("addUrlInput").value = address;
            form.onsubmit();
        }
    """, urls[:2])
    wait.until(lambda d: d.execute_script("return document.querySelectorAll('.result-url-title').length") == 2)
    assert driver.execute_script("return [...document.querySelectorAll('.result-url-title')].map(e => e.textContent)") == urls[:2]
    driver.execute_script("""
        document.querySelector("#addUrlsButton").click();
        document.querySelector("#addUrlsInput").value = arguments[0].join("\\n");
        document.querySelector("#addUrlsOKButton").click();
    """, [*urls, urls[0], "about:blank"])
    wait.until(lambda d: d.execute_script("return document.querySelectorAll('.result-url-title').length") == len(urls))
    driver.get(batch + "#side-panel")
    driver.refresh()
    wait.until(lambda d: d.execute_script("return !document.querySelector('#addCurrentTab')?.hidden && !!document.querySelector('.result-url-title')"))
    assert driver.execute_script("return !!document.querySelector('#addCurrentTab') && !!document.querySelector('#addSelectedTabs')")
    driver.get(batch)
    driver.refresh()
    wait.until(lambda d: d.execute_script("return !!document.querySelector('.result-url-title')"))
    assert driver.execute_script("return [...document.querySelectorAll('.result-url-title')].map(e => e.textContent)") == urls
    driver.execute_script("""
        document.querySelector("#filterButton").click();
        const filter = document.querySelector("#filterInput");
        filter.value = "remove-this";
        filter.dispatchEvent(new Event("input"));
        document.querySelector(".result-cancel button").click();
    """)
    wait.until(lambda d: d.execute_script("return !!document.querySelector('.no-result')"))
    driver.execute_script("document.querySelector('#filterButton').click()")
    assert driver.execute_script("return [...document.querySelectorAll('.result-url-title')].map(e => e.textContent)") == urls[:-1]
    print("PASS The two views share the list, reject duplicates and remove the filtered address.", flush=True)


def check_visibility(driver):
    # Use the extension's own tab APIs to switch away while the first chat
    # loads. Firefox and Chrome can each throttle timers in a hidden page.
    driver.set_script_timeout(180)
    report = driver.execute_async_script("""
        const done = arguments[0], api = globalThis.browser || chrome;
        const wait = () => new Promise(resolve => setTimeout(resolve, 100));
        const getTasks = async () => (await api.runtime.sendMessage({method: "downloads.getInfo"})).tasks;
        (async () => {
            const [start] = await api.tabs.query({currentWindow: true, active: true});
            const before = (await api.runtime.sendMessage({method: "config.get"})).processInForeground;
            document.querySelector("#saveUrlsButton").click();
            const deadline = Date.now() + 150000;
            let first, last;
            while (Date.now() < deadline) {
                last = await getTasks();
                const chat = last.find(task => task.url.includes("layout=window"));
                if (chat?.tabId && (await api.tabs.get(chat.tabId)).active) {
                    first = chat;
                    await api.tabs.update(start.id, {active: true});
                    break;
                }
                await wait();
            }
            if (!first) return {error: "The browser did not activate the first chat", last};
            while (Date.now() < deadline) {
                last = await getTasks();
                if (last.some(task => task.id == first.id && task.status == "hidden")) {
                    const during = (await api.runtime.sendMessage({method:"config.get"})).processInForeground;
                    const second = last.find(task => task.url.includes("layout=reverse"));
                    await api.tabs.update(first.tabId, {active: true});
                    return {before, during, second: second?.status};
                }
                await wait();
            }
            return {error: "The hidden chat did not pause", last};
        })().then(done, error => done({error: String(error)}));
    """)
    assert report == {"before": False, "during": False, "second": "pending"}, report
    print("PASS The first chat paused when hidden. The second waited and the foreground preference stayed off.", flush=True)


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        with common["start_server"](root) as server, common["start_browser"](downloads) as driver:
            extension = common["install_extension"](driver, package).id
            print(driver.name, driver.capabilities["browserVersion"], package.name, flush=True)
            common["open_options"](driver, extension)
            batch = driver.current_url.rsplit("/", 1)[0] + "/batch-save-urls.html"
            origin = f"https://chatgpt.com:{server.server_port}"
            urls = [origin + common["CHAT"] + "?layout=" + layout for layout in ("window", "reverse")]
            urls += [origin + "/ordinary-page", origin + "/remove-this"]
            check_list(driver, batch, urls)
            original = driver.current_window_handle
            check_visibility(driver)
            wait = WebDriverWait(driver, 360)
            wait.until(lambda _: len(list(downloads.glob("*.html"))) == 3 and not list(downloads.glob("*.part")))
            print("All three downloads arrived. Checking the list and the offline files.", flush=True)
            driver.switch_to.window(original)
            wait.until(lambda d: d.execute_script("return !!document.querySelector('.no-result')"))
            assert driver.execute_script("""
                return (globalThis.browser || chrome).runtime.sendMessage({method: "config.get"}).then(c => c.processInForeground);
            """) is False
            common["set_offline"](driver, True)
            saved = 0
            for path in downloads.glob("*.html"):
                driver.get(path.as_uri())
                if "First ordinary paragraph" in driver.execute_script("return document.body.innerText"):
                    continue
                common["verify_archive"](driver, path, origin, 24, "window", [])
                saved += 1
            assert saved == 2, saved
            print("PASS Reopened both conversations with all 24 messages each and the ordinary page offline.", flush=True)


if __name__ == "__main__":
    main()
