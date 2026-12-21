"""Rehearse the two upstream merges in an isolated repository, without a network."""
# SPDX-License-Identifier: AGPL-3.0-or-later
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch


script = Path(__file__).resolve().parents[1] / "tools/sync-upstream.py"
spec = importlib.util.spec_from_file_location("sync", script)
sync = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)
git = sync.git


def write(name, contents):
    file = sync.ROOT / name
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(contents + "\n")


def commit(message):
    git("add", ".")
    git("commit", "-qm", message)
    return git("rev-parse", "HEAD").decode().strip()


def revision(browser, tag, change):
    return {"repository": sync.SOURCES[browser], "tag": tag, "commit": change}


def rehearse():
    git("init", "-q", "-b", "firefox")
    git("config", "user.name", "Local test")
    git("config", "user.email", "test@example.invalid")
    git("config", "commit.gpgsign", "false")
    previous, latest = {}, {}
    for browser in sync.SOURCES:
        if browser == "chrome":
            git("switch", "--orphan", "chrome")
        write("src/common.js", "shared")
        write("src/task.js", browser)
        previous[browser] = revision(browser, "v1.0.0", commit("Original " + browser))
        write("src/common.js", "shared update")
        write("src/task.js", browser + " update")
        if browser == "chrome":
            write("src/new.js", "needs review")
        latest[browser] = revision(browser, "v1.1.0", commit("Update " + browser))

    git("switch", "-c", "working", previous["firefox"]["commit"])
    git("merge", "--allow-unrelated-histories", "-s", "ours", "--no-commit", previous["chrome"]["commit"])
    write("chrome/src/task.js", "chrome")
    write("src/fork.js", "local change")
    sync.PINS.write_text(json.dumps(previous))
    fork = commit("Integrate both original releases")

    # Substitute only release discovery. The checker and both merges use Git.
    with patch.object(sync, "latest", side_effect=latest.__getitem__) as releases:
        with patch.object(sys, "argv", [str(script)]):
            assert sync.main() == 0
        assert releases.call_count == 2 and not git("status", "--porcelain")
        for browser in sync.SOURCES:
            with patch.object(sys, "argv", [str(script), "--prepare", browser]):
                assert sync.main() == 0
                assert git("rev-parse", "MERGE_HEAD").decode().strip() == latest[browser]["commit"]
                if browser == "chrome":
                    assert git("diff", "--cached", "--name-only") == b"chrome/src/task.js\n"
                    git("merge", "--abort")
                    assert not git("status", "--porcelain")
                    assert sync.main() == 0
                previous[browser] = latest[browser]
                sync.PINS.write_text(json.dumps(previous))
                commit("Review " + browser)
    for ancestor in (fork, latest["firefox"]["commit"], latest["chrome"]["commit"]):
        git("merge-base", "--is-ancestor", ancestor, "HEAD")
    assert git("show", "HEAD:src/common.js") == b"shared update\n"
    assert git("show", "HEAD:src/task.js") == b"firefox update\n"
    assert git("show", "HEAD:chrome/src/task.js") == b"chrome update\n"
    assert git("show", "HEAD:src/fork.js") == b"local change\n"
    print("PASS Both release histories and the fork's changes survived the two merges.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        sync.ROOT = Path(directory)
        sync.PINS = sync.ROOT / "upstream-revisions.json"
        rehearse()
