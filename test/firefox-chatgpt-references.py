"""Use Firefox to save a catalog with links and inline source badges.

Run python3 test/firefox-chatgpt-references.py path/to/the-firefox-package.zip.
See firefox-chatgpt.py for the browser and driver requirements.
"""

import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait


common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
FIXTURE = Path(__file__).with_name("fixtures") / "chatgpt-references.html"
WIDTHS = (500, 900, 1366)


def measure(driver, width):
    driver.set_window_size(width, 1800)
    return driver.execute_script("""
        const prompt = document.getElementById("prompt"), reply = document.getElementById("reply");
        const entries = document.getElementById("entries");
        const links = [...entries.querySelectorAll("a[href]")].map(link => ({
            label: link.innerText, address: link.href, arrow: link.querySelector("svg")?.getBBox().width > 0,
            usable: link.tabIndex >= 0 && !link.closest("[inert]") && getComputedStyle(link).pointerEvents != "none"
        }));
        const references = [];
        for (let number = 1; number <= 88; number++) {
            const before = document.getElementById("before-" + number);
            const badge = document.getElementById("badge-" + number);
            const after = document.getElementById("after-" + number);
            const paragraph = before.closest("p"), box = paragraph.getBoundingClientRect();
            const style = getComputedStyle(badge), reference = badge.getBoundingClientRect();
            const preceding = [...before.getClientRects()].at(-1), following = after.getClientRects()[0];
            references.push({
                attached: paragraph.contains(badge) && paragraph.contains(after),
                list: !!badge.closest("li"),
                wrapped: reference.top > preceding.bottom,
                text: badge.textContent.trim(),
                icon: badge.querySelector("svg")?.getBBox().width > 0,
                style: [style.backgroundColor, style.color, style.borderRadius, style.fontSize],
                // Compare positions within the paragraph, independent of scrolling.
                positions: [reference.left - box.left, reference.top - box.top, reference.width, reference.height,
                            preceding.right - box.left, preceding.top - box.top,
                            following.left - box.left, following.top - box.top, box.height]
            });
        }
        // A single line in the live badge can hide the rest of the name in
        // a popover. In the archive every word needs room in the badge.
        const label = document.getElementById("long-label"), words = document.createRange();
        words.selectNodeContents(label);
        const text = words.getBoundingClientRect();
        const paragraph = document.getElementById("long-paragraph"), badge = document.getElementById("long-badge");
        const background = badge.getBoundingClientRect(), following = document.getElementById("following");
        const next = document.getElementById("next-line").getBoundingClientRect();
        const inside = (a, b) => a.width > 0 && a.height > 0 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1 &&
            a.left >= b.left - 1 && a.right <= b.right + 1;
        const longSource = {
            width: [label.scrollWidth, label.clientWidth], height: [label.scrollHeight, label.clientHeight],
            lines: [...words.getClientRects()].map(r => [r.width, r.height]),
            font: getComputedStyle(label).font, display: getComputedStyle(label).display,
            name: label.textContent, attached: paragraph.contains(label) && paragraph.contains(following),
            fits: label.scrollWidth <= label.clientWidth + 1 && label.scrollHeight <= label.clientHeight + 1,
            visible: inside(text, background) && inside(background, paragraph.getBoundingClientRect()),
            clear: background.bottom <= next.top + 1 && [...following.getClientRects()].every(rect =>
                background.right <= rect.left + 1 || background.bottom <= rect.top + 1)
        };
        return {
            links, references, prompt: prompt.innerText.trim(),
            paragraphs: entries.querySelectorAll("p").length,
            commands: [...reply.children].slice(-2).map(node => node.innerText.trim()), longSource,
            actions: [...document.querySelectorAll("a[href]:not(#entries a), [role=button], button, [onclick], [aria-haspopup]")]
                .map(node => node.innerText),
            warnings: !!document.querySelector("footer[data-capture-warnings]")
        };
    """)


def compare(original, saved, theme, width):
    attached = sum(item["attached"] for item in saved["references"])
    assert len(saved["links"]) == 52 and attached == 88, (
        f"{theme}, {width} pixels. Firefox kept {len(saved['links'])} of 52 link destinations "
        f"and {attached} of 88 references in their paragraphs."
    )
    for live, offline in zip(original["links"], saved["links"]):
        assert live == offline, (live, offline)
    assert saved["prompt"] == original["prompt"] and saved["commands"] == original["commands"], saved["prompt"]
    assert not saved["actions"] and not saved["warnings"], saved["actions"]
    source = saved["longSource"]
    assert source["name"] == original["longSource"]["name"], source
    assert all(source[key] for key in ("attached", "fits", "visible", "clear")), source
    assert saved["paragraphs"] == 88, saved["paragraphs"]
    for number, (live, offline) in enumerate(zip(original["references"], saved["references"]), 1):
        for key in ("text", "list", "icon", "style", "wrapped"):
            assert live[key] == offline[key], (number, key, live[key], offline[key])
        differences = [abs(a - b) for a, b in zip(live["positions"], offline["positions"])]
        assert max(differences) <= 1, (theme, width, number, live["positions"], offline["positions"])
    print(f"PASS In the {theme} theme at {width} pixels, all 52 links kept their destinations and arrows. "
          "All 88 badges stayed with their surrounding text. Prompt links and commands remained inactive.")


def check(package, theme):
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        with common["start_server"](root, FIXTURE) as server, common["start_browser"](downloads) as driver:
            extension = driver.install_web_extension(str(package), permanent=False)
            driver.get(f"https://chatgpt.com:{server.server_port}{common['CHAT']}?theme={theme}")
            original = {width: measure(driver, width) for width in WIDTHS}
            catalog = original[WIDTHS[-1]]
            assert len(catalog["links"]) == 52 and all(link["arrow"] and link["usable"] for link in catalog["links"])
            assert all(item["attached"] and item["icon"] for item in catalog["references"])
            assert any(item["wrapped"] for item in original[WIDTHS[0]]["references"])
            assert not catalog["longSource"]["fits"], catalog["longSource"]
            common["click_toolbar"](driver, extension.id)
            saved = common["wait_for_file"](driver, downloads, set(), WebDriverWait(driver, 60), "references")
        with common["start_browser"](downloads) as reader:
            with reader.context("chrome"):
                reader.execute_script("Services.io.offline = true")
            reader.get(saved.as_uri())
            for width in WIDTHS:
                for height in ("", "normal", "1.25", "1.5"):
                    reader.execute_script("document.getElementById('long-label').style.lineHeight = arguments[0]", height)
                    result = measure(reader, width)["longSource"]
                    print(package.name, theme, width, height or "original", result, flush=True)


if __name__ == "__main__":
    for palette in ("light", "dark"):
        check(Path(sys.argv[1]).resolve(strict=True), palette)
