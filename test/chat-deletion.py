"""Use the browser's own side panel and a local HTTPS server in a fresh profile."""
import json
import runpy
import select
import socket
import socketserver
import subprocess
import sys
import tempfile
import threading
from contextlib import ExitStack
from pathlib import Path

from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from chrome_session import start_chrome

common = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt.py")))
deleted = []
reads = []
opened = []
sessions = []
held = threading.Event()
release = threading.Event()
ids = [f"00000000-0000-4000-8000-0000000000{n:02}" for n in range(7, 12)]
paths = [("/g/g-p-example" if i == 0 else "") + "/c/" + name for i, name in enumerate(ids)]
endpoint = "/backend-api/conversation/id/"
current_project = "g-p-" + "a" * 32
sidebar_project = "g-p-" + "b" * 32
home = "/g/" + current_project + "/project"
project_requests = []
project_html = f"""<!doctype html><title>Project fixture</title>
<div data-app-action-sidebar-project-id="{sidebar_project}" data-app-action-sidebar-project-row
     data-app-action-sidebar-project-label="Sidebar project" oncontextmenu="return false">
    <button aria-expanded="false"><span><span id="nested">Sidebar project</span></span></button>
</div><main>Current project</main>""".encode()


class ChatHandler(common["FixtureHandler"]):
    def answer(self, data, status=200):
        body = json.dumps(data).encode() if status != 204 else b""
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/auth/session":
            sessions.append(self.path)
            self.answer({"accessToken": "synthetic"})
        elif self.path.startswith("/backend-api/gizmos/"):
            project_requests.append(self.path)
            if self.headers.get("Authorization") != "Bearer synthetic":
                self.answer({}, 403)
            elif self.path == f"/backend-api/gizmos/{current_project}/conversations?cursor=0":
                self.answer({"items": [{"id": "first", "title": "First chat"}], "cursor": "+/="})
            elif self.path == f"/backend-api/gizmos/{current_project}/conversations?cursor=%2B%2F%3D":
                self.answer({"items": [{"id": "second", "title": "Second chat"}], "cursor": None})
            elif self.path == f"/backend-api/gizmos/{sidebar_project}/conversations?cursor=0":
                self.answer({"items": [{"id": "second"}, {"id": "third", "title": "Third chat"}], "cursor": None})
            else:
                self.answer({}, 400)
        elif self.path.startswith("/backend-api/conversation"):
            reads.append(self.path)
            self.answer({}, 500)
        else:
            super().do_GET()

    def do_DELETE(self):
        deleted.append(self.path)
        if self.headers.get("Authorization") != "Bearer synthetic" or self.headers.get("Content-Length", "0") != "0":
            self.answer({}, 400)
        elif self.path == endpoint + ids[0]:
            self.answer({}, 403)
        elif self.path == endpoint + ids[1]:
            self.close_connection = True
        elif self.path == endpoint + ids[3]:
            held.set()
            release.wait(25)
            self.answer({}, 204)
        else:
            self.answer({}, 204)


def conversation(path):
    opened.append(path)
    name = path.split("/")[-1]
    return f"""<!doctype html><title>Simulated chat {name}</title>
    <main data-conversation-id="{name}">
      <article data-testid="conversation-turn-0" data-turn="user"><div data-message-author-role="user" data-message-id="u-{name}">A question</div></article>
      <article data-testid="conversation-turn-1" data-turn="assistant"><div data-message-author-role="assistant" data-message-id="a-{name}">An answer</div></article>
    </main>""".encode()


