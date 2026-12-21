"""Verify graphic classification, waiting, button positions and offline placeholders in Firefox.

Run python3 test/firefox-chatgpt-media.py path/to/the-firefox-package.zip.
Optionally append individual case names from CASES. The deadline case uses real time.
"""

import html
import runpy
import sys
import tempfile
import threading
import time
from pathlib import Path

from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait


common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
CASES = ("boundaries", "loaded-icon", "missing", "skip-image", "skip-visualization", "deadline")
ADDRESS = "https://example.org/map.png?scale=2&name=A%2FB#coast"
ICONS = [(24, 24), (64, 64), (95, 36), (36, 95), (96, 35), (35, 96), (800, 12)]
VISUALIZATIONS = [(96, 36), (36, 96), (280, 76)]
PENDING_CHART = '<svg aria-busy="true" aria-label="Wind by hour" width="260" height="120"></svg>'


def drawing(width, height):
    # The internal coordinate system and intrinsic dimensions deliberately give
    # the wrong answer. Only the displayed width and height should matter.
    return (f'<svg width="200" height="200" style="width:{width}px;height:{height}px" '
            'viewBox="0 0 100 100" preserveAspectRatio="none">'
            '<rect width="100" height="100" fill="navy"/><rect width="60" height="100" fill="gold"/></svg>')


def reference(label, icon):
    return ('<span data-d-component="popover-trigger" role="button" aria-haspopup="dialog" tabindex="0">'
            '<span data-d-component="badge"><span data-d-component="favicon" role="presentation">'
            f'{icon}</span><span data-d-component="text">{label}</span></span></span>')


def pending_image(label, address=""):
    source = f' data-src="{address}"' if address else ""
    return (f'<div data-d-component="image" style="height:80px"><img width="220" height="80" '
            f'data-markdown-media-loading="true" alt="{label}"{source}></div>')


def conversation(case):
    prompt, content = "Show the coastline.", ""
    if case == "boundaries":
        address = html.escape(ADDRESS)
        prompt = ('<div data-testid="image-thumbnail-static-wrapper">'
                  '<img alt="Map.png" width="120" height="48" src="/reference-only.png"></div>'
                  f'<p id="request">Compare <a href="{address}">{address}</a> with '
                  + reference("Coast survey", drawing(120, 50)) + '.</p>')
        content = "".join(drawing(*size) for size in ICONS + VISUALIZATIONS)
        # No filename or suffix tells Firefox the format of these two images.
        content += ('<img src="/drawing" width="100" height="50" alt="Survey area">'
                    '<img src="/drawing" width="18" height="18" alt="Coast marker">')
        # Neither an empty rectangle nor a large gap between paragraphs is a chart.
        content += ('<div style="width:290px;height:80px"></div>'
                    '<p>High tide</p><p style="margin-top:100px">Low tide</p>')
    elif case == "loaded-icon":
        content = '<img data-mime-type="image/svg+xml" width="8" height="8" alt="Harbor marker">'
    elif case == "missing":
        icon = '<img width="12" height="12" draggable="false" src="/missing-icon.png">'
        pending_icon = '<img width="160" height="80" data-markdown-media-loading="true">'
        prompt = reference("Coast survey", icon) + " and " + reference("Weather service", icon)
        # A large reference icon can stay pending forever. A tiny PNG illustration
        # outside a reference must be counted as an image, even at 12 pixels.
        content = ('<div data-d-component="image" style="height:320px;min-height:320px">'
                   '<img src="/missing.png" alt="Cliff path" width="520" height="320"></div>'
                   '<div data-image-status="deleted">Image deleted</div>'
                   '<img src="/missing-small.png" alt="Tiny buoy" width="12" height="12">'
                   '<img src="/missing-tides.svg" alt="Tide chart" width="120" height="48">'
                   + reference("Tide tables", pending_icon)
                   + reference("Port authority", '<svg aria-busy="true" width="160" height="80"></svg>'))
    elif case == "skip-image":
        content = pending_image("Cliff path")
    elif case == "skip-visualization":
        content = PENDING_CHART
    elif case == "deadline":
        # data-src lets the document finish loading before the extension
        # requests these pictures. The local server holds both requests open.
        content = (pending_image("Cliff path", "/cliff.png") + PENDING_CHART
                   + pending_image("Tide pools", "/pools.png"))
    else:
        raise ValueError(f"Unknown media test {case!r}")
    last_reply = "The ferry is on time."
    if case == "skip-image":
        last_reply += pending_image("Breakwater")
    messages = [prompt, f'<p id="before">Before</p>{content}<p id="after">After</p>',
                "Any updates?", last_reply]
    rows = []
    for number, body in enumerate(messages, 1):
        role = "user" if number % 2 else "assistant"
        marker = "data-user-message-bubble" if role == "user" else "data-assistant-markdown"
        rows.append(f'<section data-testid="conversation-turn-{number}" data-turn="{role}">'
                    f'<div {marker}>{body}</div></section>')
    return (f'<!doctype html><meta charset="UTF-8"><title>Coastline {case}</title>'
            '<style>body{margin:0;font:16px/22px sans-serif}p{margin:0}'
            'main{height:680px;overflow:auto}svg{vertical-align:middle}</style>'
            '<main data-slot="conversation">' + "".join(rows) + '</main>')


