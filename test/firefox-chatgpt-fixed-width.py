"""Reopen a saved ChatGPT reply in offline Firefox and measure its character columns.

Run python3 test/firefox-chatgpt-fixed-width.py path/to/the-firefox-package.zip.
See firefox-chatgpt.py for dependencies. The local fixture contains invented text.
"""

import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))


def table():
    # The left border, separator and right border occupy columns 1, 21 and 85.
    rows = ["┌" + "─" * 19 + "┬" + "─" * 63 + "┐"]
    for number in range(1, 74):
        name = ("Windmill", "Illuminated", "WWW", "iiiii")[number % 4]
        detail = f"{number}   " + name * (number % 5 + 1)
        rows.append(f"│{name:<19}│{detail:<63}│")
    rows.append("└" + "─" * 19 + "┴" + "─" * 63 + "┘")
    return "\n".join(rows)


BLOCK = """<div data-code-block="true" data-markdown-copy="code-block">
<div data-markdown-copy="exclude"><div>Plain text</div>
<div data-code-block-controls="true"><button aria-label="Enable word wrap" aria-pressed="false">Wrap</button>
<button aria-label="Copy code">Copy</button></div></div>
<div data-code-block-source="true" class="chatgpt-code-scrollport" dir="ltr"><code data-language="plaintext"><span>TABLE</span></code></div></div>"""
WRAPPED = "    Wide words     " * 22 + "\n\n\tLast  line   "
LEGACY = "  while (true) {\n\twork();\n\n  }"
PLAIN = "\n\t   W   i\n\n"

HTML = """<!doctype html><meta charset="utf-8"><title>Spacing in a reply</title>
<style>
body { margin: 0; font: 16px/24px sans-serif }
[data-markdown-copy=exclude] { display: flex; font: 14px/24px sans-serif }
[data-code-block-source] { overflow: auto; white-space: pre; padding: 0 16px }
[data-code-block-source] code { display: block; min-width: max-content; white-space: pre;
    font: 16px/22px "Temporary typeface", sans-serif }
[data-code-block-source] code span { font-family: inherit }
[data-code-block-source].wrap code { min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 4 }
pre code { font: 16px/22px monospace; tab-size: 6 }
pre span { color: #184794; font-weight: bold }
p code { font: 16px/22px sans-serif }
</style>
<main><section data-testid="conversation-turn-1" data-turn="assistant" data-turn-id="reply">
<div data-message-author-role="assistant" data-message-id="reply">
<p>Ordinary prose and <code>inline text</code>.</p>
FIRST_BLOCK
<div data-code-block="true"><div data-code-block-controls="true">
<button aria-label="Disable word wrap" aria-pressed="true">Wrap</button></div>
<div data-code-block-source="true" class="wrap"><code><span>WRAPPED</span></code></div></div>
<pre><code><span>  while</span> (true) {
\twork();

  }</code></pre>
<pre>

\t   W   i

</pre>
</div></section></main>
<script>
// Only the live page knows this name. A saved page that falls back to sans-serif loses its columns.
async function chooseFont() {
    for (const name of ["DejaVu Sans Mono", "Liberation Mono", "Noto Sans Mono", "Noto Mono", "Courier New", "Menlo"]) {
        const face = new FontFace("Temporary typeface", 'local("' + name + '")');
        try {
            await face.load();
        } catch {
            continue;
        }
        document.fonts.add(face);
        document.querySelector("pre code").style.fontFamily = '"' + name + '", monospace';
        await document.fonts.ready;
        return name;
    }
    return "unavailable";
}
chooseFont().then(name => { window.selectedFont = name; });
</script>"""


def conversation(block):
    highlighted = WRAPPED.replace("words", "<span>words</span>")
    return HTML.replace("FIRST_BLOCK", block).replace("WRAPPED", highlighted)