class LocalTunnel(socketserver.StreamRequestHandler):
    """Firefox sends only the fixture host's HTTPS traffic to the loopback server."""
    def handle(self):
        if not self.rfile.readline().startswith(b"CONNECT chatgpt.com:443 "):
            return
        while self.rfile.readline() not in (b"\r\n", b""):
            pass
        with socket.create_connection(self.server.fixture_address) as local:
            self.wfile.write(b"HTTP/1.1 200 Connection established\r\n\r\n")
            while True:
                ready, _, _ = select.select([self.connection, local], [], [], 90)
                if not ready:
                    return
                for source in ready:
                    data = source.recv(65536)
                    if not data:
                        return
                    (local if source is self.connection else self.connection).sendall(data)


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    firefox = sys.argv[2:] == ["firefox"]
    with ExitStack() as stack:
        root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        downloads = root / "downloads"
        downloads.mkdir()
        resources = {path: ("text/html", conversation) for path in paths}
        resources[home] = ("text/html", project_html)
        server = stack.enter_context(common["start_server"](root, resources=resources))
        server.RequestHandlerClass = ChatHandler
        if firefox:
            tunnel = stack.enter_context(socketserver.ThreadingTCPServer(("127.0.0.1", 0), LocalTunnel))
            tunnel.daemon_threads = True
            tunnel.fixture_address = server.server_address
            threading.Thread(target=tunnel.serve_forever, daemon=True).start()
            stack.callback(tunnel.shutdown)
            driver = stack.enter_context(common["start_browser"](downloads))
            with driver.context("chrome"):
                driver.execute_script("""
                    Services.prefs.setStringPref("network.proxy.ssl", "127.0.0.1");
                    Services.prefs.setIntPref("network.proxy.ssl_port", arguments[0]);
                    Services.prefs.setIntPref("network.proxy.type", 1);
                """, tunnel.server_address[1])
        else:
            driver = stack.enter_context(start_chrome(downloads, server.server_port))
        stack.callback(release.set)
        extension = common["install_extension"](driver, package).id
        common["open_options"](driver, extension)
        base = driver.current_url.rsplit("/", 1)[0] + "/"
        wait = WebDriverWait(driver, 90)
        run = driver.execute_script
        run("""
            const older = {url: "https://chatgpt.com/c/older", status: "saved", run: {group: "old"}};
            return browser.storage.local.set({batchUrls: [older]});
        """)
        driver.get(base + "batch-save-urls.html#side-panel")
        original = driver.current_window_handle
        wait.until(lambda _: run("return !!document.querySelector('.result-status.saved')"))
        run("""
            const api = globalThis.chrome?.sidePanel ? chrome : browser;
            const panelPath = api.runtime.getURL("src/ui/pages/panel.html");
            window.panelView = () => api.extension.getViews().find(view => view.location.href == panelPath);
            window.view = () => panelView()?.document.querySelector("#view-panel")?.contentDocument;
            window.showBatch = () => panelView().document.querySelector("#tab-batch-save-urls").click();
            window.batchButton = () => [...view().querySelectorAll("#listActions button")].find(b=>b.textContent=="Delete Saved ChatGPT Chats");
            for (const action of ["open", "close"]) {
                const b = document.createElement("button");
                b.type = "button";
                b.id = action + "Panel";
                b.textContent = action;
                b.style = "position:fixed;top:15px;left:" + (action == "open" ? 5 : 90) + "px;z-index:5000";
                b.onclick = () => {
                    const result = api.sidePanel ? api.sidePanel[action]({windowId: window.fixtureWindow}) : api.sidebarAction[action]();
                    result.catch(e => {window.panelError = String(e)});
                };
                document.body.append(b);
            }
            return api.windows.getCurrent().then(w=>{window.fixtureWindow = w.id});
        """)

        def click(action):
            driver.find_element(By.ID, action + "Panel").click()
            def reached(_):
                error, visible = run("return [window.panelError, !!panelView()]")
                assert not error, error
                return visible == (action == "open")
            WebDriverWait(driver, 12).until(reached, "The browser did not " + action + " its side panel.")
            if action == "open":
                WebDriverWait(driver, 10).until(lambda _: run("return view()?.querySelector('#chatDeletion')?.disabled === false"))

        def batch():
            run("showBatch()")
            wait.until(lambda _: run("return !!view()?.querySelector('.result-status.saved')"))

        def rows():
            return run("return browser.storage.local.get('batchUrls').then(s=>s.batchUrls)")

        def controls():
            return run("return [...view().querySelectorAll('.batch-actions button')].filter(b=>b.textContent=='Delete from ChatGPT').length")

        def check_projects():
            assert run("return view().querySelector('#addCurrentProject').disabled")
            # Leave WebDriver on the extension tab so it can observe the real panel
            # while the browser shows the project in another tab.
            project_tab = run("""
                const button = view().querySelector("#addCurrentProject");
                return browser.tabs.create({url: arguments[0], active: true}).then(tab => {
                    const timer = setInterval(() => {
                        if (!button.disabled) {
                            clearInterval(timer);
                            button.click();
                        }
                    }, 100);
                    return tab.id;
                });
            """, "https://chatgpt.com" + home)
            WebDriverWait(driver, 15).until(lambda _: len(project_requests) >= 2, "The project button did not retrieve both pages.")
            wait.until(lambda _: len(rows()) == 3)
            assert [r.get("title") for r in rows()[1:]] == ["First chat", "Second chat"]
            print("PASS The panel enabled Add current project and read both pages of the active project.", flush=True)
            driver.switch_to.window(next(handle for handle in driver.window_handles if handle != original))
            target = driver.find_element(By.ID, "nested")
            if firefox:
                common["click_context_command"](driver, "Add project to batch", target)
                WebDriverWait(driver, 10).until(lambda _: len(project_requests) == 3)
            else:
                common["ActionChains"](driver).context_click(target).perform()
                subprocess.run(["xdotool", "key", "Escape"], check=True, timeout=5)
            assert driver.current_url == "https://chatgpt.com" + home
            driver.switch_to.window(original)
            if firefox:
                wait.until(lambda _: len(rows()) == 4)
                assert rows()[-1] == {"url": "https://chatgpt.com/c/third", "title": "Third chat"}
                print("PASS The Firefox menu added the other project once without expanding it.", flush=True)
            else:
                clicked = run("""
                    return browser.tabs.sendMessage(arguments[0], {method:"content.projectTarget", consume:true}, {frameId:0});
                """, project_tab)
                assert clicked["id"] == sidebar_project, clicked
                print("PASS Chrome identified the collapsed project from a right-click on its nested label.", flush=True)
            assert not opened and not reads and not deleted and not controls() and not list(downloads.glob("*.html"))
            run("return browser.tabs.remove(arguments[0])", project_tab)
            wait.until(lambda _: run("return view().querySelector('#addCurrentProject').disabled"))
            run("return browser.storage.local.set({batchUrls: arguments[0]})", rows()[:1])
            wait.until(lambda _: run("return view().querySelectorAll('.result-url-title').length == 1"))

        try:
            click("open")
            assert run("const c = view().querySelector('#chatDeletion'); return !c.checked && !c.parentElement.hidden")
            run("view().querySelector('#chatDeletion').click()")
            wait.until(lambda _: run("return browser.storage.local.get('chatDeletion').then(s=>s.chatDeletion)"))
            batch()
            check_projects()
            assert not controls() and not run("return !!batchButton()")
            run("""
                const doc = view();
                for (const address of arguments[0]) {
                    doc.querySelector("#addUrlInput").value = address;
                    doc.querySelector("#addUrlForm").onsubmit();
                }
            """, ["https://chatgpt.com" + path + ("?group=first" if i < 3 else "") for i, path in enumerate(paths)])
            wait.until(lambda _: run("return view().querySelectorAll('.result-url-title').length == 6"))
            run("view().querySelector('#saveUrlsButton').click()")
            wait.until(lambda _: len(list(downloads.glob("*.html"))) == 5)
            driver.switch_to.window(original)
            wait.until(lambda _: controls() == 5)
            assert "Delete from ChatGPT" not in run("return document.body.innerText")
            assert "Delete Saved ChatGPT Chats" not in run("return document.body.innerText")
            run("panelView().document.querySelector('#tab-pendings').click()")
            wait.until(lambda _: run("return !!view()?.querySelector('#resultsTable')"))
            batch()
            assert controls() == 5
            print("PASS The panel kept five saves across view changes. The full tab and old save offer no deletion.", flush=True)
            for path in downloads.glob("*.html"):
                path.unlink()
            run("view().querySelector('.batch-actions button:last-child').click()")
            assert run("return view().querySelectorAll('#confirmDeletion li').length == 1")
            run("view().querySelector('#confirmDeletion button').click()")
            wait.until(lambda _: run("return !view().querySelector('#confirmDeletion')"))
            assert not deleted
            run("""
                view().querySelector("#filterButton").click();
                const filter = view().querySelector("#filterInput");
                filter.value = "group=first";
                filter.oninput();
                batchButton().click();
            """)
            assert run("return view().querySelectorAll('#confirmDeletion li').length") == 3
            visits = list(opened)
            run("view().querySelector('#confirmChatDeletion').click()")
            wait.until(lambda _: rows()[3].get("lastDeletion") == "deleted")
            assert [r["lastDeletion"] for r in rows()[1:4]] == ["failed", "unknown", "deleted"]
            assert deleted == [endpoint + name for name in ids[:3]]
            assert not reads and visits == opened
            print("PASS Rejection, lost reply and success in order. No chat reads or file checks.", flush=True)
            run("view().querySelector('#filterButton').click()")
            wait.until(lambda _: controls() == 2)
            run("batchButton().click();view().querySelector('#confirmChatDeletion').click()")
            assert held.wait(10)
            click("close")
            WebDriverWait(driver, 5).until(lambda _: rows()[4].get("lastDeletion") == "unknown")
            release.set()
            click("open")
            batch()
            assert not controls() and not run("return !!batchButton()")
            assert rows()[4].get("lastDeletion") == "unknown" and "lastDeletion" not in rows()[5]
            assert deleted == [endpoint + name for name in ids[:4]]
            assert not reads and visits == opened
            print("PASS Closing the panel prevented the fifth request. Reopening kept the fourth result unknown and the list without deletion controls.", flush=True)
        except Exception:
            print("Fixture activity", opened, sessions, reads, deleted, project_requests, flush=True)
            driver.switch_to.window(original)
            print("Batch rows", rows(), flush=True)
            print(run("return [window.panelError, view()?.body?.innerText, document.body.innerText]"), flush=True)
            print(run("""
                const panel = panelView();
                if (!panel) return "The panel is closed.";
                const api = panel.chrome?.sidePanel ? panel.chrome : panel.browser;
                return Promise.all([
                    panel === panel.top, api.tabs.getCurrent().then(tab => tab?.id),
                    api.windows.getCurrent().then(w => w.id), view()?.defaultView?.frameElement?.id,
                    panel.batchPanel?.then(session => session ? "Session present" : "No session", String)
                ]);
            """), flush=True)
            raise


if __name__ == "__main__":
    main()
