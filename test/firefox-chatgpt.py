"""Run with: python3 test/firefox-chatgpt.py <built Firefox extension.zip> [layout ...]

For Chrome, run test/check-chrome.sh on a private X display.
Requires OpenSSL, Selenium 4.54+, Firefox and geckodriver 0.37.1+. FIREFOX_BINARY
and GECKODRIVER can select their executables. All fixture traffic is loopback-only.
With no layouts selected, the harness runs every case. To exercise large conversations
only, append window-500 reverse-500. Both mix short messages with 60-paragraph replies.
The reverse timeline reveals its oldest 450 messages in nine asynchronous batches.
Use accessories disclosure mixed for busy controls, disclosure-only answers and a
conversation with multiple missing or empty turns. Use attachments to check uploaded
images, lazy-visuals-30 for 30 late-mounted graphics, and portal-visuals for the app's
retained sandbox and hidden pending markers. Use graphic-colors to compare the live
and archived colors of fading and deliberately translucent charts. Use renderer-content
for permanently covered and empty charts or renderer-many for 30 mixed covered and late charts. Each reopens the archive offline.
Use reply-images to check 30 ready PNG illustrations whose previews have different opacity.
Use bar-chart to check the size and color of bars drawn with HTML and CSS after saving and resizing.
All chat text is synthetic.
Use shortcut-window and shortcut-selection to press Ctrl+Alt+E in Firefox or Ctrl+Shift+E in Chrome.
"""

import os
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from selenium import webdriver
from selenium.common.exceptions import TimeoutException
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait


FIXTURE = Path(__file__).with_name("fixtures") / "chatgpt-scroll.html"
CHAT = "/c/00000000-0000-0000-0000-000000000001"
LARGE_CASES = {"window-500", "reverse-500"}
CASE_LENGTHS = {"long": 120, "mixed": 72, "window-500": 500, "reverse-500": 500}
CHANGED_CHATS = {"navigate", "navigate-late", "branch"}
STANDARD_SAVES = {"ordinary", "selection", "shortcut-selection", "frame"}
LAZY_VISUAL_CASES = {"lazy-visuals-30", "portal-visuals"}
GRAPHIC_CASES = LAZY_VISUAL_CASES | {"visuals", "missing-visual"}
WARNED_CASES = CHANGED_CHATS | {"gap", "empty", "busy", "incomplete", "anonymous", "stream", "stream-late", "mixed", "attachments", "missing-visual", "deleted-images"}


class FixtureHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        path = url.path
        if path == CHAT:
            fixture = self.server.fixture
            layout = parse_qs(url.query).get("layout", [""])[0]
            if layout in LAZY_VISUAL_CASES:
                fixture = FIXTURE.with_name("chatgpt-lazy-visuals.html")
            elif layout in ("renderer-content", "renderer-many"):
                fixture = FIXTURE.with_name("chatgpt-renderer-content.html")
            elif layout in ("reply-images", "reply-images-unavailable"):
                fixture = FIXTURE.with_name("chatgpt-reply-images.html")
            elif layout == "bar-chart":
                fixture = FIXTURE.with_name("chatgpt-bar-chart.html")
            elif layout == "graphic-colors":
                fixture = FIXTURE.with_name("chatgpt-graphic-colors.html")
            mime, data = "text/html; charset=utf-8", fixture.read_bytes()
        elif path in self.server.resources:
            mime, data = self.server.resources[path]
            # A test can delay a real download or wait until Firefox cancels it.
            if callable(data):
                data = data(path)
                if data is None:
                    return
        elif path == "/ordinary-page":
            mime = "text/html; charset=utf-8"
            data = (b'<!doctype html><title>Ordinary fixture</title><p>First ordinary paragraph</p>'
                    b'<p>Second ordinary paragraph</p><img src="/fixture.svg" alt="Ordinary image">'
                    b'<iframe title="Fixture frame" src="/nested-frame"></iframe>')
        elif path == "/nested-frame":
            mime, data = "text/html; charset=utf-8", b'<!doctype html><title>Frame fixture</title><p>Nested frame text</p>'
        elif path == "/fixture.svg":
            mime = "image/svg+xml"
            data = b'<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>'
        elif path == "/overlap-portrait.svg":
            mime = "image/svg+xml"
            data = b'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="240"><rect width="160" height="240" fill="navy"/></svg>'
        elif path == "/fixture-retry.png":
            with self.server.retry_lock:
                first = self.path not in self.server.retry_requests
                self.server.retry_requests.add(self.path)
            if first:
                self.send_response(503)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return
            mime, data = "image/png", FIXTURE.with_name("chatgpt-upload.png").read_bytes()
        elif self.path in ("/backend-api/estuary/content?id=file-test-landscape", "/reference-only.png"):
            mime, data = "image/png", FIXTURE.with_name("chatgpt-upload.png").read_bytes()
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass


def start_server(directory, fixture=FIXTURE, resources=None):
    key, cert = directory / "key.pem", directory / "cert.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-subj", "/CN=chatgpt.com", "-addext", "subjectAltName=DNS:chatgpt.com",
                    "-keyout", key, "-out", cert], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert, key)
    server = ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler)
    server.fixture = fixture
    server.resources = resources or {}
    server.retry_lock = threading.Lock()
    server.retry_requests = set()
    server.socket = context.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def start_browser(downloads):
    if os.environ.get("SINGLEFILE_TEST_BROWSER") == "chrome":
        from chrome_session import start_chrome
        return start_chrome(downloads)
    options = webdriver.FirefoxOptions()
    binary = os.environ.get("FIREFOX_BINARY") or shutil.which("firefox") or shutil.which("firefox-esr")
    if binary:
        options.binary_location = binary
    options.add_argument("-headless")
    options.accept_insecure_certs = True
    for key, value in {
        "intl.locale.requested": "en-US",
        "network.dns.localDomains": "chatgpt.com",
        "network.proxy.type": 0,
        "network.trr.mode": 5,
        "browser.download.folderList": 2,
        "browser.download.dir": str(downloads),
        "browser.download.useDownloadDir": True,
        "browser.download.alwaysOpenPanel": False,
    }.items():
        options.set_preference(key, value)
    service = Service(executable_path=os.environ.get("GECKODRIVER") or shutil.which("geckodriver"),
                      service_args=["--allow-system-access"])
    return webdriver.Firefox(service=service, options=options)


def install_extension(driver, package):
    if driver.name == "chrome":
        from chrome_session import install_chrome_extension
        return install_chrome_extension(driver, package)
    return driver.install_web_extension(str(package), permanent=False)


def set_offline(driver, value):
    if driver.name == "chrome":
        from chrome_session import set_chrome_offline
        return set_chrome_offline(driver, value)
    with driver.context("chrome"):
        return driver.execute_script("const old = Services.io.offline; Services.io.offline = arguments[0]; return old", value)


