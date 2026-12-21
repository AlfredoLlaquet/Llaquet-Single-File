#!/usr/bin/env python3
"""Check both stable SingleFile releases or stage one reviewed update at a time."""
# SPDX-License-Identifier: AGPL-3.0-or-later
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
PINS = ROOT / "upstream-revisions.json"
SOURCES = {"firefox": "gildas-lormeau/SingleFile", "chrome": "gildas-lormeau/SingleFile-MV3"}


def git(*args, data=None):
    return subprocess.run(["git", *args], input=data, stdout=subprocess.PIPE,
                          cwd=ROOT, check=True).stdout


def latest(browser):
    repository = SOURCES[browser]
    url = f"https://api.github.com/repos/{repository}/releases/latest"
    with urllib.request.urlopen(url, timeout=30) as response:
        release = json.load(response)
    tag = release["tag_name"]
    if release["draft"] or release["prerelease"] or not re.fullmatch(r"v\d+\.\d+\.\d+", tag):
        raise ValueError(f"Check the unexpected release at {url} before merging it.")
    # Identical tag names in these two repositories need separate local names.
    local = f"refs/singlefile/{browser}/{tag}"
    git("fetch", "--no-tags", f"https://github.com/{repository}.git", f"refs/tags/{tag}:{local}")
    commit = git("rev-parse", local + "^{commit}").decode().strip()
    return {"repository": repository, "tag": tag, "commit": commit}


def revision_changes(old, new):
    start, end = old["commit"], new["commit"]
    if old["tag"] == new["tag"] and start != end:
        raise ValueError(f"The commit for {old['tag']} changed. Review the original and new tags first.")
    if subprocess.run(["git", "merge-base", "--is-ancestor", start, end], cwd=ROOT).returncode:
        raise ValueError(f"Check the history of {old['repository']} and use a full checkout before updating.")
    changes = git("diff", "--no-renames", "--name-only", "-z", start, end)
    return [name.decode() for name in changes.split(b"\0") if name]


def chrome_overrides(paths):
    # A deleted local file may have been deliberately folded into shared code.
    # Do not silently restore it or treat a new upstream file as shared.
    return [name for name in paths if (name == "manifest.json" or name.startswith("src/"))
            and (ROOT / "chrome" / name).is_file()]


def prepare(browser, old, new, paths):
    if git("branch", "--show-current").strip() in (b"", b"main") or git("status", "--porcelain"):
        raise ValueError("Start with a clean checkout of the working branch. Never merge directly on main.")
    if subprocess.run(["git", "merge-base", "--is-ancestor", old["commit"], "HEAD"], cwd=ROOT).returncode:
        raise ValueError("The recorded upstream revision is missing from this branch. Check its history.")
    if not subprocess.run(["git", "merge-base", "--is-ancestor", new["commit"], "HEAD"], cwd=ROOT).returncode:
        raise ValueError("The new revision is already in this branch. Check the revision record.")
    merge = ["merge", "--no-commit", "--no-ff"]
    if browser == "firefox":
        # Let Git make its normal three-way merge, including any conflicts.
        result = subprocess.run(["git", *merge, new["commit"]], cwd=ROOT)
        if result.returncode and not git("ls-files", "-u"):
            result.check_returncode()
    else:
        overrides = chrome_overrides(paths)
        patch = git("diff", "--full-index", "--binary", "--no-renames",
                    old["commit"], new["commit"], "--", *overrides) if overrides else b""
        # Establish the Chrome parent without laying its whole tree over Firefox.
        # Apply the changes to the Chrome directory using their original blobs.
        git(*merge, "-s", "ours", new["commit"])
        if patch:
            git("apply", "--3way", "--index", "--directory=chrome", "-", data=patch)
    print("Review every reported path, including shared code and translations. Resolve conflicts,")
    print("rebuild, and record the new tag and commit in upstream-revisions.json before committing.")
    print("To discard this pending merge, run git merge --abort.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare", choices=SOURCES, help="Start a local merge for one browser. Leave it uncommitted.")
    args = parser.parse_args()
    saved = json.loads(PINS.read_text())
    failed = False
    for browser, repository in SOURCES.items():
        if args.prepare and browser != args.prepare:
            continue
        try:
            old = saved[browser]
            if old["repository"] != repository:
                raise ValueError("Check the recorded repository name.")
            new = latest(browser)
            print(f"{repository}: {old['tag']} -> {new['tag']} ({new['commit']})", flush=True)
            if old == new:
                print("Already current.")
                continue
            paths = revision_changes(old, new)
            overrides = set(chrome_overrides(paths)) if browser == "chrome" else set()
            for name in paths:
                if browser == "firefox":
                    print("  Firefox merge:", name)
                elif name in overrides:
                    print("  Chrome merge:", "chrome/" + name)
                else:
                    print("  Review separately:", name)
            if args.prepare:
                prepare(browser, old, new, paths)
        except (OSError, KeyError, ValueError, subprocess.CalledProcessError) as error:
            print(f"Could not finish the {browser} check. {error}", file=sys.stderr)
            if args.prepare:
                print("Run git status. Resolve any pending merge or use git merge --abort.", file=sys.stderr)
            failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