def watch_panel(driver, measure_buttons):
    # The progress panel closes as soon as a clean save finishes. Observe its
    # count while the extension is running, including its very last update.
    driver.execute_script("""
        const measure = arguments[0], probe = window.mediaProbe = {counts: [], remounted: false, layouts: []};
        const attach = new MutationObserver(() => {
            const panel = document.querySelector("singlefile-conversation-progress")?.shadowRoot;
            if (!panel) return;
            attach.disconnect();
            function read() {
                const count = panel.querySelector("[data-visualizations]");
                if (count && !count.hidden && count.textContent !== probe.counts.at(-1)) {
                    probe.counts.push(count.textContent);
                }
                const buttons = [...panel.querySelectorAll("button")].filter(button => button.checkVisibility());
                const waiting = buttons.some(button => button.textContent === "Skip" && !button.disabled);
                if (waiting) probe.started ??= performance.now();
                else if (probe.waiting) probe.ended = performance.now();
                probe.waiting = waiting;
                if (panel.querySelector("details:not([hidden]) li")) probe.warningAt ??= performance.now();
                if (measure && buttons.length) {
                    const box = panel.querySelector("aside").getBoundingClientRect();
                    const positions = {};
                    for (const button of buttons) {
                        const {right, top, width, height} = button.getBoundingClientRect();
                        positions[button.textContent] = [right, top, width, height].map(Math.round);
                    }
                    probe.layouts.push({positions, left: box.left, right: box.right, width: box.width, height: box.height,
                        status: panel.querySelector("[role=status]").getBoundingClientRect().top,
                        warning: !!panel.querySelector("details:not([hidden]) li")});
                }
            }
            new MutationObserver(read).observe(panel, {childList:true, attributes:true, subtree:true, characterData:true});
            read();
        });
        attach.observe(document.documentElement, {childList:true, subtree:true});
    """, measure_buttons)


def verify_buttons(layouts):
    # The panel grows down and to the left as the status and warnings change.
    # A pointer placed over any button should stay over that same button.
    assert len({row["width"] for row in layouts}) > 1 and len({row["height"] for row in layouts}) > 1, layouts
    assert any(row["warning"] for row in layouts), layouts
    assert any("Pause" in row["positions"] and "Skip" not in row["positions"] for row in layouts), layouts
    original = {}
    for row in layouts:
        for label, box in row["positions"].items():
            right, top, width, height = box
            assert row["left"] <= right - width < right <= row["right"], row
            assert 0 < top < top + height <= row["status"], row
            original.setdefault(label, box)
            assert original[label] == box, (original, row)
    assert original["Pause"] == original["Resume"], original
    assert original["Skip"][0] < original["Pause"][0] < original["Cancel"][0], original


