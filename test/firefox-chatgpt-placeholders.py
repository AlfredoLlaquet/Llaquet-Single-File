"""Check which pictures Firefox waits for after a reply changes during capture.

Run python3 test/firefox-chatgpt-placeholders.py path/to/the-firefox-package.zip.
Append individual case names from CASES to run a subset. All requests stay local.
"""

import base64
import runpy
import sys
import tempfile
import threading
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait


media = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt-media.py")))
common = media["common"]
CASES = ("titles", "empty", "address-later", "retained", "shifted", "notices")
PICTURE = common["FIXTURE"].with_name("chatgpt-upload.png").read_bytes()
PICTURE_ADDRESS = "data:image/png;base64," + base64.b64encode(PICTURE).decode("ascii")
PLACEHOLDER = ('<div data-d-component="image" style="overflow:hidden;height:72px">'
               '<div data-d-image-loading><div data-d-component="loading-block" '
               'style="height:100%;width:100%"></div></div></div>')
FIRST = "The lighthouse"
SECOND = "A harbor at dawn"


def illustration(title, caption):
    return (f'<h2 data-d-component="title"><strong>{title}</strong></h2>{PLACEHOLDER}'
            f'<span data-d-component="caption">{caption}</span>')


def conversation(case):
    # Both replies have finished. The page can still change its image boxes.
    prompt = "Show the port."
    first, second = PLACEHOLDER, "The ferry runs daily."
    if case in ("titles", "retained"):
        first = illustration(FIRST, 'Map in the <a href="/archive">harbor archive</a>.')
        if case == "titles":
            second = illustration(SECOND, '<a href="/dawn">Picture saved</a> in the morning log.')
        else:
            first = f'<img id="pier" alt="Pier" src="{PICTURE_ADDRESS}" width="180">' + first
            second += f'<img id="ferry" alt="Ferry" src="{PICTURE_ADDRESS}" width="180">'
    elif case == "shifted":
        prompt = ('<div id="uploads"><div data-testid="image-thumbnail-static-wrapper">'
                  f'<img alt="Harbor map" src="{PICTURE_ADDRESS}" width="120"></div>'
                  '<div data-testid="image-thumbnail-static-wrapper" style="height:32px">'
                  '<div role="status" aria-label="Loading thumbnail"></div></div></div>' + prompt)
        first = (f'<h2>{FIRST}</h2>' + media["pending_image"]("Lighthouse sketch")
                 + f'<img alt="Marina" src="{PICTURE_ADDRESS}" width="180">')
    elif case == "empty":
        second = media["pending_image"]("Breakwater")
    elif case == "notices":
        second = PLACEHOLDER
    elif case != "address-later":
        raise ValueError(f"Unknown placeholder test {case!r}")
    rows = []
    for number, body in enumerate((prompt, first, "And the ferry?", second), 1):
        role = "user" if number % 2 else "assistant"
        marker = "data-user-message-bubble" if role == "user" else "data-final-response data-response-body"
        rows.append(f'<section data-testid="conversation-turn-{number}" data-turn="{role}" '
                    f'data-talvt-turn-state="complete"><div {marker}>{body}</div></section>')
    return (f'<!doctype html><meta charset="UTF-8"><title>Harbor pictures {case}</title>'
            '<style>body{margin:0;font:16px/22px sans-serif}main{height:680px;overflow:auto}'
            'h2{font-size:20px;margin:0}span{display:block}</style>'
            '<main data-slot="conversation">' + "".join(rows) + '</main>')


def change_reply(driver, case):
    # Trigger each change after the extension itself has announced the wait.
    # This avoids racing a fixed delay against the browser's startup time.
    wait = WebDriverWait(driver, 10, poll_frequency=0.05)
    wait.until(
        lambda browser: browser.execute_script("return window.mediaProbe.waiting"),
        f"{case} never offered Skip for the pending picture")
    if case == "shifted":
        # Both upload tiles disappear. Let the extension revisit the prompt
        # before replacing the whole prompt with another copy of its text.
        status = ('return document.querySelector("singlefile-conversation-progress")'
                  '?.shadowRoot.querySelector("[role=status]").textContent')
        assert "Loading thumbnail" in driver.execute_script(status)
        driver.execute_script('document.getElementById("uploads").remove()')
        wait.until(lambda browser: "Lighthouse sketch" in (browser.execute_script(status) or ""),
                   "The extension did not move on to the picture in the reply")
    if case == "empty":
        # Neither an empty image box nor an img without an address should keep
        # the reader waiting for 20 seconds. Replace both halfway through.
        driver.execute_async_script("""
            const done = arguments[0], probe = window.mediaProbe;
            const panel = document.querySelector("singlefile-conversation-progress").shadowRoot;
            const pause = [...panel.querySelectorAll("button")].find(button => button.textContent === "Pause");
            const start = performance.now();
            pause.click();
            setTimeout(() => {
                if (pause.textContent !== "Resume") return done();
                pause.click();
                probe.paused = performance.now() - start;
                setTimeout(() => {
                    for (const box of document.querySelectorAll('[data-d-component="image"]')) {
                        box.replaceWith(box.cloneNode(true));
                    }
                    probe.remounted = true;
                    done();
                }, 1500);
            }, 1500);
        """)
    elif case == "address-later":
        driver.execute_script("""
            const image = document.createElement("img");
            image.alt = "Waterfront";
            image.width = 180;
            image.dataset.src = "/slow.png";
            document.querySelector('[data-d-component="image"]').replaceChildren(image);
        """)
    else:
        driver.execute_script("""
            const caseName = arguments[0];
            window.mediaProbe.changed = performance.now();
            if (caseName === "retained") {
                // One picture loses its address. Another disappears entirely.
                document.getElementById("pier").removeAttribute("src");
                document.getElementById("ferry").remove();
            } else if (caseName === "shifted") {
                const prompt = document.querySelector("[data-user-message-bubble]");
                prompt.replaceWith(prompt.cloneNode(true));
                // Removing the skipped box will move the Marina photo into its position.
                const panel = document.querySelector("singlefile-conversation-progress").shadowRoot;
                [...panel.querySelectorAll("button")].find(button => button.textContent === "Skip").click();
            }
            document.querySelectorAll('[data-d-component="image"]').forEach((box, index) => {
                const text = document.createElement("span");
                if (caseName === "notices") {
                    text.dataset.imageStatus = index ? "unavailable" : "deleted";
                    text.textContent = index ? "Image unavailable" : "Image deleted";
                } else {
                    text.className = "inline-block max-w-full align-top";
                    text.textContent = box.previousElementSibling.textContent;
                }
                box.replaceWith(text);
            });
        """, case)


