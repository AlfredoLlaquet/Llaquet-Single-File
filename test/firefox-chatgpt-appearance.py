"""Compare a real toolbar download with the live chat, and exercise the capture controls.

Run: python3 test/firefox-chatgpt-appearance.py <Firefox ZIP> [light|dark|column|controls ...]
The Firefox, geckodriver, Selenium and OpenSSL requirements match firefox-chatgpt.py.
Both local themes are measured at two widths with networking disabled for the archive.
"""

import re
import sys
import tempfile
import time
from importlib import import_module
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait


toolbar = import_module("firefox-chatgpt")
FIXTURE = Path(__file__).with_name("fixtures") / "chatgpt-appearance.html"
# The one-glyph WOFF has a deliberately distinctive advance of 1.35em.
RESOURCES = {
    "/assets/appearance-font.css": ("text/css", b'@font-face { font-family: "Fixture Marker"; '
                                    b'src: url(fonts/appearance-marker.woff) format("woff"); }'),
    "/assets/fonts/appearance-marker.woff": ("font/woff", FIXTURE.with_name("appearance-marker.woff").read_bytes()),
}
WIDTHS = (1100, 540)
SCROLLING = "Scrolling to chat start"
WAITING = "Waiting for earlier messages to load"
PAUSED = "Capture paused"
PANEL = "singlefile-conversation-progress"
PROPERTIES = {
    "prompt-bubble": ["color", "background-color", "font-family", "font-size", "line-height", "white-space",
                      "padding-top", "padding-inline-start", "border-top-left-radius"],
    "medium-bubble": ["background-color", "padding-inline-start", "border-top-left-radius"],
    "reply-heading": ["color", "font-size", "font-weight", "line-height"],
    "reply-text": ["color", "font-family", "font-size", "line-height"],
    "code-block": ["background-color", "border-color", "border-width", "border-radius", "padding-inline-start"],
    "code-text": ["font-family", "font-size", "line-height", "white-space"],
    "keyword": ["color", "font-weight"],
    "ordered-list": ["padding-inline-start", "list-style-type"],
    "list-item": ["list-style-type"],
    "data-table": ["border-collapse"],
    "table-cell": ["text-align", "padding-inline-start", "border-color", "border-width"],
    "intrinsic-table": ["border-collapse"],
    "intrinsic-cell": ["padding-inline-start", "border-color"],
    "app-table-scroll": ["overflow-x"],
    "app-table": ["border-collapse"],
    "app-first-cell": ["padding-inline-start", "border-color"],
    "app-last-cell": ["padding-inline-end", "border-color"],
    "local-table-scroll": ["overflow-x"],
    "local-table": ["border-collapse"],
    "local-first-cell": ["padding-inline-start", "border-color"],
    "local-last-cell": ["padding-inline-end", "border-color"],
    "font-sample": ["font-family", "font-size", "line-height"],
    "reference": ["color", "text-decoration-line"],
    "cited-paragraph": ["font-size", "line-height"],
    "citation-pill": ["vertical-align"],
    "citation-link": ["overflow-x", "overflow-y", "border-radius", "background-color"],
    "citation-art": ["overflow-x", "overflow-y"],
    "after-citation": ["line-height"],
}


def divider_pixels(driver):
    examples = driver.find_element("id", "divider-examples")
    scroller = driver.execute_script('return document.getElementById("thread") || document.scrollingElement')
    position = driver.execute_script("return arguments[0].scrollTop", scroller)
    try:
        # Firefox aligns an element screenshot with the bottom of the window.
        # A fading scrollbar can cover part of the last divider there. Measure
        # the same column in the center of the window on both pages instead.
        area = driver.execute_script("""
            const element = arguments[0];
            element.scrollIntoView({block: "center", behavior: "instant"});
            const rect = element.getBoundingClientRect();
            return {x: rect.left + rect.width / 2, y: rect.top, height: rect.height,
                    width: innerWidth, screenHeight: innerHeight};
        """, examples)
        assert 0 <= area["y"] and area["y"] + area["height"] <= area["screenHeight"], area
        screenshot = "data:image/png;base64," + driver.get_screenshot_as_base64()
    finally:
        driver.execute_script("arguments[0].scrollTop = arguments[1]", scroller, position)
    pixels = driver.execute_async_script("""
        const [area, screenshot, done] = arguments;
        const image = new Image();
        image.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            const context = canvas.getContext("2d");
            context.drawImage(image, 0, 0);
            const x = Math.floor(area.x * canvas.width / area.width);
            const column = context.getImageData(x, 0, 1, canvas.height).data;
            done(Array.from({length: area.height}, (_, row) => {
                const start = 4 * Math.floor((area.y + row + 0.5) * canvas.height / area.screenHeight);
                return column.slice(start, start + 3).join(",");
            }));
        };
        image.src = screenshot;
    """, area, screenshot)
    # Firefox 160 can include the page outside a fractional screenshot edge.
    # These two rows at either end belong to the test frame around the dividers.
    return pixels[2:-2]


