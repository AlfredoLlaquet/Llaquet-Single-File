"""Upgrade the fork alongside the original SingleFile in a disposable Firefox profile."""

import json
import runpy
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))


def version(package):
    with ZipFile(package) as archive:
        return tuple(map(int, json.loads(archive.read("manifest.json"))["version"].split(".")))


def settings(driver, extension_id, profile_name=None):
    with driver.context("chrome"):
        options = driver.execute_script(
            'return WebExtensionPolicy.getByID(arguments[0]).getURL("src/ui/pages/options.html")', extension_id)
    driver.get(options)
    result = driver.execute_async_script("""
        const [profileName, done] = arguments;
        (async () => {
            const send = message => browser.runtime.sendMessage(message);
            if (profileName) {
                await send({method: "config.createProfile", profileName});
                await send({method: "config.updateProfile", profileName, profile: {filenameTemplate: "my-copy.html"}});
            }
            const profiles = await send({method: "config.getProfiles"});
            const shortcuts = (await browser.commands.getAll()).map(command => command.shortcut).filter(Boolean);
            return {profiles, shortcuts, version: browser.runtime.getManifest().version};
        })().then(done, error => done({error: String(error)}));
    """, profile_name)
    assert "error" not in result, result.get("error")
    return result


def main():
    new_package = Path(sys.argv[1]).resolve(strict=True)
    upstream = Path(sys.argv[2]).resolve(strict=True)
    target = version(new_package)
    versions = Path("downloads").glob("Llaquetian-Get-Single-File-Firefox-*.zip")
    previous = max((path for path in versions if version(path) < target), key=version).resolve()
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        original = root / "SingleFile.zip"
        with ZipFile(original, "w", ZIP_DEFLATED) as archive:
            archive.write(upstream / "manifest.json", "manifest.json")
            for folder in ("lib", "_locales", "src"):
                for path in (upstream / folder).rglob("*"):
                    if path.is_file():
                        archive.write(path, path.relative_to(upstream))
        with common["start_server"](root) as server, common["start_browser"](downloads) as driver:
            print(f"Firefox {driver.capabilities['browserVersion']}: upgrading {previous.name}", flush=True)
            original_id = driver.install_web_extension(str(original), permanent=False).id
            before = settings(driver, original_id, "Original")
            fork_id = driver.install_web_extension(str(previous), permanent=False).id
            assert fork_id == "llaquetian-get-single-file@extensions.thecrumbs.org" and fork_id != original_id
            older = settings(driver, fork_id, "Conversations")
            driver.get("about:blank")
            upgraded_id = driver.install_web_extension(str(new_package), permanent=False).id
            assert upgraded_id == fork_id
            current = settings(driver, upgraded_id)
            assert current["version"] == ".".join(map(str, target))
            assert current["shortcuts"] == older["shortcuts"] == ["Ctrl+Alt+E"], current["shortcuts"]
            assert "Original" not in current["profiles"]
            profile = current["profiles"]["Conversations"]
            assert profile["filenameTemplate"] == "my-copy.html"
            assert not profile["addProof"] and profile["proofMethod"] == "woleet"
            assert "saveToGDrive" not in profile and "saveToDropbox" not in profile
            after = settings(driver, original_id)
            assert after["version"] == before["version"] and after["shortcuts"] == before["shortcuts"]
            assert "Ctrl+Alt+S" in after["shortcuts"] and "Conversations" not in after["profiles"]
            assert after["profiles"]["Original"]["filenameTemplate"] == "my-copy.html"
            print("PASS Independent settings and keyboard shortcuts after upgrade to", current["version"], flush=True)
            origin = f"https://chatgpt.com:{server.server_port}"
            common["run_case"](driver, upgraded_id, origin, downloads, "shortcut-window")
            common["run_case"](driver, original_id, origin, downloads, "ordinary")


if __name__ == "__main__":
    main()