def open_options(driver, extension_id):
    if driver.name == "chrome":
        options = f"chrome-extension://{extension_id}/src/ui/pages/options.html"
    else:
        with driver.context("chrome"):
            options = driver.execute_script(
                'return WebExtensionPolicy.getByID(arguments[0]).getURL("src/ui/pages/options.html")', extension_id)
    driver.get(options)


def click_toolbar(driver, extension_id):
    if driver.name == "chrome":
        from chrome_session import click_chrome_toolbar
        return click_chrome_toolbar(driver, extension_id)
    # Pin and click the actual add-on toolbar button in this disposable Firefox profile.
    with driver.context("chrome"):
        driver.execute_script("""
            const win = Services.wm.getMostRecentWindow("navigator:browser");
            const widgetId = arguments[0].toLowerCase().replace(/[^a-z0-9_-]/g, "_") + "-browser-action";
            win.CustomizableUI.addWidgetToArea(widgetId, win.CustomizableUI.AREA_NAVBAR);
            const node = win.CustomizableUI.getWidget(widgetId).forWindow(win).node;
            node.querySelector(".unified-extensions-item-action-button").click();
        """, extension_id)


def verify_attachments(driver, filename, origin, summary_warnings):
    landscape = (720, 288)
    expected = {1: [landscape, (90, 180)], 2: [(8, 8)], 3: [landscape], 5: [landscape], 8: [(8, 8)],
                9: [landscape], 11: [landscape], 13: [(8, 8), (8, 8)], 15: [landscape], 16: [(12, 12)],
                17: [landscape], 19: [landscape], 21: [landscape, (160, 240)]}
    window = driver.get_window_size()
    previous = set_offline(driver, True)
    try:
        driver.get(filename.as_uri())
        notes = driver.execute_script("return [...document.querySelectorAll('footer[data-capture-warnings] li')].map(li => li.textContent)")
        assert summary_warnings == ["2 images failed to load."], summary_warnings
        assert driver.execute_script("return [...document.querySelectorAll('article img')].every(img => img.complete && img.naturalWidth)"), \
            "The archive contains a broken image element"
        for width in (1050, 480):
            driver.set_window_size(width, 800)
            rows = driver.execute_script("""
                return [...document.querySelectorAll("article[data-message-author-role]")].map(article => {
                    const paragraphs = [...article.querySelectorAll("p")];
                    const prompt = paragraphs.find(p => /^(?:Message \\d+|Repeat this question\\.)$/.test(p.textContent));
                    // A miniature PDF icon can remain inside its own card.
                    const images = [...article.querySelectorAll("img")].filter(img => img.naturalWidth && !img.closest("a[href$='/notes.pdf'],[data-chatgpt-actions]")).map(img => {
                        const rect = img.getBoundingClientRect();
                        const above = !prompt || (img.compareDocumentPosition(prompt) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                            rect.bottom <= prompt.getBoundingClientRect().top + 1;
                        let clipped = false;
                        for (let box = img.parentElement; box && box !== article; box = box.parentElement) {
                            const style = getComputedStyle(box), frame = box.getBoundingClientRect();
                            if (/^(clip|hidden)$/.test(style.overflowX) && (rect.left < frame.left-1 || rect.right > frame.right+1) ||
                                /^(clip|hidden)$/.test(style.overflowY) && (rect.top < frame.top-1 || rect.bottom > frame.bottom+1)) {
                                clipped = true;
                            }
                        }
                        return {size: [img.naturalWidth, img.naturalHeight], w: rect.width, h: rect.height,
                            left: rect.left, right: rect.right, above: !!above, clipped,
                            embedded: img.complete && img.currentSrc.startsWith("data:image/")};
                    });
                    return {id: article.getAttribute("data-testid"), role: article.getAttribute("data-message-author-role"),
                        prompt: prompt?.textContent, links: [...article.querySelectorAll("a[href]")].map(a => a.href),
                        text: article.textContent, images, width: document.documentElement.clientWidth};
                });
            """)
            assert len(rows) == 24, f"Expected 24 turns including an image-only prompt, got {len(rows)}"
            for n, row in enumerate(rows, 1):
                assert row["id"] == f"conversation-turn-{n}" and row["role"] == ("user" if n % 2 else "assistant"), row
                prompt = "Repeat this question." if n in (5, 19) else f"Message {n}"
                assert row["prompt"] == (None if n == 3 else prompt), row
                sizes = [tuple(img["size"]) for img in row["images"]]
                assert sizes == expected.get(n, []), f"Turn {n}: expected {expected.get(n, [])}, found {sizes}"
                for img in row["images"]:
                    assert img["embedded"], f"Turn {n}: image needs an external resource"
                    if n in (1, 3, 5, 9, 11, 15, 17, 19, 21):
                        w, h = img["size"]
                        assert img["above"] and not img["clipped"], f"Turn {n}: hidden or below the prompt: {img}"
                        assert img["w"] >= 0.75 * min(w, row["width"] - 40), f"Turn {n}: thumbnail only: {img}"
                        assert img["left"] >= -1 and img["right"] <= row["width"] + 1, f"Turn {n}: overflow: {img}"
                        assert abs(img["h"] - img["w"] * h / w) < 1.1, f"Turn {n}: wrong aspect ratio: {img}"
            assert origin + "/notes.pdf" in rows[4]["links"] and "notes.pdf" in rows[4]["text"], rows[4]
            assert origin + "/expired/missing.png" in rows[6]["links"] and "missing.png" in rows[6]["text"], rows[6]
            assert origin + "/reference-only.png" not in rows[12]["links"] and "Link to another page" in rows[12]["text"], rows[12]
            assert "Diagrama no disponible" in rows[22]["text"], "A failed upload with no URL lost the label the page displayed"
            assert driver.execute_script("""
                const frame = document.getElementById("original-upload-frame")?.getBoundingClientRect();
                return !frame || !frame.width || !frame.height;
            """), "The empty thumbnail frame still takes up space beneath the uploaded image"
            assert driver.execute_script("""
                const answer = document.querySelector("article[data-testid='conversation-turn-2']");
                const [first, last] = answer.querySelectorAll("p"), image = answer.querySelector("img");
                const userDiagram = document.querySelector("img[alt='Diagram inside the message']");
                const quoted = document.querySelector("blockquote[data-message-author-role='assistant'] img[alt='Quoted reply illustration']");
                return first.textContent === "Message 2" && last.textContent === "Text below the illustration." &&
                    (first.compareDocumentPosition(image) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                    (image.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                    userDiagram?.parentElement.textContent === "Inline diagram:  end." &&
                    quoted?.closest("p").textContent === "Quoted reply:  end of reply." &&
                    document.querySelectorAll("[data-chatgpt-actions] img[alt='Upload toolbar icon']").length === 1;
            """), "A regular inline illustration moved or the upload toolbar icon left its action bar"
        assert len(notes) == 1 and "2 attached images" in notes[0].lower(), notes
        return list(range(1, len(rows) + 1))
    finally:
        driver.set_window_size(window["width"], window["height"])
        set_offline(driver, previous)