def measure(driver):
    # Normalize geometry to the center of the scrollable surface and the first prompt.
    # This compares the chat even when the live scroll offset and app chrome differ.
    driver.execute_async_script("const done = arguments[0]; document.fonts.ready.then(() => done(true))")
    measurements = driver.execute_script("""
        const [properties] = arguments;
        const column = document.querySelector("#thread") || document.documentElement;
        const first = document.getElementById("prompt-bubble").getBoundingClientRect();
        const geometry = {}, styles = {};
        for (const [id, names] of Object.entries(properties)) {
            const element = document.getElementById(id);
            const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
            geometry[id] = {left: rect.left - column.clientWidth / 2, top: rect.top - first.top,
                width: rect.width, height: rect.height};
            styles[id] = Object.fromEntries(names.map(name => [name, style.getPropertyValue(name)]));
        }
        const marker = getComputedStyle(document.getElementById("list-item"), "::marker");
        styles["list marker"] = {color: marker.color, weight: marker.fontWeight};
        let surface;
        for (let node = document.getElementById("reply-text"); node; node = node.parentElement) {
            const color = getComputedStyle(node).backgroundColor;
            if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") {
                surface = color;
                break;
            }
        }
        const tableTravel = {};
        for (const id of ["app-table-scroll", "local-table-scroll"]) {
            const viewport = document.getElementById(id);
            tableTravel[id] = viewport.scrollWidth - viewport.clientWidth;
        }
        return {geometry, styles, surface, tableTravel, columnWidth: column.clientWidth};
    """, PROPERTIES)
    measurements["divider_pixels"] = divider_pixels(driver)
    return measurements


def compare(theme, width, live, archive):
    mismatches = []
    rows = live["divider_pixels"]
    background = rows[0]
    ink = next((color for color in rows if color != background), None)
    assert ink, "The dividers must be visible against the page"
    # Three ways to draw a one-pixel line, a thicker line, a filled band and a border.
    thin_divider = [background] * 8 + [ink] + [background] * 8
    expected = ([background] * 2 + thin_divider * 3
                + [background] * 5 + [ink] * 4 + [background] * 5
                + [ink] * 17 + [background] * 3 + [ink] * 3 + [background] * 2)
    # Firefox can round a fractional screenshot origin by one pixel. Every painted
    # line and every gap between lines must still have exactly the specified height.
    positions = (expected, [background] + expected[:-1], expected[1:] + [background])
    assert rows in positions, f"{theme}, {width}px: unexpected live divider pixels {rows}"
    assert archive["divider_pixels"] in positions, f"{theme}, {width}px: offline divider pixels {archive['divider_pixels']}"
    if live["surface"] != archive["surface"]:
        mismatches.append(f"surface: {live['surface']} -> {archive['surface']}")
    for element, distance in live["tableTravel"].items():
        assert (distance > 0) == (width == min(WIDTHS)), f"{element} must exercise narrow-table scrolling"
        saved = archive["tableTravel"][element]
        if abs(distance - saved) > 2:
            mismatches.append(f"{element} scroll range: {distance} -> {saved}px")
    for element, properties in live["styles"].items():
        for name, value in properties.items():
            saved = archive["styles"][element][name]
            if saved != value:
                mismatches.append(f"{element}.{name}: {value} -> {saved}")
    largest = 0
    for element, rectangle in live["geometry"].items():
        for name, value in rectangle.items():
            saved = archive["geometry"][element][name]
            difference = abs(saved - value)
            largest = max(largest, difference)
            if difference > 2:
                mismatches.append(f"{element}.{name}: {value:.2f} -> {saved:.2f}px")
    assert not mismatches, f"{theme}, {width}px:\n" + "\n".join(mismatches)
    assert live["geometry"]["citation-pill"]["height"] == 18, "The fixture citation must clip the taller artwork"
    assert live["geometry"]["citation-art"]["height"] == 48, "The citation icon's margins must occupy 48px"
    assert abs(archive["geometry"]["font-sample"]["width"] - 54) < 0.1, "The offline font used fallback glyphs"
    print(f"PASS {theme} {width}px: {len(PROPERTIES)} elements, largest layout difference {largest:.2f}px, "
          f"surface {archive['surface']}", flush=True)


