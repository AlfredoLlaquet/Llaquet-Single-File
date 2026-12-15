"""Open Firefox captures offline and verify tab icons, source buttons and illustrations."""

import base64
import html
import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

debug = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt-debug.py")))
watch_panel = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt-media.py")))["watch_panel"]
common = debug["common"]
MESSAGES = ["Reference to example instructions"] + [f"Message {n}" for n in range(2, 9)]
ICON = '<link rel="icon" href="tab.png" sizes="48x48" type="image/png">'
SVG = b'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="13"/></svg>'
EMBEDDED = b'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle cx="6" cy="6" r="4"/></svg>'
MISSING_ICON = "/s2/favicons?domain=https://absent.example&sz=32"


def conversation(icons, icon_origin, references=False):
    rows = []
    for n, label in enumerate(MESSAGES, start=1):
        role = "user" if n % 2 else "assistant"
        content = f'<button data-prompt-link-label="{label}">{label}</button>' if n == 1 else label
        if n in (2, 4, 6):
            # Two citations repeat a missing icon. A third has a working icon on
            # a different origin. All three are buttons without a citation marker.
            address = MISSING_ICON if n != 6 else icon_origin + "/s2/favicons?domain=https://present.example&sz=32"
            content = (f'<button><span role="presentation"><img id="icon-{n}" draggable="false" '
                       f'width="12" height="12" src="{html.escape(address)}"></span><span>{label}</span></button>')
        elif n == 8:
            data = base64.b64encode(EMBEDDED).decode("ascii")
            content = ('<span data-testid="webpage-citation-pill"><a href="/reference">'
                       '<img id="invalid" alt="" src="invalid.png"><img id="icon-8" alt="" src="vector.svg">'
                       f'<img id="embedded" alt="" src="data:image/svg+xml;base64,{data}">'
                       f'{label}</a></span>')
        if references and n == 3:
            content = (f'<button data-prompt-link-label="{label}"><span id="empty-icon" data-d-component="favicon" '
                       f'style="width:12px;height:12px"></span>{label}</button>')
        if references and n == 5:
            content = (f'<button aria-label="{label}, https://books.example/">'
                       '<span id="nested-empty" data-w-component="favicon"><span role="img"></span></span>'
                       '<span id="absent-image" data-d-component="image"></span>'
                       '<svg id="empty-vector" width="160" height="48"></svg>'
                       f'<img id="missing-address" alt="" width="160" height="48">{label}</button>')
        if references and n in (2, 4, 6):
            # The live popover identifies a favicon without naming its provider.
            # The oversized SVG and PNG must also stay out of the picture and chart counts.
            graphic = {
                2: '<img id="icon-2" alt="Site symbol" draggable="false" src="/absent-provider-logo.png">',
                4: '<svg id="icon-4" role="img" width="160" height="48" aria-label="Chart"><rect width="160" height="48"/></svg>',
                6: '<img id="icon-6" alt="Cloudflare" width="175" height="54" src="tab.png">',
            }[n]
            label = "Cloudflare Pages docs" if n == 2 else label
            content = (f'<span id="button-{n}" data-d-component="popover-trigger" role="button" tabindex="0" '
                       'aria-haspopup="dialog" aria-expanded="true" onclick="window.activated=true">'
                       '<span data-d-component="box"><span data-d-component="badge" data-pill>'
                       f'<span><span id="favicon-{n}" data-d-component="favicon" role="presentation" '
                       f'style="display:inline-block;width:12px;height:12px">{graphic}</span></span>'
                       f'<span data-d-component="text" data-d-truncate="true">{label}</span></span></span></span>')
        rows.append(f'<section data-testid="conversation-turn-{n}" data-turn="{role}"><p>{content}</p></section>')
    return ('<!doctype html><meta charset="utf-8"><base href="/site/"><title>Eight messages</title>' +
            icons + '<p id="menu-target">Test debug mode</p><main>' + ''.join(rows) + '</main>')