def measurements(driver):
    return driver.execute_script("""
        const [inline, table, wrapped, legacy] = document.querySelectorAll("code");
        const label = Array.from(document.querySelectorAll("div")).find(node => node.textContent === "Plain text");
        const source = table.parentElement;
        const text = table.querySelector("span").firstChild;
        const range = document.createRange();
        const lines = text.data.split("\\n");
        let offset = 0;
        const borders = lines.map(line => {
            const positions = [0, 20, 84].map(column => {
                if (line.length <= column) return null;
                range.setStart(text, offset + column);
                range.setEnd(text, offset + column + 1);
                const rectangle = range.getBoundingClientRect();
                return [rectangle.x, rectangle.y];
            });
            offset += line.length + 1;
            return positions;
        });
        source.scrollLeft = source.scrollWidth;
        const scrolled = source.scrollLeft;
        source.scrollLeft = 0;
        const syntax = getComputedStyle(legacy.querySelector("span"));
        return {
            table: table.textContent, borders, scrolled, font: getComputedStyle(text.parentElement).fontFamily,
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            wrapped: wrapped.textContent, wrapHeight: wrapped.clientHeight,
            wrapOverflow: wrapped.parentElement.scrollWidth - wrapped.parentElement.clientWidth,
            wrapStyle: getComputedStyle(wrapped).whiteSpace, wrapTabs: getComputedStyle(wrapped).tabSize,
            plain: document.querySelector("pre:last-of-type").textContent,
            legacy: legacy.textContent, legacyTabs: getComputedStyle(legacy).tabSize,
            legacyFont: syntax.fontFamily, syntaxColor: syntax.color, syntaxWeight: syntax.fontWeight,
            label: getComputedStyle(label).fontFamily, inline: getComputedStyle(inline).fontFamily,
            prose: getComputedStyle(inline.parentElement).fontFamily
        };
    """)


def verify(result, expected, selected_font):
    assert result["table"] == expected, "The table lost characters, spaces or line breaks."
    borders = result["borders"]
    assert len(borders) == 75
    first = borders[0]
    cell_width = (first[1][0] - first[0][0]) / 20
    assert cell_width > 0 and abs(first[2][0] - first[0][0] - 84 * cell_width) < 0.5
    for number, row in enumerate(borders, 1):
        for index, (x, y) in enumerate(row):
            assert abs(x - first[index][0]) < 0.5, (number, index, x, first[index], result["font"])
            assert y == row[0][1], f"A border wrapped on line {number}."
        if number > 1:
            assert row[0][1] > borders[number - 2][0][1]
    assert result["overflow"] <= 1, "The table made the entire conversation scroll sideways."
    assert result["wrapped"] == WRAPPED and result["legacy"] == LEGACY
    assert result["wrapStyle"] == "pre-wrap" and result["wrapTabs"] == "4"
    assert result["wrapOverflow"] <= 1, "A wrapped block needs horizontal scrolling."
    # HTML consumes one initial line break when Firefox parses a pre element.
    # Reopening an archive must preserve the remaining blank lines.
    assert result["plain"] == PLAIN, repr(result["plain"])
    assert result["legacyTabs"] == "6"
    assert selected_font in result["legacyFont"], result["legacyFont"]
    assert result["syntaxColor"] == "rgb(24, 71, 148)" and result["syntaxWeight"] == "700"
    assert result["label"] == result["inline"] == result["prose"] == "sans-serif"


def check(package, block, expected):
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        fixture = root / "conversation.html"
        fixture.write_text(conversation(block), encoding="utf-8")
        with common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver:
            extension = driver.install_web_extension(str(package), permanent=False)
            print(f"Firefox {driver.capabilities['browserVersion']}, {package.name}", flush=True)
            driver.get(f"https://chatgpt.com:{server.server_port}" + common["CHAT"])
            selected_font = WebDriverWait(driver, 10).until(lambda browser: browser.execute_script("return window.selectedFont"))
            assert selected_font != "unavailable", "Firefox needs a fixed-width font such as DejaVu Sans Mono for this test."
            verify(measurements(driver), expected, selected_font)
            common["click_toolbar"](driver, extension.id)
            filename = common["wait_for_file"](driver, downloads, set(), WebDriverWait(driver, 90), "fixed-width text")
            assert "data-single-file-preserved-space-element" not in filename.read_text(encoding="utf-8")
        with common["start_browser"](downloads) as reader:
            with reader.context("chrome"):
                reader.execute_script("Services.io.offline = true")
            reader.get(filename.as_uri())
            reader.set_window_size(1280, 840)
            wide = measurements(reader)
            verify(wide, expected, selected_font)
            assert "monospace" in wide["font"] and "sans-serif" not in wide["font"], wide["font"]
            reader.set_window_size(510, 760)
            narrow = measurements(reader)
            verify(narrow, expected, selected_font)
            assert narrow["scrolled"] > 0, "A reader cannot reach the right border."
            assert narrow["wrapHeight"] > wide["wrapHeight"], "The wrapped block did not reflow."
            print("PASS All three borders align on 75 lines offline at both window widths. Firefox preserved "
                  "spaces, tabs, wrapping, syntax colors, the heading and the surrounding text.")


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve(strict=True), BLOCK.replace("TABLE", table()), table())