def disable_normal_logs(driver, extension_id):
    toolbar.open_options(driver, extension_id)
    settings = driver.execute_async_script("""
        const done = arguments[arguments.length - 1];
        (async () => {
            const send = options => browser.runtime.sendMessage(options);
            const {DEFAULT_PROFILE_NAME: profileName} = await send({method: "config.getConstants"});
            await send({method: "config.updateProfile", profileName, profile: {logsEnabled: false, shadowEnabled: false}});
            const {logsEnabled, shadowEnabled} = await send({method: "config.getProfileOptions", profileName});
            return [logsEnabled, shadowEnabled];
        })().then(done, error => done(String(error)));
    """)
    assert settings == [False, False], f"Could not disable the ordinary logging and shadow: {settings}"


def set_offline(driver, value):
    if driver.name == "chrome":
        return toolbar.set_offline(driver, value)
    with driver.context("chrome"):
        offline = driver.execute_script("Services.io.offline = arguments[0]; return Services.io.offline", value)
    assert offline == value


def download(driver, directory, before):
    def completed(d):
        error = toolbar.capture_error(d)
        if error:
            raise AssertionError(error)
        return next(iter(set(directory.glob("*.html")) - before), None)

    return WebDriverWait(driver, 90).until(completed)


def reading_position(driver):
    return driver.execute_script('return document.getElementById("thread").scrollTop')


def open_chat(driver, url):
    driver.set_window_size(WIDTHS[0], 780)
    driver.get(url)
    driver.execute_script('document.getElementById("thread").scrollTop = 635')
    assert reading_position(driver) == 635


def verify_clean_archive(driver):
    report = driver.execute_script("""
        const bottom = document.body.innerText;
        const names = ["Sidebar-only text", "Account controls", "Unsent draft",
            "Scrolling to chat start", "Waiting for earlier messages to load", "Capture paused"];
        return {
            chrome: names.filter(name => bottom.includes(name)),
            copyLabel: bottom.split("Copy this answer").length - 1,
            interactive: document.querySelectorAll("aside,nav,form,textarea,button,[role=toolbar],singlefile-conversation-progress").length,
            messages: document.querySelectorAll("article[data-message-author-role]").length,
            end: bottom.includes("Additional message 38 in the conversation."),
            citation: document.getElementById("citation-link")?.pathname,
            decorativeDivider: document.getElementById("shared-divider")?.getAttribute("aria-hidden"),
            online: navigator.onLine
        };
    """)
    assert report == {"chrome": [], "copyLabel": 1, "interactive": 0, "messages": 38, "end": True,
                      "citation": "/source-report", "decorativeDivider": "true", "online": False}, report


def capture_appearance(driver, extension_id, url, directory, theme):
    open_chat(driver, url + "?theme=" + theme)
    live = {}
    for width in WIDTHS:
        driver.set_window_size(width, 780)
        live[width] = measure(driver)
    driver.set_window_size(WIDTHS[0], 780)
    position = reading_position(driver)
    before = set(directory.glob("*.html"))
    toolbar.click_toolbar(driver, extension_id)
    filename = download(driver, directory, before)
    assert reading_position(driver) == position, "Saving changed the live reading position"
    return filename, live


