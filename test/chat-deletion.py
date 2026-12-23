"""Use only synthetic chats on a private HTTPS server in fresh browser profiles."""
import json
import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait
from chrome_session import start_chrome

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
deleted = []
reads = []
changed = False
direct = "00000000-0000-4000-8000-000000000009"
project = "/g/g-p-example/c/" + direct
endpoint = "/backend-api/conversation/id/" + direct


class ChatHandler(common["FixtureHandler"]):
    def answer(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/auth/session":
            self.answer({"accessToken": "synthetic"})
        elif self.path == "/backend-api/conversation/" + direct:
            # Keep returning the original conversation, even after a successful deletion.
            reads.append(self.path)
            last = "reply-" + direct
            message = {"id": last, "status": "finished_successfully"}
            self.answer({"conversation_id": direct, "current_node": last, "mapping": {last: {"message": message}}})
        else:
            super().do_GET()

    def do_DELETE(self):
        if self.path != endpoint or self.headers.get("Authorization") != "Bearer synthetic" or self.headers.get("Content-Length", "0") != "0":
            self.answer({}, 400)
            return
        deleted.append(self.path)
        self.answer({"success": True})


def conversation(path):
    name = path.split("/")[-1]
    last = "new-message" if name == "second" and changed else "reply-" + name
    menu = """<header><nav><button data-chat-title-menu="true" aria-haspopup="menu" data-state="closed"
        onclick="document.querySelector('#choices').hidden=false">Two chats with the same title</button></nav></header>"""
    actions = ""
    if name == "sidebar":
        menu = ""
        actions = """<button aria-label="Pin chat">Pin</button>
        <button aria-label="Chat actions" aria-haspopup="menu" onclick="choices.hidden=false">Actions</button>"""
    return f"""<!doctype html><title>Simulated chat {name}</title>
    <nav><div data-sidebar-archive-chatgpt-id="{name}"><a href="{path}">Two chats with the same title</a>{actions}</div></nav>

    <main data-conversation-id="{name}">
      {menu}
      <article data-testid="conversation-turn-0" data-turn="user"><div data-message-author-role="user" data-message-id="u-{name}">A question</div></article>
      <article data-testid="conversation-turn-1" data-turn="assistant"><div data-message-author-role="assistant" data-message-id="{last}">An answer</div></article>
    </main>
    <div role="menu" id="choices" hidden><button role="menuitem" onclick="choices.hidden=true;dlg.hidden=false">Delete</button></div>
    <div role="dialog" id="dlg" hidden>Delete chat?
      <label><input id="files" type="checkbox" checked>Also delete files</label>
      <button onclick="finish()">Delete chat</button>
    </div>
    <script>
    async function finish() {{
      await fetch('/record/{name}/' + document.querySelector('#files').checked);
      // Neither the dialog nor the sidebar changes after the click.
    }}
    </script>""".encode()


def record(path):
    deleted.append(path)
    return b"ok"


def check_firefox(package):
    # Exercise the installed Firefox background script with missing downloads.
    # Neither row can reach ChatGPT, even if a test accidentally provides a session.
    with tempfile.TemporaryDirectory() as work, common["start_browser"](Path(work)) as driver:
        extension = common["install_extension"](driver, package).id
        common["open_options"](driver, extension)
        batch = driver.current_url.rsplit("/", 1)[0] + "/batch-save-urls.html"
        run = driver.execute_script
        run("""
            const batchUrls = [101, 102].map(id => ({
                title: "Test " + id, url: "https://chatgpt.com/c/" + id, status: "saved",
                copy: {id, startTime: "2026-01-01T00:00:00Z", bytes: 42, verifiedMessages: 1, stamp: "message/test"}
            }));
            return browser.storage.local.set({batchUrls, chatDeletion: true});
        """)
        driver.get(batch)
        wait = WebDriverWait(driver, 30)
        wait.until(lambda _: run("return document.querySelectorAll('.result-status.saved').length == 2"))
        run("[...document.querySelectorAll('#listActions button')].find(b=>b.textContent=='Delete Saved ChatGPT Chats').click()")
        wait.until(lambda _: run("return !!document.querySelector('#confirmChatDeletion')"))
        run("document.querySelector('#confirmChatDeletion').click()")
        wait.until(lambda _: "2 skipped" in run("return document.querySelector('#batchControls').innerText"))
        rows = run("return browser.storage.local.get('batchUrls')")["batchUrls"]
        assert all("saved file" in row["deletionError"] and not row.get("deleting") for row in rows)
        print("PASS Firefox skipped both missing downloads without pausing.", flush=True)


def main():
    global changed
    package = Path(sys.argv[1]).resolve(strict=True)
    if sys.argv[2:] == ["firefox"]:
        return check_firefox(package)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        resources = {project: ("text/html", conversation)}
        for name in ("first", "second", "sidebar"):
            resources["/c/" + name] = ("text/html", conversation)
            for value in ("true", "false"):
                resources[f"/record/{name}/{value}"] = ("text/plain", record)
        with common["start_server"](root, resources=resources) as server, start_chrome(downloads, server.server_port) as driver:
            server.RequestHandlerClass = ChatHandler
            extension = common["install_extension"](driver, package).id
            base = f"chrome-extension://{extension}/src/ui/pages/"
            wait = WebDriverWait(driver, 90)
            run = driver.execute_script
            driver.get(base + "batch-save-urls.html")
            wait.until(lambda _: run("return !!document.querySelector('.no-result')"))
            assert "Delete Saved ChatGPT Chats" not in run("return document.body.innerText")
            original = driver.current_window_handle
            run("""
              for (const path of ['/c/first', '/c/second', '/c/sidebar', arguments[0]]) {
                document.querySelector('#addUrlInput').value = 'https://chatgpt.com' + path;
                document.querySelector('#addUrlForm').onsubmit();
              }
            """, project)
            wait.until(lambda _: run("return document.querySelectorAll('.result-url-title').length==4"))
            run("document.querySelector('#saveUrlsButton').click()")
            wait.until(lambda _: len(list(downloads.glob("*.html"))) == 4)
            driver.switch_to.window(original)
            wait.until(lambda _: run("return document.querySelectorAll('.result-status.saved').length==4"))
            print("Four invented conversations saved.", run("return chrome.storage.local.get('batchUrls')"), flush=True)
            assert "Delete from ChatGPT" not in run("return document.body.innerText")
            driver.get(base + "options.html")
            wait.until(lambda _: run("return !document.querySelector('#chatDeletion').disabled"))
            assert not run("return document.querySelector('#chatDeletion').checked")
            run("document.querySelector('#chatDeletion').click()")
            wait.until(lambda _: run("return chrome.storage.local.get('chatDeletion').then(s=>s.chatDeletion)"))
            driver.get(base + "batch-save-urls.html#side-panel")
            wait.until(lambda _: run("return document.querySelectorAll('.batch-actions button').length>=2"))
            assert run("return [...document.querySelectorAll('.batch-actions button')].filter(b=>b.textContent=='Delete from ChatGPT').length") == 4
            changed = True
            run("document.querySelector('.batch-actions button:last-child').click()")
            assert run("return document.querySelector('#confirmDeletion').open && document.querySelectorAll('#confirmDeletion li').length == 1")
            run("document.querySelector('#confirmDeletion button').click()")
            wait.until(lambda _: run("return !document.querySelector('#confirmDeletion')"))
            assert not deleted
            run("[...document.querySelectorAll('#listActions button')].find(b=>b.textContent=='Delete Saved ChatGPT Chats').click()")
            assert run("return document.querySelectorAll('#confirmDeletion li').length") == 4
            run("document.querySelector('#confirmChatDeletion').click()")
            wait.until(lambda _: run("return chrome.storage.local.get('batchUrls').then(({batchUrls})=>batchUrls.some(r=>r.deletionPaused)||batchUrls.every(r=>!r.deleting)&&batchUrls.some(r=>r.deleted||r.deletionError))"))
            result = run("return chrome.storage.local.get('batchUrls')")["batchUrls"]
            print("Deletion results", result, deleted, flush=True)
            assert deleted == ["/record/first/false", "/record/sidebar/false", endpoint]
            assert reads == ["/backend-api/conversation/" + direct]
            assert [r["lastDeletion"] for r in result] == ["requested", "skipped", "requested", "deleted"]
            assert result[3]["deleted"] and "changed" in result[1]["deletionError"]
            assert all(result[i]["deletionRequested"] and not result[i].get("deleted") for i in [0, 2])
            wait.until(lambda _: "2 requested through the menu" in run("return document.body.innerText"))
            assert "1 deleted" in run("return document.body.innerText")
            assert run("return [...document.querySelectorAll('.batch-actions button')].filter(b=>b.textContent=='Delete from ChatGPT').length") == 1
            assert len(list(downloads.glob("*.html"))) == 4
            print("PASS Deletion was off initially. Dismissing the individual confirmation kept the chat. Bulk deletion kept files and skipped a changed chat.", flush=True)


if __name__ == "__main__":
    main()
