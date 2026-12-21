"""Verify that Chrome crops and rejoins a drawing that cannot be read as a single frame."""

import os
import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait


COMMON = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
PAGE = """<!doctype html><meta charset="utf-8"><title>Two columns in one drawing</title>
<style>
body { margin: 32px; background: magenta }
#viewport { height: 320px; overflow: auto }
p { margin: 0; line-height: 24px }
iframe { margin-left: 40px; display: block; border: 0; width: 320px; height: 960px }
</style>
<main><div id="viewport">
<section data-turn-id="first" data-testid="conversation-turn-1" data-turn="user">
<div data-message-author-role="user" data-message-id="a"><p>Show both columns.</p></div></section>
<section data-turn-id="second" data-testid="conversation-turn-2" data-turn="assistant">
<div class="markdown" data-message-author-role="assistant" data-message-id="b"><p>Before both columns.</p>
<div data-internal-render-app-block-state="ready"><iframe title="Both columns" src="/columns"></iframe></div>
<p>After both columns.</p></div></section>
</div></main>"""

# Two independent, visible frames force the collector to copy the screen.
# Each column changes color six times. A single screenshot covers at most
# two stripes, and a misplaced crop can include the magenta background.
COLUMNS = b"""<!doctype html><style>
body { margin: 0; display: flex } iframe { border: 0; width: 160px; height: 960px }
</style><iframe src="/left"></iframe><iframe src="/right"></iframe>"""
COLORS = [[(30 + stripe * 35, 44 + side * 125, 220 - stripe * 25) for stripe in range(6)] for side in range(2)]


def column(colors):
    return ("<!doctype html><style>body{margin:0}</style>" +
            "".join(f'<div style="background:rgb{color};height:160px"></div>' for color in colors)).encode()


def verify(driver, archive):
    COMMON["set_offline"](driver, True)
    driver.get(archive.as_uri())
    result = driver.execute_script("""
        const row = document.querySelector("article[data-message-author-role=assistant]");
        const img = row?.querySelector("img");
        if (!img || !img.complete || !img.src.startsWith("data:image/") ||
            document.querySelector("article iframe, footer[data-capture-warnings]")) {
            return { problem: row?.innerText || "The reply is missing." };
        }
        const [before, after] = row.querySelectorAll("p");
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const context = canvas.getContext("2d", {willReadFrequently: true});
        context.drawImage(img, 0, 0);
        const samples = [4, 315].map(x => Array.from({length: 960}, (_, y) =>
            [...context.getImageData(x, y, 1, 1).data].slice(0, 3)));
        return { width: canvas.width, height: canvas.height, samples,
            inPlace: before.textContent === "Before both columns." && after.textContent === "After both columns." &&
                before.getBoundingClientRect().bottom <= img.getBoundingClientRect().top + 1 &&
                img.getBoundingClientRect().bottom <= after.getBoundingClientRect().top + 1 };
    """)
    assert "problem" not in result, result
    assert (result["width"], result["height"]) == (320, 960), (result["width"], result["height"])
    assert result["inPlace"], "The drawing moved outside the two paragraphs."
    for side, samples in enumerate(result["samples"]):
        for y, actual in enumerate(samples):
            expected = COLORS[side][y // 160]
            assert tuple(actual) == expected, (side, y, actual, expected)


def main():
    os.environ["SINGLEFILE_TEST_BROWSER"] = "chrome"
    package = Path(sys.argv[1]).resolve(strict=True)
    resources = {"/columns": ("text/html", COLUMNS), "/left": ("text/html", column(COLORS[0])),
                 "/right": ("text/html", column(COLORS[1]))}
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        fixture = root / "conversation.html"
        fixture.write_text(PAGE, encoding="utf-8")
        downloads = root / "downloads"
        downloads.mkdir()
        with COMMON["start_server"](root, fixture, resources) as server, COMMON["start_browser"](downloads) as driver:
            extension_id = COMMON["install_extension"](driver, package).id
            driver.get(f"https://chatgpt.com:{server.server_port}" + COMMON["CHAT"])
            driver.execute_script("document.querySelector('#viewport').scrollTop = 320")
            COMMON["click_toolbar"](driver, extension_id)
            archive = COMMON["wait_for_file"](driver, downloads, set(), WebDriverWait(driver, 90), "tall drawing")
            assert driver.execute_script("return document.querySelector('#viewport').scrollTop") == 320
            verify(driver, archive)
            print("PASS Chrome combined the visible bands of a 960-pixel drawing. All 1,920 offline color samples matched.")


if __name__ == "__main__":
    main()