def verify_lazy_visuals(driver, mode):
    # Check the actual output between each pair of surrounding paragraphs. A loading
    # skeleton, the wrong chart, a duplicate or an external resource cannot satisfy this.
    inspected = driver.execute_async_script(r"""
        const done = arguments[arguments.length - 1];
        (async () => {
            const results = [], edges = [], matched = new Set();
            for (const article of document.querySelectorAll("article[data-message-author-role=assistant]")) {
                const turn = Number(article.dataset.testid.split("-").at(-1));
                const paragraphs = [...article.querySelectorAll("p")];
                const between = (before, el, after) => !before.contains(el) && !after.contains(el) &&
                    !!(before.compareDocumentPosition(el) & 4) && !!(el.compareDocumentPosition(after) & 4);
                for (const before of paragraphs) {
                    const match = /^Before reading (\d+)\.$/.exec(before.textContent);
                    if (!match) continue;
                    const n = Number(match[1]), label = "Signal value " + n;
                    const after = paragraphs.find(p => p.textContent === "After reading " + n + ".");
                    const expected = [30 + 5*n, 62 + 3*n, 205 - 4*n];
                    const copies = [];
                    if (after) {
                        for (const img of article.querySelectorAll("img")) {
                            if (!between(before, img, after) || !img.currentSrc.startsWith("data:image/")) continue;
                            try { await img.decode(); } catch { continue; }
                            if (!img.checkVisibility() || img.naturalWidth < 200 || img.naturalHeight < 50) continue;
                            const cv = document.createElement("canvas");
                            cv.width = img.naturalWidth; cv.height = img.naturalHeight;
                            const ctx = cv.getContext("2d", {willReadFrequently:true});
                            ctx.drawImage(img, 0, 0);
                            const rgb = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3).join(",");
                            const left = Math.floor(cv.width * .225), right = Math.floor(cv.width * .875);
                            const hasChart = y => rgb(left, y) === expected.join(",") && rgb(right, y) === "240,185,73";
                            if (hasChart(Math.floor(cv.height / 4))) {
                                copies.push("image");
                                matched.add(img);
                                if (cv.width !== 280 || cv.height !== 76 || !hasChart(cv.height - 1)) {
                                    edges.push([n, [cv.width, cv.height], rgb(left, cv.height - 1), rgb(right, cv.height - 1)]);
                                }
                            }
                        }
                        for (const value of article.querySelectorAll("strong")) {
                            if (!between(before, value, after) || !value.checkVisibility() || value.textContent !== label) continue;
                            for (let el = value; el && el !== article; el = el.parentElement) {
                                const style = getComputedStyle(el);
                                if (style.backgroundColor === "rgb(" + expected.join(", ") + ")" &&
                                    style.backgroundImage.includes("rgb(240, 185, 73)")) {
                                    copies.push("HTML");
                                    matched.add(value);
                                    break;
                                }
                            }
                        }
                        for (const svg of article.querySelectorAll("svg")) {
                            if (!between(before, svg, after) || !svg.checkVisibility() || svg.textContent.trim() !== label) continue;
                            const colors = [...svg.querySelectorAll("rect")].map(rect => getComputedStyle(rect).fill);
                            if (colors.includes("rgb(" + expected.join(", ") + ")") && colors.includes("rgb(240, 185, 73)")) {
                                copies.push("SVG");
                                matched.add(svg);
                            }
                        }
                    }
                    results.push([turn, n, copies]);
                }
            }
            const extra = [...document.querySelectorAll("article img, article svg, article strong")]
                .filter(el => !matched.has(el) && el.checkVisibility() &&
                    (el.localName === "img" || /^Signal value \d+$/.test(el.textContent.trim())))
                .map(el => [el.closest("article").dataset.testid, el.localName, el.alt || el.textContent]);
            return {results, edges, extra};
        })().then(done, err => done(String(err)));
    """)
    assert isinstance(inspected, dict), inspected
    results = inspected["results"]
    if mode == "portal-visuals":
        expected = [(6, 1), (6, 2), (6, 3), (14, 4), (14, 5), (20, 6)]
    else:
        expected = []
        for turn in range(2, 25, 2):
            for _ in range(8 if turn == 14 else 2):
                expected.append((turn, len(expected) + 1))
    found = [(turn, n) for turn, n, copies in results if len(copies) == 1]
    if found != expected:
        missing = [n for turn, n in expected if (turn, n) not in found]
        raise AssertionError(f"Offline graphics: {len(found)}/{len(expected)} recognizable in place; missing/incorrect {missing}; "
                             f"saved {[n for _, n in found]}; duplicates {[(n, c) for _, n, c in results if len(c) > 1]}; "
                             f"wrong dimensions or bottom pixels {inspected['edges']}")
    assert not inspected["edges"], f"Graphics with wrong dimensions or bottom pixels: {inspected['edges']}"
    assert not inspected["extra"], f"Additional or misplaced graphics in the archive: {inspected['extra']}"
    assert not driver.find_elements(By.CSS_SELECTOR, "article iframe, article script"), "The saved graphics must work offline"


def verify_rich_media(driver, filename, mode, summary_warnings):
    previous = set_offline(driver, True)
    try:
        driver.get(filename.as_uri())
        rows = driver.find_elements(By.CSS_SELECTOR, "article[data-message-author-role]")
        assert [row.get_attribute("data-testid") for row in rows] == [f"conversation-turn-{n}" for n in range(1, 25)]
        assert [row.get_attribute("data-message-author-role") for row in rows] == ["user", "assistant"] * 12
        for n, row in enumerate(rows, 1):
            main_text = "Repeat this question." if n in (5, 19) else f"Message {n}"
            if mode != "deleted-images" or n != 4:
                assert main_text in row.text, (n, row.text)
        notes = [item.text for item in driver.find_elements(By.CSS_SELECTOR, "footer[data-capture-warnings] li")]
        if mode in LAZY_VISUAL_CASES:
            verify_lazy_visuals(driver, mode)
            assert not notes, notes
        elif mode == "deleted-images":
            # The expired URL has no deletion notice. Count that failure separately.
            assert len(notes) == 1 and "pictures in replies" in notes[0], notes
            assert summary_warnings == ["1 image failed to load.", "ChatGPT marked 4 images as deleted."], summary_warnings
            for n, label in [(2, "Image deleted"), (4, "Deleted image"), (6, "Imagen eliminada"), (12, "Old illustration"), (20, "Image deleted")]:
                text = rows[n - 1].text
                assert label in text, (n, text)
                assert n == 4 or f"Still here after the image {n}" in text, (n, text)
            assert driver.execute_script("""
                const img = document.querySelector('img[alt="Surviving illustration"]');
                return img?.complete && img.naturalWidth == 8 && img.src.startsWith("data:");
            """)
        else:
            assert not driver.find_elements(By.CSS_SELECTOR, "article iframe,article script")
            for n in (2, 4, 6, 10, 14, 18, 20, 24):
                row = rows[n - 1]
                assert f"After graphic {n}" in row.text, row.text
                if mode == "missing-visual" and n == 4:
                    assert "unavailable" in row.text, row.text
                    continue
                imgs = row.find_elements(By.CSS_SELECTOR, 'img[alt^="Chart "]')
                assert len(imgs) == (2 if n == 10 else 1), (n, row.get_attribute("outerHTML")[:2000])
                for part, image in enumerate(imgs):
                    assert image.get_attribute("alt") == f"Chart {n}-{part}"
                    pixels = driver.execute_async_script("""
                        const [img, done] = arguments;
                        img.decode().then(() => {
                            const cv = document.createElement("canvas");
                            cv.width = img.naturalWidth; cv.height = img.naturalHeight;
                            const ctx = cv.getContext("2d"); ctx.drawImage(img, 0, 0);
                            const color = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3);
                            done([img.src.startsWith("data:"), cv.width, cv.height,
                                  color(20, 6), color(220, Math.floor(cv.height / 2)), color(120, cv.height - 2),
                                  img.compareDocumentPosition(img.closest("article").querySelector("p:last-child"))]);
                        }, () => done([]));
                    """, image)
                    expected = [True, 240, 900 if n == 14 else 54, [25, 90, 150], [220, 99, 41],
                                [220, 99, 41] if n == 18 else [52, 129, 75], 4]
                    assert pixels == expected, (n, pixels, expected)
            if mode == "missing-visual":
                # The frame never supplied a drawing, so its contents remain unknown.
                assert len(notes) == 1 and "1 embedded graphic" in notes[0], notes
                assert summary_warnings == ["1 embedded graphic failed to load."], summary_warnings
            else:
                assert not notes and not summary_warnings, (notes, summary_warnings)
        return rows
    finally:
        set_offline(driver, previous)


