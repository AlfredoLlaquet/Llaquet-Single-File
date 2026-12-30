"""Measure a fresh gallery capture and the same gallery after fifteen saves on Linux.

Use the same isolated browser and temporary profile requirements as batch-save.py.
Only the local test server supplies pages. The default gallery decodes to about
791 MiB of RGBA pixels even though the PNG files themselves are much smaller.
"""
import argparse
import base64
import mmap
import random
import runpy
import struct
import tempfile
import threading
import time
import zlib
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def gallery(resources):
    width, height = 1920, 1080
    header = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    # Reuse the compressor state for the common upper portion. Each picture
    # has its own colored band, pixels and length, including after decoding.
    encoder = zlib.compressobj(1)
    rng = random.Random(37)
    prefix = encoder.compress(b"".join(b"\0" + rng.randbytes(width * 3) for _ in range(32)))
    prefix += encoder.compress(bytes((1 + width * 3) * (height - 64)))
    expected, images = [], []
    for index in range(100):
        color = bytes([index, 255 - index, 2 * index])
        band = (b"\0" + color * width) * 31 + b"\0" + rng.randbytes(index * 48) + color * (width - index * 16)
        current = encoder.copy()
        picture = header + chunk(b"IDAT", prefix + current.compress(band) + current.flush()) + chunk(b"IEND", b"")
        url = f"/large-{index}.png"
        resources[url] = ("image/png", picture)
        expected.append(picture)
        images.append(f'<img width="80" height="45" alt="Photo {index}" src="{url}">')
    page = ['<!doctype html><title>Gallery</title><main data-conversation-id="gallery">']
    for number in range(10):
        page.append(f'<article data-testid="conversation-turn-{number}" data-turn="assistant">'
                    f'<div data-message-author-role="assistant" data-message-id="gallery-{number}">'
                    f'Group {number}<br>{"".join(images[number*10:number*10+10])}</div></article>')
    resources["/c/gallery"] = ("text/html", ("".join(page) + "</main>").encode())
    return expected


def memory(pid):
    # Proportional set size counts each process's share of shared pages.
    children = {}
    for stat in Path("/proc").glob("[0-9]*/stat"):
        try:
            parent = int(stat.read_text().rsplit(")", 1)[1].split()[1])
            children.setdefault(parent, []).append(int(stat.parent.name))
        except (OSError, ValueError):
            pass
    total, pending = 0, [pid]
    while pending:
        process = pending.pop()
        pending.extend(children.get(process, []))
        try:
            with open(f"/proc/{process}/smaps_rollup") as lines:
                total += next(int(line.split()[1]) for line in lines if line.startswith("Pss:"))
        except (OSError, StopIteration):
            continue
    return round(total / 1024)