def compact_sources(theme):
    # These older citations carry no badge, favicon or presentation markers.
    # Three references share one missing icon. Each has its own place in the reply.
    rows = []
    for number in range(1, 11):
        source = 2 if number in (3, 4) else number
        url = "/site/tab.png" if number == 10 else f"/missing-{source}.png"
        count = '<span aria-hidden="true">+1</span>' if number in (1, 5, 6, 8) else ""
        tag = "span" if number == 5 else "button"
        role = ' role="button"' if number == 5 else ""
        rows.append(f'<p>Chapter {number} <{tag}{role} id="source-{number}" '
                    f'aria-label="Press {source}: Chapter {number}, https://press{source}.example/story">'
                    '<span><span class="group">'
                    f'<span id="box-{number}" class="icon"><img alt="" decoding="async" draggable="false" '
                    f'referrerpolicy="no-referrer" src="{url}"></span>'
                    f'<span>Press {source}</span></span>{count}</span></{tag}></p>')
    return f"""<!doctype html><meta charset="utf-8"><title>Chapter sources</title>
        <style>
        body {{color-scheme:{theme}; background:Canvas; color:CanvasText}}
        button,[role=button] {{border-radius:12px; height:18px; border:0; font-size:9px}}
        button,[role=button],button > span,[role=button] > span,.group {{display:inline-flex; align-items:center; gap:4px}}
        .icon {{position:relative; border-radius:9999px; overflow:hidden; width:12px; height:12px; flex:none}}
        .icon img {{position:absolute; inset:0; width:12px; height:12px}}
        </style>
        <main><section data-testid="conversation-turn-1" data-turn="assistant">{''.join(rows)}</section></main>"""


