"""Verify an offline conversation with a reference-only prompt and inactive controls in Firefox."""

import runpy
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

debug = runpy.run_path(str(Path(__file__).with_name("firefox-chatgpt-debug.py")))
common = debug["common"]
LABEL = "DIRECTIVE=Example instructions"
URL = "https://example.org/stories/a%20b?issue=4&lang=en#part-2"
HTML = """<!doctype html><meta charset="utf-8"><title>Control capture test</title>
<style>
body { margin: 0; color: #233244; font: 16px/24px sans-serif }
button, .control { display:inline-flex; box-sizing:border-box; align-items:center; gap:5px;
  padding:4px 9px; font:600 14px/20px sans-serif; color:#764010; background:#fff0d6;
  border:2px solid #804000; border-radius:8px; height:36px }
button:disabled { opacity:.2 }
#copy { width:42px; color:#103c72; background:#ecf5ff }
#reference svg { color: #6b298c }
#long-label { display:inline-block; max-width:9rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.turn-action-controls { display: flex; gap: 5px }
</style>
<header><button>Outside the conversation</button></header>
<p id="menu-target">Test debug mode</p>
<main data-slot="conversation"><div role="region" data-app-action-timeline-scroll style="height:600px;overflow:auto">
<div data-turn-key="first"><div data-talvt-turn-state="complete">
 <div data-chatgpt-search-unit-key="a:0:user" data-chatgpt-search-message-ids="a">
  <div data-content-search-unit-key="a:0:user"><div data-user-message-bubble="true" data-user-message-has-prompt="true">
   <div data-markdown-text-tone="user-message"><p><button id="reference" aria-busy="false" aria-label="DIRECTIVE=Example instructions"
     data-prompt-link-href="chatgpt-library-file://fixture-private-target" data-prompt-link-label="DIRECTIVE=Example instructions"
     onclick="window.activated=true"><svg data-user-message-file-icon="" aria-hidden="true" width="12" height="14" viewBox="0 0 12 14">
     <path fill="currentColor" d="M1 1h10v12H1z"/></svg><span>DIRECTIVE=Example instructions</span></button></p></div>
  </div><div data-markdown-copy="exclude"><button id="copy" aria-label="Copy prompt"><span aria-hidden="true"><svg width="12" height="13">
   <path fill="currentColor" d="M1 1h10v10H1z"/></svg></span></button></div></div>
 </div>
 <div><button data-turn-disclosure-button aria-expanded="false">Inspect activity</button>
  <form><textarea>Unsent edit</textarea><button>Discard draft</button></form></div>
 <div data-chatgpt-search-unit-key="b:0:assistant" data-chatgpt-search-message-ids="b">
  <div data-response-body><p>First reply with a <a href="/reference">citation</a>.</p></div>
 </div>
 <div class="turn-action-controls" data-markdown-copy="exclude">
  <button data-testid="copy-turn-action-button" id="answer-copy" aria-busy="true">Copy reply</button>
  <button><svg aria-hidden="true" width="16" height="16"><use href="/icons.svg#speaker"/></svg>Read aloud</button>
  <button id="future" aria-haspopup="menu">New command</button>
 </div>
</div></div>
<div data-turn-key="second">
 <div data-chatgpt-search-unit-key="c:0:user"><div data-user-message-bubble>
   <p>Read <button data-prompt-link-label="Example file" data-prompt-link-href="chatgpt-library-file://example">Example file</button> and <button>Example note</button>.</p>
   <div role="toolbar" data-markdown-copy="exclude"><button data-prompt-link-label="Reference label"></button></div>
   <div data-message-content-controls><a role="button" href="/erase" tabindex="0" onclick="window.activated=true">Edit</a></div>
 </div></div>
 <div data-chatgpt-search-unit-key="d:0:assistant"><div data-response-body>
   <div role="toolbar"><div role="button" class="control" id="reaction" tabindex="0"><a href="/feedback" accesskey="a">Feedback</a></div></div>
   <form action="/submit"><input type="hidden" value="hidden-sentinel"><label for="option">Option</label>
    <input type="checkbox" id="option" checked><input type="submit" value="Send">
    <select><option>Unused choice</option><option selected>Selected choice</option></select>
    <input type="password" value="password-sentinel"></form>
   <details><summary>More info</summary>Collapsed text</details>
   <button hidden>Hidden button</button><button style="display:none">Hidden button</button>
   <p>End of conversation.</p></div></div>
</div>
<div data-turn-key="third">
 <div data-chatgpt-search-unit-key="e:0:user"><div data-user-message-bubble>
   <p><a id="url-only" href="https://example.org/private-destination" aria-hidden="true"><span>https://example.org/stories/a%20b</span>?issue=4&amp;lang=en#part-2</a></p>
 </div></div>
 <div data-chatgpt-search-unit-key="f:0:assistant"><div data-response-body><p>Another reply.</p></div></div>
</div>
<div data-turn-key="fourth">
 <div data-chatgpt-search-unit-key="g:0:user"><div data-user-message-bubble>
   <p>Read <a id="named-link" href="/private-destination"><strong>my story</strong></a> or paste <span aria-hidden="true">https://example.org/stories/a%20b?issue=4&amp;lang=en#part-2</span>.</p>
   <p><button id="linked-button" data-prompt-link-href="https://example.org/private-destination"
       data-prompt-link-label="https://example.org/stories/a%20b?issue=4&amp;lang=en#part-2"><span id="long-label"
       data-d-truncate="true">https://example.org/…#part-2</span></button></p>
   <p><button id="icon-only" data-prompt-link-href="https://example.org/private-destination" data-prompt-link-label="Read the text">
      <svg width="12" height="12" aria-hidden="true"><title>Website icon</title><path d="M1 1h10v10H1z"/></svg></button></p>
 </div></div>
 <div data-chatgpt-search-unit-key="h:0:assistant"><div data-response-body>Last reply.</div></div>
</div></div></main><footer><textarea>Unsent draft</textarea></footer>"""


