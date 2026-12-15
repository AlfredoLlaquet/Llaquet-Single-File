"""Save a reply in Firefox and measure the space around each picture offline.

Run python3 test/firefox-chatgpt-image-layout.py path/to/the-firefox-package.zip.
See firefox-chatgpt.py for the browser and driver requirements.
"""

import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait


common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
WIDTHS = (1280, 520)
CARDS = (
    ("unavailable", "flex", '<span data-image-status="unavailable">Image unavailable</span>', "Image unavailable"),
    ("deleted", "grid", '<span data-image-status="deleted">Image deleted</span>', "Image deleted"),
    ("missing", "grid", '<div><a id="album" href="/album"><img src="/missing.png" alt="Bay"></a></div>', "Bay (picture unavailable)"),
    ("skipped", "flex", '<img data-markdown-media-loading="true" alt="Pier">', "Pier (picture skipped)"),
)


def conversation():
    # The button and the shade both cover the picture. Each one can add a
    # whole picture height to the saved page if it slips below the picture.
    pictures = []
    for name, attributes in [("Island", ""), ("Beach", 'data-d-component="image"')]:
        pictures.append(f"""
            <div class="frame" {attributes}>
                <img id="{name}" alt="{name}" src="/reference-only.png" draggable="false">
                <div class="cover"><button aria-label="Open {name}"></button></div>
                <div class="cover"></div>
            </div>
            <p id="{name}-caption">{name} at sunrise</p>""")
    # These layers carry visible labels. Their text belongs over the picture.
    pictures.append("""
        <div class="frame">
            <img id="Arch" src="/reference-only.png" alt="Arch">
            <div class="cover"><button id="label">Rock formation</button></div>
            <div class="cover" id="legend"></div>
        </div>
        <p id="Arch-caption">Arch at sunrise</p>""")
    # A 456-pixel preview leaves plenty of room on the live page. At the
    # narrower width it would leave about two letters per line.
    cards = []
    for name, layout, content, _ in CARDS:
        cards.append(f"""
            <div id="{name}" class="card {layout}">
                <div class="preview">{content}</div>
                <div class="description">
                    <p><span role="button"><strong>Harbor map</strong>
                        <svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="6"/></svg>
                    </span></p>
                    <ul><li>The ferry leaves at noon.</li><li>Tickets are sold on board.</li></ul>
                </div>
            </div>""")
    return """<!doctype html><meta charset="utf-8"><title>Views of the coast</title>
        <style>
            body { margin: 0; font: 16px/22px sans-serif }
            main { height: 680px; overflow: auto }
            section { padding: 0 16px }
            #reply { max-width: 720px; margin: auto }
            p, ul { margin: 0 }
            .frame { position: relative; overflow: hidden; background: gray }
            img { display: block; max-width: 100%; height: auto }
            .frame:not([data-d-component]) .cover { position: absolute; inset: 0 }
            .frame[data-d-component] { display: grid; grid-template-columns: minmax(0, 1fr) }
            .frame[data-d-component] > * { grid-area: 1 / 1 }
            .cover button { display: block; width: 100%; height: 100%; background: transparent; border: 0 }
            .cover:empty { background: rgb(0 0 0 / 4%) }
            #legend::after { content: "Geology" }
            .card { gap: 12px; align-items: start; margin: 12px 0 }
            .flex { display: flex }
            .grid { display: grid; grid-template-columns: 456px minmax(0, 1fr) }
            .preview { flex: 0 0 456px; min-height: 120px; background: #eee }
            .description { min-width: 0; flex: 1; overflow-wrap: anywhere }
            #band { background: navy; height: 8px }
        </style>
        <main><section data-testid="conversation-turn-1" data-turn="assistant">
        <div data-message-author-role="assistant" data-message-id="coast">
        <div id="reply"><p>Looking out to sea.</p>
        """ + "".join(pictures + cards) + """
            <div id="band"></div>
            <div class="card flex">
                <img id="thumbnail" src="/reference-only.png" alt="Coast" width="100">
                <p id="credit">Photograph by <button>Harbor Club</button></p>
            </div>
            <p>End of the tour.</p>
        </div></div></section></main>"""