def capture(driver, extension_id, url, downloads, case):
    driver.get(url + "?case=" + case)
    if case == "loaded-icon":
        # Firefox can still display the icon after its address stops working.
        assert driver.execute_async_script("""
            const done = arguments[0], image = document.querySelector('img[alt="Harbor marker"]');
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="navy"/></svg>';
            image.src = URL.createObjectURL(new Blob([svg], {type: "image/svg+xml"}));
            image.decode().then(() => {
                URL.revokeObjectURL(image.src);
                done(image.naturalWidth === 8);
            }, () => done(false));
        """)
    before = set(downloads.glob("*.html"))
    watch_panel(driver, case.startswith("skip-"))
    started = time.monotonic()
    common["click_toolbar"](driver, extension_id)
    if case.startswith("skip-") or case == "deadline":
        button = WebDriverWait(driver, 10, poll_frequency=0.1).until(lambda browser: browser.execute_script("""
            const panel = document.querySelector("singlefile-conversation-progress")?.shadowRoot;
            return panel && [...panel.querySelectorAll("button")].find(button =>
                button.textContent === "Skip" && button.checkVisibility() && !button.disabled);
        """), f"{case} never offered Skip")
        if case.startswith("skip-"):
            pause = driver.execute_script("""
                return [...arguments[0].getRootNode().querySelectorAll("button")].find(b => b.textContent === "Pause");
            """, button)
            # Firefox can report the previous accessible name for a moment
            # after the button text changes. Check both states before moving on.
            controls = WebDriverWait(driver, 2, poll_frequency=0.05)
            pause.click()
            controls.until(lambda _: pause.accessible_name == "Resume" and not button.is_enabled(),
                           "Pause did not offer Resume and disable Skip")
            pause.send_keys(Keys.SPACE)
            controls.until(lambda _: pause.accessible_name == "Pause" and button.is_enabled(),
                           "Resume did not offer Pause and enable Skip")
        if case == "deadline":
            # Replace the live nodes while all three items are visible. Starting
            # over for any one of them would add at least ten seconds to the save.
            driver.execute_script("""
                setTimeout(() => {
                    for (const node of document.querySelectorAll('[data-d-component="image"],svg')) {
                        node.replaceWith(node.cloneNode(true));
                    }
                    window.mediaProbe.remounted = true;
                }, 10000);
            """)
        elif case == "skip-image":
            button.click()
            # The skipped picture reappears. The next one must still be able to load.
            driver.execute_script("""
                const skipped = document.querySelector('img[alt="Cliff path"]').parentElement;
                skipped.replaceWith(skipped.cloneNode(true));
                const second = document.querySelector('img[alt="Breakwater"]');
                second.src = "/reference-only.png";
                second.removeAttribute("data-markdown-media-loading");
            """)
        else:
            button.click()
    wait = WebDriverWait(driver, 40, poll_frequency=0.1)
    saved = common["wait_for_file"](driver, downloads, before, wait, case)
    wait.until(lambda browser: browser.execute_script("return !document.querySelector('singlefile-conversation-progress')"))
    elapsed = time.monotonic() - started
    panel = driver.execute_script("""
        const summary = document.querySelector("singlefile-conversation-summary")?.shadowRoot;
        const warnings = summary && [...summary.querySelectorAll("details:not([hidden]) li")].map(li => li.textContent);
        return {...window.mediaProbe, summary: !!summary, warnings};
    """)
    if case == "deadline":
        assert panel["remounted"] and "started" in panel and "ended" in panel, panel
        # The chart must not conceal an early timeout for either picture.
        assert panel["warningAt"] - panel["started"] >= 19000, panel
        # Allow for the final polling interval and contention on a shared test machine.
        assert 19000 <= panel["ended"] - panel["started"] < 22000, panel
        assert elapsed < 28, (case, elapsed, panel)
    else:
        assert elapsed < 11, (case, elapsed, panel)
    if case in ("boundaries", "loaded-icon", "missing"):
        assert "started" not in panel, (case, panel)
    if case.startswith("skip-"):
        verify_buttons(panel["layouts"])
    if case == "loaded-icon":
        assert not panel["summary"] and not panel["counts"], panel
    elif case == "boundaries":
        assert not panel["summary"], panel
        assert panel["counts"] and "4 of 4" in panel["counts"][-1], panel
    else:
        expected = {
            "missing": ["4 icons, 2 images and 1 visualization failed to load.", "ChatGPT marked 1 image as deleted."],
            "skip-image": ["You skipped 1 image."],
            "skip-visualization": ["You skipped 1 visualization."],
            "deadline": ["2 images and 1 visualization failed to load."],
        }[case]
        assert panel["summary"] and sorted(panel["warnings"]) == sorted(expected), (case, panel)
    return saved, elapsed


