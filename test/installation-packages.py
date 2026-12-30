"""Check the exact contents and runtime dependencies of both installation ZIPs."""
import json
import posixpath
import re
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
lists = json.loads((root / "tools/installation-files.json").read_text())
for browser in ("firefox", "chrome", "source"):
    with ZipFile(root / f"singlefile-extension-{browser}.zip") as package:
        entries = package.namelist()
        assert not any(name.lower().endswith(".md") and "/" not in name for name in entries)
        assert not any(name.startswith(("screenshots/", "bsd-first.svg", "downloads/")) for name in entries)
        if browser == "source":
            assert "tools/installation-files.json" in entries
            continue
        expected = lists["shared"] + lists[browser]
        assert len(set(entries)) == len(entries) == len(expected)
        assert sorted(entries) == sorted(expected), set(entries) ^ set(expected)
        assert {"LICENSE", "THIRD_PARTY_NOTICES.txt", "src/lib/readability/LICENSE-2.0.txt",
                "src/lib/mhtml-to-html/vendor/LICENSE.txt"} <= set(entries)
        assert all(not name.endswith(".md") and not name.startswith(("test/", "tools/")) for name in entries)
        for name in entries:
            if name == "manifest.json":
                references = re.findall(r'"([^"]+\.(?:js|html|png))"', package.read(name).decode())
            elif name.startswith("src/") and name.endswith(".html"):
                references = re.findall(r'(?:src|href)=["\x27]?([./\w-]+\.(?:js|css|png))', package.read(name).decode())
            elif name.startswith("src/") and name.endswith(".js"):
                references = re.findall(r'(?:from\s+|import\s*)["\x27]([./\w-]+\.js)["\x27]', package.read(name).decode())
            else:
                continue
            for reference in references:
                path = posixpath.normpath(posixpath.join(posixpath.dirname(name), reference)).lstrip("/")
                assert path in entries, (browser, name, path)
        print(f"{browser} has all {len(entries)} reviewed files and no extra entries.")
