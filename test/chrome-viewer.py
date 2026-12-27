# SPDX-License-Identifier: AGPL-3.0-or-later
"""Open HTML and compressed pages in the installed Chrome extension's viewer."""

import base64
import io
import sys
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from selenium.webdriver.support.ui import WebDriverWait

from chrome_session import install_chrome_extension, start_chrome


def check_page(driver, extension_id, compressed):
    title = "A compressed page" if compressed else "An ordinary HTML page"
    page = f"""<!doctype html><html><head><meta charset="utf-8"></head>
        <body><h1>{title}</h1>
        <script>document.documentElement.dataset.scriptRan = "inline"</script>
        <img src="data:," onerror="document.documentElement.dataset.scriptRan = 'handler'">
        </body></html>""".encode()
    if compressed:
        buffer = io.BytesIO()
        with ZipFile(buffer, "w", ZIP_DEFLATED) as archive:
            archive.writestr("index.html", page)
        page = buffer.getvalue()

    # Keep the extension page that owns the temporary file open in its own tab.
    owner = driver.current_window_handle
    address = driver.execute_script("""
        const bytes = Uint8Array.from(atob(arguments[0]), character => character.charCodeAt(0));
        return URL.createObjectURL(new Blob([bytes], {type: "text/html"}));
    """, base64.b64encode(page).decode())
    driver.switch_to.new_window("tab")
    flag = "compressed&" if compressed else ""
    driver.get(f"chrome-extension://{extension_id}/src/ui/pages/viewer.html?{flag}blobURI={address}")
    WebDriverWait(driver, 20).until(lambda browser: browser.execute_script("""
        return document.readyState === "complete" && document.body?.innerText.includes(arguments[0])
            && document.querySelector("img")?.complete;
    """, title), f"The viewer did not display {title}.")
    assert driver.execute_script("return document.documentElement.dataset.scriptRan") is None
    driver.close()
    driver.switch_to.window(owner)
    driver.execute_script("URL.revokeObjectURL(arguments[0])", address)
    print(f"PASS {title} appeared in the viewer with its scripts inactive.", flush=True)


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        downloads = Path(work) / "downloads"
        downloads.mkdir()
        with start_chrome(downloads) as driver:
            extension = install_chrome_extension(driver, package)
            check_page(driver, extension.id, False)
            check_page(driver, extension.id, True)


if __name__ == "__main__":
    main()