def run(root, origin, package, pictures, preceding):
    downloads = root / str(preceding) / "downloads"
    downloads.mkdir(parents=True)
    with common["start_browser"](downloads) as driver:
        extension = common["install_extension"](driver, package).id
        common["open_options"](driver, extension)
        batch = driver.current_url.rsplit("/", 1)[0] + "/batch-save-urls.html"
        pid = driver.service.process.pid
        print(driver.name, driver.capabilities["browserVersion"], "earlier pages", preceding, flush=True)
        driver.set_script_timeout(180)
        driver.set_page_load_timeout(240)
        peaks = {}
        stop = threading.Event()

        def sample():
            last_report = 0
            while not stop.is_set():
                count = len(list(downloads.glob("*.html")))
                value = memory(pid)
                changed = count not in peaks
                peaks[count] = max(peaks.get(count, 0), value)
                if changed or time.monotonic() - last_report >= 30:
                    print(f"{count} downloads, {value} MiB in use, peak {peaks[count]} MiB", flush=True)
                    last_report = time.monotonic()
                stop.wait(1)

        monitor = threading.Thread(target=sample, daemon=True)
        monitor.start()
        try:
            if preceding:
                driver.get(batch)
                urls = [origin + f"/c/earlier-{i}" for i in range(preceding)] + [origin + "/c/gallery"]
                wait = WebDriverWait(driver, 90)
                wait.until(lambda d: d.execute_script("return !!document.querySelector('.no-result')"))
                driver.execute_script("""
                    document.getElementById("addUrlsButton").click();
                    document.getElementById("addUrlsInput").value = arguments[0].join("\\n");
                    document.getElementById("addUrlsOKButton").click();
                """, urls)
                wait.until(lambda d: d.execute_script("return document.querySelectorAll('.result-url-title').length") == len(urls))
                driver.execute_script("document.getElementById('saveUrlsButton').click()")
            else:
                driver.get(origin + "/c/gallery")
                common["click_toolbar"](driver, extension)
            WebDriverWait(driver, 2400, poll_frequency=1).until(
                lambda _: len(list(downloads.glob("*.html"))) == preceding + 1 and
                not any(p.suffix in (".part", ".crdownload") for p in downloads.iterdir()))
            time.sleep(6)
            settled = memory(pid)
            if preceding:
                # Leave Chrome open. A completed download, a closed capture tab
                # and the release of browser caches need not happen together.
                print(f"Six seconds after download, {settled} MiB in use.", flush=True)
                time.sleep(24)
                print(f"Thirty seconds after download, {memory(pid)} MiB in use.", flush=True)
                time.sleep(30)
                print(f"One minute after download, {memory(pid)} MiB in use.", flush=True)
        finally:
            stop.set()
            monitor.join()
            print("Peak memory by page in MiB", peaks, flush=True)
        assert peaks.get(preceding, 0) > 0, "The browser's memory could not be measured."
        if preceding:
            tabs = driver.execute_script("""
                return (globalThis.browser || chrome).tabs.query({currentWindow:true})
                    .then(tabs=>tabs.map(tab=>[tab.url, tab.active]));
            """)
            assert not any(url in urls for url, _ in tabs), tabs
            assert any(active and "/batch-progress.html#" in url for url, active in tabs), tabs
            assert driver.execute_script("""
                return (globalThis.browser || chrome).storage.local.get("batchUrls")
                    .then(({batchUrls})=>batchUrls.length === arguments[0] && batchUrls.every(row=>row.status==="saved" && !row.warnings?.length));
            """, preceding + 1)
        path = max(downloads.glob("*.html"), key=lambda p: p.stat().st_size)
        with path.open("rb") as stream, mmap.mmap(stream.fileno(), 0, access=mmap.ACCESS_READ) as saved:
            start = 0
            for index, picture in enumerate(pictures):
                data = base64.b64encode(picture)
                found = saved.find(data, start)
                assert found >= 0, f"Missing, altered or out-of-order picture {index}"
                start = found + len(data)
        print(f"PASS {len(pictures)} pictures matched in order, {path.stat().st_size} bytes, "
              f"highest gallery sample {max(peaks[preceding], peaks.get(preceding + 1, 0))} MiB, six seconds after download {settled} MiB.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("--only", choices=["single", "batch"], help="Run just one part of the comparison.")
    args = parser.parse_args()
    package = args.package.resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        resources = {}
        for i in range(15):
            page = (f'<!doctype html><title>Earlier {i}</title><main data-conversation-id="earlier-{i}">'
                    '<article data-testid="conversation-turn-1" data-turn="assistant">'
                    f'<div data-message-author-role="assistant" data-message-id="reply-{i}">'
                    f'Short conversation {i}</div></article></main>')
            resources[f"/c/earlier-{i}"] = ("text/html", page.encode())
        pictures = gallery(resources)
        with common["start_server"](root, resources=resources) as server:
            for count in {None: (0, 15), 'single': (0,), 'batch': (15,)}[args.only]:
                run(root, f"https://chatgpt.com:{server.server_port}", package, pictures, count)


if __name__ == "__main__":
    main()
