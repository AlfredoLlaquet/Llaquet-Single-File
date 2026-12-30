"""Check the batch page and reopen two saved, virtualized conversations offline.

The browser maps chatgpt.com to the local test server in a temporary profile.
No real conversations or accounts take part in the test.
"""
import base64
import random
import runpy
import struct
import sys
import tempfile
import zlib
from pathlib import Path

from selenium.common.exceptions import NoSuchWindowException
from selenium.webdriver.support.ui import WebDriverWait

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
project_chat = "/g/g-p-example" + common["CHAT"]


def entries(driver):
    return driver.execute_script("""
        return [...document.querySelectorAll('.result-url-title')].map(e => [e.textContent, e.title]);
    """)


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
    expected = [["Ordinary fixture", page + suffix] for suffix in ("?one", "?two")]
    assert entries(driver) == expected, entries(driver)
    driver.execute_script("""
        document.querySelector("#filterButton").click();
        const filter = document.querySelector("#filterInput");
        filter.value = "FIXTURE";
        filter.dispatchEvent(new Event("input"));
    """)
    assert entries(driver) == expected
    driver.execute_script("""
        return (globalThis.browser || chrome).tabs.remove(arguments[0]);
    """, result)
    driver.get(driver.current_url + "#side-panel")
    driver.refresh()
    wait.until(lambda d: entries(d) == expected)
    driver.execute_script('document.querySelector("#removeAllButton").click()')
    wait.until(lambda d: d.execute_script("return !!document.querySelector('.no-result')"))
    print("PASS Two tabs with identical titles kept their own addresses after closing and reopening the panel.", flush=True)


def check_list(driver, batch, urls):
    wait = WebDriverWait(driver, 90)
    driver.get(batch)
    wait.until(lambda d: d.execute_script("return !!document.querySelector('.no-result')"))
    assert driver.execute_script("return !document.querySelector('#addCurrentTab') && !!document.querySelector('#addSelectedTabs')")
    driver.execute_script("document.querySelector('#addSelectedTabs').click()")
    wait.until(lambda d: d.execute_script("return document.querySelector('#batchNotice').textContent"))
    assert not driver.execute_script("return !!document.querySelector('.result-url-title')"), "The batch listed itself"
    check_selected_tabs(driver, wait, urls[-2])
    driver.get(batch)
    driver.refresh()
    wait.until(lambda d: d.execute_script("return !!document.querySelector('.no-result')"))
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


def report_tab(driver, before, finished=False):
    """Check that the browser created one progress tab and left it open."""
    original = driver.current_window_handle
    wait = WebDriverWait(driver, 90)
    wait.until(lambda d: d.execute_script("""
        return (globalThis.browser || chrome).tabs.query({currentWindow:true}).then(
            tabs=>tabs.some(t=>t.url.includes("/batch-progress.html#") && t.status === "complete"));
    """))
    # Find the report without reactivating a hidden conversation on the way.
    handles = driver.window_handles
    if driver.name == "chrome":
        from chrome_session import browser_command
        pages = driver.execute(browser_command("Target.getTargets", filter=[{"type": "page"}]))["targetInfos"]
        reports = {page["targetId"] for page in pages if "/batch-progress.html#" in page["url"]}
        handles.sort(key=lambda handle: handle not in reports)
    observed = []
    for handle in handles:
        if handle not in before:
            try:
                driver.switch_to.window(handle)
                observed.append(driver.execute_script("return location.href"))
            except NoSuchWindowException:
                # An ordinary capture can finish between enumerating the tabs and selecting one.
                continue
            if "/batch-progress.html#" in observed[-1]:
                break
    else:
        raise AssertionError(("The batch progress tab is missing.", observed))
    wait.until(lambda d: d.execute_script("return !document.querySelector('#report').hidden"))
    if finished:
        wait.until(lambda d: d.execute_script("return document.querySelector('#remaining').textContent === '0'"))
        log = driver.execute_script("return document.querySelector('#log').value")
        assert "Batch started" in log and ("Batch finished" in log or "Stopped with unfinished pages" in log), log
        driver.close()
        driver.switch_to.window(original)
        wait.until(lambda d: set(d.window_handles) == before)
    return original


