"""Use only synthetic chats on a private HTTPS server in a fresh Chrome profile."""
import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait
from chrome_session import start_chrome

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
deleted = []
changed = False


def conversation(path):
    name = path.split("/")[-1]
    last = "new-message" if name == "second" and changed else "reply-" + name
    return f"""<!doctype html><title>Simulated chat {name}</title>
    <nav><a href="{path}">Two chats with the same title</a></nav>
    <header><button data-testid="conversation-options-button" onclick="document.querySelector('#choices').hidden=false">Options</button></header>
    <main data-conversation-id="{name}">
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
      document.querySelector('#dlg').remove();
      document.querySelector('nav').remove();
      history.replaceState(null, '', '/');
    }}
    </script>""".encode()


def record(path):
    deleted.append(path)
    return b"ok"


def main():
    global changed
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        downloads = root / "downloads"
        downloads.mkdir()
        resources = {}
        for name in ("first", "second"):
            resources["/c/" + name] = ("text/html", conversation)
            for value in ("true", "false"):
                resources[f"/record/{name}/{value}"] = ("text/plain", record)
        with common["start_server"](root, resources=resources) as server, start_chrome(downloads, server.server_port) as driver:
            extension = common["install_extension"](driver, package).id
            base = f"chrome-extension://{extension}/src/ui/pages/"
            wait = WebDriverWait(driver, 90)
            run = driver.execute_script
            driver.get(base + "batch-save-urls.html")
            wait.until(lambda _: run("return !!document.querySelector('.no-result')"))
            assert "Delete Saved ChatGPT Chats" not in run("return document.body.innerText")
            original = driver.current_window_handle
            run("""
              for (const id of ['first', 'second']) {
                document.querySelector('#addUrlInput').value = 'https://chatgpt.com/c/' + id;
                document.querySelector('#addUrlForm').onsubmit();
              }
            """)
            wait.until(lambda _: run("return document.querySelectorAll('.result-url-title').length==2"))
            run("document.querySelector('#saveUrlsButton').click()")
            wait.until(lambda _: len(list(downloads.glob("*.html"))) == 2)
            driver.switch_to.window(original)
            wait.until(lambda _: run("return document.querySelectorAll('.result-status.saved').length==2"))
            print("Two invented conversations saved.", run("return chrome.storage.local.get('batchUrls')"), flush=True)
            assert "Delete from ChatGPT" not in run("return document.body.innerText")
            driver.get(base + "options.html")
            wait.until(lambda _: run("return !document.querySelector('#chatDeletion').disabled"))
            assert not run("return document.querySelector('#chatDeletion').checked")
            run("document.querySelector('#chatDeletion').click()")
            wait.until(lambda _: run("return chrome.storage.local.get('chatDeletion').then(s=>s.chatDeletion)"))
            driver.get(base + "batch-save-urls.html#side-panel")
            wait.until(lambda _: run("return document.querySelectorAll('.batch-actions button').length>=2"))
            assert run("return [...document.querySelectorAll('.batch-actions button')].filter(b=>b.textContent=='Delete from ChatGPT').length") == 2
            changed = True
            run("document.querySelector('.batch-actions button:last-child').click()")
            assert run("return document.querySelector('#confirmDeletion').open && document.querySelectorAll('#confirmDeletion li').length == 1")
            run("document.querySelector('#confirmDeletion button').click()")
            wait.until(lambda _: run("return !document.querySelector('#confirmDeletion')"))
            assert not deleted
            run("[...document.querySelectorAll('#listActions button')].find(b=>b.textContent=='Delete Saved ChatGPT Chats').click()")
            assert run("return document.querySelectorAll('#confirmDeletion li').length") == 2
            run("document.querySelector('#confirmChatDeletion').click()")
            wait.until(lambda _: run("return chrome.storage.local.get('batchUrls').then(({batchUrls})=>batchUrls.some(r=>r.deletionPaused)||batchUrls.every(r=>!r.deleting)&&batchUrls.some(r=>r.deleted||r.deletionError))"))
            result = run("return chrome.storage.local.get('batchUrls')")["batchUrls"]
            print("Deletion results", result, deleted, flush=True)
            assert deleted == ["/record/first/false"]
            assert result[0]["deleted"] and "changed" in result[1]["deletionError"]
            assert len(list(downloads.glob("*.html"))) == 2
            print("PASS Deletion was off initially. Dismissing the individual confirmation kept the chat. Bulk deletion kept files and skipped a changed chat.", flush=True)


if __name__ == "__main__":
    main()