def verify_archive(driver, filename, origin, count, mode, summary_warnings):
    if mode in GRAPHIC_CASES or mode == "deleted-images":
        return verify_rich_media(driver, filename, mode, summary_warnings)
    if mode == "attachments":
        return verify_attachments(driver, filename, origin, summary_warnings)
    driver.get(filename.as_uri())
    bodies = driver.execute_script("""
        return [...document.querySelectorAll("article[data-message-author-role]")].map(article => [
            article.getAttribute("data-message-author-role"), article.getAttribute("data-testid"),
            [...article.querySelectorAll("p,code,th,td,a")].map(element => element.textContent)
        ]);
    """)
    if mode in CHANGED_CHATS:
        # A session change can preserve the starting window plus a disconnected prefix.
        # Ordinals here are part of the rendered source, independent of article position.
        numbers = [int(test_id.removeprefix("conversation-turn-")) for _, test_id, _ in bodies]
        assert 0 < len(numbers) < count, f"Expected some original messages, found {numbers}"
        assert sorted(set(numbers)) == numbers and all(1 <= n <= count for n in numbers), numbers
        if mode != "navigate":
            assert numbers[0] == 1, f"The collected beginning was lost: {numbers}"
    else:
        missing = {12, 20, 28, 36, 44, 47, 52, 60, 68} if mode == "mixed" else set()
        if mode in ("empty", "gap"):
            missing.add(10)
        numbers = [n for n in range(1, count + 1) if n not in missing]
    assert len(bodies) == len(numbers), f"Expected {len(numbers)} messages, found {len(bodies)}"
    for n, (role, _, elements) in zip(numbers, bodies):
        if mode == "tool" and n == 10:
            assert role == "tool" and not elements
            assert driver.execute_script("""
                const turn = document.querySelector("article[data-testid='conversation-turn-10']");
                return turn.innerText.trim() == "Tool control only" && !turn.querySelector("button,[role=button]");
            """), "The tool's visible control was lost or remained active"
            continue
        if mode == "anonymous" and n == 10:
            assert role not in ("assistant", "user"), f"Invented speaker for anonymous message: {role}"
        else:
            assert role == ("user" if n % 2 else "assistant"), f"Incorrect speaker for message {n}: {role}"
        expected = ["Repeat this question." if n in (5, 19, 205, 405) else f"Message {n}"]
        if mode == "disclosure" and n == 10:
            expected = []
            assert driver.execute_script("""
                const turn = document.querySelector("article[data-testid='conversation-turn-10']");
                return turn.innerText.trim() == "Show fixture details" && !turn.querySelector("button,[role=button]") && turn.querySelectorAll("svg").length == 1;
            """), "The disclosure's visible label must survive once as static transcript text"
        if (mode == "accessories" and n == 10) or (mode == "mixed" and n in (10, 26, 42, 58)):
            expected.append("Second authored block")
        if count == 500 and n % 76 == 42:
            expected.extend(f"Message {n}, paragraph {p} of 60. Keep this line in order." for p in range(1, 61))
        if n == 8:
            expected.extend(["let n = 7;\nreturn n;", "Rating", "five", "Fixture link"])
        assert elements == expected, f"Message {n} body differs: {elements!r}"
    link = driver.execute_script("return document.querySelector('article a')?.href")
    assert link == (origin + "/reference" if 8 in numbers else None), f"Unexpected archived link: {link}"
    images = []
    if 8 in numbers:
        images.append(["Fixture image", 8])
    if 16 in numbers:
        images.append(["Generated fixture", 12])
    assert driver.execute_script("""
        return arguments[0].every(([alt, width]) => {
            const img = document.querySelector('article img[alt="' + alt + '"]');
            return img && img.currentSrc.startsWith("data:image/") && img.complete && img.naturalWidth === width;
        });
    """, images), "The archived HTTPS and revoked blob images must open from embedded bytes"
    html = driver.execute_script("return document.documentElement.outerHTML")
    for private in ("Sidebar-only text", "Unsent draft", "Foreign conversation sentinel",
                    "Temporary answer before hydration"):
        assert private not in html, f"Unexpected content in archive: {private}"
    warnings = driver.execute_script("""
        const footer = document.querySelector("footer[data-capture-warnings]");
        const last = [...document.querySelectorAll("article[data-message-author-role]")].at(-1);
        return footer && (last.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING) ? footer.textContent.toLowerCase() : "";
    """)
    if mode in WARNED_CASES:
        assert warnings, f"{mode}: no warning summary after the transcript"
        archived_warnings = driver.execute_script("""
            return [...document.querySelectorAll("footer[data-capture-warnings] li")].map(item => item.textContent);
        """)
        assert sorted(archived_warnings) == sorted(summary_warnings), f"{mode}: warning summaries differ"
        if mode in ("gap", "mixed"):
            assert "numbered" in warnings, warnings
        if mode in CHANGED_CHATS:
            assert "changed" in warnings, warnings
        if mode.startswith("stream"):
            assert "respond" in warnings or "generat" in warnings or "stream" in warnings, warnings
    else:
        assert not warnings, f"{mode}: unexpected archive warning: {warnings}"
    return numbers


def capture_error(driver):
    return driver.execute_script("""
        return document.querySelector("singlefile-error-bar")?.shadowRoot?.querySelector(".text span")?.textContent;
    """)