def verify_appearance(filename, live, directory, theme):
    # A fresh profile has neither the add-on nor the live chat's cached stylesheet and font.
    with toolbar.start_browser(directory) as reader:
        set_offline(reader, True)
        reader.get(filename.as_uri())
        verify_clean_archive(reader)
        for width in WIDTHS:
            reader.set_window_size(width, 780)
            # Chrome can reserve an extra scrollbar in the live test page,
            # where the conversation scrolls inside a separate container.
            # Compare the same available width before measuring text wrapping.
            if reader.name == "chrome":
                available = reader.execute_script("return document.documentElement.clientWidth")
                adjustment = live[width]["columnWidth"] - available
                if adjustment:
                    reader.set_window_size(width + adjustment, 780)
                assert reader.execute_script("return document.documentElement.clientWidth") == live[width]["columnWidth"]
            compare(theme, width, live[width], measure(reader))


def capture_column(driver, extension_id, url, directory):
    driver.set_window_size(600, 780)
    driver.get(url)
    # A padded parent makes the centered column narrower than its parent
    # even when the browser reports zero for both automatic margins.
    margins = driver.execute_script("""
        const column = document.querySelector(".thread-column");
        column.parentElement.style.paddingInline = "12px";
        column.classList.add("mx-auto");
        column.style.maxWidth = "808px";
        column.style.paddingInline = "20px";
        const turns = [...column.querySelectorAll(".turn")].slice(4, 10);
        column.replaceChildren(...turns);
        turns.forEach((turn, index) => {
            turn.dataset.testid = "conversation-turn-" + (index + 1);
            turn.dataset.turnId = "turn-" + (index + 1);
        });
        const style = getComputedStyle(column);
        return [style.marginLeft, style.marginRight,
            column.parentElement.clientWidth - column.getBoundingClientRect().width];
    """)
    assert margins == ["0px", "0px", 24], margins
    before = set(directory.glob("*.html"))
    toolbar.click_toolbar(driver, extension_id)
    return download(driver, directory, before)


def verify_column(filename, directory):
    with toolbar.start_browser(directory) as reader:
        set_offline(reader, True)
        reader.get(filename.as_uri())
        for width in WIDTHS:
            reader.set_window_size(width, 780)
            available, columns = reader.execute_script("""
                const messages = [...document.querySelectorAll("article[data-message-author-role]")];
                return [document.documentElement.clientWidth, messages.map(article => {
                    const column = [...article.querySelectorAll("div")].find(element =>
                        getComputedStyle(element).maxWidth === "808px");
                    if (!column) return null;
                    const rect = column.getBoundingClientRect();
                    const style = getComputedStyle(column);
                    return [rect.left, rect.width, style.paddingLeft, style.paddingRight, article.innerText];
                })];
            """)
            assert len(columns) == 6, columns
            expected_width = min(808, available - 24)
            for number, column in enumerate(columns, 5):
                assert column and f"Additional message {number} in the conversation." in column[4], columns
                left, actual_width, start, end, _ = column
                assert abs(actual_width - expected_width) < 1 and start == end == "20px", column
                assert abs(left - (available - expected_width) / 2) < 1, (available, column)
            print(f"PASS all six messages centered offline in {available}px, including the final reply", flush=True)


def watch_panel(driver):
    # A phase that appears and disappears between painted frames cannot be read.
    driver.execute_script("""
        const panel = arguments[0], history = window.captureHistory = [];
        function sample() {
            const host = document.querySelector(panel);
            const status = host?.shadowRoot?.querySelector("[role=status]");
            if (status && status.checkVisibility({visibilityProperty: true, opacityProperty: true}) &&
                    status.getBoundingClientRect().height > 0) {
                const phase = status.textContent.trim();
                if (history.at(-1)?.phase !== phase) {
                    history.push({phase, position: document.getElementById("thread").scrollTop});
                }
            }
            requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
    """, PANEL)


def panel_state(driver):
    return driver.execute_script("""
        const panel = document.querySelector(arguments[0])?.shadowRoot;
        return [panel?.querySelector("[role=status]")?.textContent.trim(),
            panel?.querySelector("[data-count]")?.textContent.trim(), document.getElementById("thread").scrollTop];
    """, PANEL)


