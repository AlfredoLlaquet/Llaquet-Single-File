"""Verify that a saved ChatGPT conversation can reuse drawings without changing its icons."""

import math
import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait


common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
WIDTHS = (500, 900, 1366)
# Use the observed frequencies of 18 designs in a long conversation. Draw
# original shapes with roughly the same amount of path data as the originals.
DESIGNS = [(461, 216), (229, 98), (228, 87), (32, 7), (13, 7), (10, 175),
           (7, 22), (4, 70), (4, 7), (3, 73), (2, 70), (2, 66), (2, 7),
           (2, 7), (1, 222), (1, 69), (1, 17), (1, 7)]


def shape(number, points):
    outline = []
    for step in range(points):
        angle = step * math.tau / points
        radius = 8 + math.sin((number + 2) * angle + number)
        outline.append(f"{10 + radius * math.cos(angle):.5f},{10 + radius * math.sin(angle):.5f}")
    path = "M" + " ".join(outline) + "z"
    return f'<path fill="currentColor" d="{path}"></path>'


def conversation():
    icons = []
    for number, (count, points) in enumerate(DESIGNS):
        drawing = shape(number, points)
        if number == 1:
            drawing += '<circle cx="10" cy="10" r="3" fill="#b02040"></circle>'
        for copy in range(count):
            size = 24 if copy % 2 else 20
            icons.append(f'<button aria-label="Tool {number}"><svg width="{size}" height="{size}" '
                         f'viewBox="0 0 20 20" aria-label="Icon {len(icons)}">{drawing}</svg></button>')
    # Put copies of several designs together so they fit in one screenshot.
    samples = [icons[i] for i in (0, 1, 461, 462, 690, 691)]
    rest = [item for item in icons if item not in samples]
    drawing = shape(0, 216)
    complicated = f'<svg width="20" height="20"><title>My label</title>{drawing}</svg>'
    formula = f'<span class="katex"><svg width="20" height="20">{drawing}</svg></span>'
    chart = f'<svg width="96" height="36" viewBox="0 0 20 20">{drawing}</svg>'
    return f"""<!doctype html><meta charset="utf-8"><title>Reusable drawings</title>
        <style>
        body {{ margin: 0; color: #1d4882; background: white }}
        body.dark {{ color: #f0c080; background: #202020; color-scheme: dark }}
        button {{ display:inline-flex; background:none; border:none; padding: 2px; color:inherit }}
        #samples {{ display:flex; align-items:center }}
        #others {{ display:flex; flex-wrap:wrap }}
        </style>
        <main><section data-testid="conversation-turn-1" data-turn="assistant">
        <div data-message-author-role="assistant" data-message-id="tools">
        <p id="chatgpt-drawing-1">The first identifier is taken.</p>
        <div id="samples">{''.join(samples)}</div>
        <div id="originals">{(complicated + formula + chart) * 2}</div>
        </div></section>
        <section data-testid="conversation-turn-2" data-turn="assistant">
        <div data-message-author-role="assistant" data-message-id="other-tools">
        <p>These controls reuse drawings from the previous message.</p>
        <div id="others">{''.join(rest)}</div>
        <p>End of the collection.</p>
        </div></section></main>"""


def metadata(browser):
    return browser.execute_script("""
        return [...document.querySelectorAll("#samples svg, #others svg")].map(icon => {
            const box = icon.getBoundingClientRect();
            return [icon.parentElement.getAttribute("aria-label"), icon.getAttribute("aria-label"),
                    icon.getAttribute("viewBox"), box.width, box.height];
        });
    """)


def samples(browser):
    # A reference can point to a real element but still paint nothing. Read
    # the pixels that Firefox displayed, including the second shape in a group.
    browser.execute_script("scrollTo(0, 0)")
    screenshot = "data:image/png;base64," + browser.get_screenshot_as_base64()
    return browser.execute_async_script("""
        const [screenshot, done] = arguments;
        const image = new Image();
        image.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            const context = canvas.getContext("2d");
            context.drawImage(image, 0, 0);
            const row = document.getElementById("samples").getBoundingClientRect();
            done([...document.querySelectorAll("#samples svg")].map(icon => {
                const box = icon.getBoundingClientRect();
                const rgb = x => [...context.getImageData(
                    (box.left + box.width * x) * canvas.width / innerWidth,
                    (box.top + box.height / 2) * canvas.height / innerHeight, 1, 1).data].slice(0, 3);
                return [box.left - row.left, box.top - row.top, rgb(.5), rgb(.75)];
            }));
        };
        image.src = screenshot;
    """, screenshot)


def verify(browser, saved, theme, expected_icons, expected_samples):
    with browser.context("chrome"):
        browser.execute_script("Services.io.offline = true")
    try:
        browser.get(saved.as_uri())
        result = browser.execute_script("""
            const icons = document.querySelectorAll("#samples svg, #others svg");
            const references = [...document.querySelectorAll("use")];
            const definitions = [...document.querySelectorAll("defs")];
            const target = node => document.getElementById(node.getAttribute("href").slice(1));
            const valid = references.every(node => node.getAttribute("href")?.startsWith("#") &&
                target(node)?.matches("defs > g"));
            const savings = valid && references.reduce((total, node) =>
                total + target(node).innerHTML.length - node.outerHTML.length, 0) -
                definitions.reduce((total, node) => total + node.outerHTML.length, 0);
            return {icons: icons.length, references: references.length, definitions: definitions.length,
                original: document.querySelectorAll("#originals svg > path").length,
                identifiers: document.querySelectorAll("#chatgpt-drawing-1").length, valid, savings};
        """)
        print(f"{theme} theme, {saved.stat().st_size:,} bytes in the downloaded HTML", result, flush=True)
        assert result["icons"] == 1003 and result["original"] == 6 and result["identifiers"] == 1, result
        assert result["valid"] and result["references"] == 999 and result["definitions"] == 14, result
        assert result["savings"] >= 2_000_000 and metadata(browser) == expected_icons, result
        for width in WIDTHS:
            browser.set_window_size(width, 900)
            actual = samples(browser)
            assert actual == expected_samples, (width, actual, expected_samples)
    finally:
        with browser.context("chrome"):
            browser.execute_script("Services.io.offline = false")


def check(package):
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        fixture = root / "icons.html"
        fixture.write_text(conversation(), encoding="utf-8")
        with common["start_server"](root, fixture) as server, common["start_browser"](downloads) as browser:
            extension = browser.install_web_extension(str(package), permanent=False)
            for theme, color in [("light", [29, 72, 130]), ("dark", [240, 192, 128])]:
                browser.set_window_size(900, 900)
                browser.get(f"https://chatgpt.com:{server.server_port}" + common["CHAT"])
                browser.execute_script("document.body.className = arguments[0]", theme)
                expected_icons = metadata(browser)
                expected = samples(browser)
                assert len(expected) == 6 and all(item[-1] == color for item in expected), expected
                assert expected[2][-2] == expected[3][-2] == [176, 32, 64], expected
                files = set(downloads.glob("*.html"))
                common["click_toolbar"](browser, extension.id)
                saved = common["wait_for_file"](browser, downloads, files, WebDriverWait(browser, 90), theme)
                verify(browser, saved, theme, expected_icons, expected)
                print("PASS Firefox painted the same icons offline at all three window widths.", flush=True)


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve(strict=True))