def wait_for_file(driver, downloads, before, wait, mode):
    def result(d):
        error = capture_error(d)
        if error:
            raise AssertionError(f"{mode}: {error}")
        return next((file for file in set(downloads.glob("*.html")) - before
                     if file.stat().st_size and not file.with_suffix(".html.part").exists()), None)

    try:
        return wait.until(result, f"{mode}: no finished HTML download")
    except TimeoutException:
        state = driver.execute_script("""
            const panel = document.querySelector("singlefile-conversation-progress")?.shadowRoot;
            const summary = document.querySelector("singlefile-conversation-summary")?.shadowRoot;
            return {visibility: document.visibilityState, focused: document.hasFocus(),
                phase: panel?.querySelector("[role=status]")?.textContent,
                count: panel?.querySelector("[data-count]")?.textContent,
                warnings: summary?.querySelector("details")?.textContent,
                retries: window.outcome?.retries, reviews: window.reviewPositions,
                position: document.getElementById("viewport")?.scrollTop};
        """)
        print(f"{mode} timed out. Page state {state}. Downloads {[p.name for p in downloads.iterdir()]}", flush=True)
        raise


def interrupt_capture(driver, mode):
    driver.execute_script("""
        const mode = arguments[0];
        let reachedStart = false;
        const viewport = document.getElementById("viewport");
        viewport.addEventListener("scroll", function interrupt() {
            if (viewport.scrollTop <= 1) reachedStart = true;
            if (!reachedStart || (mode != "navigate" && viewport.scrollTop < 800)) return;
            viewport.removeEventListener("scroll", interrupt);
            if (mode == "stream-late") {
                const button = document.createElement("button");
                button.dataset.testid = "stop-button";
                button.textContent = "Stop generating";
                document.querySelector("main").append(button);
            } else if (mode == "branch") {
                const rows = document.getElementById("rows");
                function replaceBranch() {
                    for (const turn of rows.querySelectorAll("[data-turn-id]")) {
                        turn.dataset.turnId = "other-branch-" + turn.dataset.testid;
                        turn.innerHTML = "<p>Foreign conversation sentinel</p>";
                    }
                }
                new MutationObserver(replaceBranch).observe(rows, {childList: true});
                replaceBranch();
            } else {
                history.pushState({}, "", "/c/different-conversation");
                const next = document.createElement("main");
                next.innerHTML = '<section data-testid="conversation-turn-1" data-turn="user">' +
                    '<div data-message-author-role="user" data-message-id="foreign"><p>Foreign conversation sentinel</p></div></section>';
                document.querySelector("main").replaceWith(next);
            }
            document.documentElement.dataset.fixtureInterrupted = "true";
        });
    """, mode)


def click_context_command(driver, title, element):
    ActionChains(driver).context_click(element).perform()
    with driver.context("chrome"):
        WebDriverWait(driver, 10).until(lambda d: d.execute_script("""
            const menu = Services.wm.getMostRecentWindow("navigator:browser").document.getElementById("contentAreaContextMenu");
            const item = [...menu.querySelectorAll("menuitem")].find(node => node.getAttribute("label") == arguments[0]);
            if (!item || menu.state != "open") return false;
            const popup = item.parentElement;
            if (popup != menu && popup.state != "open") {
                popup.parentElement.openMenu(true);
                return false;
            }
            popup.activateItem(item);
            return true;
        """, title))


def press_save_shortcut(driver):
    if driver.name == "chrome":
        from chrome_session import press_chrome_shortcut
        return press_chrome_shortcut(driver)
    # Firefox handles extension shortcuts in the browser window.
    with driver.context("chrome"):
        (ActionChains(driver).key_down(Keys.CONTROL).key_down(Keys.ALT)
         .send_keys("e").key_up(Keys.ALT).key_up(Keys.CONTROL).perform())


def swatches(driver, element, embedded=False):
    # The viewport screenshot includes ancestor composition. Drawing the embedded PNG
    # directly measures its pixels before the archive applies styles a second time.
    driver.execute_async_script("""
        const [node, done] = arguments;
        node.scrollIntoView({block:"center", behavior:"instant"});
        requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
    """, element)
    screenshot = None if embedded else "data:image/png;base64," + driver.get_screenshot_as_base64()
    return driver.execute_async_script("""
        const [node, screenshot, done] = arguments;
        (async () => {
            const source = screenshot ? new Image() : node;
            if (screenshot) source.src = screenshot;
            await source.decode();
            const canvas = document.createElement("canvas");
            canvas.width = source.naturalWidth; canvas.height = source.naturalHeight;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(source, 0, 0);
            const box = node.getBoundingClientRect();
            return [.125, .375, .625, .875].map(x => {
                const sx = screenshot ? (box.left + x * box.width) * canvas.width / innerWidth : x * canvas.width;
                const sy = screenshot ? (box.top + .5 * box.height) * canvas.height / innerHeight : .5 * canvas.height;
                return [...ctx.getImageData(Math.floor(sx), Math.floor(sy), 1, 1).data].slice(0, 3);
            });
        })().then(done, err => done(String(err)));
    """, element, screenshot)


