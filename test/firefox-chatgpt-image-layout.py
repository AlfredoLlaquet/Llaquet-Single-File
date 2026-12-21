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
WIDTHS = (1366, 900, 500)
THEMES = {"light": "rgb(243, 243, 243)", "dark": "rgb(46, 46, 46)"}
THUMBNAILS = (
    ("portrait1", 112, 168), ("portrait2", 112, 168), ("portrait3", 112, 168),
    ("harbor", 144, 115.2), ("cove", 144, 115.2), ("festival", 144, 180),
)
CARDS = (
    ("unavailable", "flex", '<span data-image-status="unavailable">Image unavailable</span>', "Image unavailable"),
    ("deleted", "grid", '<span data-image-status="deleted">Image deleted</span>', "Image deleted"),
    ("missing", "grid", '<div><a id="album" href="/album"><img src="/missing.png" alt="Bay"></a></div>', "Bay (picture unavailable)"),
    ("skipped", "flex", '<img data-markdown-media-loading="true" alt="Pier">', "Pier (picture skipped)"),
    ("with-source", "flex", """
        <div class="stack">
            <img src="/missing.png" alt="Bridge" width="160" height="90">
            <div class="cover"><button aria-label="Open Bridge"></button></div>
            <div class="source"><a href="/bridge">Album</a></div>
        </div>""", "Bridge (picture unavailable) Album"),
)