def check_visibility(driver, before):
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
                    if (!(await api.tabs.query({currentWindow:true})).some(t => t.url.includes("/batch-progress.html#")))
                        throw new Error("The progress tab did not open.");
                    return {before, during, second: second?.status};
                }
                await wait();
            }
            return {error: "The hidden chat did not pause", last};
        })().then(done, error => done({error: String(error)}));
    """)
    assert report == {"before": False, "during": False, "second": "pending"}, report
    original = report_tab(driver, before)
    wait = WebDriverWait(driver, 90)
    wait.until(lambda d: d.execute_script("return !document.getElementById('return').hidden"))
    driver.execute_script("document.getElementById('pause').click()")
    wait.until(lambda d: d.execute_script("return !document.getElementById('resume').hidden"))
    driver.close()
    driver.switch_to.window(original)
    wait.until(lambda d: d.execute_script("""
        return [...document.querySelectorAll('#batchControls button')].some(b=>b.textContent === 'Resume')
    """))
    before_reopening = set(driver.window_handles)
    driver.execute_script("""
        [...document.querySelectorAll('#batchControls button')].find(b=>b.textContent === 'View batch progress').click();
    """)
    report_tab(driver, before_reopening)
    wait.until(lambda d: d.execute_script("return !document.getElementById('resume').hidden"))
    driver.execute_script("document.getElementById('resume').click()")
    wait.until(lambda d: d.execute_script("return !document.getElementById('pause').hidden"))
    wait.until(lambda d: d.execute_script("return !document.getElementById('return').hidden"))
    driver.execute_script("document.getElementById('return').click()")
    print("PASS Closing the progress tab preserved the paused batch. Reopening it restored the controls.", flush=True)
    print("PASS The first chat paused when hidden. The second waited and the foreground preference stayed off.", flush=True)


def check_unsaved(driver, origin, before):
    # One page redirects to a different conversation. Cancel a second save
    # as soon as the browser has created its temporary tab.
    driver.set_script_timeout(120)
    result = driver.execute_async_script("""
        const [origin, done] = arguments, api = globalThis.browser || chrome;
        const send = message => api.runtime.sendMessage(message);
        (async () => {
            const [start] = await api.tabs.query({currentWindow: true, active: true});
            const urls = ["/c/wrong-chat", "/c/cancel"].map(path => origin + path);
            await send({method:"ui.batch.add", tabId:start.id, urls});
            await send({method:"ui.batch.save", tabId:start.id, urls});
            let resumed = false;
            const deadline = Date.now() + 90000;
            while (Date.now() < deadline) {
                const {tasks} = await send({method:"downloads.getInfo"});
                const second = tasks.find(task => task.url == urls[1]);
                if (!resumed && document.querySelector("#batchControls strong")) {
                    if (second?.tabId || second?.status != "pending") throw Error("The next chat started before Resume.");
                    const tabs = await api.tabs.query({currentWindow:true});
                    const failed = tabs.find(tab => tab.url == origin + "/c/other");
                    if (!failed) throw Error("The failed chat was closed.");
                    await api.tabs.remove(failed.id);
                    const controls = [...document.querySelectorAll("#batchControls button")];
                    if (!controls.some(b => b.textContent == "Retry")) throw Error("Missing Retry");
                    controls.find(b => b.textContent == "Resume").click();
                    resumed = true;
                }
                if (second?.tabId) {
                    if (!resumed) throw Error("The batch did not pause.");
                    await send({method:"downloads.cancel", taskId:second.id});
                    return urls;
                }
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            throw new Error("The second chat never opened.");
        })().then(done, error => done({error:String(error)}));
    """, origin)
    assert isinstance(result, list), result
    wait = WebDriverWait(driver, 90)
    report_tab(driver, before, finished=True)
    wait.until(lambda d: set(d.window_handles) == before)
    wait.until(lambda d: d.execute_script("""
        return document.querySelectorAll(".result-status:not(.saving)").length == 2 &&
            document.querySelector(".result-status").textContent.includes("did not open the requested conversation");
    """))
    assert [url for title, url in entries(driver)] == result
    print("PASS A redirect paused the batch and kept the failed chat open. Resume advanced to the next chat. Cancel kept both entries.", flush=True)


# Large, independently identifiable images exercise a Chrome transfer over
# the single-message limit without putting a large binary fixture in Git.
def gallery_picture(index):
    # SVGs are captured as rendered drawings. Use real RGB pixels to test
    # preservation of original image bytes, even after offline decoding.
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    width, height = 640, 320
    generator = random.Random(index)
    rows = b"".join(b"\x00" + generator.randbytes(width * 3) for _ in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows, 0)) + chunk(b"IEND", b""))


def gallery(resources):
    chat = ["<!doctype html><title>Gallery</title><main data-conversation-id='gallery'>"]
    pictures = []
    for index in range(12):
        address = f"/picture-{index}.png"
        picture = gallery_picture(index)
        pictures.append(base64.b64encode(picture))
        resources[address] = ("image/png", picture)
        image = f'<img width="240" height="120" alt="View {index}" src="{address}" style="display:block">'
        if index == 0:
            image = ('<div data-image-preview-tile="true" style="position:relative;width:240px;height:120px">'
                     '<button data-testid="generated-image-preview" style="padding:0;border:0;display:block">' + image +
                     '</button><div style="position:absolute;right:12px;top:12px;opacity:0"></div>'
                     '<div style="position:absolute;inset:auto 0 0;height:60px;background:linear-gradient(transparent,#0006)">'
                     '<div style="display:flex;position:absolute;inset:0;justify-content:space-between;align-items:end;padding:8px;box-sizing:border-box">'
                     '<button aria-label="Edit generated image 1">Edit</button>'
                     '<button aria-label="Share generated image 1">Share</button></div></div></div>')
        chat.append(f'<article data-testid="conversation-turn-{index}" data-turn="assistant">'
                    f'<div data-message-author-role="assistant" data-message-id="gallery-{index}">'
                    f'Picture {index}{image}</div></article>')
    resources["/c/gallery"] = ("text/html", ("".join(chat) + "</main>").encode())
    return pictures


def check_gallery(driver, origin, downloads, pictures, before):
    existing = set(downloads.glob("*.html"))
    original = driver.current_window_handle
    driver.execute_script("""
        document.getElementById("addUrlInput").value = arguments[0];
        document.getElementById("addUrlForm").onsubmit();
    """, origin + "/c/gallery")
    wait = WebDriverWait(driver, 180)
    wait.until(lambda d: d.execute_script("return !!document.querySelector('.result-url-title')"))
    driver.execute_script("document.querySelector('#saveUrlsButton').click()")
    # Switching back before the download would hide the conversation and pause capture.
    wait.until(lambda _: len(set(downloads.glob("*.html")) - existing) == 1 and not list(downloads.glob("*.part")))
    driver.switch_to.window(original)
    wait.until(lambda d: d.execute_script("return !!document.querySelector('.result-status.saved, .result-status.failed')"))
    row = driver.execute_script("return (globalThis.browser || chrome).storage.local.get('batchUrls').then(s=>s.batchUrls[0])")
    assert row["status"] == "saved", row
    path, = set(downloads.glob("*.html")) - existing
    content = path.read_bytes()
    assert len(content) > 8 * 1024 * 1024, (len(content), row)
    for index, picture in enumerate(pictures):
        assert content.count(picture) == 1, index
    assert "copy" not in row, row
    report_tab(driver, before, finished=True)
    driver.execute_script("document.querySelector('#listActions button').click()")
    wait.until(lambda d: d.execute_script("return !!document.querySelector('.no-result')"))
    print("PASS All twelve pictures match the original bytes in one verified HTML download.", flush=True)
    return path


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        mime = "text/html; charset=utf-8"
        resources = {
            project_chat: (mime, common["FIXTURE"].read_bytes()),
            "/c/wrong-chat": (mime, b"<title>Wrong conversation</title><script>history.replaceState(null,'','/c/other')</script>"),
            "/c/cancel": (mime, b"<title>Loading</title><main>Loading conversation</main>"),
        }
        pictures = gallery(resources)
        with common["start_server"](root, resources=resources) as server, common["start_browser"](downloads) as driver:
            extension = common["install_extension"](driver, package).id
            print(driver.name, driver.capabilities["browserVersion"], package.name, flush=True)
            common["open_options"](driver, extension)
            batch = driver.current_url.rsplit("/", 1)[0] + "/batch-save-urls.html"
            origin = f"https://chatgpt.com:{server.server_port}"
            urls = [origin + project_chat + "?layout=window", origin + common["CHAT"] + "?layout=reverse"]
            urls += [origin + "/ordinary-page", origin + "/remove-this"]
            check_list(driver, batch, urls)
            original = driver.current_window_handle
            driver.execute_script("""
                return (globalThis.browser || chrome).tabs.create({url: arguments[0], active: false}).then(tab => tab.id);
            """, urls[-2])
            before = set(driver.window_handles)
            check_visibility(driver, before)
            wait = WebDriverWait(driver, 360)
            wait.until(lambda _: len(list(downloads.glob("*.html"))) == 3 and not list(downloads.glob("*.part")))
            print("All three downloads arrived. Checking the list and the offline files.", flush=True)
            driver.switch_to.window(original)
            wait.until(lambda d: d.execute_script("return document.querySelectorAll('.result-status.saved').length == 3"))
            assert driver.execute_script("return document.querySelector('#saveUrlsButton').disabled")
            report_tab(driver, before, finished=True)
            driver.refresh()
            wait.until(lambda d: d.execute_script("return document.querySelectorAll('.result-status.saved').length == 3"))
            driver.execute_script("document.querySelector('#listActions button').click()")
            wait.until(lambda d: d.execute_script("return !!document.querySelector('.no-result')"))
            wait.until(lambda d: set(d.window_handles) == before)
            print("PASS All three temporary tabs closed and an existing tab at the same address stayed open.", flush=True)
            gallery_path = check_gallery(driver, origin, downloads, pictures, before)
            check_unsaved(driver, origin, before)
            assert len(list(downloads.glob("*.html"))) == 4
            assert driver.execute_script("""
                return (globalThis.browser || chrome).runtime.sendMessage({method: "config.get"}).then(c => c.processInForeground);
            """) is False
            common["set_offline"](driver, True)
            saved = 0
            for path in downloads.glob("*.html"):
                driver.get(path.as_uri())
                if path == gallery_path:
                    assert driver.execute_script("""
                        const rows = [...document.querySelectorAll("body > article")];
                        const photo = rows[0].querySelector("img").getBoundingClientRect();
                        const edit = rows[0].querySelector('[aria-label="Edit generated image 1"]');
                        const share = rows[0].querySelector('[aria-label="Share generated image 1"]');
                        const layer = edit.parentElement.parentElement;
                        const rect = layer.getBoundingClientRect();
                        return Math.abs(photo.bottom - rect.bottom) < 2 && Math.abs(photo.width - rect.width) < 2
                            && getComputedStyle(layer).backgroundImage.includes("gradient")
                            && [edit, share].every(b => b.tagName == "SPAN" && b.getBoundingClientRect().bottom <= photo.bottom + 1)
                            && rows.length == 12 && rows.every((row, i) => row.innerText.includes("Picture " + i)
                            && row.querySelector("img")?.naturalWidth == 640 && row.querySelector("img")?.naturalHeight == 320);
                    """)
                    continue
                if "First ordinary paragraph" in driver.execute_script("return document.body.innerText"):
                    continue
                common["verify_archive"](driver, path, origin, 24, "window", [])
                saved += 1
            assert saved == 2, saved
            print("PASS Reopened both conversations with all 24 messages each and the ordinary page offline.", flush=True)


if __name__ == "__main__":
    main()