def run_graphic_colors(driver, extension_id, origin, downloads):
    def same_display(name, before, after):
        # Chrome blends a live frame and a decoded image in different layers.
        # Only the test wrapper with opacity 0.5 may round the displayed color.
        # Always compare the underlying image bytes and opaque colors exactly.
        if driver.name != "chrome" or name != "shared":
            return before == after
        opacity = driver.execute_script('return getComputedStyle(document.getElementById("wrapper-shared")).opacity')
        return opacity == "0.5" and all(
            abs(a - b) <= 2 for live, saved in zip(before, after, strict=True)
            for a, b in zip(live, saved, strict=True))

    url = origin + CHAT + "?layout=graphic-colors"
    driver.get(url)
    wait = WebDriverWait(driver, 12)
    expected = {}
    settle_fades = """
        const done = arguments[arguments.length - 1];
        Promise.all(document.getAnimations().filter(a => Number.isFinite(a.effect.getComputedTiming().endTime))
            .map(a => a.finished)).then(() => done(true));
    """
    for name in ("wrapper", "sandbox", "nested", "shared", "portal", "pastel"):
        frame = driver.find_element(By.CSS_SELECTOR, f'iframe[title="Chart {name}"]')
        anchor = driver.find_element(By.CSS_SELECTOR, f"#wrapper-{name} .widget")
        driver.execute_script("arguments[0].scrollIntoView({block:'center'})", anchor)
        wait.until(lambda d: d.execute_script("return arguments[0].src.startsWith('data:')", frame))
        assert driver.execute_script("return arguments[0].contentDocument === null", frame), name
        driver.switch_to.frame(frame)
        if name == "nested":
            inner = wait.until(lambda d: d.find_element(By.CSS_SELECTOR, "iframe"))
            assert driver.execute_script("return arguments[0].contentDocument === null", inner), name
            driver.switch_to.frame(inner)
        wait.until(lambda d: d.find_elements(By.ID, "swatches"))
        driver.execute_async_script(settle_fades)
        driver.switch_to.default_content()
        driver.execute_async_script(settle_fades)
        expected[name] = swatches(driver, frame)
    assert expected["wrapper"] == expected["sandbox"] == expected["nested"] == expected["portal"]
    assert expected["wrapper"][:3] == [
        [28, 22, 47], [255, 213, 119], [151, 212, 214]], expected
    assert expected["shared"][0] != expected["wrapper"][0] and expected["pastel"][0] == [250, 247, 238], expected
    captions = {name: swatches(driver, driver.find_element(By.ID, f"legend-{name}"))[-1] for name in ("shared", "portal")}

    # Reload at the bottom so the real save encounters fresh, viewport-activated renderers.
    driver.get(url)
    before = set(downloads.glob("*.html"))
    click_toolbar(driver, extension_id)
    archive = wait_for_file(driver, downloads, before, WebDriverWait(driver, 180), "graphic-colors")
    differences = []
    set_offline(driver, True)
    try:
        driver.get(archive.as_uri())
        assert driver.execute_script("return navigator.onLine === false")
        rows = driver.find_elements(By.CSS_SELECTOR, "article[data-message-author-role]")
        assert [row.get_attribute("data-testid") for row in rows] == [
            f"conversation-turn-{n}" for n in range(1, 2 * len(expected) + 2)]
        assert not driver.find_elements(By.CSS_SELECTOR, "footer[data-capture-warnings], article iframe")
        for turn, (name, reference) in enumerate(expected.items(), 1):
            row = rows[turn * 2 - 1]
            assert row.text.splitlines() == [f"Message {turn * 2}", f"Before {name}", f"After {name}"], row.text
            image, = row.find_elements(By.CSS_SELECTOR, f'img[alt="Chart {name}"]')
            assert image.get_attribute("src").startswith("data:image/"), name
            raw, rendered = swatches(driver, image, embedded=True), swatches(driver, image)
            # A permanently translucent outer wrapper can be applied in the archive
            # or baked into the image. Its effect must be visible exactly once.
            allowed_raw = [reference, expected["wrapper"]] if name == "shared" else [reference]
            if raw not in allowed_raw or not same_display(name, reference, rendered):
                differences.append(f"{name}: live {reference}, embedded {raw}, displayed {rendered}")
            preceding_bottom, bounds, following_top = driver.execute_script("""
                const [row, image] = arguments, paragraphs = row.querySelectorAll("p");
                return [paragraphs[1].getBoundingClientRect().bottom, image.getBoundingClientRect().toJSON(),
                    paragraphs[2].getBoundingClientRect().top];
            """, row, image)
            if bounds["top"] < preceding_bottom - 1 or bounds["bottom"] > following_top + 1:
                differences.append(f"{name}: graphic outside its paragraphs ({preceding_bottom}, {bounds}, {following_top})")
        for name, legend in captions.items():
            saved = swatches(driver, driver.find_element(By.ID, f"legend-{name}"))[-1]
            if not same_display(name, [legend], [saved]):
                differences.append(f"{name} caption: live {legend}, displayed {saved}")
        assert not differences, "\n" + "\n".join(differences)
        driver.set_window_size(920, 760)
        image = driver.find_element(By.CSS_SELECTOR, 'img[alt="Chart portal"]')
        assert swatches(driver, image) == expected["portal"]
        assert driver.execute_script("""
            const img = arguments[0], [before, after] = [...img.closest("article").querySelectorAll("p")].slice(-2);
            return !!(before.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                !!(img.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                before.getBoundingClientRect().bottom <= img.getBoundingClientRect().top + 1 &&
                img.getBoundingClientRect().bottom <= after.getBoundingClientRect().top + 1;
        """, image), "The projected graphic must remain between its captions after resize"
        print("PASS graphic-colors: six graphics, 24 live/embedded/offline swatches, two captions and responsive reading order", flush=True)
    finally:
        set_offline(driver, False)


def measure_bars(driver):
    chart = driver.find_element(By.ID, "bars")
    driver.execute_async_script("""
        const [chart, done] = arguments;
        chart.scrollIntoView({block: "center", behavior: "instant"});
        requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
    """, chart)
    screenshot = "data:image/png;base64," + driver.get_screenshot_as_base64()
    return driver.execute_async_script("""
        const [chart, screenshot, done] = arguments;
        const image = new Image();
        image.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            const context = canvas.getContext("2d");
            context.drawImage(image, 0, 0);
            done(Array.from(chart.querySelectorAll("[id]"), bar => {
                const rect = bar.getBoundingClientRect(), track = bar.parentElement;
                const row = track.parentElement;
                const x = Math.floor((rect.left + rect.width / 2) * canvas.width / innerWidth);
                const y = Math.floor((rect.top + rect.height / 2) * canvas.height / innerHeight);
                const painted = rect.width && rect.height ? Array.from(context.getImageData(x, y, 1, 1).data).slice(0, 3) : null;
                return [bar.id, rect.width / track.getBoundingClientRect().width, rect.height, painted,
                    track === chart ? [] : [row.firstElementChild.offsetWidth, row.lastElementChild.offsetWidth,
                        Math.round(row.lastElementChild.getBoundingClientRect().left - track.getBoundingClientRect().right),
                        row.getBoundingClientRect().right <= document.documentElement.clientWidth + 1]];
            }));
        };
        image.src = screenshot;
    """, chart, screenshot)


def run_bar_chart(driver, extension_id, origin, downloads):
    widths = [1120, 620]
    driver.set_window_size(widths[0], 840)
    driver.get(origin + CHAT + "?layout=bar-chart")
    live = {}
    for width in widths:
        driver.set_window_size(width, 840)
        live[width] = measure_bars(driver)
        assert len(live[width]) == 13
        assert all(height > 0 and (rgb == [100, 137, 189] if fraction else rgb is None)
                   for _, fraction, height, rgb, _ in live[width])
        assert all(bar[4] == [82, 54, 8, True] for bar in live[width][:-1])
    driver.set_window_size(widths[0], 840)
    before = set(downloads.glob("*.html"))
    click_toolbar(driver, extension_id)
    archive = wait_for_file(driver, downloads, before, WebDriverWait(driver, 150), "bar-chart")
    set_offline(driver, True)
    try:
        driver.get(archive.as_uri())
        assert not driver.execute_script("return navigator.onLine")
        assert len(driver.find_elements(By.CSS_SELECTOR, "article")) == 2
        assert not driver.find_elements(By.CSS_SELECTOR, "footer[data-capture-warnings]")
        for width in widths:
            driver.set_window_size(width, 840)
            saved = measure_bars(driver)
            assert len(saved) == len(live[width])
            for original, bar in zip(live[width], saved):
                assert original[0] == bar[0] and abs(original[1] - bar[1]) < .001 and original[2:] == bar[2:], (width, original, bar)
            assert driver.execute_script("const p = document.querySelector('#prose'); return p.clientHeight >= p.scrollHeight")
        print("PASS bar-chart: bar heights, relative lengths, label widths and painted pixels at two window widths", flush=True)
    finally:
        set_offline(driver, False)