def check_panel(driver, case):
    probe = driver.execute_script("""
        const summary = document.querySelector("singlefile-conversation-summary")?.shadowRoot;
        const warnings = summary && [...summary.querySelectorAll("li")].map(item => item.textContent);
        return {...window.mediaProbe, summary: !!summary, warnings};
    """)
    assert not probe["counts"], probe
    active = probe["ended"] - probe["started"] - probe.get("paused", 0)
    if case == "empty":
        assert probe["remounted"] and probe["paused"] >= 1400, probe
        # The collector checks the page at short intervals. The tolerance is
        # smaller than either the pause or the time lost by restarting a timer.
        assert 2800 <= active < 3900, probe
        assert probe["warnings"] == ["2 images failed to load."], probe
    elif case == "address-later":
        assert 4000 <= active < 12000 and not probe["summary"], probe
    else:
        # The completed reply no longer contains the loading box.
        # The wait should end at the next check, before the three-second limit.
        assert 0 <= probe["ended"] - probe["changed"] < 1300, probe
        if case == "notices":
            assert sorted(probe["warnings"]) == ["1 image failed to load.", "ChatGPT marked 1 image as deleted."], probe
        else:
            assert not probe["summary"] and "warningAt" not in probe, probe
    return active


def verify_offline(reader, saved, case):
    reader.get(saved.as_uri())
    result = reader.execute_script("""
        const replies = [...document.querySelectorAll('article[data-message-author-role="assistant"]')];
        return {
            text: replies.map(reply => reply.innerText.trim()),
            links: [...document.querySelectorAll("article a[href]")].map(link => [link.textContent, link.pathname]),
            pictures: [...document.querySelectorAll("article img")].map(image =>
                [image.alt, image.naturalWidth, image.currentSrc.startsWith("data:image/png")]),
            notes: !!document.querySelector("footer[data-capture-warnings]"),
        };
    """)
    first, second = result["text"]
    if case in ("titles", "retained"):
        assert first.count(FIRST) == 2 and "Map in the harbor archive." in first, result
        links = [["harbor archive", "/archive"]]
        if case == "titles":
            assert second.count(SECOND) == 2 and "Picture saved in the morning log." in second, result
            links.append(["Picture saved", "/dawn"])
        assert result["links"] == links and not result["notes"], result
        assert "unavailable" not in first + second, result
    if case == "empty":
        assert "Picture unavailable" in first and "Breakwater (picture unavailable)" in second, result
    if case == "notices":
        assert first == "Image deleted" and second == "Image unavailable", result
    if case == "shifted":
        assert first.count(FIRST) == 2 and "skipped" not in first and not result["notes"], result
        assert reader.execute_script("""
            const prompt = document.querySelector('article[data-message-author-role="user"]');
            return prompt.innerText.trim() === "Show the port." &&
                prompt.querySelector("[data-chatgpt-attachments] img")?.alt === "Harbor map";
        """), result
    labels = {"retained": ["Pier", "Ferry"], "address-later": ["Waterfront"],
              "shifted": ["Harbor map", "Marina"]}.get(case, [])
    assert result["pictures"] == [[label, 720, True] for label in labels], result


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        fixture = root / "harbor.html"
        with (common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver,
              common["start_browser"](downloads) as reader):
            driver.set_window_size(850, 982)
            with reader.context("chrome"):
                reader.execute_script("Services.io.offline = true")
            extension_id = driver.install_web_extension(str(package), permanent=False).id
            url = f"https://chatgpt.com:{server.server_port}" + common["CHAT"]
            release = threading.Event()

            def slow_picture(_path):
                # Longer than the allowance for a box without an address.
                if not release.wait(4.5):
                    return PICTURE

            server.resources["/slow.png"] = ("image/png", slow_picture)
            for case in sys.argv[2:] or CASES:
                fixture.write_text(conversation(case), encoding="utf-8")
                driver.get(url + "?case=" + case)
                before = set(downloads.glob("*.html"))
                media["watch_panel"](driver, False)
                release.clear()
                try:
                    common["click_toolbar"](driver, extension_id)
                    change_reply(driver, case)
                    wait = WebDriverWait(driver, 35, poll_frequency=0.1)
                    saved = common["wait_for_file"](driver, downloads, before, wait, case)
                    wait.until(lambda browser: browser.execute_script(
                        "return !document.querySelector('singlefile-conversation-progress')"))
                finally:
                    release.set()
                active = check_panel(driver, case)
                verify_offline(reader, saved, case)
                print(f"PASS {case}. Waited {active:.0f} active milliseconds. Reopened the saved reply offline.", flush=True)


if __name__ == "__main__":
    main()