def measure(driver):
    return driver.execute_script("""
        return ["reference","copy","answer-copy","reaction","future"].map(id => {
            const node = document.getElementById(id);
            if (!node) return [id, "missing"];
            const style = getComputedStyle(node), box = node.getBoundingClientRect();
            const icon = node.querySelector("svg path");
            return [id, node.innerText.trim(), box.width, box.height, style.color, style.backgroundColor, style.opacity,
                    style.borderTop, style.borderRadius, style.fontWeight, icon && getComputedStyle(icon).fill];
        });
    """)


def main():
    package = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        path = root / "test.html"
        path.write_text(HTML)
        downloads = root / "downloads"
        downloads.mkdir()
        resources = {
            "/icons.svg": ("image/svg+xml", b'<svg xmlns="http://www.w3.org/2000/svg"><symbol id="speaker" viewBox="0 0 16 16"><path d="M1 1h14v14H1z"/></symbol></svg>')
        }
        with common["start_server"](root, path, resources) as server, common["start_browser"](downloads) as driver:
            driver.install_web_extension(str(package), permanent=False)
            driver.get(f"https://chatgpt.com:{server.server_port}" + common["CHAT"])
            expected = measure(driver)
            debug["start"](driver)
            debug["permission_prompt"](driver, False)

            def saved_or_paused(browser):
                if browser.find_elements(By.CSS_SELECTOR, "singlefile-conversation-debug"):
                    reason = debug["panel"](browser).find_element(By.CSS_SELECTOR, "strong + div").text
                    raise AssertionError("Unexpected debug pause. " + reason)
                return list(downloads.glob("*.html"))

            wait = WebDriverWait(driver, 60)
            wait.until(saved_or_paused)
            filename = common["wait_for_file"](driver, downloads, set(), wait, "reference-only prompt")
        with common["start_browser"](downloads) as reader:
            with reader.context("chrome"):
                reader.execute_script("Services.io.offline = true")
            reader.get(filename.as_uri())
            rows = reader.find_elements(By.CSS_SELECTOR, "article[data-message-author-role]")
            assert len(rows) == 8, [row.text for row in rows]
            assert rows[0].text.strip() == LABEL, rows[0].text
            assert rows[1].text.index("Inspect activity") < rows[1].text.index("First reply") < rows[1].text.index("Copy reply")
            assert "Read aloud" in rows[1].text and "New command" in rows[1].text
            assert rows[2].find_element(By.TAG_NAME, "p").get_property("innerText") == "Read Example file and Example note."
            assert "Edit" in rows[2].text and "Reference label" in rows[2].text
            for label in ["Feedback", "Option", "Send", "Selected choice", "More info", "End of conversation."]:
                assert label in rows[3].text, (label, rows[3].text)
            assert rows[4].get_property("innerText").strip() == URL, rows[4].text
            assert rows[6].find_element(By.TAG_NAME, "p").get_property("innerText") == "Read my story or paste " + URL + "."
            assert rows[6].find_element(By.CSS_SELECTOR, "#named-link strong").text == "my story"
            assert rows[6].find_element(By.ID, "linked-button").get_property("innerText").strip() == URL
            assert rows[6].find_element(By.ID, "icon-only").get_property("innerText").strip().endswith("Read the text")
            assert reader.execute_script("""
                const label = document.getElementById("long-label");
                return label.scrollWidth <= label.clientWidth + 1 && label.scrollHeight <= label.clientHeight + 1;
            """), "The saved conversation truncated the end of the URL."
            assert not reader.find_elements(By.CSS_SELECTOR, "footer[data-capture-warnings],button,form,select,textarea,summary,[role=button],[onclick],[accesskey],input:not([inert])")
            assert reader.execute_script("return Array.from(document.querySelectorAll('article a[href]'), a => a.pathname)") == ["/reference"]
            assert reader.execute_script("return document.querySelectorAll('article svg').length") == 4
            assert reader.execute_script("return document.querySelector('article use').getBBox().width > 0")
            assert reader.execute_script("return document.querySelector('input[type=checkbox]').checked")
            for excluded in ["fixture-private-target", "private-destination", "hidden-sentinel", "password-sentinel", "Outside the conversation",
                             "Unsent draft", "Unsent edit", "Discard draft", "Hidden button", "Unused choice", "Collapsed text"]:
                assert excluded not in reader.page_source, excluded
            actual = measure(reader)
            assert actual == expected, [(a, b) for a, b in zip(expected, actual) if a != b]
            start = reader.current_url
            for name in ["reference", "copy", "answer-copy", "reaction", "future", "url-only", "named-link", "linked-button"]:
                reader.find_element(By.ID, name).click()
            assert reader.current_url == start and not reader.execute_script("return window.activated || !!document.activeElement.closest('article')")
            print("PASS literal URLs, linked labels, mixed prompts, adjacent controls, icon colors, dimensions and inactive clicks offline")


if __name__ == "__main__":
    main()