def run_reply_images(driver, extension_id, origin, downloads, mode):
    missing = mode == "reply-images-unavailable"
    driver.get(origin + CHAT + "?layout=" + mode)
    expected = WebDriverWait(driver, 30).until(lambda d: d.execute_script("return window.expectedPictures"))
    before = set(downloads.glob("*.html"))
    click_toolbar(driver, extension_id)
    archive = wait_for_file(driver, downloads, before, WebDriverWait(driver, 180), mode)
    set_offline(driver, True)
    try:
        driver.get(archive.as_uri())
        rows = driver.find_elements(By.CSS_SELECTOR, "article[data-message-author-role='assistant']")
        assert len(rows) == len(expected) == (3 if missing else 30)
        differences = []
        for number, (row, data) in enumerate(zip(rows, expected), 1):
            if missing and number == 2:
                assert "Illustration 2 (picture unavailable)" in row.text
                assert "Before 2" in row.text and "After 2" in row.text
                continue
            picture = row.find_element(By.CSS_SELECTOR, f'img[alt="Illustration {number}"]')
            assert picture.get_dom_attribute("src") == data, f"PNG bytes differ for illustration {number}"
            assert f"Before {number}" in row.text and f"After {number}" in row.text
            assert driver.execute_script("""
                const [row, picture] = arguments, [before, after] = row.querySelectorAll("p");
                return before.getBoundingClientRect().bottom <= picture.getBoundingClientRect().top + 1 &&
                    picture.getBoundingClientRect().bottom <= after.getBoundingClientRect().top + 1 &&
                    getComputedStyle(after).opacity === "0.6";
            """, row, picture), number
            colors = swatches(driver, picture)
            if colors != [[20 + number, 25, 61], [255, 213, 119], [151, 212, 214], [255, 255, 255]]:
                differences.append((number, colors))
        for alt, alpha in [("", "0.25"), ("Translucent watermark", "0.4"), ("Citation logo", "0.5")]:
            control = rows[0].find_element(By.CSS_SELECTOR, f'img[alt="{alt}"]')
            assert driver.execute_script("return getComputedStyle(arguments[0]).opacity", control) == alpha, alt
        assert not differences, f"{len(differences)} faded or blank illustrations: {differences}"
        notes = driver.find_elements(By.CSS_SELECTOR, "footer[data-capture-warnings]")
        if missing:
            assert notes and "pictures in replies were unavailable" in notes[0].text
            print("PASS reply-images-unavailable: the missing picture is labeled between two complete illustrations", flush=True)
        else:
            assert not notes
            print("PASS reply-images: all 30 PNGs byte-identical, 120 offline color samples, captions and controls preserved", flush=True)
    finally:
        set_offline(driver, False)


def run_renderer_content(driver, extension_id, origin, downloads, mode):
    many = mode == "renderer-many"
    driver.get(origin + CHAT + "?layout=" + mode)
    before = set(downloads.glob("*.html"))
    click_toolbar(driver, extension_id)
    archive = wait_for_file(driver, downloads, before, WebDriverWait(driver, 720 if many else 240), mode)
    set_offline(driver, True)
    try:
        driver.get(archive.as_uri())
        rows = driver.find_elements(By.CSS_SELECTOR, "article[data-message-author-role]")
        cases = ("veil", "covered", "delayed", "native", "latched")
        names = [f"{cases[i % len(cases)]}-{i + 1}" for i in range(30)] if many else (*cases, "never")
        footer = driver.find_elements(By.CSS_SELECTOR, "footer[data-capture-warnings]")
        assert bool(footer) != many
        assert len(rows) == 2 * len(names) + 1 and not driver.find_elements(By.CSS_SELECTOR, "article iframe")
        differences = []
        expected = [[28, 22, 47], [255, 213, 119], [151, 212, 214], [117, 54, 74]]
        for index, (row, name) in enumerate(zip(rows[1::2], names)):
            expected[0][0] = 28 + (index * 3 if many else 0)
            images = row.find_elements(By.CSS_SELECTOR, "img")
            assert f"Before {name}" in row.text and f"After {name}" in row.text, row.text
            if name == "never":
                if images or "(unavailable)" not in row.text:
                    differences.append(f"{name}: expected a visible unavailable note, got {len(images)} images and {row.text!r}")
                continue
            if len(images) != 1:
                differences.append(f"{name}: expected one graphic, got {len(images)}")
                continue
            before, image_box, after = driver.execute_script("""
                const [row, img] = arguments, p = row.querySelectorAll("p");
                return [p[1].getBoundingClientRect().bottom, img.getBoundingClientRect().toJSON(), p[2].getBoundingClientRect().top];
            """, row, images[0])
            assert before <= image_box["top"] + 1 and image_box["bottom"] <= after + 1, name
            raw, shown = swatches(driver, images[0], embedded=True), swatches(driver, images[0])
            if raw != expected or shown != expected:
                differences.append(f"{name}: embedded {raw}, displayed {shown}")
        assert not differences, "\n" + "\n".join(differences)
        print(f"PASS {mode}: checked {len(names)} graphic positions, embedded pixels and offline display", flush=True)
    finally:
        set_offline(driver, False)


def run_standard_save(driver, extension_id, origin, downloads, mode):
    before = set(downloads.glob("*.html"))
    selection = mode in ("selection", "shortcut-selection")
    if mode == "ordinary":
        driver.get(origin + "/ordinary-page")
        click_toolbar(driver, extension_id)
    else:
        driver.get(origin + CHAT + "?layout=" + ("selection" if selection else "frame"))
        if selection:
            element = driver.find_element(By.ID, "selection-target")
            driver.execute_script("""
                const range = document.createRange();
                range.selectNodeContents(arguments[0]);
                getSelection().removeAllRanges();
                getSelection().addRange(range);
            """, element)
            if mode == "shortcut-selection":
                press_save_shortcut(driver)
            else:
                click_context_command(driver, "Save selection", element.find_element(By.TAG_NAME, "strong"))
        else:
            driver.switch_to.frame(driver.find_element(By.TAG_NAME, "iframe"))
            click_context_command(driver, "Save frame", driver.find_element(By.TAG_NAME, "p"))
            driver.switch_to.default_content()
    filename = wait_for_file(driver, downloads, before, WebDriverWait(driver, 60), mode)
    if driver.name == "chrome":
        set_offline(driver, True)
    driver.get(filename.as_uri())
    text = driver.execute_script("return document.body.innerText.trim()")
    if mode == "ordinary":
        assert "First ordinary paragraph" in text and "Second ordinary paragraph" in text, text
        assert driver.execute_script("return document.querySelector('img')?.src.startsWith('data:image/')")
        driver.switch_to.frame(driver.find_element(By.TAG_NAME, "iframe"))
        assert driver.execute_script("return document.body.innerText.trim()") == "Nested frame text"
        driver.switch_to.default_content()
    elif selection:
        assert text == "Selected rich phrase only", text
        assert driver.find_element(By.TAG_NAME, "strong").text == "rich phrase"
    else:
        assert text == "Nested frame text", text
    print(f"PASS {mode}", flush=True)