def verify_offline(reader, saved, case):
    reader.get(saved.as_uri())
    result = reader.execute_script("""
        const rows = [...document.querySelectorAll("article[data-message-author-role]")];
        const before = document.getElementById("before"), after = document.getElementById("after");
        return {
            text: rows.map(row => row.innerText.trim()),
            broken: [...document.querySelectorAll("article img")].filter(image =>
                !image.complete || !image.naturalWidth || !image.currentSrc.startsWith("data:")).map(image => image.alt),
            gap: before && after && after.getBoundingClientRect().top - before.getBoundingClientRect().bottom,
            notes: [...document.querySelectorAll("footer[data-capture-warnings] li")].map(item => item.textContent)
        };
    """)
    assert len(result["text"]) == 4 and result["text"][-1] == "The ferry is on time.", result
    assert not result["broken"], result
    if case == "loaded-icon":
        assert not result["notes"], result
        assert reader.execute_script("""
            const image = document.querySelector('article img[alt="Harbor marker"]');
            if (!image || image.naturalWidth !== 8 || image.naturalHeight !== 8) return false;
            const canvas = document.createElement('canvas'), ctx = canvas.getContext("2d");
            ctx.drawImage(image, 0, 0);
            return ctx.getImageData(4, 4, 1, 1).data.join() === "0,0,128,255";
        """), result
    elif case == "boundaries":
        assert result["text"][0] == f"Compare {ADDRESS} with Coast survey.", result
        assert not result["notes"], result
        graphics = reader.execute_script("""
            const [prompt, reply] = document.querySelectorAll("article[data-message-author-role]");
            const attachment = prompt.querySelector("[data-chatgpt-attachments] img");
            return {
                active: !!prompt.querySelector("a[href],button,[role=button]"),
                upload: attachment?.naturalWidth,
                icon: prompt.querySelector("#request svg")?.getBoundingClientRect().width,
                drawings: [...reply.querySelectorAll("svg,img")].map(element => {
                    const box = element.getBoundingClientRect();
                    return [Math.round(box.width), Math.round(box.height)];
                })
            };
        """)
        assert not graphics["active"] and graphics["upload"] == 720 and graphics["icon"] == 120, graphics
        assert graphics["drawings"] == [list(pair) for pair in ICONS + VISUALIZATIONS] + [[100, 50], [18, 18]], graphics
    else:
        assert 0 < result["gap"] < 110, (case, result)
        if case == "missing":
            assert result["text"][0] == "Coast survey and Weather service", result
            assert not reader.execute_script("return !!document.querySelector('article svg,article img')"), result
            for label in ("Image deleted", "Tiny buoy", "Tide tables", "Port authority", "Tide chart"):
                assert result["text"][1].count(label) == 1, result
        if case != "skip-visualization":
            assert result["text"][1].count("Cliff path") == 1, result
        if case == "skip-image":
            assert reader.execute_script("""
                const pictures = document.querySelectorAll('article img[alt="Breakwater"]');
                return pictures.length === 1 && pictures[0].naturalWidth === 720;
            """), result
        if case in ("deadline", "skip-visualization"):
            assert result["text"][1].count("Wind by hour") == 1, result
        if case == "deadline":
            assert result["text"][1].count("Tide pools") == 1, result
        assert all("icon" not in note.lower() and "skipped" not in note.lower() and "deleted" not in note.lower()
                   for note in result["notes"]), result


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        fixture = root / "conversation.html"
        downloads = root / "downloads"
        downloads.mkdir()
        with (common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver,
              common["start_browser"](downloads) as reader):
            reader.set_window_size(1280, 960)
            common["set_offline"](reader, True)
            extension_id = common["install_extension"](driver, package).id
            url = f"https://chatgpt.com:{server.server_port}" + common["CHAT"]
            server.resources["/drawing"] = ("image/svg+xml", (
                b'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50">'
                b'<rect width="100" height="50" fill="navy"/></svg>'))
            requests = set()
            release = threading.Event()

            def hold_picture(path):
                requests.add(path)
                release.wait(35)

            for path in ("/cliff.png", "/pools.png"):
                server.resources[path] = ("image/png", hold_picture)
            for case in sys.argv[2:] or CASES:
                driver.set_window_size(500 if case == "skip-visualization" else 1280, 960)
                fixture.write_text(conversation(case), encoding="utf-8")
                requests.clear()
                release.clear()
                try:
                    saved, elapsed = capture(driver, extension_id, url, downloads, case)
                finally:
                    release.set()
                if case == "deadline":
                    assert requests == {"/cliff.png", "/pools.png"}, requests
                verify_offline(reader, saved, case)
                print(f"PASS {case} in {elapsed:.1f} seconds. Reopened the saved conversation offline.", flush=True)


if __name__ == "__main__":
    main()