def measure(browser):
    return browser.execute_script(r"""
        const find = id => document.getElementById(id);
        const box = element => element.getBoundingClientRect();
        const column = box(find("reply"));
        const pictures = ["Island", "Beach", "Arch"].map(name => {
            const image = find(name), caption = find(name + "-caption");
            const rect = box(image);
            return {name, width: rect.width, height: rect.height, caption: caption.innerText,
                gap: box(caption).top - rect.bottom, embedded: image.currentSrc.startsWith("data:image/") &&
                    image.complete && image.naturalWidth === 720 && image.naturalHeight === 288};
        });
        const arch = box(find("Arch")), label = find("label"), legend = find("legend");
        const words = document.createRange();
        words.selectNodeContents(label);
        const inside = rect => rect.width > 0 && rect.height > 0 &&
            rect.left >= arch.left - 1 && rect.right <= arch.right + 1 &&
            rect.top >= arch.top - 1 && rect.bottom <= arch.bottom + 1;
        const labels = {button: label.innerText, legend: getComputedStyle(legend, "::after").content,
            buttonInside: inside(box(words)), legendInside: inside(box(legend))};
        const cards = arguments[0].map(name => {
            const card = find(name), heading = card.querySelector("p"), list = card.querySelector("ul");
            const notice = document.createRange();
            notice.selectNodeContents(card.firstElementChild);
            return {name, text: card.innerText.trim().replace(/\s+/g, " "), icon: box(heading.querySelector("svg")).width,
                gap: box(heading).top - box(notice).bottom, left: box(heading).left - column.left,
                width: box(heading).width, listWidth: box(list).width, listTop: box(list).top - box(heading).bottom};
        });
        const thumbnail = box(find("thumbnail")), credit = box(find("credit"));
        return {pictures, labels, cards, width: column.width, band: box(find("band")).height,
            images: find("reply").querySelectorAll("img").length, album: find("album")?.pathname,
            thumbnail: thumbnail.width, sideBySide: credit.left >= thumbnail.right && credit.top < thumbnail.bottom,
            credit: find("credit").innerText, end: find("reply").innerText.trim().endsWith("End of the tour."),
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth};
    """, [card[0] for card in CARDS])


def verify(result, offline):
    width = result["width"]
    assert width > 400 and result["overflow"] <= 1, result
    if offline:
        assert result["images"] == 4, result
        assert result["album"] == "/album", result
    for picture in result["pictures"]:
        assert abs(picture["width"] - width) < 1 and abs(picture["height"] - width * 288 / 720) < 1, picture
        assert abs(picture["gap"]) < 1, picture
        assert picture["caption"] == picture["name"] + " at sunrise", picture
        if offline:
            assert picture["embedded"], picture
    labels = result["labels"]
    assert labels["button"] == "Rock formation" and labels["legend"] == '"Geology"', labels
    assert labels["buttonInside"] and labels["legendInside"], labels
    for card, (_, _, _, notice) in zip(result["cards"], CARDS):
        assert card["icon"] == 14, card
        if offline:
            assert card["text"] == notice + " Harbor map The ferry leaves at noon. Tickets are sold on board.", card
            assert -1 <= card["gap"] < 24 and abs(card["left"]) < 1, card
            assert abs(card["width"] - width) < 1 and abs(card["listWidth"] - width) < 1, card
            assert card["listTop"] >= -1, card
        else:
            assert card["left"] > width / 2, card
    assert result["thumbnail"] == 100 and result["sideBySide"], result
    assert result["band"] == 8 and result["credit"] == "Photograph by Harbor Club" and result["end"], result


def check(package):
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        fixture = root / "conversation.html"
        fixture.write_text(conversation(), encoding="utf-8")
        with common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver:
            driver.set_window_size(WIDTHS[0], 900)
            extension = driver.install_web_extension(str(package), permanent=False)
            driver.get(f"https://chatgpt.com:{server.server_port}" + common["CHAT"])
            verify(measure(driver), offline=False)
            common["click_toolbar"](driver, extension.id)
            wait = WebDriverWait(driver, 15, poll_frequency=0.1)
            skip = wait.until(lambda browser: browser.execute_script("""
                const panel = document.querySelector("singlefile-conversation-progress")?.shadowRoot;
                return panel && [...panel.querySelectorAll("button")].find(button =>
                    button.textContent === "Skip" && button.checkVisibility() && !button.disabled);
            """))
            skip.click()
            saved = common["wait_for_file"](driver, downloads, set(), wait, "picture layout")
        with common["start_browser"](downloads) as reader:
            with reader.context("chrome"):
                reader.execute_script("Services.io.offline = true")
            reader.get(saved.as_uri())
            for width in WIDTHS:
                reader.set_window_size(width, 900)
                result = measure(reader)
                assert result["width"] <= width, result
                verify(result, offline=True)
                print(f"PASS At {width} pixels, three captions follow their pictures, two labels stay "
                      "over the third picture, each notice leaves the text its full width and the "
                      "thumbnail stays beside its credit.")


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve(strict=True))