def control(driver, label):
    def labeled_button(browser):
        button = browser.execute_script("""
            const [panel, label] = arguments;
            const buttons = document.querySelector(panel)?.shadowRoot?.querySelectorAll("button") || [];
            return [...buttons].find(button => button.textContent.trim() === label && button.checkVisibility());
        """, PANEL, label)
        return button if button and button.accessible_name == label else None

    WebDriverWait(driver, 2, poll_frequency=0.05).until(
        labeled_button, f"Missing visible {label} control with its accessible name").click()


def controls(driver, extension_id, url, directory):
    wait = WebDriverWait(driver, 20, poll_frequency=0.05)
    for cancel in (True, False):
        open_chat(driver, url + "?unnumbered")
        original = reading_position(driver)
        before = set(directory.glob("*.html"))
        watch_panel(driver)
        toolbar.click_toolbar(driver, extension_id)
        history = wait.until(lambda d: d.execute_script(
            "return window.captureHistory.some(item => item.phase === arguments[0]) && window.captureHistory", WAITING))
        phases = [item["phase"] for item in history]
        assert SCROLLING in phases and phases.index(SCROLLING) < phases.index(WAITING), history
        assert next(item["position"] for item in history if item["phase"] == WAITING) <= 1, history
        time.sleep(1)
        phase, _, position = panel_state(driver)
        assert phase == WAITING and position <= 1, "The top wait lost its explanation"
        wait.until(lambda d: panel_state(d)[2] > 1)
        control(driver, "Pause")
        wait.until(lambda d: panel_state(d)[0] == PAUSED)
        paused = panel_state(driver)
        count = re.search(r"\b\d+\b", paused[1] or "")
        assert count and 0 < int(count.group()) < 38, f"Unexpected paused message count: {paused[1]}"
        # Chrome normally suspends an idle extension worker after 30 seconds.
        # Leave one capture paused past that point, then resume and reopen it.
        time.sleep(35 if driver.name == "chrome" and not cancel else 1)
        assert panel_state(driver) == paused, "Capture advanced while paused"
        if cancel:
            control(driver, "Cancel")
            wait.until(lambda d: d.execute_script("return !document.querySelector(arguments[0])", PANEL))
            assert reading_position(driver) == original, "Cancel did not restore the reading position"
            assert before == set(directory.glob("*.html")), "Cancel created a download"
        else:
            control(driver, "Resume")
            filename = download(driver, directory, before)
            assert reading_position(driver) == original, "Resume did not restore the reading position"
            if driver.name == "chrome":
                set_offline(driver, True)
            driver.get(filename.as_uri())
            assert driver.execute_script("return document.querySelectorAll('article[data-message-author-role]').length") == 38
        print(f"PASS {'cancel while paused' if cancel else 'pause and resume'} with normal logs disabled; "
              f"held at {paused[2]}px, restored {original}px", flush=True)


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    package = Path(sys.argv[1]).resolve(strict=True)
    cases = sys.argv[2:] or ["light", "dark", "column", "controls"]
    if set(cases) - {"light", "dark", "column", "controls"}:
        sys.exit(__doc__)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        directory = root / "downloads"
        directory.mkdir()
        appearances = {}
        column_file = None
        with toolbar.start_server(root, FIXTURE, RESOURCES) as server:
            url = f"https://chatgpt.com:{server.server_port}" + toolbar.CHAT
            with toolbar.start_browser(directory) as driver:
                extension_id = toolbar.install_extension(driver, package).id
                print(f"{driver.name.title()} {driver.capabilities['browserVersion']}, {package.name}", flush=True)
                disable_normal_logs(driver, extension_id)
                for case in cases:
                    if case == "column":
                        column_file = capture_column(driver, extension_id, url, directory)
                    elif case == "controls":
                        controls(driver, extension_id, url, directory)
                    else:
                        appearances[case] = capture_appearance(driver, extension_id, url, directory, case)
        if column_file:
            verify_column(column_file, directory)
        for theme, (filename, live) in appearances.items():
            verify_appearance(filename, live, directory, theme)


if __name__ == "__main__":
    main()