def run_case(driver, extension_id, origin, downloads, mode):
    if mode == "bar-chart":
        return run_bar_chart(driver, extension_id, origin, downloads)
    if mode in ("reply-images", "reply-images-unavailable"):
        return run_reply_images(driver, extension_id, origin, downloads, mode)
    if mode in ("renderer-content", "renderer-many"):
        return run_renderer_content(driver, extension_id, origin, downloads, mode)
    if mode == "graphic-colors":
        run_graphic_colors(driver, extension_id, origin, downloads)
        return
    if mode in STANDARD_SAVES:
        run_standard_save(driver, extension_id, origin, downloads, mode)
        return
    layout = "window" if mode == "shortcut-window" else mode
    driver.get(origin + CHAT + "?layout=" + layout)
    wait = WebDriverWait(driver, 600 if mode in LARGE_CASES | GRAPHIC_CASES else 180 if mode == "mixed" else 90)
    before = set(downloads.glob("*.html"))
    position = driver.execute_script("return viewport.scrollTop")
    summary = ""
    started = time.monotonic()
    summary_warnings = []
    if mode in CHANGED_CHATS or mode == "stream-late":
        interrupt_capture(driver, mode)
    if mode == "shortcut-window":
        press_save_shortcut(driver)
    else:
        click_toolbar(driver, extension_id)
    if mode.startswith("stream") or mode == "attachments":
        live_warning = wait.until(lambda d: d.execute_script("""
            return document.querySelector("singlefile-conversation-progress")?.shadowRoot?.querySelector("details:not([hidden]) li")?.textContent;
        """), f"{mode}: no warning while capture was still running")
        assert ("image" if mode == "attachments" else "respond") in live_warning.lower(), live_warning
    if mode == "no-messages":
        error = wait.until(capture_error)
        assert "message" in error.lower(), error
        assert set(downloads.glob("*.html")) == before, "An empty conversation created an archive"
    elif mode == "cancel":
        wait.until(lambda d: d.execute_script("return viewport.scrollTop") != position)
        click_toolbar(driver, extension_id)
        wait.until(lambda d: d.execute_script("return viewport.scrollTop") == position)
        wait.until(lambda d: d.execute_script("return !document.querySelector('singlefile-conversation-progress')"))
        assert set(downloads.glob("*.html")) == before, "A canceled capture created a file"
    else:
        filename = wait_for_file(driver, downloads, before, wait, mode)
        if mode in CHANGED_CHATS or mode == "stream-late":
            assert driver.execute_script("return document.documentElement.dataset.fixtureInterrupted") == "true"
        if mode == "attachments":
            assert driver.execute_script("return document.documentElement.dataset.uploadHydrated") == "true"
            assert driver.execute_script("return document.documentElement.dataset.pairChangedWhileMounted") == "true"
        if mode in CHANGED_CHATS:
            if mode != "branch":
                assert driver.current_url.endswith("/c/different-conversation")
            assert "Foreign conversation sentinel" in driver.execute_script("return document.body.innerText")
        else:
            assert driver.execute_script("return viewport.scrollTop") == position, "Reading position was not restored"
        if mode in WARNED_CASES:
            summary_warnings = wait.until(lambda d: d.execute_script("""
                const panel = document.querySelector("singlefile-conversation-summary")?.shadowRoot;
                return panel && [...panel.querySelectorAll("details li")].map(item => item.textContent);
            """), f"{mode}: no final warning summary on the live page")
        peak = driver.execute_script("return Number(document.documentElement.dataset.maxMounted)")
        assert 0 < peak <= 8, f"Fixture mounted {peak} messages at once"
        if mode in ("reverse", "reverse-500"):
            assert driver.execute_script("return document.documentElement.dataset.oldest") == "0", "Older history did not finish loading"
            batches = driver.execute_script("return Number(document.documentElement.dataset.batches)")
            assert batches == (9 if mode == "reverse-500" else 2), f"Unexpected count of history batches: {batches}"
        if mode in LARGE_CASES:
            assert driver.execute_script("return Number(document.documentElement.dataset.tallest) > 3 * viewport.clientHeight")
        count = CASE_LENGTHS.get(mode, 24)
        if mode in LAZY_VISUAL_CASES:
            wait.until(lambda d: d.execute_script("return !document.querySelector('singlefile-conversation-progress')"))
            assert not driver.find_elements(By.CSS_SELECTOR, "singlefile-conversation-summary"), driver.execute_script('return document.querySelector("singlefile-conversation-summary").shadowRoot.querySelector("details").textContent')
            if mode == "lazy-visuals-30":
                assert driver.execute_script("return document.documentElement.dataset.hydratedGraphics") == ",".join(map(str, range(1, 31)))
        if driver.name == "chrome":
            set_offline(driver, True)
        numbers = verify_archive(driver, filename, origin, count, mode, summary_warnings)
        summary = f" ({len(numbers)} archived in order, at most {peak} mounted)"
    print(f"PASS {mode}{summary} in {time.monotonic() - started:.1f}s", flush=True)


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    package = Path(sys.argv[1]).resolve(strict=True)
    modes = sys.argv[2:] or ["window", "shells", "hydrate", "reverse", "transcript", "long", "window-500", "reverse-500",
                            "gap", "empty", "busy", "incomplete", "completing", "anonymous", "tool", "accessories", "stream", "stream-late",
                            "disclosure", "attachments", "visuals", "missing-visual", "lazy-visuals-30", "portal-visuals", "graphic-colors", "bar-chart", "reply-images", "reply-images-unavailable", "renderer-content", "renderer-many", "deleted-images", "mixed", "no-messages", "cancel", "navigate", "navigate-late", "branch", "ordinary", "selection", "frame",
                            "shortcut-window", "shortcut-selection"]
    # Give each 500-message capture its own Firefox session on GitHub.
    # Share the remaining cases among four machines. A desktop runs them all.
    if group := os.environ.get("CONVERSATION_GROUP"):
        shorter = [mode for mode in modes if mode not in LARGE_CASES]
        groups = {mode: [mode] for mode in modes if mode in LARGE_CASES}
        groups.update({str(index + 1): shorter[index::4] for index in range(4)})
        modes = groups[group]
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        with start_server(root) as server, start_browser(downloads) as driver:
            extension_id = install_extension(driver, package).id
            print(f"{driver.name.title()} {driver.capabilities['browserVersion']}, {package.name}", flush=True)
            for mode in modes:
                if driver.name == "chrome":
                    print(f"Checking {mode} in Chrome", flush=True)
                    set_offline(driver, False)
                run_case(driver, extension_id, f"https://chatgpt.com:{server.server_port}", downloads, mode)


if __name__ == "__main__":
    main()