def conversation(theme):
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
    # A small link in the corner must not make the entire Open control or
    # the hidden toolbar consume a new row under the square picture.
    pictures.append("""
        <div class="mat" id="square">
            <div class="stack">
                <img alt="Dunes" src="/reference-only.png">
                <div class="cover"><button aria-label="Open Dunes"></button></div>
                <div><div class="tools"><button aria-label="Share image"></button>
                    <button aria-label="Add to favorites"></button></div></div>
                <div class="source"><a href="/dunes" id="source">Local paper</a></div>
            </div>
        </div>
        <p id="square-caption">Dunes above the bay.</p>
        <div class="mat" id="landscape">
            <div class="stack">
                <img alt="Hills" src="/reference-only.png">
                <div><div class="tools"><button aria-label="Share image"></button></div></div>
            </div>
        </div>
        <p id="landscape-caption">Hills beyond the shore.</p>
        <div class="mat wide" id="bare">
            <img src="/reference-only.png" alt="Sand">
        </div>
        <div class="mat wide" id="wide">
            <div class="stack">
                <img src="/reference-only.png" alt="Wave">
                <div class="cover"><button aria-label="Open Wave"></button></div>
            </div>
        </div>
        <figure id="pier">
            <img src="/reference-only.png" alt="Old pier">
            <div class="cover"><button aria-label="Open Old pier"></button></div>
            <div class="source"><a href="/pier">Historical society</a></div>
            <figcaption>The old pier before the storm.</figcaption>
        </figure>
        <figure id="shore">
            <img src="/reference-only.png" alt="Shore">
            <div class="cover"><button aria-label="Open Shore"></button></div>
            <button id="enlarge">Enlarge</button>
            <figcaption>Looking east.</figcaption>
        </figure>""")
    for name, width, height in THUMBNAILS:
        pictures.append(f"""
            <div class="card flex">
                <div class="mat" id="{name}" style="max-width:{width}px">
                    <div class="stack">
                        <img alt="{name}" src="/reference-only.png" style="aspect-ratio:{width}/{height}">
                        <div class="cover"><button aria-label="Open {name}"></button></div>
                    </div>
                </div>
                <span>Credit for {name}</span>
            </div>""")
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
            .mat { display: flex; flex-direction: column; width: 100%; overflow: hidden;
                border-radius: 16px; flex: none; background: rgb(243, 243, 243) }
            body.dark { background: #171717; color: white; color-scheme: dark }
            body.dark .mat { background: rgb(46, 46, 46) }
            .stack { display: grid; min-width: 0; grid-template-columns: minmax(0, 1fr) }
            .stack > * { grid-area: 1 / 1 }
            .stack img { width: 100%; object-fit: cover; object-position: 100% 50% }
            #square { max-width: 360px }
            #square img { aspect-ratio: 1 }
            .tools { opacity: 0; display: flex }
            .tools button { width: 36px; height: 36px }
            .source { justify-self: start; align-self: end; display: flex }
            .source a { font: 12px/18px sans-serif; background: #666; color: white; padding: 0 8px }
            #landscape { width: 457px; max-width: min(100%, 520px); margin: auto }
            #landscape img { aspect-ratio: 16 / 9 }
            .wide { max-width: 520px; margin: auto }
            .wide img { width: 320px; margin: auto }
            #pier { display: grid; grid-template-columns: minmax(0, 1fr); margin: 0; gap: 6px }
            #pier > :not(figcaption) { grid-area: 1 / 1 }
            #shore { margin: 0; position: relative }
            #shore .cover { position: absolute; inset: 0 0 22px }
            #enlarge { position: absolute; top: 8px; right: 12px; border: 0 }
            .card { gap: 12px; align-items: start; margin: 12px 0 }
            .flex { display: flex }
            .grid { display: grid; grid-template-columns: 456px minmax(0, 1fr) }
            .preview { flex: 0 0 456px; min-height: 120px; background: #eee }
            .description { min-width: 0; flex: 1; overflow-wrap: anywhere }
            #band { background: navy; height: 8px }
        </style>
        <body class="THEME">
        <main><section data-testid="conversation-turn-1" data-turn="assistant">
        <div data-message-author-role="assistant" data-message-id="coast">
        <div id="reply"><p>Looking out to sea.</p>
        """.replace("THEME", theme) + "".join(pictures + cards) + """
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
        const frames = arguments[1].map(name => {
            const mat = find(name), image = mat.querySelector("img"), photo = box(image);
            const next = mat.nextElementSibling, frame = box(mat);
            return {name, width: photo.width, height: photo.height, frameWidth: frame.width,
                frameHeight: frame.height, color: getComputedStyle(mat).backgroundColor,
                edges: ["top", "right", "bottom", "left"].map(edge => frame[edge] - photo[edge]),
                fit: getComputedStyle(image).objectFit, position: getComputedStyle(image).objectPosition,
                gap: next.tagName === "P" ? box(next).top - photo.bottom : box(next).left - photo.right,
                text: next.innerText, loaded: image.complete && image.naturalWidth === 720};
        });
        const source = find("source"), square = box(find("square").querySelector("img"));
        const shore = find("shore"), sand = box(shore.querySelector("img")), enlarge = find("enlarge");
        const sourceLink = {text: source.innerText, destination: source.pathname,
            left: box(source).left - square.left, bottom: square.bottom - box(source).bottom};
        const figure = {text: enlarge.innerText, top: box(enlarge).top - sand.top,
            right: sand.right - box(enlarge).right, caption: shore.querySelector("figcaption").innerText,
            gap: box(shore.querySelector("figcaption")).top - sand.bottom};
        const backgrounds = ["bare", "wide"].map(name => {
            const frame = box(find(name)), rect = box(find(name).querySelector("img"));
            return {name, width: frame.width, height: frame.height, photoWidth: rect.width,
                center: (rect.left + rect.right - column.left - column.right) / 2};
        });
        const pier = find("pier"), dock = box(pier.querySelector("img")), link = pier.querySelector("a");
        const caption = {width: dock.width, height: dock.height, label: link.innerText, url: link.pathname,
            gap: box(pier.querySelector("figcaption")).top - dock.bottom, bottom: dock.bottom - box(link).bottom};
        const cards = arguments[0].map(name => {
            const card = find(name), heading = card.querySelector("p"), list = card.querySelector("ul");
            const notice = document.createRange();
            notice.selectNodeContents(card.firstElementChild);
            return {name, text: card.innerText.trim().replace(/\s+/g, " "), icon: box(heading.querySelector("svg")).width,
                gap: box(heading).top - box(notice).bottom, left: box(heading).left - column.left,
                width: box(heading).width, listWidth: box(list).width, listTop: box(list).top - box(heading).bottom};
        });
        const thumbnail = box(find("thumbnail")), credit = box(find("credit"));
        return {pictures, labels, frames, sourceLink, figure, backgrounds, caption, cards, width: column.width,
            band: box(find("band")).height,
            bridge: find("with-source").querySelector("a")?.pathname,
            hiddenActions: document.querySelectorAll('[aria-label^="Open "],[aria-label="Share image"],[aria-label="Add to favorites"]').length,
            images: find("reply").querySelectorAll("img").length, album: find("album")?.pathname,
            thumbnail: thumbnail.width, sideBySide: credit.left >= thumbnail.right && credit.top < thumbnail.bottom,
            credit: find("credit").innerText, end: find("reply").innerText.trim().endsWith("End of the tour."),
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth};
    """, [card[0] for card in CARDS], ["square", "landscape", *(item[0] for item in THUMBNAILS)])


def verify(result, theme, offline):
    width = result["width"]
    assert width > 400 and result["overflow"] <= 1, result
    # The fixture caps the 457-pixel landscape frame at the column width.
    # At a 500-pixel window Chrome leaves 453 pixels after padding and the scrollbar.
    landscape = min(457, width)
    expected = (("square", 360, 360), ("landscape", landscape, landscape * 9 / 16), *THUMBNAILS)
    for frame, (name, w, h) in zip(result["frames"], expected):
        assert frame["loaded"] and frame["name"] == name and frame["color"] == THEMES[theme], frame
        assert frame["fit"] == "cover" and frame["position"] == "100% 50%", frame
        assert abs(frame["width"] - w) < 1 and abs(frame["height"] - h) < 1, frame
        assert abs(frame["frameWidth"] - w) < 1 and abs(frame["frameHeight"] - h) < 1, frame
        assert all(abs(offset) < 1 for offset in frame["edges"]), frame
        if name in ("square", "landscape"):
            assert abs(frame["gap"]) < 1 and frame["text"] in ("Dunes above the bay.", "Hills beyond the shore."), frame
        else:
            assert abs(frame["gap"] - 12) < 1 and frame["text"] == "Credit for " + name, frame
    source = result["sourceLink"]
    assert source["text"] == "Local paper" and source["destination"] == "/dunes", source
    assert abs(source["left"]) < 1 and abs(source["bottom"]) < 1, source
    figure = result["figure"]
    assert figure["text"] == "Enlarge" and figure["caption"] == "Looking east.", figure
    assert abs(figure["top"] - 8) < 1 and abs(figure["right"] - 12) < 1 and abs(figure["gap"]) < 1, figure
    for frame in result["backgrounds"]:
        assert frame["photoWidth"] == 320 and frame["height"] == 128 and abs(frame["center"]) < 1, frame
        assert frame["width"] == (320 if offline else min(520, width)), frame
    caption = result["caption"]
    assert abs(caption["width"] - width) < 1 and abs(caption["height"] - width * 0.4) < 1, caption
    assert caption["label"] == "Historical society" and caption["url"] == "/pier", caption
    assert abs(caption["gap"] - 6) < 1 and abs(caption["bottom"]) < 1, caption
    if offline:
        assert result["images"] == 10 + len(THUMBNAILS), result
        assert result["album"] == "/album" and result["bridge"] == "/bridge", result
        assert result["hiddenActions"] == 0, result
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


def check(package, theme):
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        fixture = root / "conversation.html"
        fixture.write_text(conversation(theme), encoding="utf-8")
        with common["start_server"](root, fixture) as server, common["start_browser"](downloads) as driver:
            driver.set_window_size(WIDTHS[0], 900)
            extension = common["install_extension"](driver, package)
            driver.get(f"https://chatgpt.com:{server.server_port}" + common["CHAT"])
            for width in reversed(WIDTHS):
                driver.set_window_size(width, 900)
                verify(measure(driver), theme, offline=False)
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
            common["set_offline"](reader, True)
            reader.get(saved.as_uri())
            for width in WIDTHS:
                reader.set_window_size(width, 900)
                result = measure(reader)
                assert result["width"] <= width, result
                print(f"{theme}, {width} pixels. The square frame measures {result['frames'][0]['frameHeight']:.1f} "
                      f"pixels high and the landscape frame measures {result['frames'][1]['frameWidth']:.1f} pixels wide.")
                verify(result, theme, offline=True)
                print("PASS Pictures fit their frames. Captions, sources, visible controls and thumbnails "
                      "keep their positions. Each notice leaves the description its full width.")


if __name__ == "__main__":
    for theme_name in THEMES:
        check(Path(sys.argv[1]).resolve(strict=True), theme_name)