def verify_compact_sources(driver, extension_id, fixture, origin, downloads):
    for theme in ("light", "dark"):
        fixture.write_text(compact_sources(theme))
        driver.get(origin + common["CHAT"] + "?sources=" + theme)
        watch_panel(driver, False)
        files = set(downloads.glob("*.html"))
        common["click_toolbar"](driver, extension_id)
        wait = WebDriverWait(driver, 30)
        saved = common["wait_for_file"](driver, downloads, files, wait, "compact references")
        wait.until(lambda d: not d.find_elements(By.CSS_SELECTOR, "singlefile-conversation-progress"))
        report = driver.execute_script("""
            const panel = document.querySelector("singlefile-conversation-summary")?.shadowRoot;
            return {waited: "started" in mediaProbe, charts: mediaProbe.counts,
                    warnings: [...panel?.querySelectorAll("li") || []].map(item => item.textContent)};
        """)
        with driver.context("chrome"):
            driver.execute_script("Services.io.offline = true")
        try:
            driver.get(saved.as_uri())
            text = driver.find_element(By.TAG_NAME, "article").get_attribute("textContent")
            assert "unavailable" not in text, (theme, text.count("Picture unavailable"), report)
            assert report == {"waited": False, "charts": [], "warnings": ["9 icons failed to load."]}, (theme, report)
            assert not driver.find_elements(By.CSS_SELECTOR, "footer[data-capture-warnings]")
            assert [box.get_attribute("id") for box in driver.find_elements(By.CSS_SELECTOR, "[id^=box-]")] == ["box-10"]
            names = driver.execute_script('return [...document.querySelectorAll("[id^=source-]")].map(b => b.textContent)')
            assert names == ["Press 1+1", "Press 2", "Press 2", "Press 2", "Press 5+1", "Press 6+1",
                             "Press 7", "Press 8+1", "Press 9", "Press 10"], names
            for width in (500, 900, 1366):
                driver.set_window_size(width, 850)
                assert driver.execute_script("""
                    const box = document.getElementById("box-10"), image = box.querySelector("img");
                    return image.complete && image.naturalWidth && image.currentSrc.startsWith("data:image/") &&
                        [box, image].every(node => node.offsetWidth === 12 && node.offsetHeight === 12);
                """), (theme, width)
        finally:
            with driver.context("chrome"):
                driver.execute_script("Services.io.offline = false")
        print("PASS", theme, "theme with ten source names, one visible icon and nine missing icons without a wait", flush=True)


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    png = Path(__file__).with_name("fixtures").joinpath("chatgpt-upload.png").read_bytes()
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        fixture = root / "conversation.html"
        downloads = root / "saves"
        downloads.mkdir()
        resources = {"/site/tab.png": ("image/png", png), "/site/vector.svg": ("image/svg+xml", SVG),
                     "/site/invalid.png": ("image/png", b"not an image")}
        with (common["start_server"](root, fixture, resources) as server,
              common["start_server"](root, fixture, {"/s2/favicons": ("image/png", png)}) as icons,
              common["start_browser"](downloads) as driver):
            extension_id = driver.install_web_extension(str(package), permanent=False).id
            origin = f"https://chatgpt.com:{server.server_port}"
            icon_origin = f"https://chatgpt.com:{icons.server_port}"
            verify_compact_sources(driver, extension_id, fixture, origin, downloads)
            previous_settings = {}
            icon_disabled = {"saveFavicon": False}
            images_blocked = {"blockImages": True}
            size_limit = {"maxResourceSizeEnabled": True, "maxResourceSize": 0.00005}
            cases = [
                ("declared icons", '<link rel="icon" href="vector.svg" type="image/svg+xml">' + ICON, {}, SVG),
                ("another declared icon works", '<link rel="icon" href="missing.svg"><link rel="icon" href="invalid.png">' + ICON, {}, png),
                ("no tab icon declared", '<link rel="apple-touch-icon" href="tab.png">', {}, None),
                ("unavailable icon", '<link rel="icon" href="/favicon.ico">' + ICON.replace('sizes=', 'media="not all" sizes='), {}, None),
                ("icon saving disabled", ICON, icon_disabled, None),
                ("images blocked", ICON, images_blocked, None),
                ("keep links to remote images", ICON, {"blockImages": True, "linkBlockedImages": True}, None),
                ("icon exceeds the selected size limit", ICON, size_limit, None),
                ("reference buttons", ICON, {}, png),
                ("ordinary conversation save", ICON, {}, png),
            ]
            defaults = {"saveFavicon": True, "blockImages": False, "linkBlockedImages": False,
                        "maxResourceSizeEnabled": False, "maxResourceSize": 10}
            for number, (name, declarations, settings, expected) in enumerate(cases, start=1):
                if settings != previous_settings:
                    debug["change_test_profile"](driver, extension_id, {**defaults, **settings})
                    previous_settings = settings
                references = name == "reference buttons"
                fixture.write_text(conversation(declarations, icon_origin, references))
                driver.get(origin + common["CHAT"] + f"?case={number}")
                watch_panel(driver, False)
                files = set(downloads.glob("*.html"))
                if name == "ordinary conversation save":
                    common["click_toolbar"](driver, extension_id)
                else:
                    debug["start"](driver)
                    if number == 1:
                        debug["permission_prompt"](driver, True)

                def completed(browser):
                    if browser.find_elements(By.CSS_SELECTOR, "singlefile-conversation-debug"):
                        reason = debug["panel"](browser).find_element(By.CSS_SELECTOR, "strong + div").text
                        raise AssertionError(f"{name} unexpectedly paused. {reason}")
                    return set(downloads.glob("*.html")) - files

                wait = WebDriverWait(driver, 90)
                wait.until(completed)
                saved = common["wait_for_file"](driver, downloads, files, wait, name)
                wait.until(lambda d: not d.find_elements(By.CSS_SELECTOR, "singlefile-conversation-progress"))
                if name in ("ordinary conversation save", "unavailable icon", "reference buttons", "images blocked"):
                    report = driver.execute_script("""
                        const root = document.querySelector("singlefile-conversation-summary")?.shadowRoot;
                        return {waited: "started" in mediaProbe || !!mediaProbe.counts.length,
                                messages: [...root?.querySelectorAll('li') || []].map(li => li.textContent)};
                    """)
                    missing = {"ordinary conversation save": 3, "unavailable icon": 4, "reference buttons": 7, "images blocked": 0}[name]
                    assert not report["waited"], (name, report)
                    assert report["messages"] == ([f"{missing} icons failed to load."] if missing else []), (name, report)
                with driver.context("chrome"):
                    driver.execute_script("Services.io.offline = true")
                try:
                    driver.get(saved.as_uri())
                    result = driver.execute_script("""
                        return {messages: [...document.querySelectorAll("article")].map(a => a.innerText.trim()),
                                warnings: !!document.querySelector("footer[data-capture-warnings]"),
                                link: document.querySelector("article a")?.pathname,
                                citations: [...document.querySelectorAll("article img")].map(image =>
                                    [image.id, image.complete && image.naturalWidth > 0, image.currentSrc]),
                                icons: [...document.querySelectorAll("head link[rel~=icon]")].map(link => link.href)};
                    """)
                    expected_messages = MESSAGES.copy()
                    if references:
                        expected_messages[1] = "Cloudflare Pages docs"
                        assert not driver.find_elements(By.CSS_SELECTOR, "#favicon-2,#empty-icon,#nested-empty," +
                                                        "#absent-image,#empty-vector,#missing-address"), "A missing icon left its box behind."
                        assert driver.find_element(By.ID, "icon-4").tag_name == "svg"
                        driver.find_element(By.ID, "button-2").click()
                        assert not driver.execute_script("return window.activated || !!document.activeElement.closest('article')")
                    assert result["messages"] == expected_messages and not result["warnings"], (name, result["messages"])
                    assert result["link"] == "/reference", (name, result["link"])
                    if settings.get("linkBlockedImages"):
                        assert [(image[0], image[2]) for image in result["citations"]] == [
                            ("icon-6", icon_origin + "/s2/favicons?domain=https://present.example&sz=32"),
                            ("icon-8", origin + "/site/vector.svg")], result["citations"]
                    elif settings.get("blockImages") or settings.get("maxResourceSizeEnabled"):
                        assert not result["citations"], (name, result["citations"])
                    else:
                        assert [image[0] for image in result["citations"]] == ["icon-6", "icon-8", "embedded"], name
                        for (identifier, displayed, source), original in zip(result["citations"], (png, SVG, EMBEDDED)):
                            assert displayed and source.startswith("data:image/"), (name, identifier)
                            assert base64.b64decode(source.split(",", 1)[1], validate=True) == original, (name, identifier)
                    if expected:
                        assert len(result["icons"]) == 1, (name, result["icons"])
                        header, data = result["icons"][0].split(",", 1)
                        assert header.startswith("data:image/") and base64.b64decode(data, validate=True) == expected, name
                    else:
                        assert not result["icons"], (name, result["icons"])
                finally:
                    with driver.context("chrome"):
                        driver.execute_script("Services.io.offline = false")
                print("PASS", name, "with the citation labels, available icons and all eight messages offline", flush=True)

            # The illustration shares the address of the missing icons. It still
            # matters both in the reply and inside a citation with its own label.
            for location, selector in [("reply", '[data-testid="conversation-turn-2"]'),
                                       ("citation", '[data-testid="webpage-citation-pill"] a')]:
                driver.get(origin + common["CHAT"] + "?case=illustration-" + location)
                driver.execute_script("""
                    const picture = document.createElement("img");
                    picture.src = document.getElementById("icon-2").src;
                    picture.alt = "Illustration in the answer";
                    document.querySelector(arguments[0]).append(picture);
                """, selector)
                debug["start"](driver)
                debug["stop"](driver, 1)
                state = debug["report_state"](debug["clipboard"](driver))
                assert state["reason"] == "archive-resource", state["reason"]
                assert state["details"]["url"] == origin + MISSING_ICON and state["details"]["httpStatus"] == 404
                debug["button"](driver, "Cancel").click()
                WebDriverWait(driver, 10).until(lambda d: not d.find_elements(By.CSS_SELECTOR, "singlefile-conversation-debug"))
                print("PASS a missing illustration inside a", location, "still triggers a debug report", flush=True)

            # Use a second origin so Firefox cannot reuse the first server's cached 404.
            with common["start_server"](root, fixture, {"/favicon.ico": ("image/png", png)}) as ordinary:
                files = set(downloads.glob("*.html"))
                driver.get(f"https://chatgpt.com:{ordinary.server_port}/ordinary-page")
                common["click_toolbar"](driver, extension_id)
                saved = common["wait_for_file"](driver, downloads, files, WebDriverWait(driver, 60), "ordinary website")
                driver.get(saved.as_uri())
                icon = driver.execute_script("return document.querySelector('link[rel~=icon]')?.href")
                assert icon and base64.b64decode(icon.split(",", 1)[1], validate=True) == png
                print("PASS ordinary website still saves its default tab icon")


if __name__ == "__main__":
    main()
