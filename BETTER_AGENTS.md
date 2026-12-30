In this file, the agents must maintain the change history, record the decisions made, keep an up-to-date map of all repository files explaining their purpose, explain the directives to be followed, and document how new decisions translate into new or updated directives and files. This documentation file can grow as much as convenience requires. At the same time, information about old decisions, functionalities, or actions that are no longer applicable and whose interest has become only historic may be erased.

# Llaquet Single File maintenance guide

Alfredo Llaquet-Alsina's Firefox and Chrome fork of Gildas Lormeau's SingleFile saves a conversation from the ChatGPT web interface as one readable HTML document. Installation and use are covered in [the README](README.md). Packaging is covered in [the build guide](README-BUILD.md).

- [Working directives](#working-directives)
- [Capture architecture](#capture-architecture)
- [Decisions and change history](#decisions-and-change-history)
- [Verification](#verification)
- [Repository file map](#repository-file-map)

## Version 1.51.1.1, December 30, 2026

[SingleFile 1.51.1](https://github.com/gildas-lormeau/SingleFile/commit/4a923aacd9088895017948a164ab19c42f825674) brings 22 commits and [SingleFile-MV3 1.51.1](https://github.com/gildas-lormeau/SingleFile-MV3/commit/59df45dcb8c6d9984c73f8765e02a596345aaadd) brings 14. Both use single-file-core 1.37.1. The fork keeps modern-screenshot 4.7.0. Neither upstream changed the 19 translation catalogs since 1.50.0. The fork keeps its own translations, extension identities, shortcuts, conversation collector, batch reports and destination choices.

Firefox can pass a typed array of bytes between frames. Chrome’s JSON messages need an ordinary array for the same bytes. The shared request handler chooses the format before sending the response. The receiver joins the blocks once. When a change affects image transfers, send the same bytes through both browsers’ message formats and compare the results with the original.

Automatic saves can start once the browser has parsed the document and the 30-second wait for remaining resources has expired. If a save fails, the extension reports the error. A canceled or skipped download or a rejected upload must leave both proof services untouched. The fork still reports upload errors to the caller and carries the proof settings and diagnostics through the final message.

The Firefox upgrade test now uses the original SingleFile 1.51.1. The companion suite at [84a26eb](https://github.com/gildas-lormeau/single-file-tests/commit/84a26eb5472baf8bd3dd446286c0ab2080511850) covers slash replacement in file name templates. Both browsers include Italian help with the appropriate shortcut and the fork’s available destinations.

**Verification.** Node.js 26.15.1 passed all 268 tests locally. ESLint and the rehearsal of both merges passed. In a separate Debian 13.8 QEMU guest without a desktop, 67 focused tests passed for automatic saves, proof requests, image transfers, package contents and the removal of retired destinations. The release workflow ran its browser tests on GitHub’s machines.

[Release run 32](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/52673162485) passed all 32 jobs on [the merged sources](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/053257584681caadf2b450abd9d0502ca7f9514f). Node.js 26.15.0 passed all 268 tests. The source ZIP reproduced every file in both browser packages. The 147 Firefox files, 148 Chrome files and 411 source files matched the local build and source byte for byte. All three packages exclude the project’s GitHub documentation.

Firefox 162.0.2 passed all 303 companion tests from the ZIP and all 303 again from the unpacked extension. The upgrade from 1.50.0.2 kept the fork’s settings and keyboard shortcut separate from those of SingleFile 1.51.1. Firefox and Chrome 159.0.8154.58 both restored controls after the progress tab closed during a pause, preserved all twelve pictures in the gallery and reopened both 24-message conversations and a regular page offline. The browser checks used simulated conversations. Both browsers saved each of two 500-message conversations in order. At most six messages were present at once in the first test and eight in the second.

Both upstream commits are ancestors of [the download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/e9cfbe38b4883f7115865a8fdf70196aec603472). The three versioned ZIPs and both sets of unversioned copies matched the packages from run 32.

| Package | SHA-256 |
| --- | --- |
| Firefox | `659d281f02bff5feaaacbf338f0de51700f39497cd378689ee313cde7fa727f2` |
| Chrome | `8296018f3fee358d449dd56c47d273340ce375a0c1d4e307d64afdbd735a5bb8` |
| Source | `5a909a95f451683ea47824b4892d5555eb95d31d2eea028fe55094801c4234b6` |

**Debian desktop verification.** The published ZIPs matched the checksums above in the standard Debian 13.8 QEMU guest. Firefox 162.0.2 and Chrome for Testing 159.0.8154.112 ran in visible X11 windows. The tests used simulated conversations on a local server. To open Firefox on the desktop, remove the `-headless` argument from a temporary copy of `test/firefox-chatgpt.py`. Use the published extensions unchanged.

Both browsers passed `test/batch-save.py`. The two 24-message conversations and a regular page reopened offline. All twelve gallery pictures matched the original bytes. Both browsers handled pauses, redirects and cancellation correctly. Ctrl+Alt+E in Firefox and Ctrl+Shift+E in Chrome saved all 24 messages in order even though the page loaded at most six at once. Both browsers restored the reading position, saved only the selected text when a selection was active and preserved the image and nested frame text on an ordinary page.

**Open issue with embedded charts.** Run `test/firefox-chatgpt.py` with the browser ZIP followed by `shortcut-window shortcut-selection ordinary renderer-content`. Set `SINGLEFILE_TEST_BROWSER=chrome` for Chrome. Repeat `renderer-content` alone in a fresh profile. The test compares four colors in each embedded PNG with the expected colors and with the offline display. It also checks that a frame that never draws a chart gets an unavailable notice.

| Browser | First chart test | Second test | Third test |
| --- | --- | --- | --- |
| Firefox | Faded first chart | Passed | Faded first chart |
| Chrome | Gray background in place of the first chart | Missing warning at the end of the document. The test stopped before checking the colors. | First chart marked unavailable, a second chart saved at reduced opacity and a gray image in place of the unavailable notice for the empty frame |

The test page displays the first chart in a frame with 12.5% opacity. The archive should contain the original colors. Its first color should be `#1c162f`. On the first run, Firefox stored `#b8bcc4` and Chrome stored `#d0d5db`. The offline display matched the pixels already stored in the PNG. The second and third Firefox tests ran in the same fresh profile. The two Chrome repeats each used a fresh profile. On the same desktop, both [version 1.50.0.2 packages](https://github.com/AlfredoLlaquet/Llaquet-Single-File/tree/08a2464728d7ce644220ad0289569b702a176546/downloads) saved a faded first chart.

## Version 1.50.0.2, December 30, 2026

Each URL batch has a progress tab. The extension records the results and times with the matching rows in the regular or private list. A progress tab can send controls only for its own batch. The side panel retains control of any deletion session. When a temporary tab closes, the extension returns to the matching report if the temporary tab was active.

The conversation collector starts at most three picture requests at once, releases temporary image URLs before conversion and clears the capture state after each save. An image waiting in the queue has its own time allowance when its request starts. The installation ZIPs contain only the reviewed runtime paths and required notices. The source ZIP carries the build inputs and tests.

**Verification.** Node.js 26.15.1 passed 231 tests, ESLint, the upstream merge rehearsal and a rebuild from the source ZIP. The rebuilt installation files matched byte for byte. Firefox had 146 files and Chrome had 147. Neither package picked up a stray test file. Omitting the progress page stopped the build. With a dummy store key, only the Firefox background script changed.

On the Debian 13 desktop, Firefox 162.0.2 and Chrome for Testing 159.0.8154.112 preserved a paused batch after closing and reopening the report. Both browsers left an existing tab alone, kept failed entries available for review, continued after a redirect, and reopened both 24-message conversations and a regular page offline. All twelve pictures in the gallery check matched their originals.

The separate Chrome memory test used a fresh profile for each run. A gallery containing 100 distinct 1920 × 1080 PNGs produced a 28,567,346-byte HTML file alone and after 15 earlier conversation saves. All pictures matched the original bytes in order in all three runs. The highest samples were 864 MiB for the standalone save and 738 MiB for each of the two batch runs. In the last run, the combined proportional memory use of Chrome and its driver was 560 MiB when the fifteenth download appeared, 738 MiB six seconds after the final download, 568 MiB after 30 seconds and 569 MiB after a minute. Only the report and the original list remained in that window. The test guest had 1,920 MiB of RAM. These measurements include the browser’s own allocations and depend on its caching and cleanup decisions.

[Release run 31](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/52667603576) passed all 32 jobs on [the tested revision](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/a0bfed58aa53d2bf7473156f1f2ff7f7b865e70f). Node.js 26.15.0 passed all 231 tests. The source ZIP reproduced both extensions byte for byte. Firefox 162.0.2 passed all 302 companion tests with the packaged extension and again with the unpacked extension. Upgrading from 1.50.0.1 kept the fork’s settings and shortcuts independent of SingleFile’s.

Firefox and Chrome 159.0.8154.58 each saved two simulated 500-message conversations in order. In both browsers, closing and reopening the progress tab preserved the paused batch and its controls. The gallery download preserved all twelve original pictures. The deletion tests used invented chats on a local server.

Both upstream commits are ancestors of [the download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/08a2464728d7ce644220ad0289569b702a176546). All nine download paths matched the three packages from run 31. The 146 files in the Firefox ZIP and the 147 files in the Chrome ZIP matched their respective installation lists exactly. All three ZIPs exclude the project’s GitHub documentation.

| Package | SHA-256 |
| --- | --- |
| Firefox | `d85442684aa6b1a9ae22358b3b21590760f349da983fe583862658b44557347f` |
| Chrome | `243a0ba148a2829f379f61fb1a39e04c4b793fe9e4a1e21c55c26839e8604cca` |
| Source | `2bac9f4b942fe78c81c579b66d0cc304e98233eb340fa3f649440f8012f3737e` |

## Version 1.50.0.1, December 27, 2026

The Firefox merge brings in 18 commits through [SingleFile 1.50.0](https://github.com/gildas-lormeau/SingleFile/commit/9d7596289972e5e335d69ad86a5361d783b0840c). The root manifest and npm records retain the fork’s identity and the screenshot library. Rollup rebuilt the four conflicting JavaScript files from source with single-file-core 1.36.0. The shared startup script also tolerates an empty document while the browser is still loading a local archive.

The Chrome update incorporates 14 commits through [SingleFile-MV3 1.50.0](https://github.com/gildas-lormeau/SingleFile-MV3/commit/c979948b43282b21e8f5faccf5fafad25d1318a6). The Chrome manifest keeps the fork’s commands and permissions. Both browser versions are 1.50.0.1. The two releases use the same capture engine and integrity record. Neither changed any translation keys. All 19 shared catalogs match the previous fork, including 839 differences from each upstream catalog set.

| Files | Responsibilities in 1.50.0.1 |
| --- | --- |
| `src/core/bg/bootstrap.js`, `src/core/bg/autosave.js`, `src/core/content/content-bootstrap.js` | Keep track of Firefox containers, read the type of automatically saved images, recognize local archives and reopen the editor after a document replacement. |
| `src/lib/single-file/fetch/content/content-fetch.js`, the Firefox and Chrome copies of `src/lib/single-file/fetch/bg/fetch.js` and `chrome/src/core/bg/offscreen-document.js` | Carry the capture engine’s cookie choice through background requests and omit cookies for isolated tabs. |
| Both copies of `src/core/bg/editor.js`, `src/ui/bg/ui-editor.js` and `src/ui/content/content-ui-editor-web.js` | Save the editor’s data before navigating and check which window sent each message. |
| `src/ui/pages/viewer.html`, `help.html` and `help_zh_CN.html` | Load the browser compatibility script before the page modules. |
| `test/check-firefox.sh`, `.github/workflows/ci.yml` and `README-BUILD.md` | Use the same companion tests for the packaged and unpacked extensions. Check the original Firefox version alongside the fork. Verify both histories before publishing the downloads. |

On the Debian 13 QEMU desktop, Node.js 26.15.1 passed all 32 focused checks for the two packages, browser compatibility, request handling and removed services. ESLint passed. The browser checks use simulated conversations and a local server.

[Run 29](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/52121662429) passed all 226 Node.js tests, rebuilt the browser packages from source and passed all 12 Chrome jobs. Both Firefox builds saved the two batch URLs in order. The next check timed out waiting for a new archive tab. The unpacked test had timed out once before in run 18. The precise cause is unknown.

The fork restores saved rows after the batch page loads and adds a summary above the archive button. The updated `test/upstream-batch-retention.patch` waits for both **Added to archive** results on the reopened page before clicking the button. The test still requires a new tab within 15 seconds. It also checks that only one tab opened and that both page titles appear in the right order. The extension code is unchanged.

[Release run 30](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/52123251015) passed all 32 jobs on [the tested revision](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/aedd91fa23fa8708d6ed3d89cce6a552c49eda3d). All 226 Node.js tests passed, and the source ZIP reproduced every file in both browser packages. Firefox 162.0.2 passed all 302 companion tests on the packaged extension and again on the unpacked extension. The archive button check took 0.6 seconds in each build. Upgrading from 1.48.0.13 kept the fork’s settings and shortcuts independent of SingleFile’s. Chrome 159.0.8154.58 displayed ordinary and compressed pages in its viewer with scripts inactive.

Both browsers saved all 500 messages in order in each of two simulated conversations. They preserved all twelve original images in a batch and reopened both chats and the ordinary page offline. The project and deletion checks used invented data on a local server.

The [Chrome merge](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/f5056df20cb280c06e1d06e3a1d1c617b72b9578) added the reviewed upstream history without changing any files. Both 1.50.0 releases are ancestors of the [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/b896c5a4da016f902b6af490e166c498946a55fd). The three versioned ZIPs and both sets of unversioned copies matched the build.

| Package | SHA-256 |
| --- | --- |
| Firefox | `b5ce3e216c028b0e1523a68704633f2aaf6c012743c1fb53c0b03e460841f722` |
| Chrome | `3386314a542809002d0ceebd896fd157e8b926e5a91765bc9fd504c19b76bf94` |
| Source | `37fceb5ee79bc5ff18276a0969113705ab78492785781cde32fbab8f7240d143` |

## Version 1.48.0.13, December 23, 2026

Both browsers keep **Add current project** in the side panel. Only Firefox offers **Add project to batch** on a ChatGPT sidebar row. Chrome could not reliably display the command when the menu opened, so its extension leaves right-clicks on project rows to the page and the browser.

| Files | Responsibilities |
| --- | --- |
| `src/core/common/project-menu.js` and `chrome/src/core/common/project-menu.js` | Select the Firefox or Chrome behavior at build time. |
| `src/core/content/content-bootstrap.js`, `src/core/content/chatgpt-project.js`, `src/ui/bg/index.js`, `src/ui/bg/ui-menus.js`, `chrome/assemble.mjs` | Keep sidebar listeners, menu messages, menu commands and the corresponding label out of the compiled Chrome extension. |
| `README.md`, `README-BUILD.md`, `src/ui/pages/help.html` | Explain where each browser offers project import and how the browser tests exercise it. |
| `screenshots/Llaquet-SingleFile-` with the names `FirefoxAddChatsInProject`, `BatchDeleteChats` and `BatchDeletingChats` | Each WebP is the original screenshot. The corresponding SVG adds a border for the README. |
| `test/browser-packages.test.js`, `test/check-firefox.sh`, `test/chat-deletion.py` | Check the packaged commands and test the side panel in both browsers, the native Firefox menu and the page’s own right-click handler in Chrome. |

All 210 local Node.js tests and the JavaScript style checks passed. The README preview kept the three screenshots at 550, 360 and 360 pixels on a wide page and reduced each to 312 pixels on a 360-pixel screen.

[Release run 28](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51439951004) passed on [revision 91bbf5b](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/91bbf5ba0e0bb7a7aefdf0d5c8301fd01d9e880a). The source ZIP reproduced every file in both browser packages. Firefox 162.0.2 and Chrome 159.0.8154.58 each imported two pages of chats from the active project through the side panel. Firefox added a second project once without expanding it. Chrome let the page handle the right-click and added no chats. Both browsers passed the save and deletion checks using simulated chats on a local server.

All nine paths in the [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/5790d2501bf85b1092a554299974a35e163ea7b3) matched the release checksums. Each archive included the three original screenshots and their bordered versions.

| Package | SHA-256 |
| --- | --- |
| firefox | `8e16324426ed8dd863e7f4090e04f9ed0f40e4f1c86fa87417c081413d9d8bfe` |
| chrome | `ec298516ebdc44ced73c5fe80b3cd5361704e06afc6568cd899297dbf84bf57d` |
| source | `10dd9ab5225406d28e219f4f7738b504475c9e557f4f713c1b3d9e965d410e98` |

## Version 1.48.0.12, December 23, 2026

The side panel adds the active ChatGPT project. The browser’s context menu adds the project whose sidebar row received the right-click. Both commands collect conversations without launching a save or granting deletion permission.

| Files | Responsibilities |
| --- | --- |
| `src/core/content/chatgpt-project.js`, `content-bootstrap.js` | Recognize project home addresses, prepare the browser menu and remember the clicked row independently of pointer movement. |
| `src/ui/bg/ui-menus.js`, `index.js` | Handle menu visibility and retrieve the clicked project from the top frame of the originating tab. |
| `src/ui/pages/batch-save-urls.html`, `src/ui/bg/ui-batch-save-urls.js`, `_locales/en/messages.json` | Enable the side panel button as the active tab changes and report additions. |
| `src/core/bg/chatgpt-request.js`, `batch-urls.js` | Request each page with the signed-in session. Merge titles and addresses by conversation ID while preserving saved rows. Stop on repeated cursors, retain partial results and allow another import. |
| `test/batch-urls.test.js`, `test/chat-deletion.py` | Check pagination, aliases, interrupted imports and both ways to choose a project against invented data. |

**Verification.** All 209 local Node.js checks passed after rebuilding the Chrome package. [Release run 27](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51416511084) passed on [revision 9ba7e75](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/9ba7e75077b36cd4cabc14acaeca58a1255d2811). The source ZIP reproduced both browser packages. Firefox 162.0.2 and Chrome 159.0.8154.58 each read two pages from a simulated project through the side panel without opening or saving a chat. Firefox selected the menu command on a collapsed second project and skipped the duplicate conversation. Chrome verified which project the nested label identified without activating the menu command. Both browsers passed the separate save and deletion checks. The tests used a local HTTPS server and no live account.

All nine paths in the [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/2228afebbc08635f280f6ca6a598eba399bd3a82) matched the release checksums. The versioned downloads contain the project commands and the new README section.

| Package | SHA-256 |
| --- | --- |
| firefox | `32cacc62ca84306b8b5d5880df5ad59a6b04c0285269c23fdba48b233dd59c44` |
| chrome | `1b9b9be813f0b8c7711a36e64f3111684621b1560d5387d2391923bad63c17b8` |
| source | `29ca6f0bd480b8f055430a2d5960519f08872aa53892eeedf7ce861f98eb4d20` |

## Version 1.48.0.11, December 23, 2026

Only the side panel that started a batch can delete chats it saved. The panel retains the batch identifiers in memory across changes of view. A new panel starts empty. Existing rows, download records, retries in a reopened window and old deletion results cannot restore permission. Closing the panel stops the queue. Saving continues independently.

| Files | Responsibilities |
| --- | --- |
| `src/ui/pages/panel.html`, `src/ui/bg/panel-deletion.js` | Own the queue in the panel document and end its session on closure. A browser tab loading the same address has no session. |
| `src/core/bg/batch-urls.js`, `src/ui/bg/index.js` | Return the new batch identifier to its caller and record results against the matching save. The background handles no deletion commands. |
| `src/core/bg/batch-deletion.js`, `src/core/bg/chatgpt-request.js` | Run in the panel. Group addresses by conversation, use the signed-in session and submit one DELETE per identifier. Continue after rejected or unanswered requests. |
| `src/ui/bg/batch-controls.js`, `ui-batch-save-urls.js`, `ui-pendings.js`, `chat-deletion-setting.js`, `src/ui/pages/options.html` | Provide the local setting, confirmation, filtered selection and queue controls exclusively in the panel. Share save controls and recorded outcomes across views. |
| `src/core/content/content-bootstrap.js`, `content.js`, `chatgpt-conversation.js`, `src/core/bg/business.js`, both browsers’ `downloads.js` | Remove the website deletion command and last-message record. The save process still checks the finished HTML and can recover an interrupted download. |
| `test/batch-urls.test.js`, `test/chatgpt-recovery.test.js`, `test/chat-deletion.py`, `test/batch-save.py` | Exercise batch ownership, simulated API responses, panel closure and save history. Use isolated profiles and invented conversations. |
| `README.md`, `README-BUILD.md`, `privacy.md`, `src/ui/pages/help.html` | Explain panel lifetime, deletion results, data handling and the packaged browser checks. |

The opt-in starts disabled. Confirming a selection submits it without reading the conversations, checking local files, requesting file deletion or opening website menus. The panel keeps credentials in memory for the operation. A private window without access to its own signed-in session cannot use regular cookies. An unanswered request is recorded as unknown. Do not retry it.

**Package verification.** [Run 23](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51322603446) and [run 24](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51323258591) passed the build, source comparison and Firefox checks. Chrome did not display the deletion setting. Both browsers now initialize the session in the shared panel page before loading Settings. [Run 25](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51324169776) passed Firefox and sent exactly four requests in Chrome. The panel now records an unknown result as each request leaves and replaces it on receipt of a reply. The browser test waits for Settings to finish opening and checks the interrupted result after reopening.

[Run 26](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51325487369) passed on [revision 8456e77](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/8456e77eb3d063cd597b90e59031880198e2520a). All 21 focused Node.js tests passed locally and on GitHub. A separate local simulation submitted 1,000 addresses for 500 conversations. The panel issued 500 deletion requests and recorded 300 successes, 100 rejections and 100 unknown results. The local environment had no QEMU executable. GitHub tested the packaged extensions in Firefox 162.0.2 and Chrome 159.0.8154.58. Both browsers saved five invented conversations, kept deletion available for those saves across panel views and offered no deletion in the full tab or for an older save. After the test removed the downloaded files, the panel recorded a rejection, a lost reply and a success without opening conversations. Closing the panel during the fourth request prevented the fifth. Reopening the panel restored the list without deletion controls and retained the fourth outcome as unknown.

The source ZIP reproduced every file in both browser packages. All nine paths in the [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/f1678b81e5ca32a2f65f42c7122ed7d1f7b7f3b3) matched the build.

| Package | SHA-256 |
| --- | --- |
| Chrome | `03e1901f8c045460546cf27a31fdaf35e1ad941c2a26266994100d39e9a8b41b` |
| Firefox | `5ccbc91bbf12f7ac7a0dde41866666fee310a6a9544cb0869b851ae96ad808fc` |
| Source | `ac598227be74e4f4e90224bec7f1eec3fa02ff677fcb7c3a7a65115ed649ff3d` |

## Version 1.48.0.10, December 23, 2026

In 1.48.0.10 the extension accepted a successful HTTP response without requesting the conversation again. When it used the menus, it recorded the final click. Version 1.48.0.11 replaces both the earlier eligibility checks and menu handling.

| Files | Responsibilities |
| --- | --- |
| `src/core/bg/chatgpt-request.js`, `src/core/content/chatgpt-deletion.js` | Accept the direct response or record the final menu click. Keep both file options off. |
| `src/core/bg/batch-deletion.js`, `src/ui/bg/batch-controls.js` | Continue after each individual problem. Report deleted, requested, failed, unknown and skipped outcomes separately. Preserve manual pause, resume and cancellation. |
| `test/batch-urls.test.js`, `test/chatgpt-recovery.test.js`, `test/chat-deletion.py` | Exercise mixed results, interrupted requests, stale server data, unchanged menus and missing downloads using synthetic records. |
| `.github/workflows/ci.yml`, `test/check-firefox.sh`, `README-BUILD.md` | Offer focused deletion checks and the complete suite. Both options rebuild the packages from the source ZIP. Choose the scope for each release. |

[Run 22](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51298915857) passed on [revision 4989671](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/49896718a9b7e36ded52c6631d4b58354c75e75a). All 21 focused Node.js tests passed locally and on GitHub. The local environment had no QEMU executable. GitHub’s release machines ran the packaged browser tests. Firefox 162.0.2 skipped two missing downloads without pausing. Chrome 159.0.8154.58 recorded both menu clicks despite unchanged dialogs, skipped a changed chat, accepted a successful deletion without rereading the chat and kept the downloaded files. The tests used invented conversations only.

The source ZIP reproduced every file in both browser packages. All nine paths in the [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/bc980ad4d1f4a71d60c16117a1f6efb720683af1) matched the release build.

| Package | SHA-256 |
| --- | --- |
| Chrome | `cbda3bb323e9649e9651fe46f4ee6b31cf22963a9cc231d29b35da7e7ef558f2` |
| Firefox | `db00a5b0381d3db528e446eff0e5d886fb0974a6dc7fe8eb927502772b80232e` |
| Source | `53ef7b8e3f919222dde7e698c1e0f760cb434222d8b12becdd766a8bac0461f2` |

## Version 1.48.0.9, December 23, 2026

The picture overlay sat beside a preview button. The four archive parts together matched the complete file’s size and checksum. The Chromium crash code alone does not establish a memory shortage. Preserve the controls, original bytes and independent offline image sources.

| Files | What they do |
| --- | --- |
| `src/core/content/chatgpt-image-layout.js`, `test/batch-save.py` | Measure the preview button’s outer frame and anchor the gradient, Edit and Share inside it. Check the reopened gallery. |
| `src/core/content/chatgpt-attachments.js`, `chatgpt-archive.js` | Limit concurrent large decodes, encode blocks, share byte-identical image data in memory and release the assembly table after verification. |
| `src/core/bg/business.js`, `chatgpt-tasks.js`, `batch-urls.js`, `src/ui/bg/batch-controls.js` | Wait for the previous temporary tab and three more seconds in Chrome. Check a disconnected save before opening one replacement tab with its own attempt identifier. Keep cancellation, pause and ordinary page work independent. |
| `src/core/content/chatgpt-conversation.js`, `src/core/common/download.js`, `chrome/src/core/bg/downloads.js` | Wait for two seconds of stable message identity on Chrome, transfer smaller fallback blocks and avoid a second large Blob when the browser can read the original. |
| `src/core/bg/chatgpt-request.js`, `batch-deletion.js`, `src/core/content/chatgpt-deletion.js` | Verify direct deletion by chat identifier, or locate the current chat title or its exact sidebar row before using the menus. Never select by title. |
| `test/chatgpt-recovery.test.js`, `test/chat-deletion.py` | Check interruptions, exact image comparisons, refusal cases, a local project chat request, two menu layouts and file retention. |

On December 23 the public ChatGPT web client module `412512.2fd86e7553.js` used DELETE on `/backend-api/conversation/id/{conversation_id}`. Only the separate file option supplied `delete_generated_artifacts` and `delete_uploaded_artifacts`. Both file options remain absent from the request.

[Run 19](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51279700014) caught an old assumption in `test/chrome-capture-scripts.test.js`. Its simulated clock now checks the full three-second wait and the existing assertions about closing each temporary tab once. [Run 20](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51280080527) passed the package checks and both browser batch checks on `85e2cd3`. The test page includes an empty, absolutely positioned shopping overlay next to the button. Ignore a zero-size empty overlay when measuring the picture. The updated gallery test includes the empty element and padded toolbar. The Chrome queue test now simulates two disconnections and a late reply. These changes supersede run 20. [Run 21](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51281039637) passed on [revision 95f8bb1](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/95f8bb1907367080420a84e1bb53e1560b4f4f00). All 204 Node.js extension tests passed, including the two simulated tab disconnections. The source ZIP reproduced every file in both browser packages. All twelve Chrome and seventeen Firefox jobs passed after one retry of three Firefox jobs. One machine lost its network connection while installing Firefox. The packaged and unpacked archive tab checks each timed out after 15 seconds and passed in 0.4 seconds on retry with identical packages and time limits. Both groups passed all 109 checks. The reason for the intermittent timeout remains unknown.

Chrome 159 and Firefox 162 each reopened both 500-message layouts in order. Both preserved the twelve original gallery pictures byte for byte and verified the gradient and inactive controls in the reopened document. Chrome checked both menu layouts and the direct project chat request against a local test server. No real account data was deleted. These tests did not reproduce the original FreeBSD crash or measure the browser’s peak memory on that machine.

All nine paths in the [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/e93f6975043deb33beb55205f23e280423f56ad9) matched the release build. The SHA-256 checksums apply to the versioned downloads and both sets of unversioned copies.

| Package | SHA-256 |
| --- | --- |
| Chrome | `04a6156c3cfc34a679949cef4f8a5d4bd7139913844db3966215455f2ab0e4d9` |
| Firefox | `d62a71de5f8cf8f3725215b0861875e9a1561b61fadfdc0b65a6f55099e60ac7` |
| Source | `535f591385030417e79b705ae58766ed893bd246b14de567d40b5915905bcc5b` |

## Version 1.48.0.8, December 23, 2026

A Chromium batch finished with an image warning but wrote only 730 bytes of metadata. The same chat crashed a tab during a manual save. The exact cause is unknown. A single string containing all the embedded pictures can exceed a browser limit. A completed download alone cannot establish that the messages survived.

Keep large images separate from the layout during ordinary HTML saves. Validate the ordered articles after SingleFile finishes and before granting a verified message count. Chrome uses the message count and byte length during recovery of an interrupted save. When the saved document lacks collected messages, fail the save, pause the affected batch and keep the tab open. In a surviving tab, offer a simple recovery copy. Keep recovery data out of extension storage and never treat a recovery copy as a verified download.

The README includes the full BSD first banner above the title, two levels of navigation, the capture illustration after the opening paragraph and centered illustrations with a gray border. Keep the menu at 550 pixels. The three SVG frames embed the original WebP data. Each illustration links to its original.

| File | Purpose |
| --- | --- |
| `src/core/content/chatgpt-archive.js` | Keeps picture data and long text blocks separate, verifies the processed messages, assembles one HTML file and retains a temporary recovery copy. |
| `src/core/common/html-transfer.js` | Decodes bounded UTF-8 fragments across character boundaries and checks the byte count at each handoff. |
| `test/chatgpt-archive.test.js` | Checks rejected documents, recovery, Unicode and an assembly larger than a single V8 string. |
| `bsd-first.svg` | Public domain badge from [BSD first](https://github.com/AlfredoLlaquet/bsd-first). It appears in the repository README and is excluded from the three ZIPs. |
| `screenshots/Llaquet-SingleFile-Capturing.svg`, `screenshots/Llaquet-SingleFile-AddCurrentToBatch.svg`, `screenshots/Llaquet-SingleFile-BatchSave.svg` | Frame the progress panel, context menu and batch list for GitHub. |

On the Debian 13 QEMU desktop, Node.js 24.24.0 passed 25 focused checks covering the collector, archive, Chrome transfer and batch controls. The large assembly used 513 references to a one-megabyte synthetic payload. The separate browser test in `test/batch-save.py` compares twelve distinct embedded images byte for byte and opens the file offline. Run the release workflow in both browsers and verify all nine download paths before publication.

[Release check 15](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51262647787) caught an obsolete simulation in `test/download-proof-bom.test.js`. Its substitute for a Blob had neither a byte count nor a slice method. The revised test uses the real Blob implementation, checks the retry byte count and retains the original proof and debug assertions. All twelve tests in that group passed on the Debian QEMU desktop. Repeat the release workflow on the corrected commit.

[Release check 16](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51263023645) passed all 190 Node.js tests and reproduced the packages. The Chrome gallery test expected the original bytes of SVG drawings. The extension saves these as rendered PNGs. Chromium on the Debian QEMU desktop confirmed a 25,091-byte file containing twelve messages and rendered pictures. The revised test uses twelve different 640 × 320 PNGs to exercise ordinary image capture. Wait for the download before switching to the batch list. Switching earlier paused capture on the QEMU desktop. Keep the checks for exact bytes, file size, verified message count and offline display. One Firefox installation lost its network connection and a packaged Firefox archive test timed out opening the archive. Repeat the full workflow and check both before release.

[Release check 17](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51264352097) tested [the corrected gallery](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/fe7940fb9e966636f2bc75ab993cdd988af6b8af). Chrome preserved all twelve original PNGs, reopened the chats offline and paused the batch on a redirect. The coordinator stopped the superseded run after that check to free the machines for the debug fix.

The Firefox debug check in run 16 exposed a second stop after the test server refused a WebDAV save. The background sends the error to the tab and waits for Continue. Mark that error as reported when returning it to the caller. Keep the failed batch status and recovery copy, but do not display the diagnostic twice. The Firefox debug test checks that one click leaves the recovery button available. Check the same behavior in both versions of the download module. The fourteen download tests passed locally.

Chromium 156.0.8078.79 on the Debian QEMU desktop saved a 9,845,681-byte HTML file through the batch page. All twelve PNGs matched the original bytes and all twelve messages and pictures reopened offline. The server and conversation were local simulations. Repeat the full release checks with the debug fix before publishing.

[Release check 18](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51264925243) passed on [the debug fix](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/ea1c4f01d1d64dfa7c1e0aa98b1065c998b5db56). All 192 Node.js tests passed, and the source ZIP reproduced both browser packages. All 31 jobs passed after one retry. One test of the unpacked Firefox extension timed out waiting for the archive tab. It took 0.4 seconds on retry with the same packages, assertion and timeout. The reason for the intermittent delay is unknown. All 109 checks in that group passed. In debug mode, a rejected WebDAV save paused once and offered recovery after Continue.

Firefox 162.0.2 and Chrome 159.0.8154.58 both preserved all twelve original PNGs, reopened the gallery offline and saved 500 messages in order in each of two scrolling layouts. The simulated deletion test kept the downloaded files and skipped a changed conversation. No live chat or account was used.

A separate manual Chromium save on the Debian QEMU desktop added a missing thirteenth picture. The 9,846,206-byte file contained the warning and reopened offline with all twelve messages and all twelve available pictures, each identical to its original. All 44 focused checks passed after the debug fix. These tests did not reproduce the original FreeBSD tab crash. The 730-byte file contained no conversation to recover.

The [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/9d7d08b241fc130fd5963d2e44ef67e1db99a81c) contains three versioned packages. Each matched the build checksum and both unversioned copies. The ZIP integrity checks passed.

| Package | SHA-256 |
| --- | --- |
| Firefox | `6060e00bd46d949a4ba9ce06107c5c9c15250ec3b754e3df3e2704ac6889b57f` |
| Chrome | `0bfc621194cb258a53a323d4f68012bbcfc5bf36d60737220732ce5ff5e4a80a` |
| Source | `17f16cd9a73d2f88d8e8024598b11f87c90abb05eb4866ab534ff50dbc25a891` |

## Version 1.48.0.7, December 23, 2026

The batch list retains successful rows and shares progress controls with Pending saves. A chat error pauses the affected batch and leaves its tab open. Resume skips the failed chat. Retry puts it first.

Version 1.48.0.7 introduced a separate confirmation for deletion. This version checked the local download and last message and used the website’s menus. The current deletion procedure appears under version 1.48.0.11.

The new files extend the repository map as follows.

| File | Purpose |
| --- | --- |
| `src/core/bg/batch-deletion.js` | Checks eligibility and download records, controls the temporary tabs and authorizes each confirmation once. |
| `src/core/content/chatgpt-deletion.js` | Checks the chat and its final message, operates the web menus and reports the outcome. |
| `src/ui/bg/chat-deletion-setting.js` | Stores the local opt-in under Misc. |
| `src/ui/bg/batch-controls.js`, `src/ui/pages/batch-controls.css` | Share progress, pause, recovery and deletion controls across views. |
| `test/upstream-batch-retention.patch` | Adapts the original archive test for both packaged and unpacked Firefox. Run 13 expected an empty list. Require both rows to say Added to archive and keep all the original checks for order, open tabs and downloads. |
| `test/chat-deletion.py` | Tests the packaged Chrome extension against an isolated server, including a changed conversation and an initially checked file option. |

[Release check 13](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51242956630) started from [the candidate](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/ea4bca6a5e8ffe657a1ffcb0d5ab642760b89fdf). All 185 local tests and the JavaScript style checks passed.

Both browsers passed the batch checks in run 13. Chrome’s driver could not find the browser confirmation for a single deletion. The replacement dialog belongs to the extension, lists every selected title and address and focuses Cancel. Turning the setting off dismisses the dialog. The built-in help explains how the controls work. Every completed download says Saved. View warnings opens the details separately.

[Run 14](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51244328974) passed on [the corrected candidate](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/2271efc3e5b4b3e50d4757c606e1af9d4d080124). The source package reproduced both extensions. Firefox 162.0.2 and Chrome 159.0.8154.58 reopened both 24-message chats and an ordinary page offline. A redirect paused the batch and left the failed tab open. Resume advanced to the next chat. Both Firefox builds kept the two archive rows. In Chrome, canceling a single deletion sent no request. Bulk deletion skipped a changed chat and left the file option unchecked. The site was a simulation. No live chat was deleted.

The cloud computer blocked Chrome’s process socket. The real browser checks ran on GitHub’s Ubuntu machines. On the Debian 13.8 QEMU desktop, Node.js 26.15.1 passed all eight batch tests. With simulated browser data, the packaged Firefox page marked both complete rows Saved, offered deletion with and without a warning, and kept the active row out of Remove saved.

The [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/ddcfe4290e406bb539a267ab0830cdf45fb51005) contains the three verified ZIP files. Both sets of unversioned links match their versioned packages byte for byte.

| Package | SHA-256 |
| --- | --- |
| Firefox | `0ff4de7ccc1a303ca59e1ed1d2e2728a04ef188fd67c09fda19769db43334dd4` |
| Chrome | `47e92e13992126756acf02d0afbf70116a0892372f99d79bff847ebb4ab84621` |
| Source | `4e6f434d23b8f34468973439a3472e9aaee3fa71c66c1b446edb509cedd14dd6` |

## Version 1.48.0.6, December 23, 2026

A Chromium archive gave the first five messages automatic side margins and the last reply zero margins. All six columns had the same 808 px maximum width and 20 px of padding on each side. In `src/core/content/chatgpt-appearance.js`, preserve both automatic margins when copying a width-limited ancestor with ChatGPT’s `mx-auto` class. Measurements alone cannot distinguish automatic margins from fixed zeros when the column fills the available space. Keep the existing rules for content inside a message, including right-aligned prompts, tables and pictures.

The `column` case in `test/firefox-chatgpt-appearance.py` reproduces the ambiguous measurement with a padded parent. It saves six invented messages and checks their order, centering, padding and width offline. Both packages and the source ZIP include the three screenshots used by the README.

### Verification for 1.48.0.6

[Release check 12](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51221908722) built [the candidate](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/ed4bbeef1b3742b8429c03907d7277bc187ed24e). Chrome 159.0.8154.58 and Firefox 162.0.2 both measured zero margins in the original narrow pane. Each browser saved all six messages and reopened the HTML offline at 1,100 and 540 pixels. All six columns stayed centered and retained their padding and intended width. This was a focused check with a simulated conversation. We did not run the full suite or test a separate FreeBSD Chromium installation.

The three packages contain the corrected source, README and original WebP files. GitHub displayed all three illustrations. The versioned downloads and both sets of unversioned copies matched the tested ZIPs. The checked-in content script matches the one in the Firefox ZIP. The release workflow has returned to its usual test selection. The new column case also runs in the regular Firefox appearance and Chrome controls checks.

| ZIP | SHA-256 |
| --- | --- |
| Chrome | `6edae114ac488a437e0c893bcbc0635662e17f67d6b72ed741417ed55a5edc65` |
| Firefox | `c378b3307b73daf7f00372e24ab2f2801abb1728332d42cf9cedf1278c85e5db` |
| Source | `f4f2755e2a97b57ad8356c0c5d9eca4a2b240c8c4d8bc81fd302fa0bf2b61c90` |

## Version 1.48.0.5, December 23, 2026

The Chromium 156 check below caught a second timing problem in the project chat. When a message first appears, the browser may still be loading an icon. The original implementation could copy the displayed pixels only at that instant. If the separate request also failed, the archive lost the icon. Keep the existing request limit of 1.5 seconds and never delay a save for an icon. When the original image finishes loading during collection, use the displayed pixels as a backup. Prefer the downloaded bytes. Check the original address and pixel count, honor image restrictions and drop pending listeners when the save finishes or is canceled.

Keep 1.48.0.4 as a record of the first batch correction. Version 1.48.0.5 superseded that test build. Both manifests and both npm records advance together. The icon test simulates a failed request and checks immediate and delayed loads, a changed address, an oversized picture, cancellation, completion and profile limits.

### Verification for 1.48.0.5

[Release check 11](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51194716216) passed all 31 jobs. GitHub built [the corrected source](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/3388a14ff082b5871bdd57d7a8afaf28dff71eb2). All 184 Node.js tests and the code style checks passed. GitHub rehearsed both upstream merges and rebuilt both browser packages from the source ZIP. An independent rebuild with Node.js 24.24.0 reproduced all 228 Chrome files, 221 Firefox files and 384 source files after extraction.

Google Chrome 159.0.8154.58 and Firefox 162.0.2 both passed the mixed batch test again. Each browser reopened the ordinary page and both 24-message conversations offline. Both pictures in each chat were present. The original tab stayed open, the temporary tabs closed and the failed and canceled entries remained available for another try. Both browsers saved all 500 messages in order in each of two scrolling layouts. Firefox preserved independent settings and shortcuts across the update. The tests used simulated conversations without private accounts.

On the Debian 13 QEMU desktop, Chromium 156.0.8078.79 passed the checks for tab titles, pauses, failed saves, cancellations and automatic tab closure. A separate panel check at 330 and 360 pixels showed long titles and status messages in full without covering the remove buttons. The first run used a local build with the same executable files as the Chrome ZIP from GitHub. Chromium saved both 24-message chats in order. The project chat retained the eight-pixel icon as a PNG and the generated picture as an SVG. In the reverse-scrolling chat, the eight-pixel icon was present but a twelve-pixel picture was missing. The test page revokes that picture’s temporary address whenever it replaces the message.

With the exact Chrome ZIP from GitHub in a fresh profile on the same desktop, Chromium saved both chats and closed both temporary tabs. Each file reopened offline with all 24 messages in order and both pictures intact. The earlier omission was intermittent. A small icon may still be missing if neither the page nor the separate request supplies it before collection ends. Keep the existing rule that a slow icon must never delay the save.

The [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/6cacc54e36dee2926c80b1baaedcb5efc657d602) preserved earlier versions. Each versioned ZIP and its two unversioned copies matched the package that GitHub tested. The three direct links at that commit returned matching ZIP files without redirects.

| ZIP | Bytes | SHA-256 |
| --- | ---: | --- |
| Chrome | 2,103,211 | `1aa65d0727d26389ca304cf9c04c746965c6994b63a884e5a7995f7fdfbe985e` |
| Firefox | 2,045,624 | `f8acdd35ca176ba7f602a2c6fdfa8cd1adad9da2874c7c7d76a974129fa59de9` |
| Source | 2,064,471 | `aaf582ca7e870f99cb4e43efba40e7c4bb0d3bab91086f24d776c54fbee74d22` |

## Version 1.48.0.4, December 22, 2026

The README now links directly to the versioned Chrome, Firefox and source files on `raw.githubusercontent.com`. Keep the exact repository name, the public branch, the version and the case of each filename. Check the bytes from all three public links after publication.

For a stack trace in a compressed script, open the exact browser ZIP for the reported version. Read the indicated line in the original script before reformatting it. Count the column from one using UTF-16 code units. In the 1.48.0.3 Chrome package, line 1 of `lib/single-file-extension.js` at columns 131502, 131976 and 132236 led from the change detector through its caller to the loop waiting for the first message. This distinguished an early list replacement from a change after the collector had already copied messages.

Chrome can report a complete document while ChatGPT is still replacing the initial layout. Open each batch chat in the foreground once. If the reader switches away, respect the pause. Compare the requested identifier with the address and the message list when the list identifies its owner. Accept the project and ordinary paths for the same conversation during startup. Reject a redirect to another chat or a sign-in screen.

Give the first readable message, its list and scrolling area 600 milliseconds to settle, sampling every 200 milliseconds. Allow 45 seconds of active time in total. A new list before the first copy can use the time left. Once copying begins, retain the original safeguards against combining conversations. Keep the 15-second startup limit for a direct save. The batch list may retain a short explanation written by the extension for a failed conversation. Never save a stack trace or arbitrary page text as a failure reason.

Keep the address as the identity of each item. Display the tab title if available, keep the full address on hover, and let the full list filter both. Older entries can recover missing titles from matching open tabs in the same browsing mode. Never copy a private title into ordinary storage. A failed or canceled entry keeps its place and title. Only the task that opened a temporary tab can close it. Close it once on completion, failure or cancellation, including archive additions and cancellation during tab creation. Leave existing tabs open even when they have the identical address.

### Verification for 1.48.0.4

[Release check 10](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51189462203) tested [the source for 1.48.0.4](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/a63eab25f707d8ed35642453d786cad9c622a54f). The build passed all 183 Node.js tests, checked the code style and rehearsed both upstream merges. Rebuilding the source ZIP on GitHub reproduced both browser packages. An independent build from that ZIP with Node.js 24.24.0 also reproduced every file after extraction, including 228 Chrome files, 221 Firefox files and 384 source files.

The tests use simulated conversations on a local server. In Google Chrome 159.0.8154.58 and Firefox 162.0.2, a project page showed a loading screen, a message belonging to a different chat and finally the requested conversation at its ordinary address. Both browsers saved the right conversation and excluded the unrelated message. Both chats reopened offline with all 24 messages in order, along with an ordinary page. The first chat paused when hidden. The second waited for the first without changing the foreground preference. Two tabs with identical titles kept their own addresses after the panel reopened. All three temporary tabs closed and an existing tab with the same address stayed open. A redirect to a different chat and a cancellation left both entries ready for another try and closed the temporary tabs.

Firefox preserved settings and shortcuts when upgrading from 1.48.0.3. The two 500-message tests in each browser preserved the messages in order with at most six or eight present at a time, depending on the layout.

On the local Debian 13 QEMU desktop, Chromium 156.0.8078.79 preserved both sets of 24 messages, kept the two addresses with identical tab titles separate, and passed the visibility, cleanup and cancellation checks. The offline picture assertion failed. A second capture with GitHub’s ZIP kept the generated picture but omitted the eight-pixel SVG icon from the project chat. The reverse-scrolling chat kept both. The slow machine made it possible to observe that copying an icon’s pixels only at the instant a message appears can miss an image that is still loading. Keep these ZIPs unchanged and include the correction in 1.48.0.5. The local Firefox ESR 153.5.1 driver timed out starting the browser for a separate panel width check.

All 31 jobs passed. The [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/0df3064cb0a82a63c7da38ff07300d151e0ce481) contains the three versioned ZIPs and the six copies under the current and previous names. All nine matched the release checksums.

| ZIP | Bytes | SHA-256 |
| --- | ---: | --- |
| Chrome | 2,101,829 | `2594a4cbdd84d1f9cdfab73ad3faf9128607371bf0dc9184e300734265d0f51b` |
| Firefox | 2,044,242 | `bf2ceb623acecbf2ed97b7dc6d73eb54e5db5e34afa789a3ae8f1c958eeb68eb` |
| Source | 2,062,448 | `d8aea78cecb882f173322e71826f69b9cf0768dcb69d0309e2dcdb769a8f97e1` |

## Version 1.48.0.3, December 22, 2026

The extension name is **Llaquet Single File**. The repository name is **Llaquet-Single-File**. Keep the existing Firefox identifier, each browser’s original save shortcut and the paths used by existing installations. Only the name and current download names change. Preserve old versioned files and refresh the unversioned copies under both names.

All the entry points share a list. A background operation serializes edits from multiple windows. Save and remove commands apply only to the displayed addresses. A batch identifier prevents a late completion from removing a later retry. This version removed successful saves from the list. Canceled, failed and disabled addresses remain available. Never synchronize these addresses or persist the private list to disk.

The side panel can add the current tab or the selected tabs. The full tab offers only the selected tabs because it would otherwise add itself. The right-click menu can also add a link. The optional shortcut for the current tab has no default key. Preserve existing customized menus when adding commands.

ChatGPT needs a visible tab to render the next messages. Activate one conversation at a time without focusing the window or writing to the reader’s settings. Leave spare capacity available for ordinary pages. Treat a hidden document and a manual pause as independent reasons to wait. Both stop the active clock. Cancellation must still work when a tab is hidden.

The first Debian 13 run with Firefox 153.5.1 ESR saved both 24-message conversations and a regular page. The first chat paused when hidden. The second remained queued until its predecessor finished. All three files reopened offline. In response to the narrow side panel, show the waiting status on its own line. Reuse profile lookups as rows leave the list. Exclude the full list itself from the count of unsuitable tabs.

[Release check 8](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51166578304) tested [the first candidate](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/8e30411d97d2c51aaf45303a15635f56bc730bf5). Firefox 162.0.2 and Chrome 159.0.8154.58 both passed the selected-tabs and mixed-batch test. Both forms of the Firefox archive test failed when an automated caller submitted the single-address form without a DOM event. No files could be published from this run. Keep direct submissions working, process them in order and read the shared list again before saving. The batch test now also submits two addresses this way. The selection test starts with other saved addresses in a different order and verifies that the unselected entry stays in place.

The same run caught older addresses appearing alongside a new selection. **Save selected links** opens a view of only those links in reading order. Give the tab an opaque, one-use reference to a selection kept in session storage. The new tab removes the reference after reading it. Never put the selected URLs in the tab address. **Show all URLs** returns to the shared list. Saving selected links must leave unrelated entries alone.

[Release check 9](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51169910988) passed all 31 jobs. GitHub built [the corrected source](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/517f7d57469d00c5e8063f3a9f40e564cc313ff0), ran 180 Node.js tests, checked the code style and rehearsed both upstream merges in temporary repositories. Rebuilding the source ZIP reproduced both browser packages. All 17 Firefox jobs and all 12 Chrome jobs passed, including both forms of the Firefox archive and selected-links tests.

Firefox 162.0.2 and Google Chrome 159.0.8154.58 reopened both 24-message chats and the ordinary page offline. In both browsers, the first chat waited while hidden, the second waited for the first, and the foreground preference stayed off throughout. Separate scheduler tests cover both starting values. The long tests in each browser preserved all 500 messages in order with both scrolling layouts. Upgrading Firefox from 1.48.0.2 preserved independent settings and shortcuts alongside SingleFile. These tests use controlled pages and tab changes. They do not use private accounts or switch virtual desktops.

The usual Debian 13 desktop download timed out. A verified Debian 13 cloud image under QEMU ran the local checks with Firefox ESR 153.5.1 and Chromium 156.0.8078.79. Both saved the mixed batch. In Firefox, the 330-pixel panel displayed both buttons without horizontal scrolling and reported a second attempt to add the same address. Two rapid form submissions followed immediately by an archive request kept their order. The Firefox page menu added the current page and a link separately without navigating. A first check of **Add selected tabs to batch** switched back to the list immediately and timed out. In a separate check with the release ZIP, Firefox showed both tabs selected before and after the click. After the confirmation appeared, both URLs were in storage and on the list in tab order. No download started. When testing the menu, check for the confirmation before changing the tab selection.

The [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/3b9c71cb80ba20c7585773497e594542792daa63) contains the three versioned ZIPs, current unversioned copies and matching copies for older bookmarks. All nine matched GitHub’s checksums. The three README links returned those same packages. A separate clean build of the tested commit matched all 221 Firefox files, 228 Chrome files and 384 source files byte for byte after extraction.

| ZIP | Bytes | SHA-256 |
| --- | ---: | --- |
| Chrome | 2,095,896 | `5795e07ad69e7cee61384d4cd716586d4302f38058190f02147f81e0fbf72094` |
| Firefox | 2,038,339 | `5ffa16187f428f6462e865efe0bcba20f6fb2fed505a7226578c2e00a58a11ab` |
| Source | 2,055,470 | `d55c88b50aca79904197a5efa1703dd5415c97fff36f69afad380c14483fd563` |

## Version 1.48.0.2, December 21, 2026

This is the first Chrome download. Firefox keeps its add-on ID and Ctrl+Alt+E. Chrome uses Ctrl+Shift+E and loads from an extracted folder. The two packages share the conversation collector. Chrome-specific source files live under `chrome/`. The [synchronization procedure](#synchronize-with-both-singlefile-repositories) preserves each project’s history even when both use the same release tag.

[Release check 7](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/50746259628) passed all 29 jobs on GitHub. The build used [the tested source](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/ddbfecedc2d9a2c4581db1eacf7b09f6117186a4). All 172 Node tests passed. Rebuilding the source ZIP reproduced every packaged file for both browsers. The 11 Google Chrome 159.0.8154.58 jobs and 16 Firefox 162.0.1 jobs used controlled test pages. In both browsers, both long conversations reopened offline with all 500 messages in order. The live pages kept at most six and eight messages in the document respectively. No private ChatGPT conversation or browser store submission was involved.

The [download commit](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/1dd2509983298c1409960ad1522d8d5bde389ed0) includes both original SingleFile 1.48.0 commits listed in [the revision record](upstream-revisions.json) in its history. The checker confirmed that both were current. A separate test with two local repositories verified both merges, including canceling and retrying an update. Each versioned ZIP and its unversioned copy matched the tested package byte for byte.

| ZIP | Bytes | SHA-256 |
| --- | ---: | --- |
| Chrome | 2,077,142 | `550b57b0323b769ae4f6aa19810e82f16af5b1b1812ccd1f1386610d1a9adf5b` |
| Firefox | 2,019,824 | `21d8c1e23874f7352eb72811f2f11a2cf90d8d553801c75970acfa5c455279dc` |
| Source | 2,032,917 | `9a1f59e6aab562e51ff03be0f7f620ae2e970560f95f5f497fc25a2442471161` |

### Browser checks worth keeping

- On the Debian 13 QEMU desktop, Chrome for Testing 159.0.8154.112 and Firefox 162.0.1 saved 24 messages in order with only six visible to the extension at once. Chrome also passed the shortcut, attachment, clipboard, cancellation and 35-second pause checks. The right-click menu showed the enabled debug command. Some picture tests exceeded their time limits under emulation. The GitHub release machines passed the checks within the original limits.
- On Ubuntu, use the installed Google Chrome and matching ChromeDriver so Chrome starts with its normal sandbox. Wait for the background worker to return its configuration and bring the test tab to the front before saving. For the Pause and Resume buttons, wait for their accessible names before testing the controls.
- At a half pixel inside the lower edge of a drawing, Chrome sometimes identified the paragraph below it. Sampling at integer coordinates preserved all 1,920 color samples in the reopened 960-pixel drawing. Firefox retains its existing sampling. In the translucent Chrome drawing test, allow two levels of rounding per displayed color channel and check the wrapper’s exact opacity. Keep the embedded color checks exact.
- In Chrome a missing 120 × 48 SVG measured about 87 × 22 pixels because the browser measured its alternative text. A temporary image without a source lets the collector measure the intended size with the page’s styles applied. The final desktop test identified four missing icons, two images, one visualization and one deleted image. Account for the live page’s extra scrollbar when comparing offline layouts and honor the picture frame’s maximum width.

## Working directives

- Keep test downloads, extracted disks, temporary tools and caches in a separate directory for each task. When testing ends, close the browsers, shut down the guest and remove everything you copied to the cloud computer. Check the directory and free disk space afterward.
- For long operations, show the current action and separate previous warnings from present progress. Keep a timestamped log with a copy control and optional scrolling, report counts, speed, elapsed time and useful time estimates, then summarize omissions and recovery choices. Keep private details out of shareable reports. Make retries safe after interruption and preserve completed work.
- Reuse results, overlap independent work where safe and keep resource use proportional to the benefit. Guard changes to accounts and irreplaceable data with particular care. Check uncertain outcomes before repeating actions. Continue independent work after a failure. Gather required choices before an unattended operation starts.

Design and implement for performance, reliability and robustness. Replace an existing approach when a better one meets the project’s needs. Follow each change through the application, the interface, the packaged runtime, the help and the tests. Evaluate improvements across all affected features, including configuration, help, background operations and tests. Prefer a coherent design that serves the same need consistently throughout the application. Apply the following application priorities in order. Architecture, documentation and testing practices must preserve them.

1. **Let automatic work finish without asking questions along the way.** Collect required choices before a process begins or read them from configuration. Show noncritical errors and warnings as they arise and compile them at the end. Continue working while they are visible.
2. **Complete as much of the task as possible.** Try to recover from an unexpected condition, bypass what cannot be recovered, and carry on with the remaining work. Deliver a partial or imperfect result unless doing so would put critical data at risk. A generated document or file does not count as critical data. For an archive, identify known omissions or uncertainties so a reader can judge what was saved.
3. **Make the process convenient for the reader.** Use everyday language, clear controls and an informative interface. Show the result of each action where the reader can see it. Allow the reader to pause, resume and cancel. Show what an automatic process is doing throughout, including short operations and time spent waiting. Compile and reuse data where it can make later work faster.

- Alfredo and ChatGPT maintain this fork. Follow Alfredo’s current directions when they supersede earlier decisions. Use a single agent unless Alfredo requests otherwise. Write code that ChatGPT agents can navigate, recognize and safely change with little surrounding context. Keep responsibilities modular and names explicit. Avoid unnecessary complexity, abstraction, fragmentation and duplication.
- Write in plain American English throughout the code, interface and documentation. Name the person or program performing each action. Identify the file, picture or control a reader needs before referring to it.
- When synchronizing, follow [the two-repository procedure](#synchronize-with-both-singlefile-repositories) below. Check GitHub’s latest stable release for each browser separately. Retain both parents, reconcile the manifest and package versions, and regenerate the runtime from the merged source and lockfile. Compare each translation key against the common ancestor, including directories renamed upstream. Preserve both the proof settings and the fork’s diagnostic flag on the final download message.
- Use the Debian 13 QEMU desktop for checks after software changes and before integrating a proposed change. Follow [the build guide](README-BUILD.md) to reproduce them. For a release, use GitHub’s machines to build and check the packages. Start the release workflow manually. Do not trigger workflows on pushes, pull requests or publication. Keep the Mozilla submission workflow separate. Never run it without an explicit request from Alfredo.
- **Always exclude the repository’s root `README.md`, `AGENTS.md` and `BETTER_AGENTS.md` from the Firefox, Chrome and source ZIPs.** Also exclude any other Markdown file written to document the project for display in its GitHub repository. Markdown that serves another purpose, such as a bundled library’s own documentation, may remain. Before publishing, check all three ZIPs for the excluded documents and verify that the source ZIP still rebuilds both browser packages.
- When Alfredo authorizes publication, verify the release checks and all three packages before fast-forwarding `main`. Check that the two branches match, then download all three files through the public README and verify their checksums.
- Before a workflow or another long unattended operation, commit and push the changes with a brief note here recording completed work, unresolved issues, pending checks and how to resume. Add the run number and link here as soon as GitHub assigns them. Keep the tested sources unchanged. The coordinating AI fellow checks that everyone involved has saved their work.
- Read this guide before editing. In the same change, update the affected file-map entries, explain any new behavior or convention, and record the date, behavior and verification. Keep the one-sentence instruction in `AGENTS.md`, the opening paragraph of this guide and the attribution directly beneath the README title verbatim.
- **Treat upstream projects as read-only.** Everyone working on this fork, including automated workflows, can read upstream documentation, source and tags. Never send upstream projects changes, issues, requests, messages, comments, reviews or support inquiries. Check the destination of every push and issue, and the base repository of every pull request. Keep them in Alfredo’s `AlfredoLlaquet/Llaquet-Single-File` fork.
- **Keep both Firefox add-ons usable side by side.** A reader can enable SingleFile and Llaquet Single File in the same Firefox profile and choose either toolbar button on the same tab. Preserve the fork's distinct display name, tooltips and Gecko ID, along with its independent settings. The fork assigns only Ctrl+Alt+E to “Save the selected tabs or their selected contents.” Keep all Firefox commands available for readers to customize.
- **Keep Google Drive and Dropbox out of this fork.** The application registrations belong to the original SingleFile extension. After each upstream merge, exclude both clients, their application credentials, sign-in and upload paths, Firefox identity permission, controls, translations and help. Keep other save destinations available. Rebuild the runtime and run the destination checks before publishing. The profile migration must continue to recognize the obsolete setting names so it can delete them. The capture engine also lists those names to exclude them from saved pages. Neither use signs in to a service.
- Treat a reported failure to load earlier messages as evidence that the start of the chat is uncertain. Only retry an identifiable control for that failure. Preserve the available conversation and flag an unresolved failure both in the panel and at the start and end of the archive. Keep automatic retries subject to pause, resume, cancellation and navigation checks.
- Decide what a picture is before starting work on it. Artwork inside a reference is always an icon. Measure the displayed SVG in CSS pixels. Both the longer side (96 or more) and shorter side (36 or more) must qualify for a visualization. Keep ordinary bitmap images at any size. A blank rectangle supplies no evidence of missing media.
- Never hold a save for an icon or a confirmed unavailable or deleted image. Give each genuine image or visualization up to 20 seconds of active waiting across visits. An image box with no address can use only the first three seconds. Stop waiting as soon as a completed reply replaces the box with text. Keep simultaneous waits independent. Skip ends only the wait shown in the panel. Keep confirmed deletions distinct from failures. Count final occurrences in the existing warning panel and leave a clean save free of a report.
- Show Preparing to save… in the active conversation before loading the main capture script. Keep the same panel and any pause in effect when collection starts. Anchor Cancel at the right edge, with Pause or Resume directly to its left. Give Pause and Resume the same width. Show Skip to their left only during a wait. Measure button positions before and after the panel changes size.
- Measure each overlay separately. An empty control, a visible credit and a caption can all belong to one picture. Compare the edges of the photograph, its background and the next line of text in the reopened document.
- Keep source labels inline even when the live page inserts block elements inside a paragraph. Preserve a link’s own destination in a reply when it has a preview. Leave the preview inactive.
- Share only simple, identical icon drawings selected from the finished conversation. Check rendered pixels offline as well as file size. Never use a saved private conversation or its artwork as a public test fixture.
- Preserve the space around each picture as well as the picture itself. Keep visible labels over the image. When a picture cannot be saved, release its column so the notice and neighboring description have room to wrap. Check captions, links, lists, chart bars, dividers and neighboring pictures at more than one window width.
- Keep the full text of every prompt link and remove its action. Verify searchable, copyable URLs, punctuation, query strings, fragments, visible labels and separate file attachments offline.
- Preserve fixed-width text as searchable text. Verify the saved character sequence and the positions of text columns offline. Keep the labels and controls around each block separate from its contents.
- Keep the browser tab icon separate from the small website icons beside citations and from illustrations in the text. Use a tab icon the page actually declares and respect the profile’s image settings. Missing tab and citation icons must never interrupt a conversation save. Keep the source name and preserve debugging for missing illustrations, even when they use the same address as an icon.
- Display the reader’s available image attachments directly above their own message, in attachment order, even when the live chat presents them as thumbnails. Preserve the position of images that form part of a reply.
- Keep visible controls in and beside messages, including their labels and icons. Disconnect them from their actions in the archive. A reference can be the entire prompt. Check the message separately from its action bar so a Copy button cannot conceal a missing reply. Keep ordinary links in replies usable. Keep the sidebar and unsent drafts out of the archive.
- Keep responsibilities recognizable. Browser controls initiate a save, the background manages the job, the content script reads the tab, and SingleFile prepares the archive. Keep ChatGPT-specific selectors and traversal together. Prefer existing components and explicit names that a maintainer can trace from Firefox into the source.
- Select tests according to what could realistically break, the consequences of a defect and what inspection alone cannot establish. Run the full suite when the scope or risk warrants it. Avoid repeating successful checks without a reason to expect different results. For a capture change, reopen the downloaded HTML in Firefox and compare it with the original conversation, including messages that disappeared from the live document. Exercise full and partial saves, controls, side-by-side installation and relevant ordinary SingleFile commands. Record which build and browser each result covers.
- Maintain extensive, detailed, well-structured documentation that people can navigate and read. Write the fork's `README.md` for people using either browser. Explain its scope, installation, updating and use, then end it with **Nerd Section**, containing technical details. Put reproducible build instructions in the build guide and implementation details and verification here. Explain an unresolved limitation at the point where it affects the reader.
- Keep deliberations involving Alfredo confidential. Public documentation, comments, commits, release notes and this guide describe the resulting behavior and procedures. Omit all accounts of those discussions, regardless of who spoke. When you encounter such material, remove it and keep the technical information, including in unrelated passages. This rule takes precedence over conflicting documentation requirements. You may explain technical choices made independently.
- Provide **Download for Chrome** and **Download for Firefox** links next to each browser’s installation instructions. Link the source ZIP from the **Nerd Section**. Keep the four-part version identical in both manifests. Publish versioned filenames and refresh the unversioned copies from the same build. [Build guide](README-BUILD.md#refresh-the-public-downloads).
- Use the existing JavaScript conventions, including ES modules, tabs, double quotes and semicolons. Change source in `src/` and regenerate affected checked-in bundles with the production Rollup configuration. Keep third-party licenses and attributions with redistributed software.

## Synchronize with both SingleFile repositories

When Alfredo requests synchronization, check both projects. One may have a newer stable release while the other is already current. Record each tag and full commit separately in [upstream-revisions.json](upstream-revisions.json). Both projects have used the same tag name for different commits. Keep the original histories. Never push to either upstream repository.

1. In a clean, full checkout of the working branch, run `python3 tools/sync-upstream.py`. The checker reads both latest stable releases, fetches tags into separate local names under `refs/singlefile/`, verifies ancestry and prints each changed file. A check alone leaves the working tree and branch untouched. Check release notes and unexpected tag changes before merging.
2. For a Firefox update, run `python3 tools/sync-upstream.py --prepare firefox`. This starts an ordinary merge and leaves it open for review. Resolve conflicts in the shared source at the root. Reconcile Firefox changes with the Chrome files they affect. Record the new Firefox tag and commit, stage the resolutions and complete the merge before starting the Chrome update.
3. For a Chrome update, run `python3 tools/sync-upstream.py --prepare chrome`. This starts a merge with the new Chrome commit as its second parent. The tool applies the three-way changes to the subset of the Chrome source tree kept in `chrome/`. It leaves the current root intact. Review every path printed under **Review separately**, including renamed paths, new scripts, translations, removed clients, tests and build inputs. Compare those changes with the Firefox merge. Apply any missing common fixes once in the shared tree. Put genuinely different Chrome behavior under `chrome/src/` at the matching path. Check for changes to the code extracted into the script adapters and the shared message collector. Regenerate bundled code from source. Never copy upstream binaries over the fork. Update the Chrome tag and commit, stage the results and finish the merge.
4. Use `git status` and `git diff --cached` to check the review, including the revision record, before each merge commit. If uncertain about an unfinished merge, `git merge --abort` restores the clean checkout. Preserve both parent commits. Check each recorded revision with `git merge-base --is-ancestor` against the resulting branch. If the GitHub connection cannot attach the Chrome parent because GitHub cannot yet read that commit in the fork, submit the reviewed Chrome tree. During publication, the release job fetches the tag from SingleFile-MV3, checks the exact commit, records its history and verifies that the merge changes no files. Confirm both parents before promoting the downloads.
5. Keep the same fork version in both browser manifests. Update the npm package and lockfile, the Firefox upgrade reference in the manual release workflow, the licenses and the guides. Confirm that both upstream versions can use the locked capture engine. Review changes in dependencies even when the version numbers match. Keep the Firefox ID, distinct names and shortcuts, the diagnostic and proof settings, and the cleanup of retired services. Rebuild both browsers, run the [checks](README-BUILD.md) and review the offline files before publication. Leave the current download links intact until the replacement packages are verified for promotion.

## Browser-specific work

Firefox loads the manifest and bundles at the repository root. The Chrome build creates a new `.staging/chrome` directory, copies shared sources, excludes Firefox-only files and applies the differences in `chrome/src`. Both packages use identical compiled conversation, frame, bootstrap and rendering scripts. Keep the collection logic in one place. The browser adapters handle injection, frame addressing and image capture.

The Chrome worker can go idle. The active tab owns the collected messages and pause state. During a save it sends the worker a message every 15 seconds, including while paused. A fresh task ID keeps a delayed download from finishing a later job. Chrome’s offscreen document handles in-memory URLs for archives and startup reports. The screenshot queue allows at most two starts per second and rejects pixels from a different tab or viewport. Direct frame reads remain the first choice.

## Capture architecture

| Component | Responsibility |
| --- | --- |
| Toolbar and commands | The browser calls the handlers in `src/ui/bg/ui-button.js` or `ui-commands.js`. They pass the selected tabs and save options to `src/core/bg/business.js`. |
| Background job | The background selects a profile, injects the content scripts, starts a save, and handles cancellation. The content script runs in the tab that owns the rendered conversation. |
| Conversation startup | The script the browser loads when opening a tab recognizes a conversation and shows the controls. The background sends a unique identifier with the save request. Only that request can take over the panel. An older request cannot restart a canceled save or close a newer panel. |
| Conversation capture | ChatGPT can discard messages once they leave the viewport. The collector reads successive rendered windows, remembers individual messages by identity, and assembles their contents into an ordered document. A conversation turn can contain both the prompt and the reply. |
| Single-file output | The content save path supplies the assembled HTML and its source URL to SingleFile. The existing processor handles resource embedding, filenames and output according to the active profile. Download code handles the completed archive. |
| Browser runtime | Firefox loads the compiled bundles listed in `manifest.json` or injected by the background. Rollup maps the content entry point to `lib/single-file-extension.js`. The top-level `lib/` also includes the pinned upstream capture engine. |

In `src/core/content/content.js`, `processPage` selects the conversation path for a whole-page save on a recognized conversation URL. Explicit selection, frame, CSS-selector and raw-page captures use the existing page path. Autosave runs through the separate content bootstrap. The collector reads the open tab with the extension's existing permissions. The capture panel reports its current activity, message count, saved and detected visualizations, and warnings and provides pause, resume and cancel controls. Cancellation reaches the collector through an abort signal. The processor receives the assembled conversation in `options.content` and its source address in `options.url`.

The HTTPS hosts are `chatgpt.com` and `chat.openai.com`. Supported paths include `/c/<id>`, the guest-chat route `/uc/<id>`, `/g/<gpt-or-project>/c/<id>` and `/share/<id>`. At `/` or `/g/<id>`, visible message markup is also required because an empty start page uses the same URL.

The collector recognizes numbered conversation turns and the timeline layout that gives the prompt and answer separate search-unit keys. It finds the scrolling ancestor and accounts for negative offsets in a reverse-flex list. It copies the starting window before seeking the top, then waits for older batches and moves by at most 55% of the visible viewport. The next reply or graphic can call for a shorter step. IDs, numbered turns, neighboring identities and measured positions preserve distinct messages, including repeated prompts. Mutations invalidate the cached snapshot for the affected node. A completed turn supersedes a provisional copy. Busy indicators on feedback controls have no bearing on whether the reply itself is ready. If a rich snapshot fails, a readable text copy can stand in for it. Gaps, unresolved text and fallback copies are reported. The active message and its scroll offset anchor the reading position.

For a normal save in the active Firefox tab, the background asks the existing tab script to show the panel before loading the capture code. The tab script also handles Pause and Cancel during preparation. The main script checks the conversation address again before accepting the controls. The tab script may be missing in a tab opened before installation. In that case the main script can still create the panel. A selection, a frame, a raw page or a silent save must never open the preparation panel. Debug mode has its own startup checks.

### Loading earlier messages

The page can stop moving when an earlier batch fails to load. A stable scroll position alone cannot distinguish that failure from the start of a conversation. Check the visible page for a failure associated with earlier messages before accepting the start, including when turn numbers begin at zero or one. Text in a message can quote the error verbatim. Exclude message contents and unrelated controls from detection. Never try to regenerate a reply or resubmit a prompt.

The detector checks visible notices in English, Spanish and Catalan and looks for the associated Retry control, even outside the list. Recheck the live control before each click. Count four seconds while it is ready, suspend retries during loading and count only clicks delivered to the page. Five clicks are allowed per interruption. A replacement notice, a disappeared banner or a changed button cannot establish recovery. Check for an earlier numbered turn or a message before the former first message before resetting the count. If the reader skips, the button cannot be identified, or recovery cannot be confirmed, warn in the live panel, at the beginning of the saved page and in the capture notes.

### Matching messages across views

A turn key can equal the first prompt’s identifier and can be shared by several prompts and replies. Keep turn keys out of the index of individual identifiers. Reserve matches for individual messages across the entire view before trying search unit keys. Give each row its own record. When labels repeat, use distinct search units, identified neighbors and measured positions to recognize each occurrence on a later visit. A row can gain a speaker label or identifier as it loads. A different message or turn replacing a numbered row can mean the conversation branch changed. Validate the whole view before admitting any of its content.

Each observed pair of consecutive messages records which came first. Numbered turns add constraints during analysis without changing those observations. The collector groups messages that each appear to precede the others, so a contradiction affects only the messages in that group. It sorts the resulting groups in reading order. An unlinked pair of consecutive groups indicates a choice that the available evidence cannot settle. Missing numbered turns are checked separately.

The collector revisits up to 12 scroll positions near disputed messages and gaps. If a pair has appeared in both orders, require two distinct return positions showing the same order and no dissenting return visit before dropping an earlier link. A persistent conflict and insufficient overlap have separate warnings. Preserve every readable message and describe any uncertainty in the panel and archive. Keep the original reading position and the pause and cancel controls available during recovery.

### Appearance and media

The archive uses static HTML and a local stylesheet. `chatgpt-appearance.js` samples Firefox's computed styles while the live turn is mounted. It reuses identical CSS rules across messages, recreates the enclosing column's width and padding, and preserves available font sources, colors, rich text and rendered math. It gives articles accessible speaker labels and retains the document's tab title.

ChatGPT can display code and fixed-width text in a scrolling element marked `data-code-block-source`. Preserve the source’s line breaks, repeated spaces and tab stops across nested spans. SingleFile accepts the conversation as assembled HTML and can skip the live page’s whitespace checks. Use SingleFile’s preserved-space attribute on the immediate parent of each text node and protect a leading newline when Firefox parses a preformatted block again. Measure the font widths of letters, spaces and, for diagrams, box drawing characters. Cache those measurements for the current capture. Retain the first suitable typeface and give Firefox its generic fixed-width font as a fallback. Keep the surrounding controls independent of the text layout.

The live page can declare several browser tab icons. Read the matching declarations in the background. Resolve relative addresses against each link’s base address. Ignore touch icons, duplicates and inactive media conditions. At the end of collection, use the first available choice. Suppress the default tab-icon lookup for this save when none succeeds. The same address can also appear on an ordinary illustration in the conversation.

Firefox can still display an icon after the site revokes its address. If the profile allows images without a byte limit, keep one backup per address of the pixels already displayed for a small icon. Limit that extra work to 9,216 pixels per icon. Prefer the downloaded data, including the original SVG, when available. A failed pixel read never causes a retry or a wait. This fallback applies only to images in messages. Keep the tab icon separate.

Identify reference controls before removing their actions or looking for uploads, pictures or SVG drawings. A popover with a source badge can contain an image larger than the button. Keep its label even when the icon never loads. The optional icon reader shares one request per address, up to four at once. Each active request can use 1.5 seconds of background time. Finalization cancels outstanding requests immediately. Respect the profile’s image settings and its choice to link blocked pictures. Determine the missing count from the icons in the selected copies of the messages.

ChatGPT uses buttons for both references in a prompt and commands such as Copy. `chatgpt-controls.js` builds static elements for their visible contents, including icons hidden from screen readers. New elements have no command, event handler, prompt destination or form submission. An inert native field lets Firefox draw a check mark or slider in its original state. Pass the current state to SingleFile when it rebuilds form fields. Copy a prompt reference even when ChatGPT marks the surrounding controls for exclusion from its own clipboard. For buttons with a prompt label but no text, use that label once.

On some timelines, a disclosure precedes a reply and the action bar follows it outside the message. Collect those controls from the same turn in display order. Watch for changes there so a late toolbar can replace an earlier snapshot. Test the message for text and media before adding adjacent controls. Exclude action areas within the message from the same test. A reply that contains only the Copy command still needs time to load.

For a reply picture inside ChatGPT’s image component, the archive uses the image source at full opacity and omits the neighboring loading cover. Firefox still applies any transparency in the image itself. ChatGPT also draws some charts with ordinary HTML rectangles. Keep the dimensions assigned to each chart element, including sizes supplied through CSS custom properties on a shared page. An empty colored rectangle needs its height even when its width and background are present. The archive groups uploaded pictures with the user message that owns them and displays them before its text. Sampling media before a turn disappears matters for temporary blob URLs and canvas contents. Font and media embedding depend on access to their sources. On an unnumbered timeline, the visible overlap and settled ends provide the evidence of completeness available to this code.

Before copying a message, `chatgpt-image-layout.js` measures each layer against the picture and its frame independently. A source credit over one corner must not make an invisible button occupy a row below the photo. Keep separate captions in normal reading order. Constrain the background of an isolated picture to its displayed width even when a wider window would let the background grow. Keep visible labels over the photo and move them into the text flow if a notice replaces it.

`chatgpt-controls.js` recognizes older source buttons whose accessible labels identify the source and its web address. The icon reader retains the dimensions of an otherwise empty box when a website icon floats inside it. Remove the box if the icon is missing. Count each occurrence in the final messages even when several share one address. Check the same address on a regular illustration as well.

`chatgpt-appearance.js` copies the link from the anchor in a reply and discards the associated preview action. Preserve the existing rules for permitted destinations and keep toolbar commands inactive. Replace the divs inside an inline reference with spans before serialization. Otherwise the HTML parser can close the paragraph before the source name. Let a clipped label and its containers grow together. Use the font’s normal line spacing for the expanded source name. A line height meant for one line can make the next line overlap it.

The live copy records which SVGs are icons. After unavailable icons have been removed, `chatgpt-shared-icons.js` compares the drawing elements and their resolved style classes. Shared definitions use fresh identifiers and cost less than the copies they replace. Each icon retains its own outer element. Leave formulas, visualizations, named shapes, internal links and effects alone.

Firefox can report the widths of two grid columns in pixels. A flexible row can also reserve a fixed width for a thumbnail. While copying the visible message, associate an image column with the text beside it. Wait until the extension knows whether the image was saved before changing the layout. If a notice replaces the picture, let the two columns become ordinary blocks in their original order. Keep the link around a picture usable and leave successful thumbnails beside their descriptions.

The collector tracks the text of each message separately from its visualizations. The active Firefox content script requests a PNG from the background for a specific rectangle in its own tab. The graphic’s bounds are verified again after capture. Overlapping slices are kept per message and per visualization until a complete image is available. The archive uses a still for an interactive frame or animation. The one-hour safeguard resets on forward progress or a new message. Keep media wait time separate from measurements of stalled scrolling.

The collector gives a newly visible reply a brief opportunity to settle. It looks for a drawing, a frame or an explicit loading marker. A hidden marker can be located by its adjacent text. Recheck a pending drawing when it becomes visible. Track it by message and position, so replacing its node, revisiting its turn, or switching from a marker to an SVG cannot restart its deadline. Active wait time excludes reader pauses and debug stops. Preserve the surrounding text and replace missing artwork with a compact label. A drawing never inserted or announced while its message is on screen can escape detection.

A native app block can start as an inert iframe inside a visible reply and a chart-reference wrapper can have no box of its own. Distinguish the widget’s position in the text from the element that actually paints. Use the frame’s current placement and hit-test its rectangle before and after a screenshot. A shared overlay owner can describe several frames. Track each graphic across node replacement and keep its captured image or readable native content between the surrounding paragraphs. ChatGPT places an empty layer over some completed tables. The layer immediately follows the scrolling area and is hidden from screen readers. It needs no extra wait. Check for actual graphics and loading indicators independently, including those in table cells. Only count a graphic when there is evidence of one.

Read an identified visualization in its own frame when Firefox permits it. Follow a single full-size drawing frame through the sandbox, wait for actual content and fonts, and rasterize its HTML, SVG, decoded images and canvas. The same on-demand module can read a native drawing. Allow an isolated frame to copy its computed styles without depending on access to a second origin. Bind requests to the sending tab and match the drawing to its live anchor again after the asynchronous read. Ambiguous matches stay pending. Keep a readable empty frame pending even when there is a decorated placeholder behind it. The existing verified viewport-band capture supports inaccessible and composite renderers.

Wait for whole-graphic fades and check the raster for actual paint. Keep a usable pale picture for the file and recheck it on the recovery pass. Only a real settled rendering can supply a color update. Any additional visit uses only the time left in the original 20 seconds. A final chart can otherwise be revisited before its full colors arrive. Preserve authored transparency, pastel palettes and surrounding text. For a retained frame mounted outside a translucent text wrapper, split only the cloned wrappers around its marker. The offline image then occupies its place in ordinary document flow. Always verify the displayed archive as well as the embedded pixels.

When two copies of a reply compete, count pictures with usable sources or previously saved data. Keep an empty loading box eligible for inspection even when the box is the entire reply. Give the empty box no weight when comparing the copies. A completed reply can replace the box with ordinary text. Discard its wait, keep the caption and links, and require explicit evidence before reporting a deletion.

Start the wait when the box is visible. Without an image address, wait at most three active seconds. A real request can use the time left in the original 20 seconds. Replacing a node or revisiting the message cannot restart either interval. Match the same element or a unique address before falling back to position. A photo can move up one place when a box disappears. A previously skipped box must never make that photo disappear. If an upload strip vanishes, keep the actual thumbnails and notices together with their matching sources.

Recognize generated-image tombstones at the tile or status level. Keep the site’s label in that position, and keep sibling images, captions, and later turns independently. Recheck a mounted row on both image load and image error. Read available generated image bytes while the URL is still valid. A persistent media failure should reach the capture notes when it affects the saved file.

### Debug captures

The page menu command opts a single save into diagnostic pauses. Request Firefox's optional clipboard permission directly in the menu click. Keep the report, earlier message HTML and scroll history in memory for that save. At a failure, take a synchronous copy before retrying, reordering messages, showing the pause panel or restoring the reader's scroll position. Record individual pictures, widgets or messages, even when the ordinary archive combines their warnings. A later change during a pause belongs in a dated observation alongside the frozen report. Check the graphic again when the reader clicks Copy report. A change can arrive between the regular 400-millisecond checks. When only the displayed width or height changes, record the observation with `sizeOnly` set to true and leave the panel quiet. The image’s own pixel dimensions, loading state and drawing contents still matter, even when a frame changes size at the same time. Ordinary saves continue automatically.

For each observed window, record the individual message identifier, search unit, enclosing turn, position and assigned record key. Preserve the source HTML of each message when two messages from the same speaker share a label. Keep these snapshots separate from later updates. For disputed order, retain the original groups, actual return positions, observations, superseded links and proposed order.

The report includes the live document, separate readable frame documents and open shadow roots, archived message HTML, neighboring message identifiers, progress, and details of the particular failure. Firefox can restrict a frame or remove a message before it is read. Identify inaccessible content in the report. Reports go only to the local clipboard or a selectable local field. Keep diagnostics out of archives, synchronized preferences and background task storage. The reader chooses what to paste. When a content script cannot start, the background opens a local extension tab with the failure and the HTML Firefox permits it to read.

## Decisions and change history

| Date | Change | Effect on files and maintenance |
| --- | --- | --- |
| 2026-12-01 | Created the public Firefox fork of `gildas-lormeau/SingleFile`, starting from upstream commit `3b7679f0ef9046638c336580fda72471d4d93a5d` (extension 1.43.0). Upstream already serializes pages and embeds resources. | Keep upstream history in Git, retain the GNU AGPL and third-party notices, and identify the fork in the README, Firefox manifest and redistributed archives. |
| 2026-12-01 | Archive the open ChatGPT conversation as Firefox renders it. A snapshot of one viewport can omit the beginning, the middle, or both. | Keep conversation recognition, traversal, message ordering and formatting in the content layer, then hand the result to SingleFile. Changes to ordinary page or selection capture warrant separate verification whenever their shared entry point changes. |
| 2026-12-01 | Give the fork its own Firefox identity so both add-ons can be installed and their settings kept separately. | `manifest.json` identifies version `1.43.0.1` with Gecko ID `llaquetian-get-single-file@extensions.thecrumbs.org`. Package metadata and toolbar labels identify the fork. The AMO release-notes helper derives its target from this manifest. |
| 2026-12-01 | Both add-ons work on the same tab. Each capture command identifies its extension. | The fork's display name is **Llaquet Single File**. At the time, the fork omitted all `suggested_key` entries so SingleFile could keep its own defaults. Firefox stores separate preferences for each Gecko ID. |
| 2026-12-01 | Make a keyless Firefox test package and ship corresponding source and attributions. | `./build-extension.sh --keyless` builds an unsigned Firefox ZIP and a source ZIP that includes the pinned capture-engine source. It includes notices in both archives. The inherited store workflow uses the standard build mode. |
| 2026-12-01 | Maintain the project instructions and repository map. | Added the verbatim `AGENTS.md` entry point and this guide. Keep the inventory, requirements, dependencies, decisions and verification current as the fork evolves. |
| 2026-12-01 | Keep changes in this fork. | The working directive above restricts pushes and the base of pull requests to Alfredo's fork. Maintainers may still fetch upstream changes for use here. |
| 2026-12-01 | Provide documentation specifically for people saving ChatGPT conversations in Firefox. | The root `README.md` covers installation, saving and reading the archive in everyday language. Its final **Nerd Section** houses technical details. Both packages distributed at the time included that README. |
| 2026-12-01 | Keep collecting when a visible message stays empty, busy or hard to identify. | Version `1.43.0.2` keeps usable material, reports noncritical problems during collection and compiles warnings at the end. Include warnings in the saved document so a partial file remains identifiable offline. |
| 2026-12-01 | Readers should see why the tab scrolls upward or appears to sit still at the top. They also need to pause, resume or cancel collection. | Show the active collection phase and controls in the conversation tab. Distinguish travel to the start, waiting for older history, collecting messages and preparing the archive. Keep the controls out of the saved conversation. |
| 2026-12-01 | Preserve the appearance of the conversation as it was open in Firefox. | Capture the live chat's formatting and message layout while each turn is mounted. Exclude the app's sidebar, composer, message actions and navigation. Verify the saved file's visual appearance alongside content and ordering. |
| 2026-12-01 | An updated fork should replace its previous version, leaving upstream SingleFile independently available. | Kept the fork’s Gecko ID and added **Update in Firefox** after **Install in Firefox**. The first update guide described all three tested loading methods. |
| 2026-12-02 | Use one update procedure for regular Firefox installations. | Both reader-facing sections now point directly to the installable ZIP in `downloads/`. Checkout and version-check instructions moved to the **Nerd Section**. This distribution and documentation change keeps extension version `1.43.0.2`. |
| 2026-12-02 | Display uploaded pictures directly above the prompt in the offline chat. | Version `1.43.0.3` restores this placement for available images, keeps multiple attachments in order, and preserves the layout of images within replies. The Firefox ID and public download address carry forward. |
| 2026-12-03 | Merged upstream stable [SingleFile 1.44.0](https://github.com/gildas-lormeau/SingleFile/releases/tag/v1.44.0) at `acaf8dd5997f728916be3f8c4e746983a43758c3`. The first fork build on this upstream version is `1.44.0.1`. | Kept the fork’s Firefox identity and ChatGPT collector, took the upstream `single-file-core` 1.22.0 dependency and lockfile updates, and regenerated the browser bundles. The public Firefox and corresponding source ZIPs retain their existing download addresses. |
| 2026-12-03 | The upstream browser suite expected every manual save and autosave to report the name `SingleFile` and a three-part version. The fork uses its own name and a four-part Firefox version. | CI pins the companion suite and applies a test patch that checks both saved headers against the installed manifest and the capture engine’s website. Review the suite revision and this assertion when synchronizing the next release. |
| 2026-12-03 | Ctrl+Alt+E invokes “Save the selected tabs or their selected contents.” | Set the manifest default for `save-selected-tabs`, including `MacCtrl+Alt+E` for the physical Control and Option keys on macOS. Updated the help and translation notes and added Firefox keyboard tests for selection and whole-chat saves. |
| 2026-12-07 | Version `1.44.1.1` waits for visible graphics, captures sandboxed frames and canvas paint, and treats deleted tiles as finished transcript content. | Updated the ChatGPT collector, appearance and media helpers, Firefox rectangle capture, progress panel and locale messages. The Firefox regression suite includes tall and delayed graphics, an unavailable visualization, deleted tiles and a mixed gallery. |
| 2026-12-07 | Merged upstream stable [SingleFile 1.44.1](https://github.com/gildas-lormeau/SingleFile/releases/tag/v1.44.1) at `cd4010111071ac6d34a96839c6f3b9074d181dda`. | Took the container auto-save fix and help changes. CI pins the companion suite’s matching container-ID test at `4f5b164953ef834e343ea573cca0b9ea13db0389`. Kept the fork’s Firefox identity and public package paths. |
| 2026-12-07 | A text-ready reply can contain neither an iframe nor a visible loading indicator. Some graphics appear in a separate frame. | Version `1.44.1.2` tracks visible portions of replies and the graphics they contain, gives deferred content time to appear, revisits unresolved positions, and displays the saved and detected graphic counts. The packaged Firefox test checks the offline contents of every position in a 30-graphic conversation. |
| 2026-12-07 | The ZIP filenames include the extension version. | The README links to versioned Firefox and corresponding source ZIPs. The previous unversioned download addresses receive identical bytes for existing bookmarks. |
| 2026-12-08 | A Firefox test reproduced a capture during a fade and a separate case of duplicate wrapper opacity. | Version `1.44.1.3` checks the whole-graphic reveal in the parent page and in nested frames and preserves author-defined opacity in the offline file. CI compares the finished colors in a toolbar download with the rendered conversation. |
| 2026-12-08 | A local Firefox save reproduced the persistent preview cover and the false acceptance of a patterned background. | Version `1.44.1.4` copies the drawing from its own renderer, rechecks pale stills and places the real image in the reading order. Added covered, delayed, native and permanently empty cases, refreshed both package pairs and retained the previous numbered ZIPs. |
| 2026-12-08 | An offline conversation contained all 30 original PNGs, but Firefox displayed eight as completely transparent and eleven as partly transparent. ChatGPT’s live markup identified the picture and its loading cover as separate elements. | Version `1.44.1.5` copies the original image with the reveal complete, omits its loading cover and labels illustrations for which ChatGPT never supplies a source. Tests compare the displayed colors and the original PNG bytes after a toolbar save. |
| 2026-12-08 | In a language chart with 12 rows, the saved HTML contained each blue rectangle and each percentage, but every rectangle had zero height. The public shared page also assigned bar and label widths through CSS custom properties. On a narrower screen, the saved message’s fixed grid column clipped the longest bars. | Version `1.44.1.6` retains the dimensions of chart elements, keeps percentage widths responsive and lets ordinary message text wrap. The message column can resize and the spacing before each value is preserved. The Firefox test checks actual painted bars at two window widths. |
| 2026-12-08 | The saved conversation painted a one-pixel section divider as a 17-pixel gray band. | Version `1.44.1.7` copies the computed CSS `background-clip` property along with the background color and padding. The archive also retains visible decorative dividers that ChatGPT hides from screen readers. |
| 2026-12-09 | Version 1.44.1.8 added diagnostics for individual capture failures. | The right-click command pauses at individual capture problems and preserves the live evidence and earlier message history. Permission refusal leaves the reader a manual copy control. |
| 2026-12-11 | Completed the Firefox debug command for version `1.44.1.8` from the December 9 checkpoint. Version `1.44.1.8` still included SingleFile’s Google Drive and Dropbox clients. The decision below supersedes that behavior. | The Firefox test now requests an ordinary missing image, which the archive processor actually tries to read. A local WebDAV server also refuses a write so the test can inspect a failure during delivery. |
| 2026-12-11 | Merged [SingleFile 1.47.0](https://github.com/gildas-lormeau/SingleFile/releases/tag/v1.47.0) at `3e2feec31c70b0d99da4490468700a685d5f3f54` for version `1.47.0.1`. | Kept the fork’s README, Firefox identity, shortcut and screenshot dependency. Adopted capture engine 1.29.0, kept a single processing pass for each save and moved selection cleanup into a finally block shared by the save paths. Rebuilt the browser bundles. Added the fork’s commands and conversation messages to the new Arabic catalog. |
| 2026-12-11 | Use a fast-forward for authorized promotions. | Run checks on both branches. The workflow pins the compatible SingleFile Firefox tests at `20f4930db62ddd65830d73c57ecb5157b685b828` and keeps the fork’s existing name and version check for saved pages. |
| 2026-12-11 | Firefox could copy a stale picture size if the drawing changed immediately before a manual copy. | The debug panel samples the drawing on each click. The test changes the image width and clicks Copy report in one operation, then verifies that the new size follows the unchanged initial report. |
| 2026-12-11 | Version `1.47.0.1` removed the Google Drive and Dropbox integrations. | Deleted both clients and their credentials, upload and authentication code, Firefox identity permission, destination controls, labels in all 19 languages and help entries. Added a check to the package build and automated tests. Earlier versioned downloads remain historical copies. |
| 2026-12-11 | Preserve existing profiles without silently sending a page to a different service. | Startup waits for profile cleanup. The extension clears old sign-in records locally and in active synchronized storage. Upgrading or importing a profile removes the two destination flags and the browser sign-in setting. Firefox saves locally when no other destination is selected. Removing stored data does not revoke a previous grant at either provider. |
| 2026-12-11 | A fully loaded prompt could consist entirely of a button. Dropping that button caused a false loading warning after 15 seconds. In longer prompts the missing reference could go unnoticed. | Version `1.47.0.2` keeps the controls in and beside each message as inactive copies. Keep checking for genuinely unfinished replies. Test both outcomes in Firefox and never commit a private debug report as a test case. |
| 2026-12-11 | Readers need working versioned downloads before and after promotion. | Use relative GitHub download links with `?raw=true` in the README. Keep the same versioned files, older download addresses and fast-forward procedure. |
| 2026-12-11 | In `1.47.0.2`, all eight messages were present when a request for the conventional browser tab icon returned HTTP 404. The live page had declared its icons elsewhere. | Version `1.47.0.3` embeds a declared tab icon when available and prevents a guessed request for a conversation. The Firefox regression tests leave the default icon missing and separately use its address for a real missing picture. |
| 2026-12-13 | Version `1.47.0.3` could collapse several prompts into one record and misdiagnose the resulting contradiction as insufficient overlap. | Version `1.47.0.4` separates message identity from turn membership, preserves simultaneous rows and rechecks uncertain order before issuing a warning. Keep the two 217-message regression tests free of private conversation data. |
| 2026-12-13 | ChatGPT could report a failure to load earlier messages while the extension accepted the top of the visible chat as its beginning. Tables made of text also lost their alignment offline. | Version `1.47.0.5` checks for loading errors, retries eligible controls and warns when recovery is uncertain. It protects spaces and fixed-width type in code blocks. The two new Firefox suites check the packaged extension against both failures. |
| 2026-12-14 | The README for version `1.47.0.5` includes the Contents section. This guide includes the complete opening paragraph. | Add the documentation corrections without changing the tested software or replacing the versioned downloads. Use a fast-forward to preserve every existing commit. |
| 2026-12-14 | A finished table triggered a wait for a graphic, a resize prompted another report, and two missing citation icons interrupted the same save. | Version `1.47.0.6` recognizes the table layer, separates size changes from other observations and handles citation icons before SingleFile reads the remaining images. The Firefox tests check all three situations and still require warnings for real missing content. |
| 2026-12-15 | In version `1.47.0.6`, two missing favicons inside reference buttons became missing attachments. Some literal URLs disappeared from prompts. | `chatgpt-controls.js` identifies the reference and preserves prompt text. `chatgpt-appearance.js` copies the label and `chatgpt-icons.js` collects optional artwork without delaying the archive. Keep illustrations using the same address independent. |
| 2026-12-15 | Long waits, repeated attempts and counts that included ordinary pictures made incomplete conversations hard to save. | Version `1.47.0.7` shares deadlines in `chatgpt-media.js`. The image and visualization readers use the format and the displayed size. `chatgpt-progress.js` offers Skip and shows grouped failures only in a warning. Keep the saved document’s capture notes separate. |
| 2026-12-15 | The red banner for missing history can move or replace its button between attempts. | `chatgpt-history.js` finds and checks the live control. `chatgpt-conversation.js` handles the countdown, up to five clicks per interruption, recovery checks and partial copies. Verify what the page received with `test/firefox-chatgpt-history.py`. |
| 2026-12-15 | As the panel changed size, the buttons could move away from the mouse pointer. | Version `1.47.0.8` puts the controls at the top right and lets the messages scroll separately. `chatgpt-progress.js` reserves space for the translated labels even while Skip is hidden. |
| 2026-12-15 | Two empty layers could triple a picture’s height. Even after an unavailable thumbnail became a short notice, its column could still squeeze a description into a few pixels. | `chatgpt-image-layout.js` keeps visible labels on the picture, removes redundant layers and restores the reading width beside a missing picture. `chatgpt-appearance.js` records the layout while the message is visible. The image and visualization readers use the same rules for notices. |
| 2026-12-15 | In version 1.47.0.8 a small credit could prevent the removal of an invisible full-size button. A wider window could expose strips alongside an image. | Version 1.47.0.9 measures the picture and each layer independently. The offline tests include narrow and wide backgrounds, a credit and neighboring descriptions. |
| 2026-12-15 | Nine missing website icons appeared as unavailable pictures. Firefox separated references from paragraphs and the collector disconnected ordinary links in previews. | Identify source buttons before reading their icons. Store the source boxes as inline elements. Preserve genuine reply destinations and leave commands and prompt links inactive. |
| 2026-12-15 | A long conversation repeated just 18 SVG designs 1,003 times. | Reuse the shapes of identical simple icons in the finished document. Test labels, dimensions, colors and the size of the saved page. |
| 2026-12-15 | Firefox could spend several seconds loading the capture code before giving any feedback. The gap reserved for Skip separated the other two buttons. | Version `1.47.0.10` opens the panel from the script already in the tab and passes the same controls to the collector. Keep Cancel at the far right and show Skip at the left only when useful. |
| 2026-12-15 | Two completed replies displayed a title while an earlier copy still contained a loading box with no image address. The collector waited 20 seconds for each box. | Exclude empty boxes when comparing copies. Drop a vanished box immediately. Allow up to three active seconds for an address, including time spent on earlier visits. Preserve saved pictures when a neighboring box disappears. |
| 2026-12-15 | The next picture could inherit the first picture’s report number when Firefox recognized the first as an icon. An interrupted save could also lose an icon Firefox had already displayed. | Keep the picture’s original number with its clock. Back up the pixels of a loaded small icon when the profile allows it. Always prefer the original data when available. |
| 2026-12-20 | Merged [SingleFile 1.48.0](https://github.com/gildas-lormeau/SingleFile/releases/tag/v1.48.0) at `24f893720ab2499f3d734bb5ccd98cd1ba441437` into the fork at `a428911db2abb7d9c4ed0fe51b1b7ae7e5784c09` for version 1.48.0.1. | Use single-file-core 1.33.1 with modern-screenshot 4.7.0. Keep the Gecko ID, Ctrl+Alt+E, separate profiles, ChatGPT capture and debug controls. The new proof methods use the existing save destinations. Keep both retired services out of manual and automatic saves. |
| 2026-12-20 | A browser check must exercise exactly the ZIP that readers receive. | Check that the source ZIP reproduces the Firefox package, pass both original ZIPs and their checksums to the Firefox jobs, then publish the same bytes. Move routine checks to `test/check-firefox.sh`. Reserve GitHub machines for manual release work. Remove automatic Mozilla publication. |
| 2026-12-21 | Added Chrome without maintaining a second implementation of conversation collection. | Keep the browser-specific sources and manifests separate. Shared tests reopen both downloads offline. Use the revision record to update the two upstream projects independently. |
| 2026-12-27 | Integrated both SingleFile 1.50.0 releases. | Keep one shared startup script and two browser-specific request handlers. Check the viewer, cookies, archive recognition and automatic saves with every capture engine update. |
| 2026-12-27 | Superseded the December 1 decision to distribute the repository README. | Since 1.50.0.2, `build-extension.sh` omits the project’s GitHub documentation. The release checks identify those documents by path. A blanket filter for `*.md` would also remove unrelated files. Leave published versions unchanged. |
| 2026-12-30 | Integrated both SingleFile 1.51.1 releases. | Check image bytes after each browser transfers them. Simulate both proof services when testing completed, canceled, skipped and refused saves. |

For changes predating the fork, the upstream commit above and its ancestors contain the original file-level history.

## Verification

| Command from the repository root | What it checks |
| --- | --- |
| `python3 -B test/upstream-sync.py` | Rehearses the separate Firefox and Chrome merges, aborts and restarts the Chrome merge, and verifies both histories without contacting either project. |
| `npm ci` | Installs the dependency versions recorded in the lockfile. Use the Node version from the build guide. |
| `npx eslint .`, then `npm test` | Checks JavaScript lint rules and runs the Node regression suite. |
| `./build-extension.sh --keyless` | Regenerates the Firefox runtime and creates both extensions and the source ZIP without a publisher key. Review changes in `lib/` before committing a source change. |
| `python3 test/firefox-chatgpt.py ./singlefile-extension-firefox.zip` | Uses Selenium, desktop Firefox, geckodriver and OpenSSL to exercise the packaged add-on against local conversation fixtures. Append `window-500 reverse-500` to run just the two 500-message cases. Set `FIREFOX_BINARY` and `GECKODRIVER` for installations outside the normal search path. |
| `python3 test/firefox-chatgpt-order.py ./singlefile-extension-firefox.zip` | Reproduces grouped prompts in Firefox, checks every row in the reopened archive, and distinguishes recoverable and persistent ordering problems. |
| `python3 test/firefox-chatgpt-history.py ./singlefile-extension-firefox.zip` | Tests the Retry control, older messages, misleading notices, progress and warnings using local pages in Firefox. |
| `python3 test/firefox-chatgpt-fixed-width.py ./singlefile-extension-firefox.zip` | Reopens saved code blocks offline and verifies the characters, alignment of the columns, scrolling, wrapping and neighboring text. |
| `python3 test/firefox-chatgpt-debug.py ./singlefile-extension-firefox.zip` | Tests the context menu, clipboard, numbered pauses, cancellation, startup and delivery. Run in an isolated desktop session because the test replaces the system clipboard. |
| `python3 test/firefox-chatgpt-controls.py ./singlefile-extension-firefox.zip` | Saves a conversation in debug mode, reopens it offline in a fresh profile and checks the contents, dimensions and behavior of controls. Run in an isolated desktop session. |
| `python3 test/firefox-chatgpt-startup.py ./singlefile-extension-firefox.zip` | Delays the main script in a temporary profile, presses the real shortcut and checks the panel, pause, cancellation, navigation, a failed start and ordinary saves. |
| `python3 test/firefox-chatgpt-placeholders.py ./singlefile-extension-firefox.zip` | Replaces empty boxes with text, remounts prompts, moves a photo past a skipped box and tests a late address. Measures active waits and reopens the archive offline. |
| `python3 test/firefox-chatgpt-media.py ./singlefile-extension-firefox.zip` | Measures active waits, replaces pending pictures, skips individual items and checks the final warnings and the offline conversation. |
| `python3 test/firefox-chatgpt-image-layout.py ./singlefile-extension-firefox.zip` | Measures frames, labels, captions and the space available for descriptions at three widths in each theme. |
| `python3 test/firefox-chatgpt-references.py ./singlefile-extension-firefox.zip` | Tests ordinary reply links, prompt text, inactive actions, inline badges and a long source name. |
| `python3 test/firefox-chatgpt-shared-icons.py ./singlefile-extension-firefox.zip` | Checks local references, offline rendering and the space saved by sharing drawings. |
| `python3 test/firefox-chatgpt-tab-icon.py ./singlefile-extension-firefox.zip` | Checks tab and citation icons, missing pictures, image settings and ordinary websites. Opens the saved conversations offline. |
| `python3 test/firefox-chatgpt-appearance.py ./singlefile-extension-firefox.zip` | Compares the live conversation with the reopened offline archive in Firefox using the same browser and window size. |

On the downloaded HTML, check the first and last messages, a message from the middle, order, repeated wording from distinct messages, and the rendering of rich content. Check that the open conversation returns to its reading position after the capture.

### SingleFile 1.48.0 and fork 1.48.0.1, December 20, 2026

The common ancestor was SingleFile 1.47.0, `3e2feec`. The [merge](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/9e6f3415a530ff4d7d6050bbff8201497133ce67) incorporated 26 upstream commits, including 1.47.1, and resolved 12 conflicts. The Arabic catalog needed both groups of new messages. The Dutch and Brazilian Portuguese directories now use `nl` and `pt_BR`. Comparing every key in the 19 catalogs against both parents and the common ancestor confirmed 513 fork changes and 342 upstream changes, including removals. The production build regenerated the four conflicting bundles from the merged sources.

[The first Firefox check](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/50680479145/job/156384937888) found a long source name overflowing its label. [The comparison](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/50682255508/job/156390297701) reproduced the same two pixels of overflow in 1.47.0.10 and the first candidate on one machine. In both themes at all three widths, Firefox used 12-pixel text lines with only 9 pixels between baselines. Normal line spacing gave the three lines 36 pixels. The second candidate applies that spacing only to expanded citation labels. The original test and its tolerances are unchanged.

[Release run 3](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/50682704382) passed all 17 jobs on [commit `accc902`](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/accc902abd8c8401da79735558cf30359aa504ae). The GitHub machines used Node.js 26.15.0, Firefox 162.0.1, geckodriver 0.37.1 and Selenium 4.54.0. All conversation tests used synthetic pages served locally.

- ESLint, all 129 Node.js tests and both packaging checks passed. Rebuilding the source ZIP reproduced all 215 files in the Firefox ZIP byte for byte. The source archive contained 247 files from the build commit and 85 files from the two pinned dependencies.
- Firefox upgraded the fork from 1.47.0.10 with SingleFile 1.48.0 installed in the same profile. Both extensions kept their own settings and shortcuts. Ctrl+Alt+E saved 24 messages in order. The original extension saved an ordinary page.
- All 42 conversation and saving cases passed, including two 500-message histories. Firefox preserved all 217 messages in the grouped conversation exactly once and in order. The ten history and retry checks passed.
- The full source name fit in both themes at 500, 900 and 1,366 pixels. All 52 links kept their destinations and all 88 badges stayed with their text. The 75-line table stayed aligned. The 30 saved PNGs matched the originals. The 30 drawings in the separate rendering test retained their positions and colors when reopened offline.
- The Firefox suite at `04d33c5db3cc7fa5d6487ebbb8d7f2e107c75b74` passed all 300 cases on the ZIP and all 300 on the checkout. The cases include private windows and proofs of existence.

The versioned and unversioned downloads are copies of the original GitHub build. The repository records these results and checksums after packaging, so the guide inside each ZIP describes the build at the tested commit.

| Package for version 1.48.0.1 | SHA-256 |
| --- | --- |
| Firefox | `624dc2138eaaede6906e86979508506707af8b2cf4910ee5c84a6d5528beb85a` |
| Source | `75949c3b16d0ca5e2ae46816fa4e975fdee154a6c371875d4c349db53a2a26e1` |

### Startup and image waits in version 1.47.0.10, December 15, 2026

Firefox 162.0 with geckodriver 0.37.1 and Selenium 4.54.0 reproduced the delays on version 1.47.0.9. Two synthetic replies changed from empty image boxes to ordinary text. The previous version waited 20.1 seconds and reported two failed images. Another test held the main capture script until the keyboard shortcut had been pressed. The previous version displayed no controls during that interval.

The new Firefox tests use a temporary profile, original sample conversations and a local HTTPS server. Hold the main script until the preparation panel is visible. Measure the image wait in the tab from the time Skip appears. Pause the save, replace the box and confirm the clock keeps the time already spent. Save a genuine image that arrives after more than three seconds. Reopen the downloaded HTML offline in a separate profile and verify the text, links and pictures.

The first full run exposed two timing problems. When an image changed into a small SVG icon, the next image could take its number in debug reports. Stagger the two waits by 750 milliseconds to force another inspection between them. Also try navigating away while Firefox displays a small icon whose second request has stalled. Check the original icon’s dimensions and color in the saved page even when its address no longer works.

The following checks passed locally. GitHub reported no Actions runs for the software commits. The tests used local examples, with no connection to a live ChatGPT account.

- The keyless build, ESLint and all 108 Node.js tests passed. The two packaging checks passed. The new startup and image tests also run in the Firefox workflow. The build job now allows 35 minutes for its longer list of sequential browser checks.
- The real keyboard shortcut displayed one panel before the main script was available. Pause survived the transition. A failed start, an early cancellation and a change of conversation each closed the panel. Separate layout checks used all 19 sets of packaged button labels at widths of 500, 720, 990 and 1,280 pixels. The controls stayed in place across five states at each width.
- The wait for the two replies that changed to text lasted 176 milliseconds. The saved page kept the titles, captions and links with no missing-image warning. The empty boxes that remained visible took 3.019 active seconds across a pause and replacement. A PNG that arrived after 4.900 seconds reopened offline. Firefox also saved the photo that moved into a skipped box’s position and the upload from a prompt that returned twice without its thumbnails.
- Two pending PNG downloads and a busy SVG reached their common 20-second limit even when the page replaced all three elements halfway through. The final warning counted two images and one visualization. An icon with a revoked address retained its size and color offline. The two missing pictures triggered separate debug stops with their original numbers. All ten tests of the Retry control and earlier history passed.
- All 42 conversation and ordinary save cases passed, including both 500-message conversations. The dedicated Firefox tests checked message order, formatting, picture placement, controls, icons, source labels and debug reports. Firefox also passed the upgrade from 1.47.0.9 and saved pages with both add-ons installed together.
- All 256 functional tests from revision `20f4930db62ddd65830d73c57ecb5157b685b828` passed against the packaged extension and again against the checkout. The README links, both versioned ZIPs and both unversioned copies were checked. Rebuilding the downloaded source reproduced all 265 entries of the Firefox ZIP byte for byte. The repository adds the verification record and checksums to this guide after packaging.

| Package for version 1.47.0.10 | SHA-256 |
| --- | --- |
| Firefox | `b8fd65d96dae0b6fbdd98647deb2efa2ff5327f3222b47513d8ccf1fcbcd96ad` |
| Source | `013364fccab3b4f01334fdac0385da932ebe38be2cf7232f222292c837ce0a6c` |

### Photographs, links and repeated drawings in version 1.47.0.9, December 15, 2026

The public tests use original sample text, local test addresses and synthetic images. Use Firefox 162.0 with geckodriver 0.37.1 and Selenium 4.54.0. Resize the same downloaded HTML to 500, 900 and 1,366 pixels in each theme. Check all four edges of the photograph against its background and compare text positions before and after the save. Read the actual pixels of the saved icons. Counting SVG elements alone cannot establish that Firefox painted them.

Version 1.47.0.8 reproduced a 774-pixel frame around a 360-pixel photograph, a 520-pixel background around a 457-pixel landscape, nine website icons reported as unavailable pictures, 52 links with no destination and 88 references outside their paragraphs. The first update restored all 52 links and 88 references. A longer source name exposed another issue. The text could wrap while its container kept the height of a single line. The collector now lets that container grow.

The Firefox test uses three window widths in both themes. The square picture and its frame both measure 360 pixels high. The landscape and its frame both measure 457 pixels wide. All 52 ordinary reply links keep their destinations and all 88 source badges stay in their paragraphs. Check the spelling and capitalization of the source name as well as the space it occupies. A missing site icon must leave the entire name readable.

GitHub reported no push runs for `a91d342` or `7159dc1`. The following checks ran locally. The Firefox profiles used local test pages. The original conversation and its images remain outside the repository.

- The light and dark tests kept all ten source names readable when nine website icons were missing. Capture continued immediately. The upgrade from 1.47.0.8 preserved the exact address and both labels in the prompt. The link in the reply still worked. With the original SingleFile installed alongside this fork, both toolbar buttons saved ordinary pages and the fork saved all 24 test messages.
- The 1,003 icons in a separate local sample produced identical screenshots before and after the save. The HTML for that sample fell from 2,861,249 bytes in 1.47.0.8 to 275,413 bytes in 1.47.0.9. Measure the effect on a complete conversation separately. The public test builds its own drawings.
- All 42 cases in `test/firefox-chatgpt.py` passed. Firefox saved both 500-message conversations in order, loading nine earlier batches in the reverse layout. The 217-message test retained repeated prompts. The tests for earlier messages, missing and delayed graphics, the 20-second limit, skipping a wait, text tables, pause, cancellation, debug reports and tab icons passed. The 28 measured elements stayed in the same positions at both widths in each theme.
- All 256 Firefox functional tests from revision `20f4930db62ddd65830d73c57ecb5157b685b828` passed against the checked-out extension and again against the packaged download. The versioned downloads and their unversioned copies matched. Rebuilding the downloaded source without a store key reproduced the contents of all 264 entries in the Firefox ZIP. ESLint and all 101 Node.js tests passed on the checkout and the rebuilt source.
- Only README.md and BETTER_AGENTS.md changed inside the two archives when we corrected the npm version in the documentation. The repository adds this verification record and the checksums after packaging.

| Package for version 1.47.0.9 | SHA-256 |
| --- | --- |
| Firefox | `6ad669ea39152287d048ec04d56acb064e4f2c62b2038bc184c50b1b6f212ed1` |
| Source | `8f50685f7154d9f8e4acc3abb47ef790a872b02c2eb027c7742298d2aca5d7e4` |

### Picture layout and saving controls in version 1.47.0.8, December 15, 2026

The original excerpts lacked their stylesheets. Local test pages reproduced the symptoms with an invisible Open button, shading and two different ways of laying out columns. In version 1.47.0.7, a 288-pixel picture left a 576-pixel gap and a 488-pixel reading column left only 20 pixels for the description. In a separate local check, the original 1,290 × 860 JPEG displayed at 720 × 480 with an extra 960 pixels below it. Use synthetic examples in Git. Keep private excerpts and image bytes outside the repository.

The first fix removed the empty layers but left a gap under a picture with visible labels. The next build kept both a button label and text supplied by CSS on the picture. Test all three pictures after resizing the offline page. For missing pictures, cover an explicit failure, a deletion, an unavailable file and a skipped download. Check the original order and width of the heading and list, plus the link around the failed image.

The panel test first reproduced movement with version 1.47.0.7. In a test build, the panel grew from 234 to 318 pixels wide and from 103 to 162 pixels tall. The buttons stayed 65 pixels from the top of the window. Pause and Resume each occupied the same 72 by 28 pixels. Separate narrow-window checks covered English, French and Russian labels with 100 warnings.

The [packaged software and tests](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commit/64550f8d431262da24cce6905641d6c2733cde4f) passed the following checks on December 15. GitHub reported no push workflow for this commit. The tests ran locally in disposable Firefox 162.0 profiles with geckodriver 0.37.1 and Selenium 4.54.0. We tested local copies with reconstructed styles. We did not open the original live conversations.

- At window widths of 1,280 and 520 pixels, all three picture frames ended at their captions. The two visible labels stayed over the third picture. All four notices left the heading and list the full reading width. The original picture link remained usable and the working thumbnail stayed beside its credit. In the separate test with a JPEG, the 960-pixel gap fell to zero and the description regained all 488 pixels of the narrower column. The embedded JPEG matched the original byte for byte.
- Firefox kept each button in the same position while Skip appeared and disappeared and Pause changed to Resume. The five media tests, pause, cancellation, keyboard controls, all ten history tests, debug reports and tab and reference icon tests passed. A temporary upgrade from 1.47.0.7 preserved literal addresses and link labels in the offline chat. The original SingleFile 1.47.0 and the fork each saved an ordinary page in the same profile. The fork also saved all 24 messages in that profile.
- The 500-message and 217-message conversations reopened in order. In the 500-message case Firefox kept at most six messages in the live document at a time. The order recovery tests, 75-line table, ordinary pages, selections, frames, keyboard shortcuts, attachments, deletions, chart bars, 30 PNGs, delayed graphics and drawings in separate frames passed. Firefox measured the same positions for 28 elements at both widths in each theme.
- All 256 checks in the pinned Firefox suite passed against the built checkout and again against the Firefox ZIP. Use `node extension/run.mjs --browser=firefox --release --shards=3` in the companion test directory to exercise the ZIP. Check that the output names `singlefile-extension-firefox.zip` for every group.
- The keyless build, ESLint and all 101 Node.js tests passed. Both downloads linked from the README matched the local ZIPs. Rebuilding the downloaded source reproduced all 263 entries of the Firefox package and passed ESLint and the 101 tests again. The two unversioned download addresses use the same bytes. This verification record is the only change after packaging.

| Package for version 1.47.0.8 | SHA-256 |
| --- | --- |
| Firefox | `3228f664a5e1970db2b144f3df32ae314578abdab72892b5c9b407b4d37b3a4b` |
| Source | `bea928f25960bf90616aec8114bfdf103a15e37d1e4c4e2c54192005fc61cb4c` |

### Media and history in version 1.47.0.7, December 15, 2026

Firefox 162.0 with a fresh profile reproduced two missing reference icons counted as attachments on version 1.47.0.6. A development build of 1.47.0.7 saved the same example in 2.9 seconds instead of 17.5 seconds. The media tests also replaced three pending items after ten seconds. The measured wait ended at the original 20-second deadline. Firefox reopened the files offline. Ten simulated history cases covered a persistent notice, successful and repeated recovery, a disappearing banner, an unrelated quotation, a busy button, missing and ambiguous controls, Skip and a debug save.

Two delayed drawings appeared only after Firefox showed at least 65 percent of each one. The collector now scrolls a loading marker into view before waiting. A frame with a hidden body also supplied a blank still. The renderer now checks the visibility of the body before treating its background as artwork. The 30 delayed graphics and all six separately mounted graphics passed the offline comparisons. GitHub reported no push workflow for `919b7ba`.

An image address can lack a filename, particularly when ChatGPT creates a temporary address. `chatgpt-attachments.js` retains the displayed dimensions while it has access to the picture and checks the format returned by the server. Firefox recognized a 100 × 50 visualization and an 18 × 18 icon at the same address. `chatgpt-appearance.js` also removes an empty, busy SVG from a reference button while retaining the source label.

The first sixteen scrolling and recovery cases passed, including 120 messages, missing turns, empty messages, late updates and a reversed list. The 500-message test kept all messages in order with at most six mounted at once. Firefox repeated the test with a reversed list and at most eight mounted at once. The pinned Firefox suite passed all 256 checks in three groups of 77, 90 and 89. The later format checks passed separately, including four missing icons and two missing images in one warning.

GitHub reported no push workflow for the format update at `d7862c1`. Node.js 26.15.0 passed 101 tests after the final size check. ESLint and the keyless build passed. The generated runtime matched the committed files. Both ZIPs passed integrity and contents checks. The versioned downloads match the older unversioned addresses byte for byte.

The test package at `b64a607` exposed a distinction between the artwork in a reference button and a preview in a genuine upload tile. Two attachment cases failed. One saved an 8-pixel SVG preview instead of the original 720-pixel PNG. In the other, the page showed two attachments at different times. Dropping the second tile also lost the first picture when the page temporarily replaced it with a loading symbol. `chatgpt-attachments.js` now establishes which files belong to the prompt before it classifies their previews. Preserve the link to the original and the positions of all upload tiles. The Firefox attachment test again kept the 11 available uploads in order, counted only the two unavailable images and checked both desktop and narrow windows.

After updating the extension from 1.47.0.6 in a disposable profile, the test used a source button in both a prompt and a reply. The local test server returned a missing icon in each case. Both labels survived, the URL with a query and fragment remained selectable, the prompt links had no action and the ordinary reply link still worked. The save took 3.4 seconds. The tests use simulated conversations on an isolated local server.

All 42 cases in `test/firefox-chatgpt.py` passed over the course of testing. The checks included an offline comparison of 30 PNGs with their originals, 30 graphics in separate renderers, 24 color samples in six drawings, and individual tests of attachments and missing pictures. The debug tests, the 217-message ordering check, both widths of the 75-line table and four appearance checks also passed. GitHub reported no push workflow at `b64a607`.

Firefox 162.0 can report the size of the alternative text when an SVG fails to load. For example, an image specified as 120 × 48 CSS pixels had an alternative text rectangle of 143 × 23. `chatgpt-media.js` uses the CSS dimensions of a missing picture when the page supplies them. A loaded SVG still uses its actual displayed size. Keep this distinction covered by `test/chatgpt-visualizations.test.js` and `test/firefox-chatgpt-media.py`. In the combined test, Firefox reported “2 icons, 3 images and 4 visualizations failed to load.” The warning counted the confirmed deletion separately. All seven missing pictures and drawings retained their descriptions, and both reference labels appeared without broken icons.

| Package for version 1.47.0.7 | SHA-256 |
| --- | --- |
| Firefox | `febe505065d801c6bedaa324dbb2eefad3d60570fdce7e917042b1fa277d3d79` |
| Source | `b70668e3966a90ceb541642ba9267eeb0bda8df73476fcae9510fdb52d7603f6` |

The final checks used Firefox 162.0, geckodriver 0.37.1 and Selenium 4.54.0. After the last change to SVG sizing, the versioned Firefox ZIP passed all five media cases, the controls and icon tests, all ten history cases, the upload, deletion and reply-image cases, the graphics and bar chart checks, message ordering, fixed-width text, both themes and the debug suite. The three groups of the pinned functional suite passed all 256 tests again on the packaged software. Rebuilding the source downloaded from GitHub reproduced the contents of all 262 entries of the Firefox ZIP. ESLint and all 101 Node.js tests passed again in that separate build.

GitHub reported no push workflows for `b64a607`, `d2cfe13` or `7ce36d6`. The runs above took place locally against isolated Firefox profiles. All five implementation and packaging commits are in the fork. The links in the README at `7ce36d6` returned the two packages with the checksums above. Publication uses a fast-forward to the verified software with this record of the checks. Verify the two public downloads again after promotion.

### Tables and citation icons in version 1.47.0.6, December 14, 2026

Firefox 162.0 reproduced the three stops with the previous Firefox ZIP. A local page used the reported table structure and two citations. The local server returned HTTP 404 for both icon addresses. Version 1.47.0.5 waited about 7.5 seconds for a graphic over the completed table. Changing the layer’s width from 578 to 478 pixels triggered another copy notice. Two missing icons then interrupted the save separately. Version 1.47.0.6 saved the same example without pausing. The offline copy kept the header, all nine data cells and both source names. The public tests use invented examples.

The Firefox appearance check also exposed a problem in the test. When Firefox aligned an element screenshot with the bottom of a narrow window, a fading scrollbar could cover the last divider. That happened on the original test page with the extension unloaded. The test now centers the examples and samples the same column in a screenshot of the window. It still checks the exact thickness of each line and the spaces between lines.

The combined Firefox test passed on the packaged software at `5793bb6`. The debug and icon suites also passed, including the two cases where a missing illustration shared an icon’s address. The tests recovered all 30 delayed graphics and all six graphics displayed in separate frames. The offline appearance checks at `b42e75b` matched 28 elements at both widths in both themes. The three groups of functional tests passed 77, 90 and 89 checks respectively. Node.js 26.15.0 passed 88 tests, and ESLint found no errors. GitHub reported no push workflow for either commit.

An additional comparison with 1.47.0.5 found that the first implementation omitted working icon addresses when a reader chose to link blocked images. Commit `f5923c8` preserves those addresses. The expanded icon tests passed with nine combinations of page content and image settings, two missing illustrations and a regular website. The combined example, debug tests, appearance tests and control tests passed again. All 30 reply images matched the original files byte for byte. After an update from 1.47.0.5, the fork and SingleFile 1.47.0 both stayed active in Firefox. The fork saved all 24 test messages.

GitHub reported no workflow run for the push of `f5923c8`. The local checks on that build passed all 88 JavaScript tests and all 256 Firefox functional tests. ESLint found no errors. The functional tests used revision `20f4930db62ddd65830d73c57ecb5157b685b828` of SingleFile’s test suite with the repository’s patch for the fork’s name and version.

The versioned Firefox and source ZIPs in `downloads/` are the distribution for 1.47.0.6. Both older unversioned links serve copies of the same packages. For publication, compare the packaged runtime with the tested build, run the Firefox example from the downloaded ZIP and compare the SHA-256 checksums of both public downloads with the local originals. Preserve earlier versioned downloads.

### Earlier messages and fixed-width text in version 1.47.0.5, December 13, 2026

Firefox 160 reproduced both failures in the 1.47.0.4 download. A local page showed a red error above message 5. The old collector saved messages 5 through 16 with no retry and no warning. In the new tests, a second attempt brought back messages 1 through 4. The archive had all 16 messages exactly once in order and the original reading position was restored. A persistent failure allowed three attempts, then produced the same warning in the progress panel, the summary and both ends of the saved page. An alert that vanished without revealing an earlier message also resulted in a warning. A quoted error inside a reply never started a retry.

The original ChatGPT error markup was unavailable. The Firefox cases use simulated notices, including an inline label with no space before Retry. Additional checks covered a delayed error after a numbered start, Spanish and Catalan text, pause, resume, cancellation, a disabled button, no button, several buttons and a change of conversation. When a retry replaced the list, the archive kept only the original messages already collected and reported the interruption. Debug mode captured the original notice before the first attempt and recorded the subsequent attempts.

A plain-text block had 75 lines of 85 characters each. A local test supplied the missing page styles and a font available only on the live page. In the 1.47.0.4 archive, only 17 lines retained all 85 characters. The new archive kept every character, including all 2,150 spaces. The three borders stayed aligned on all 75 lines in offline Firefox at window sizes of 1280 by 840 and 510 by 760 pixels. Additional tests checked tabs, wrapping, leading blank lines, syntax colors, horizontal scrolling and proportional text around the block. The published tests use invented content.

Node.js 26.15.0 passed all 86 tests. ESLint reported no errors.

**Promotion checkpoint, December 14, 2026.** GitHub reports that the four software commits ending at `10ebefbd5d2f8d68cab354281b0df460e006ae57` extend the previous public commit `841ab444a99c3d9eedf9d8b5d457eb61e59a86dd` without divergence. The Firefox manifest and the README identify version 1.47.0.5. The versioned Firefox ZIP (1,923,139 bytes) and source ZIP (1,755,912 bytes) match their unversioned counterparts by Git blob identifier. GitHub reports no workflow runs or commit status checks for the software commit. The tests described above were performed during development; this promotion does not rerun them or compare the downloaded bytes with local build copies. The actual live-site history-loading error remains unverified.

The promotion adds a Contents section to the README and updates this maintenance guide. It preserves the previously built versioned ZIPs, including the documentation present when the source ZIP was built. No GitHub Release is needed because this repository publishes the packages directly in `downloads/`. The enabled CI workflow listens for pushes to both branches, but a push through the GitHub integration may not start it. Both branches reached `0d6bb41` before work began on version 1.47.0.6.

### Grouped messages in version 1.47.0.4, December 13, 2026

The old collector reproduced all 198 saved keys, the 201 observed links and the erroneous final order in a local replay. All 163 transitions in the main scrolling pass overlapped. Replaying all 166 recorded views with the corrected collector produced one sequence of 217 messages with 216 links and no conflicts or duplicates. The replay verifies positions and relationships. The replay did not retain every overwritten message body.

Firefox 160 reproduced the loss of 19 messages and the incorrect warning with the 1.47.0.3 ZIP. Using invented text, the updated extension saved 119 prompts and 98 replies exactly once in order, even with repeated wording and a shift in the last reply’s position. The offline checks compared all messages, speakers and formatting and verified that Firefox returned to the starting position.

Node.js 26.15.0 passed all 77 tests and the repository passed ESLint. In addition to the checked-in tests, an independent comparison checked the order analysis on every directed graph of four messages and a separate chain of 100,000 messages. The Firefox tests reproduced a temporary gap, a permanent gap, a temporary reversal and a reversal that depended on the scroll position. In all four cases, the archive kept all eight messages. Only the two persistent problems produced a note. Checking a reversal twice at the same scroll position had proved insufficient, so the collector now requires agreement at distinct positions.

The Firefox 160 checks during development also covered a 500-message reverse timeline, interruptions, a change of conversation branch, slow and empty messages, keyboard commands, ordinary pages, selections, frames, uploads, illustrations, charts, controls, tab icons and both themes. Debug mode saved the complete 217-message fixture without pausing. For a persistent contradiction, the clipboard report identified the two disputed messages and preserved both readings. The report stayed out of the archive.

Version 1.47.0.4 was packaged at `8f58fdf`. GitHub reported no Actions run for that commit.

### Browser tab icons in version 1.47.0.3, December 11, 2026

Firefox 160 reproduced the reported `archive-resource` pause in 1.47.0.2. The local replay used the eight message structures and tab-icon declarations from the report, with scripts and external destinations removed and local artwork substituted. All eight messages had been collected when the guessed `/favicon.ico` request failed. The new collector saved the messages, in order, and embedded the tab icon. Only invented conversations and artwork are used in the repository tests.

The tab-icon test opens each conversation archive with networking turned off. It checks the complete text of all eight messages and the bytes of the icon. It exercises a relative icon address, an invalid image, alternative icons, image blocking, disabled icon saving, resource size limits and a genuine missing file. The debug test separately uses `/favicon.ico` as a missing illustration inside a reply. Ordinary website captures continue to use SingleFile’s usual icon lookup.

### Message controls and loading checks for version 1.47.0.2, December 11, 2026

Firefox 160 reproduced the false debug pause in 1.47.0.1 on a local page with the affected prompt and seven substitute messages. The new collector saved all eight messages, the exact reference label, both icons and the four reply action bars. Firefox showed no debug pause or capture warning. The replay used the original prompt structure with private destinations and identifiers replaced. The repository test uses invented content throughout.

- A fresh Firefox profile opened the test archive offline. Five controls matched their live text, dimensions, colors, opacity, borders and font weight. Clicking them left the page and focus unchanged. The ordinary citation retained its destination. The archive retained the selected option and checked box and omitted hidden values, the password and unsent drafts.
- The debug tests also check a genuinely empty message with a visible toolbar. The extension must report the missing message even though the Copy command and its icon are present.
- The light and dark comparisons at 540 and 1,100 pixels each matched all 28 measured elements. ESLint and all 53 Node.js tests passed.

### SingleFile 1.47.0 integration and tests of version 1.47.0.1, December 11, 2026

Both branches started at `193226b`. The common ancestor with the upstream release was SingleFile 1.44.1, `cd40101`. The merge includes the intervening 1.45.0 and 1.46.0 releases. Retain the fork’s lowercase `README.md` and avoid introducing a second README that differs only in capitalization. Regenerate compiled files after resolving source conflicts. The Firefox manifest changes the version and removes the `identity` permission.

- Node.js 26.15.0 passed 53 unit tests. ESLint passed. The three groups of the pinned Firefox suite passed 77, 90 and 89 checks respectively. These 256 checks include leaving a page during loading, automatic saves, canceled downloads, linked images, UTF-8 byte order marks, selected text inside shadow roots and saved file names.
- The package check inspects the manifest, source, translated labels, help and generated JavaScript. The profile tests cover upgrades, imports, edits and enabling synchronized settings. In Firefox, two old profiles selected the retired services and stored dummy sign-in records. The upgrade removed both records and both choices. Firefox selected local downloads, kept a named profile’s compression setting and still displayed the WebDAV controls.
- The upgrade test installed SingleFile 1.47.0 and fork 1.44.1.8 in one disposable Firefox 160 profile. It created a named settings profile in the fork and loaded the new ZIP. The fork kept its profile and Ctrl+Alt+E. SingleFile retained Ctrl+Alt+S and its separate profiles. On the same tab, the upstream button saved five mounted messages, the fork saved all 24 in order and the upstream button saved five again.
- The debug suite exercised clipboard permission, manual copying between two scheduled checks, preserved evidence, errors during collection and file delivery, cancellation and a subsequent ordinary save. A synthetic image changed to 42 pixels wide in the same operation as the second manual copy. The old panel missed that change. The new report included it after the unchanged snapshot.
- The light and dark fixtures matched the live layout for all 28 measured elements at widths of 540 and 1,100 pixels. A toolbar save retained all 30 delayed graphics across 24 messages, and the separate graphics rendered outside the message elements also kept their positions. The color checks compared six graphics at 24 points. Offline tests also verified deleted image labels, attachments, selections, frame capture, ordinary saves, the keyboard shortcut and cancellation.

### Debug mode verification for version 1.44.1.8, December 11, 2026

The tests used Firefox 160 on Linux with synthetic conversations served on the same computer. No private ChatGPT conversation or cloud storage account was involved.

- The right-click command stopped at an empty message. Denying the optional clipboard permission left a working manual copy button. The report contained the complete one-mebibyte test string, an open shadow root and a readable child frame. Canceling produced no archive.
- After granting permission, Firefox automatically copied separate reports for two pictures in one reply. Recopying after a graphic appeared appended its new state and left the first snapshot intact. A change of message identity preserved both identifiers and both source elements. Continuing produced a readable partial archive without the diagnostic report.
- Two message groups with no overlap produced an ordering report that included the proposed sequence. A blank drawing produced evidence of its reserved space before the collector moved away. A missing image produced a report while SingleFile assembled the archive. A rejected WebDAV write paused the save before cleanup. Starting a second capture in the same tab produced a separate report tab.
- The final empty-message warning identified the missing turn and the two readable messages already collected. Saving the same conversation again with the toolbar completed without a pause. The clipboard still held the earlier report.
- An ordinary capture with at most four messages visible at a time preserved 24 messages and all 30 delayed graphics in the correct positions offline. A separate capture preserved the deleted-image labels, surviving pictures and surrounding text. Firefox verified 30 original reply images byte for byte and compared 120 color samples. The bar chart passed at two widths. All 28 measured layout elements matched in both themes at widths of 540 and 1,100 pixels.
- The default keyboard shortcut, ordinary page, selection and frame saves passed. Node.js 26.15.0 passed all 40 tests, including concurrent failures, cancellation with a second report waiting, and a failure that reappears after recovery. ESLint passed.

Keep the one-save command separate from ordinary captures. Keep the corresponding source link in the README’s Nerd Section.

### Horizontal divider verification for version 1.44.1.7, December 8, 2026

The reported divider occupies 17 vertical pixels. ChatGPT paints the center pixel and leaves the eight pixels above and below it clear. Version 1.44.1.6 kept the height, padding and gray background color but omitted the CSS rule that restricts the background to the content area. Firefox then painted all 17 pixels in the saved conversation. A shared conversation can also mark a divider with `aria-hidden="true"`. The extension copies the visible divider along with that attribute so it looks the same and remains silent for screen readers.

A Firefox 160 toolbar test replayed a public conversation with its original page, renderer and stylesheets served locally. Version 1.44.1.6 dropped the shared-page divider between the two search interfaces. With 1.44.1.7, the offline file displayed the same single row of gray pixels as the rendered page at window widths of 940 and 1,280 pixels. Firefox measured eight pixels of clear padding on each side of the line and the same 16-pixel gaps to the neighboring sections.

The Firefox appearance test samples each row of pixels down the middle of six examples before saving and after reopening the toolbar download offline. Three examples draw a one-pixel line using different markup, including a shared-page component and a native HTML horizontal rule. The other examples are a four-pixel divider, a deliberately filled 17-pixel band and a three-pixel horizontal rule drawn with a border. Run the `light` and `dark` cases to check the color and spacing at window widths of 540 and 1,100 pixels.

### Bar chart verification for version 1.44.1.6, December 8, 2026

In a chart test, Firefox displayed 12 horizontal bars. Every bar had a height of 16 pixels. Each width represented its value as a proportion of the largest value. The archived copy preserved the blue background and the percentages but omitted the height. A fresh toolbar save of the public shared conversation with 1.44.1.5 also lost the percentage widths because ChatGPT supplied them through custom properties.

Run the `bar-chart` case with the packaged Firefox add-on. It checks two ways ChatGPT assigns a size, directly on an HTML element and through a CSS custom property. The test takes color samples in the live chart and the offline file, checks the heights and relative lengths of the bars and measures both columns of labels at two window widths. It also covers a genuine zero value, an empty colored bar sized by a stylesheet and a reply that expands after saving.

### Reply image verification for version 1.44.1.5, December 8, 2026

ChatGPT’s reply image component (`data-d-component="image"`) contains an `img` and a separate loading cover (`data-d-image-loading`). The browser can already have the full PNG while the image is still completely transparent. A local Firefox 160 reproduction used 30 original PNGs, the live component markup and the opacity values from a saved conversation. Version 1.44.1.4 kept every PNG but displayed 19 at the wrong opacity. Version 1.44.1.5 kept the same bytes and displayed the original colors at all 30 positions. The conversation and its artwork are private.

The public `reply-images` test generates 30 distinct PNGs. It includes pictures supplied directly in the page, temporary image URLs, a source that appears after scrolling, and a loading cover that stays visible. The test opens a toolbar download offline, compares each PNG with its original bytes and samples four displayed colors per illustration. It also checks the transparent portion of each PNG, captions, a watermark and a citation icon. Run `reply-images-unavailable` to check what a reader sees when the middle of three illustrations never receives an image source.

### Renderer capture verification for version 1.44.1.4, December 8, 2026

In Firefox 160, place the full 780 × 512 Crumb 3910 reference in a sandbox and cover it with a persistent white layer on the chat side. The 1.44.1.3 bitmap and offline display both contained the cover. With the new renderer capture, both matched all 399,360 original pixels. Moving intentional opacity into the artwork preserved that opacity on reopening. The private failed archive was unavailable, so this reproduction isolates mechanisms that can cause the reported symptoms.

The packaged `renderer-content` fixture combines a translucent frame, an opaque cover, a transparent frame that draws later, a covered native canvas, authored colors that change after 32 seconds and a permanently empty frame. It measures four known colors in the PNG and in the offline display, verifies paragraph order and requires an inline note for the empty frame. The `renderer-many` case uses 30 individually colored drawings across 61 turns. The `lazy-visuals-30` fixture independently exercises mounting and removing turns during traversal. Run `graphic-colors` for shared caption opacity and projected frames after resizing.

### Visualization color verification for version 1.44.1.3, December 8, 2026

A local Firefox 161.0.1 conversation used a full-color screenshot as the image inside an opaque iframe. The chat began scrolled away from the drawing. In separate runs the graphic appeared through a fade on its wrapper, a fade in the sandbox, a fade inside a second nested sandbox, or a JavaScript change after six seconds at 12.5% opacity. Firefox’s toolbar saved the conversation and the resulting HTML was reopened offline.

With the previous published ZIP, a dark purple pixel changed from (27, 21, 46) live to (225, 224, 228) inside the PNG. A separate reference image measured (226, 225, 228) in the same area. The new capture kept the finished artwork at its original colors, including the faint details across the corrected timeline. A control that intentionally kept the whole chart at 12.5% opacity matched the permanently pale live reference.

The `graphic-colors` regression uses synthetic charts with independently known swatches. It samples rendered colors in Firefox before collection, initiates a fresh toolbar save, then compares both the embedded bitmap and the reopened page. Separate checks cover an SVG’s translucent accent, a translucent wrapper shared with a caption, a frame drawn outside its logical wrapper, and a pale card. The procedure also checks the order of messages and each chart’s position between paragraphs. A separate native-SVG check disabled the screenshot callback. Version 1.44.1.2 froze the chart wrapper at opacity 0.125. The new collector saved opacity 1 after the reveal and preserved the drawing’s original fill opacity of 0.16. With only the nested-frame check disabled, the ten-second nested reveal incorrectly saved the purple swatch at (140, 137, 150). Enabling the check recovered all 24 swatches and both caption colors in the reopened file.

The six-graphic color regression passed in Firefox 160.0 and 161.0.1. Both archived captions and the graphic in the translucent wrapper matched the originals. Removing CSS anchor positioning for the projected frame preserved its color and kept it in its own message. Firefox 160.0 upgraded the previous published ZIP in place and retained the customized keyboard shortcut and stored setting. Firefox 161.0.1 again saved all 30 deferred graphics in their original positions in 180 seconds. At widths of 540 and 1,100 pixels, the light and dark appearance tests retained all 28 sampled elements with a maximum measured layout difference of 0.00 pixels. Both 500-message conversations retained every message in order. The forward run took 244 seconds and the reverse run took 280 seconds. All 182 upstream Firefox functional checks, the 37 Node unit tests and repository-wide ESLint passed. Rebuilding the supplied extension sources reproduced all 20 production bundles.

### Deferred visualization verification for version 1.44.1.2, December 7, 2026

The Firefox fixture contains 30 graphics in 24 messages. The first two and the last are already warm. Each remaining graphic needs 2.2–3.2 seconds of continuous exposure or its pending load is canceled. Some begin as reserved space between paragraphs. Others are plain HTML cards or draw into a canvas or sandboxed frame. One long answer contains eight graphics.

On the published 1.44.1.1 ZIP, only graphics 1, 2 and 30 were recognizable in their original positions. The regression reopens the saved HTML with Firefox offline, checks every graphic’s position between its own paragraphs, samples its colors and last row, rejects extra copies and compares the live completion count with the file. A separate fixture covers several graphics with the same frame title or overlay owner, a sandbox parked and reparented by the app, a hidden pending marker, an 18-second startup, delayed paint after the sandbox reports ready, and an SVG whose outer wrapper has no size.

Firefox 161.0.1 reopened all **30/30** graphics exactly once, with their expected pixels or native content, in the right responses and between the right paragraphs. The final panel agreed with the file. This run took 180 seconds with at most four of the 24 messages mounted at once. All **6/6** graphics in the separate frame test also passed, including the chart that stayed blank for more than five seconds after its frame became visible. The archived text and reading position were preserved in both tests.

- A lone unmarked chart appeared after 9.2 seconds in a gap between paragraphs. A different chart announced by a hidden marker took 17 seconds. Each archive kept all 14 messages and the complete 280-pixel-wide picture. A permanently pending marker left one capture note and all 14 messages.
- Both 500-message tests retained every message in order. The forward run took 249 seconds with up to six messages mounted. The reverse run took 284 seconds with up to eight mounted and nine batches of older history. The 120-message conversation took 71 seconds.
- Light and dark appearance matched at widths of 1,100 and 540 CSS pixels across the 28 sampled elements. Pause, resume, cancellation and exact reading-position restoration passed. The deleted-image test retained the deletion labels, available pictures and all 24 messages.
- All 37 Node.js unit tests passed on Node.js 26.14.0. Repository-wide ESLint passed.

### Visualization and deleted-image verification for version 1.44.1.1, December 7, 2026

- The previous public ZIP omitted a delayed visualization and the deleted-image-only turn in the new fixtures. On the same fixtures, desktop Firefox 161.0.1 with the updated extension reopened all 24 messages offline in the correct order.
- Nine graphics survived the virtualized sweep, including two in one answer, a sandboxed frame 900 CSS pixels tall in a 420-pixel scroll window, and a canvas that painted 1.5 seconds after mounting without mutating its DOM. The checks compared the PNG dimensions, pixel colors, reading order and position before the concluding paragraph. A busy toolbar control attached to a finished chart did not hold up the capture. A permanently loading visualization produced one capture note and all the surrounding text.
- Deleted labels presented as status text, a disabled button and a localized accessible image all remained readable. On a turn with an HTTP 404 and a surviving picture, the latter opened from embedded bytes in offline Firefox. Neither that turn nor its neighbors generated an incomplete-conversation warning.
- Both 500-message fixtures retained all messages in order. The mixed fixture kept the 63 readable messages out of 72 positions. The appearance suite checked 28 elements across light and dark themes and two widths. The update from 1.44.0.1 retained the fork’s named profile and Ctrl+Alt+E while upstream SingleFile 1.44.1 was enabled. On the same tab, the upstream toolbar saved its five mounted messages and the fork saved all 24.
- Node.js 26.14.0 passed all 37 unit tests and repository-wide ESLint. The pinned upstream Firefox functional suite passed 182 checks, including the updated container auto-save behavior.

### Upstream synchronization verification for version 1.44.0.1, December 3, 2026

- Node.js 26.14.0 passed all 37 unit tests. Repository-wide ESLint and the keyless production build passed. A three-way comparison of the 18 Firefox translation catalogs verified all 197 fork-specific message entries and all 30 entries changed upstream since the common ancestor.
- Firefox 161.0.1 passed all 31 cases in the fork’s capture suite, including a real Ctrl+Alt+E keystroke with a selection and with the full conversation. Both long scroll tests reopened with all 500 messages in order, with at most six mounted at once in the forward fixture and eight in the reverse fixture. The mixed fixture saved all 63 readable messages. The attachment, ordinary-page, selection and frame cases also passed.
- The appearance suite compared 28 elements in light and dark themes at widths of 1,100 and 540 pixels. The largest measured layout difference was 0.00 CSS pixels at the suite’s precision. Pause, resume and cancel worked with ordinary SingleFile logging disabled.
- In two fresh Firefox profiles, upstream SingleFile 1.44.0 and fork 1.43.0.3 were installed in opposite orders. Updating the fork to 1.44.0.1 retained each extension’s own named settings profile. The fork registered Ctrl+Alt+E and the upstream shortcuts kept their original bindings. On the same 24-message fixture, clicking the upstream button saved the five mounted messages. Clicking the fork’s button saved all 24. Both files were reopened offline.
- Pressing Ctrl+Alt+E with two of three tabs selected produced two downloads. The first contained its highlighted paragraph, the second contained its whole page, and the third tab produced no file. An upgrade from 1.43.0.3 with a custom Alt+Shift+I binding retained that binding.
- The upstream functional suite exercised 181 Firefox cases. Its two application-identity checks initially rejected the fork’s name and four-part version. Both passed when checked against the installed manifest, including the autosave generated by the background process. The other 179 checks passed with the upstream assertions.
- The Firefox and corresponding source ZIPs passed integrity checks. An independent build from the source ZIP reproduced all 193 unpacked files in the Firefox ZIP byte for byte. The manifest and all files under `src/`, `lib/` and `_locales/` matched the package used for the browser tests (186 files in total).

### Inline image verification for version 1.43.0.3, December 2, 2026

Firefox 160.0 installed the ZIP and ran the toolbar on a 24-message virtualized conversation. Version 1.43.0.2 omitted both uploads from its first prompt. It also kept a square 32-pixel crop of a 720-by-288-pixel image on another turn.

Version 1.43.0.3 preserved all 11 available uploads across nine prompts, including an image-only prompt and multiple images with different orientations. Reopening the downloaded HTML with Firefox offline at 1,050 and 480 pixels verified each picture’s owning message, position above the text, original order, proportions and fit. The fixture covered a selected picture source, a temporary blob, a direct image-file link, a late-loading tile, a transient HTTP 503 and a file whose linked original had expired but whose preview was available. In a single prompt the first image reverted to a placeholder just as the second image and the remaining text appeared. The archive retained both pictures and the complete text.

Two genuinely unavailable uploads kept the link or localized label exposed by the page. The final progress panel and the saved capture notes agreed on both omissions. Pictures within user or assistant prose, a quoted response, a PDF icon and an ordinary PNG hyperlink stayed with their surrounding content.

### Firefox download verification, December 2, 2026

Both reader-facing links point to the same installable ZIP. In a fresh Firefox 160.0 profile, the packaged extension saved all 24 test messages in order while at most six were present on the page. Updating from the 1.43.0.1 ZIP and from an extracted 1.43.0.1 copy each preserved the fork’s settings profile. In both tests the original SingleFile stayed active with its own settings.

Both public packages passed their ZIP integrity checks. Only the three updated documentation files differed from the previously tested 1.43.0.2 packages. All 185 manifest, locale, source and compiled runtime files in the installable ZIP matched byte for byte.

### Corrections verification for version 1.43.0.2

- Node.js 26.14.0 passed all 36 npm tests. Repository-wide ESLint and `git diff --check` passed. The keyless production build succeeded. Both ZIPs passed their CRC checks, and packaged files matched the corresponding checkout files byte for byte. Additional checks covered the Firefox ID and command bindings, every locale, corresponding source, license notices, the public key placeholder and the ASCII-only bundled ZIP runtime.
- A separate clean build started from the corresponding source ZIP. All 185 manifest, locale, source and compiled runtime files matched the installable Firefox package byte for byte.
- Version 1.43.0.1 aborted twice on the shared ChatGPT view in Firefox 160.0. Those two ordinary runs reached its numbered-gap check. A third run on the same share delayed non-content icon and favicon requests for 26 seconds through WebDriver, preserving the original page data. The old readiness check treated a populated reply as busy because its action button's icons were loading. After 15 seconds the old package produced the exact reported empty/busy error. A controlled fixture with persistent busy indicators in the controls reproduced it independently. The corrected package kept both authored response blocks and the disclosure-only label in that fixture.
- The final production package saved the shared view in 66 seconds in Firefox 160.0. It preserved all 167 displayed turn identities, speakers and their order, including 84 user turns and 83 assistant turns. Every normalized whole-turn visible-text SHA-256 digest, all 1,333 rich-text block text-and-tag comparisons and all 71 visible disclosure-summary comparisons matched. Twenty-one replies consisted of a summary without a separate answer body. All 161 conversation images opened from embedded bytes in offline Firefox. The archive contained no sidebar, message actions, forms or scripts. One ordinal was absent in the site's own sequence, and the archive recorded the gap.
- Repeating the same 26-second slow-media condition that reproduced the old timeout yielded a complete 167-message archive in 113 seconds with the final package. The viewport encountered busy accessory controls eight times. All 167 identities, speakers and texts and all 1,333 rich blocks matched. All 161 images decoded offline. The source's numbering gap was the only warning.
- In the same-profile comparison of the live shared view and its archive, all 1,333 semantic blocks matched in ten measured visual properties, including width. All 84 prompt bubble placements and widths, 75 reply-paragraph horizontal positions and 47 sampled offsets within tables matched. An earlier diagnostic build let a 48-pixel icon enlarge an 18-pixel inline citation and shifted the following lines. After preserving the clipping, all 87 sampled blocks matched the live width, height and vertical position within their answer. The geometry comparisons allowed one CSS pixel. These figures describe this conversation at the tested viewport.
- The final production package saved a 38-turn visual fixture in light and dark themes in Firefox 160.0. The archive was reopened in a fresh offline browser after the source server was closed. The test compared 28 elements at 1,100 and 540 CSS pixels. All 112 values for position and size, all 71 computed style values, the background and both table scroll ranges matched in each of the four comparisons. The maximum measured geometry difference was 0.00 CSS pixels to two decimals. The tests covered both table query-container arrangements, ordinary tables, medium-width prompts, list markers and syntax highlighting. The clipped 18-pixel citation and the paragraph following it matched the source in height and position. The test also verified the external font through its distinctive offline glyph width.
- The dedicated progress panel reported upward scrolling, waiting at the top and pausing even after the ordinary logs and page overlay were disabled. The pause/resume test and cancellation test each restored the reading position.
- All 28 packaged-extension regression scenarios passed in Firefox 160.0, covering scrolling, hydration, identity, partial archives, navigation, explicit cancellation, ordinary pages, selections and frames. The 120-message fixture returned all 120. The forward and reverse 500-message fixtures each saved all 500 with at most six and eight messages mounted respectively. The forward run took 90.4 seconds. The reverse run took 128 seconds and loaded nine delayed batches. A fixture with 72 numbered positions retained all 63 readable messages and reported its eight empty rows and one absent number.
- Direct Firefox 160.0 checks of the collector source retained all 24 anonymous rows, including seven identically worded prompts, in order without warnings. Forcing a visual-copy failure still yielded 24 rows, with the affected row readable as plain text and one formatting note. When an unfinished reply was longer than its final replacement, the collector kept the shorter completed answer, including after the row remounted, without an omission warning.
- In three disposable Firefox 160.0 profiles, start with upstream SingleFile 1.43.0 and fork 1.43.0.1 installed together. Give the fork a named settings profile. Upgrade from the new Firefox ZIP, load a newly extracted source folder, or replace the old folder's files and click **Reload** in `about:debugging`. Each route produced one active fork at 1.43.0.2 in `about:addons` and preserved the named profile in the fork alone. Upstream SingleFile remained active at 1.43.0 in all three tests.
- A second Firefox 160.0 check installed the original and the fork in each order and activated both toolbars in each order on the same windowed conversation tab after updating the fork. Upstream SingleFile 1.43.0 saved the five mounted messages. The fork saved all 24 in both orders. The original kept its assigned shortcuts and the fork's commands had empty bindings. The two settings profiles stayed separate through the update.

### Baseline verification for version 1.43.0.1, December 1, 2026

- The 36 upstream Node regression tests and repository ESLint passed.
- Two live signed-out saves at `chatgpt.com/uc/<id>` exercised real guest conversations. Each four-message archive reopened offline in Firefox 161.0 with the correct speakers and text. The first preserved a code block and excluded sidebar controls. The second preserved all 40 numbered code lines and their end marker from a 2,143-pixel conversation in a 682-pixel viewport. The live scroll position was 238 pixels before and after the second save.
- On the local windowed fixture, upstream SingleFile saved only messages 9 through 13. The fork passed all ten packaged-extension scenarios in Firefox 161.0. The `window`, `shells`, `hydrate`, `reverse` and `transcript` cases each captured all 24 messages, and `long` captured all 120. At most eight messages were mounted at a time in those fixtures. The `gap`, `stream`, `cancel` and `navigate` cases each ended without a download.
- Each successful fixture test reopened the archived HTML in Firefox and checked exact order, identical wording in separate turns, code, a table, a resolved link, and both HTTPS and temporary blob images embedded in the download. The tests also checked that the sidebar and unsent draft were omitted and that capture restored the reading position.
- The final Firefox package passed all twelve regression cases, including `window-500` and `reverse-500`. Both 500-message downloads preserved every speaker and body, seven 60-paragraph replies and four identical prompts. The forward fixture took 85.1 seconds with at most six messages mounted. The reverse fixture took 121.6 seconds with at most eight mounted and nine delayed 50-message history batches. These times describe the controlled fixtures.
- A separate 240-message fixture reused six DOM nodes for the conversation and varied the length of the answers. Firefox saved all 1,701 paragraphs in order, including 24 identical prompts and 12 answers spanning roughly three to four viewports. The download took 68.29 seconds. Capture returned to message 138 with its original 92-pixel offset.
- A separate Firefox toolbar test exposed 16 assistant headings before their bodies arrived 750 ms later. The download contained all 16 completed answers in order.
- The packaged runtime passed the ten regression scenarios on a repeat run. Two additional toolbar checks verified all 24 messages on a guest conversation route and ordinary-page behavior on an empty ChatGPT homepage. At most six of the 120 messages in the long fixture were mounted at once.
- In desktop Firefox 161.0, an ordinary toolbar save retained two paragraphs, an embedded SVG and an iframe. On a local HTTPS conversation route, Firefox's **Save selection** and **Save frame** menu items produced files containing the selected rich text and the target frame, respectively. All three downloads were reopened and inspected in Firefox.
- Both installation orders passed in Firefox 161.0 with the two add-ons enabled in one profile. On the same tab, SingleFile saved messages 9–13, Llaquet Single File saved all 24, and SingleFile saved messages 9–13 again. The reading position stayed at 1,500 pixels. Firefox displayed distinct toolbar tooltips and independent named settings profiles. The Firefox commands API reported SingleFile's Linux shortcuts as `Ctrl+Alt+S` and `Ctrl+Shift+U`. The two equivalent commands in the fork had empty bindings and remained available for assignment.

## Repository file map

| Batch, memory and packaging files | Purpose |
| --- | --- |
| `src/core/bg/batch-progress.js` | Finds or opens the report in the window that started the batch, manages focus and records events. |
| `src/ui/pages/batch-progress.html`, `src/ui/pages/batch-progress.css` | Provide the progress report, page list, controls and log in light and dark themes. |
| `src/ui/bg/ui-batch-progress.js`, `src/ui/bg/batch-report.js` | Read the matching batch, calculate totals, display activity and send commands. |
| `tools/installation-files.json`, `test/installation-packages.py` | List and check every installed file and local dependency for each browser. |
| `test/batch-progress.test.js` | Check report ownership, focus, elapsed and active time, outcomes and the limit on simultaneous picture requests. |
| `test/batch-memory.py` | Check all 100 original images and sample the memory used by a browser on Linux, first alone and then after 15 earlier saves. |

Paths are relative to the repository root. Each table lists tracked files by purpose. Grouped entries name every member and explain what distinguishes them. The map covers editable sources, compiled runtime files and the Firefox, Chrome and source downloads. The build writes its working ZIPs at the repository root.

### Chrome, shared adapters and synchronization

| Files | Purpose |
| --- | --- |
| `upstream-revisions.json`, `tools/sync-upstream.py` | Identify both source commits, compare stable releases and prepare one local merge at a time. |
| `chrome/manifest.json`, `chrome/assemble.mjs`, `chrome/rollup.config.js` | Declare Chrome permissions and commands, assemble the source tree and compile Chrome’s entry points. |
| `src/core/bg/capture-scripts.js`, `chrome/src/core/bg/capture-scripts.js` | Start the shared collector with Firefox tab scripts or Chrome’s scripting API. |
| `src/core/content/chatgpt-browser.js`, `src/core/bg/chatgpt-frames.js` | Identify the installed package, handle Developer Tools edits and visit embedded drawings in the original tab. |
| `chrome/src/core/bg/chatgpt-graphics.js`, `tabs.js` | Queue and crop visible screenshots, track tab changes and route frame messages. |
| `chrome/src/core/bg/index.js`, `config.js`, `downloads.js`, `proof.js`, `editor.js` | Route worker requests, migrate profiles, deliver downloads, handle proofs and open the editor. |
| `chrome/src/core/bg/autosave.js`, `autosave-store.js`, `offscreen.js`, `offscreen-document.js` | Retain autosaves across worker restarts and use an invisible extension document to process pages, clipboard data and blobs. |
| `chrome/src/core/bg/page-orphan-hack.js`, `sw-reload-hack.js` | Reconnect extension pages to the updated worker. |
| `chrome/src/core/devtools/devtools.html`, `devtools.js`, `chrome/src/index.js` | Preserve edits made in Developer Tools and set up resource requests. |
| `chrome/src/lib/single-file/background.js`, `browser-polyfill/chrome-browser-polyfill.js`, `fetch/bg/fetch.js` | Connect SingleFile to Chrome’s extension APIs and retrieve page resources. |
| `chrome/src/ui/bg/ui-button.js`, `ui-editor.js`, `ui-help.js`, `ui-menus-editor.js`, `ui-options.js`, `ui-panel.js` | Handle Chrome’s toolbar, editor, help, menu layout, settings and side panel. |
| `chrome/src/ui/content/content-ui-editor-web.js`, `chrome/src/ui/pages/editor.html`, `offscreen-document.html` | Run the editor and provide the worker’s hidden document. |
| `test/browser-packages.test.js`, `test/chatgpt-browser.test.js`, `test/chrome-capture-scripts.test.js`, `test/chrome-graphics.test.js`, `test/chrome-offscreen.test.js` | Check manifests, image bytes after Firefox and Chrome message transfers, conversation addresses, shared code, command routing, temporary tab cleanup, diagnostics, screenshot limits, cropping and offscreen transfers. |
| `test/pages-polyfill.test.js` | Follow the imports of the assembled Chrome pages and check that each page loads the compatibility script before using the browser API. |
| `test/background-cookies.test.js`, `test/content-fetch-chain.test.js`, `test/fetch-uint8array.test.js` | Check cookies, private windows, Firefox containers, request retries and the bytes returned by single and multipart responses. |
| `test/auto-save-loading.test.js` | Check when an automatic save can start on a page that keeps loading. |
| `test/proof-unsaved-page.test.js` | Simulate both proof services and verify which completed saves, cancellations, skipped downloads and failed uploads reach them. |
| `test/chrome-viewer.py` | Open plain and compressed HTML in the installed Chrome viewer. Check the visible heading and confirm that the page’s own scripts stay inactive. |
| `test/check-chrome.sh`, `test/chrome_session.py`, `test/chrome-debug.py`, `test/chrome-fallback.py` | Drive the installed Chrome extension using the shared Firefox fixtures, inspect reports and reopen a tall captured drawing offline. |
| `downloads/Llaquet-Single-File-{Chrome,Firefox,Source}[-<version>].zip` | Versioned distributions and current copies since 1.48.0.3. The older unversioned paths serve the same bytes. |
| `downloads/Llaquetian-Get-Single-File-Chrome-<version>.zip`, `downloads/Llaquetian-Get-Single-File-Chrome.zip` | The original 1.48.0.2 Chrome package and a current copy at the old unversioned address. |

### Project, build and GitHub files

| File | Purpose |
| --- | --- |
| `AGENTS.md` | Entry point that directs each repository modification to this guide. |
| `BETTER_AGENTS.md` | Working directives, architecture, decisions, verification and file inventory. |
| `README.md` | Firefox and Chrome guide to installing and updating the fork and saving and reading conversations. The final **Nerd Section** explains technical details. |
| `README-BUILD.md` | Build prerequisites, locked dependencies, package creation and publication of the three download files. |
| `downloads/Llaquetian-Get-Single-File-Firefox-<version>.zip` | Earlier Firefox packages through 1.48.0.2. Keep the versioned addresses working for readers who saved them. |
| `downloads/Llaquetian-Get-Single-File-Source-<version>.zip` | Source packages for the earlier Firefox downloads through 1.48.0.2. |
| `downloads/Llaquetian-Get-Single-File-Firefox.zip`, `downloads/Llaquetian-Get-Single-File-Source.zip` | Copies of the current versioned files for links issued before filenames included a version. |
| `REVIEW.md` | Upstream review checklist for changes to source, generated output, browser APIs, options and labels. |
| `LICENSE` | GNU Affero General Public License, version 3. Source headers specify version 3 or later and state any file-specific additional permission. |
| `THIRD_PARTY_NOTICES.txt` | Attribution and license notices for bundled dependencies, including MIT and BSD-3-Clause components from the pinned capture engine, the icon artwork and Mozilla Readability. |
| `contributors.md` | Upstream contributor acknowledgments. |
| `faq.md` | Answers to frequently asked questions about SingleFile. |
| `known-issues.md` | SingleFile limitations, browser-specific behavior and workarounds. |
| `privacy.md` | Describes batch titles and addresses, where this fork sends data, the contents of debug reports and how it removes old sign-in records. |
| `manifest.json` | Distinct Firefox add-on identity, entry points, scripts, permissions, the Ctrl+Alt+E save command, the other customizable commands, sidebar and options registration. |
| `package.json` | Node module type, runtime and build dependencies, and npm scripts. |
| `package-lock.json` | Exact versions and integrity records for the root npm dependency tree. |
| `build.sh` | Runs the production Rollup configuration to write the checked-in browser bundles. |
| `build-extension.sh` | Installs locked dependencies, builds the runtime, checks for removed integrations and packages both browser ZIPs and their source ZIP. All three archives exclude the project’s GitHub documentation. The source ZIP keeps the libraries’ own documentation. |
| `rollup.config.js` | Lists production entries and outputs and applies bundling, minification and special handling for embedded ZIP code. |
| `rollup.config.dev.js` | Defines the development build using a neighboring single-file-core checkout. |
| `eslint.config.mjs` | JavaScript lint rules, code style and generated or vendored exclusions. |
| `.gitattributes` | Keeps text files on Unix line endings across checkouts. |
| `.gitignore` | Excludes dependency trees, local keys, editor settings, staging, working ZIPs and the build’s checksum list. |
| `.claude/skills/verify/SKILL.md` | Upstream procedure for exercising an extension save in a real browser with its companion test checkout. |
| `.github/FUNDING.yml` | Upstream funding links recognized by GitHub. |
| `.github/ISSUE_TEMPLATE/bug_report.md` | GitHub template for reporting a reproducible defect. |
| `.github/ISSUE_TEMPLATE/feature_request.md` | GitHub template for proposing a feature. |
| `.github/workflows/ci.yml` | Builds a release on request. Both browsers verify the same three ZIPs. After testing, the workflow commits downloads on the candidate branch only. |
| `.github/workflows/publish.yml` | Checks credentials on request. Submits to Mozilla only if the operator explicitly turns off the dry run. |

### Firefox translations

| File | Purpose |
| --- | --- |
| `_locales/ar/messages.json` | Arabic Firefox commands, conversation progress and debug report controls. |
| `_locales/az/messages.json` | Azerbaijani strings for Firefox localization keys, including the preparation message. |
| `_locales/de/messages.json` | German strings for Firefox localization keys, including the preparation message. |
| `_locales/en/messages.json` | English (default catalog) strings for Firefox localization keys, including the preparation message. |
| `_locales/es/messages.json` | Spanish strings for Firefox localization keys, including the preparation message. |
| `_locales/fr/messages.json` | French strings for Firefox localization keys, including the preparation message. |
| `_locales/it/messages.json` | Italian strings for Firefox localization keys, including the preparation message. |
| `_locales/ja/messages.json` | Japanese strings for Firefox localization keys, including the preparation message. |
| `_locales/nl/messages.json` | Dutch (Netherlands) strings for Firefox localization keys, including the preparation message. |
| `_locales/pl/messages.json` | Polish strings for Firefox localization keys, including the preparation message. |
| `_locales/pt_PT/messages.json` | Portuguese (Portugal) strings for Firefox localization keys, including the preparation message. |
| `_locales/pt_BR/messages.json` | Portuguese (Brazil) strings for Firefox localization keys, including the preparation message. |
| `_locales/ru/messages.json` | Russian strings for Firefox localization keys, including the preparation message. |
| `_locales/sv/messages.json` | Swedish strings for Firefox localization keys, including the preparation message. |
| `_locales/tr/messages.json` | Turkish strings for Firefox localization keys, including the preparation message. |
| `_locales/uk/messages.json` | Ukrainian strings for Firefox localization keys, including the preparation message. |
| `_locales/vi/messages.json` | Vietnamese strings for Firefox localization keys, including the preparation message. |
| `_locales/zh_CN/messages.json` | Chinese (simplified) strings for Firefox localization keys, including the preparation message. |
| `_locales/zh_TW/messages.json` | Chinese (traditional) strings for Firefox localization keys, including the preparation message. |

### Capture and background source

| File | Purpose |
| --- | --- |
| `src/index.js` | Public bridge for injecting capture scripts and obtaining page data with the extension fetch adapters. |
| `src/core/common/download.js` | Handles foreground saves, sharing and transfers to the background. Reports failed transfers before retrying in smaller pieces during a debug save. |
| `src/core/content/content-bootstrap.js` | Initializes each tab, manages autosave and shortcuts, recognizes saved pages and opens the preparation panel for a conversation. |
| `src/core/content/content-frames.js` | Registers extension fetch support in page frames. Routes direct capture to the identified renderer on demand and reports fades for the tab fallback. |
| `src/core/content/content.js` | Takes over the matching preparation panel, handles save and capture messages in the top-level tab, gathers capture input, applies the profile’s tab-icon and image settings to a conversation save, calls SingleFile and handles progress or cancellation. |
| `src/core/content/chatgpt-debug.js` | Freezes each diagnostic report, collects readable live documents, preserves both messages when identifiers overlap, records the observed views, and distinguishes resizes from other changes during a pause. |
| `src/core/content/chatgpt-page.js` | Matches project and regular conversation addresses and recognizes message layouts for the background, the script in the tab and the conversation collector. |
| `src/core/content/chatgpt-visibility.js` | Stops the collection clock while a chat is hidden and wakes on visibility or cancellation. |
| `src/core/content/chatgpt-conversation.js` | Waits for the requested list to settle, collects messages in reading order, checks earlier history, rechecks changed image components, coordinates media waits and prepares archive notes and panel warnings. |
| `src/core/content/chatgpt-media.js` | Identifies SVG sources, checks displayed dimensions, tracks active waits across visits, limits the wait for an address and formats warning counts. |
| `src/core/content/chatgpt-icons.js` | Copies tab and website icons without holding up the save. Preserves their boxes and backs up small icons that the browser displays immediately or finishes loading during capture. Removes unavailable icons. |
| `src/core/content/chatgpt-shared-icons.js` | Identifies identical icon drawings among the final messages and stores their shapes once when that reduces the size of the document. |
| `src/core/content/chatgpt-history.js` | Recognizes errors loading older messages, checks which Retry control belongs to the error and tracks recovery. |
| `src/core/content/chatgpt-order.js` | Identifies individual messages, orders them from overlapping views and turn numbers, and determines which sections need another visit. |
| `src/core/content/chatgpt-controls.js` | Distinguishes references, preview links, prompt text and toolbar commands. Creates inactive copies of controls and form fields. |
| `src/core/content/chatgpt-appearance.js` | Reads tab and citation icons for offline display, copies the live message presentation and control styles, excludes empty image boxes when comparing replies, checks for message content separately from toolbar text and icons, places uploads above their prompt and preserves the color of reply illustrations, the dimensions of chart bars, the painted thickness of dividers and the layout of surrounding text. |
| `src/core/content/chatgpt-code-blocks.js` | Preserves the spacing, type and wrapping of fixed-width text inside messages. |
| `src/core/content/chatgpt-renderer.js` | Inspects a drawing document, identifies an active nested frame and rasterizes authored HTML, SVG, decoded images and canvas using the pinned modern-screenshot distribution. |
| `src/core/content/chatgpt-visualizations.js` | Classifies SVGs by size and context, locates frames, follows pending drawings and captures stills in their original positions. |
| `src/core/content/chatgpt-generated-images.js` | Recognizes deleted generated images, identifies the image and loading cover in an illustrated reply, and checks whether Firefox has loaded each visible picture. |
| `src/core/content/chatgpt-image-layout.js` | Fits a picture’s background to its visible area, places labels and credits, and releases a missing thumbnail’s column for the description. |
| `src/core/content/chatgpt-attachments.js` | Keeps each picture’s identity, report number, bytes and clock through changes of position. Checks originals and previews, discards vanished empty boxes and supplies readable labels for unavailable images. |
| `src/core/bg/archive-store.js` | IndexedDB storage for archive pages, binary data, failures, titles and ordering. |
| `src/core/bg/archive.js` | Handles archive UI messages and assembles archive metadata and filenames for saves. |
| `src/core/bg/autosave-tabs.js` | Updates the set of autosaved tabs and responds to browser tab-group changes. |
| `src/core/bg/autosave-util.js` | Determines whether autosave is active for a tab and refreshes saved tab settings. |
| `src/core/bg/autosave.js` | Keeps pending automatic saves through navigation and carries font information and the byte order mark setting into the archived page. |
| `src/core/bg/background.html` | Loads the scripts that run the extension background page. |
| `src/core/bg/bookmarks.js` | Registers bookmark listeners and saves pages when configured bookmark events occur. |
| `src/core/bg/bootstrap.js` | Supplies initial profile, tab and autosave information to an opening content script. |
| `src/core/bg/batch-urls.js` | Shares the list across views, keeps titles with their addresses, isolates private entries, reserves work and records retryable results. |
| `src/core/bg/chatgpt-tasks.js` | Identifies manual chat saves and chooses the next job without activating two chats at once. |
| `src/core/bg/business.js` | Schedules and cancels capture jobs, closes temporary batch tabs, requests the preparation panel before injecting scripts, and coordinates single tabs, groups, URLs and archives. |
| `src/core/bg/companion.js` | Delivers save data to the optional native SingleFile companion. |
| `src/core/bg/config.js` | Defines defaults, clears obsolete sign-ins and destination settings, resolves URL rules and manages profiles and menu layout. |
| `src/core/bg/devtools.js` | Relays stylesheet and script edits made through developer tools to the target tab. |
| `src/core/bg/download-util.js` | Calls the browser download API and handles invalid filename characters and retry naming. |
| `src/core/bg/proof.js` | Creates Woleet or OpenTimestamps proofs, handles private downloads and checks pending proofs. |
| `src/core/bg/proofs-store.js` | Stores OpenTimestamps proofs and their page details in Firefox for regular windows. |
| `src/core/bg/downloads.js` | Sends the archive to the configured destination. Skips opening the viewer and submitting a proof after a canceled download. |
| `src/core/bg/editor.js` | Opens editor tabs and transfers archived contents and editing options to them. |
| `src/core/bg/external-capture-permissions.js` | Tracks consent requests for external capture clients and validates responses from the options UI. |
| `src/core/bg/external-messages.js` | Handles supported external commands and constructs capture settings for integrations. |
| `src/core/bg/index.js` | Routes extension messages. Keeps debug saves open until the reader has handled any download error. |
| `src/core/bg/requests.js` | Enables referrer handling for resource fetch retries. |
| `src/core/bg/sync-storage.js` | Splits settings over sync-storage quotas and reassembles them on reads. |
| `src/core/bg/tabs-data.js` | Stores persistent and temporary per-tab settings across extension tab events. |
| `src/core/bg/tabs-util.js` | Sorts open tabs and routes messages to tabs or extension pages. |
| `src/core/bg/tabs.js` | Dispatches browser tab lifecycle events and handles tab-related requests from content scripts. Follows nested renderer requests within the sending tab and provides the visible-rectangle fallback. |

### UI source and pages

| File | Purpose |
| --- | --- |
| `src/ui/bg/index.js` | Coordinates toolbar, menu and progress updates. Tracks reports while a debug save is in progress. |
| `src/ui/bg/ui-archive.js` | Displays stored archive items and handles item operations in the archive UI. |
| `src/ui/bg/ui-batch-save-urls.js` | Displays the shared list and live status, filters by title or address and offers the controls appropriate for the panel or full tab. |
| `src/ui/bg/ui-button.js` | Maps toolbar clicks to save or cancel and updates button appearance as a job progresses. |
| `src/ui/bg/ui-commands.js` | Handles keyboard commands including the optional shortcut to add the current tab. |
| `src/ui/bg/ui-editor.js` | Operates the annotation editor toolbar, file handling and archive-page navigation. |
| `src/ui/bg/ui-help.js` | Initializes localized help-page content. |
| `src/ui/bg/ui-menus-editor.js` | Renders and edits the configurable context-menu layout. |
| `src/ui/bg/chatgpt-debug-start.js`, `src/ui/pages/chatgpt-debug-start.html`, `src/ui/pages/chatgpt-debug-start.js` | Preserve startup or connection failures and display a local clipboard report when the tab cannot show its own controls. |
| `src/ui/bg/ui-menus.js` | Adds page, tab and link addresses to the batch from context menus, requests clipboard permission for a single debug save, and dispatches menu actions. |
| `src/ui/bg/ui-options-editor.js` | Loads, validates and writes raw JSON configuration in the options editor. |
| `src/ui/bg/ui-options-menus.js` | Displays the menu editor link and current menu configuration state in options. |
| `src/ui/bg/ui-proofs.js` | Lists, checks, downloads, exports and removes stored proofs. |
| `src/ui/bg/ui-options.js` | Loads, displays and persists profiles, per-site rules and capture preferences. |
| `src/ui/bg/ui-panel.js` | Switches the sidebar between options, pending jobs, batch URLs and archive pages. |
| `src/ui/bg/ui-pendings.js` | Lists active, queued and hidden jobs, lets the reader return to a waiting chat and handles cancellation. |
| `src/ui/bg/ui-viewer.js` | Opens saved content from an extension blob URL, including compressed archives. |
| `src/ui/common/common-content-ui.js` | Reusable in-page controls for errors, file selection and sharing. |
| `src/ui/common/filename-replacement.js` | Filename-character replacement rules and formatting shared by UI previews and settings. |
| `src/ui/common/menu-layout.js` | Defines menu actions, including the three batch additions, and normalizes custom layouts. |
| `src/ui/content/content-ui-editor-web.js` | Runs inside the editable document and implements annotations, highlighting, cuts, formatting and import. |
| `src/ui/content/chatgpt-progress.js` | Shows one panel from preparation through collection. Keeps the controls in place, shows counts and history retries, provides debug controls and retains a panel only for warnings. |
| `src/ui/content/content-ui.js` | Shows progress and prompts. Marks selected content, including text inside a shadow root, and removes the marks after capture. |
| `src/ui/pages/archive.html`, `src/ui/pages/archive.css` | Archive manager markup and its presentation. |
| `src/ui/pages/batch-save-urls.html`, `src/ui/pages/batch-save-urls.css` | Batch entry, wrapping tab titles and space for save status in the narrow panel. |
| `src/ui/pages/editor.html`, `src/ui/pages/editor.css` | Annotation editor shell, toolbar and layout. |
| `src/ui/pages/help.html`, `src/ui/pages/help_it.html`, `src/ui/pages/help_zh_CN.html`, `src/ui/pages/help.css` | English, Italian and Simplified Chinese help and their shared styling. |
| `src/ui/pages/menus.html`, `src/ui/pages/menus.css` | Context-menu layout editor and its presentation. |
| `src/ui/pages/proofs.html` | Provides the proof list and file picker. |
| `src/ui/pages/proofs.css` | Styles the proof list and its controls. |
| `src/ui/pages/options.html`, `src/ui/pages/options.css` | Preferences and profile interface and its presentation. |
| `src/ui/pages/options-editor.html` | Standalone JSON editor for the extension configuration. |
| `src/ui/pages/panel.html`, `src/ui/pages/panel.css` | Shared panel navigation with two rows of labels in narrow sidebars. |
| `src/ui/pages/pendings.html`, `src/ui/pages/pendings.css` | Pending saves and cancellation controls. Show a waiting chat’s status even in a narrow side panel. |
| `src/ui/pages/viewer.html` | Internal document used to display a captured file. |

### Libraries and adapters

| File | Purpose |
| --- | --- |
| `src/lib/github/github.js` | GitHub repository upload client for saved files. |
| `src/lib/mcp/mcp.js` | Model Context Protocol client that sends saves to a configured filesystem tool. |
| `src/lib/readability/Readability.js` | Mozilla Readability article parser used by the editor's formatting feature. |
| `src/lib/readability/Readability-readerable.js` | Lightweight heuristic for deciding whether the article parser is suitable for a document. |
| `src/lib/readability/LICENSE-2.0.txt` | Complete Apache License, version 2.0, used by the bundled Mozilla Readability files. |
| `src/lib/rest-form-api/index.js` | Sends captured files or page URLs by multipart POST to a configured endpoint. |
| `src/lib/s3/s3.js` | S3-compatible storage upload implementation. |
| `src/lib/single-file/background.js` | Registers the engine's background message handlers for fetches, frames and deferred-resource timers. |
| `src/lib/single-file/browser-polyfill/chrome-browser-polyfill.js` | Provides the subset of promise-based extension APIs needed on compatible chrome.* implementations. |
| `src/lib/single-file/core/bg/scripts.js` | Loads capture scripts in the tab and its frames. Passes injection failures to the debug command. |
| `src/lib/single-file/fetch/bg/fetch.js` | Performs background resource fetches and handles request headers and retries. |
| `src/lib/single-file/fetch/content/content-fetch.js` | Fetch adapter and request/response transport for content scripts and frames. |
| `src/lib/single-file/frame-tree/bg/frame-tree.js` | Relays frame-tree messages and frame options between a tab's frames. |
| `src/lib/single-file/lazy/bg/lazy-timeout.js` | Keeps deferred resource timers separate for each tab and frame. |
| `src/lib/web-stream/index.js` | Defines minimal stream constructor fallbacks where the browser omits them. |
| `src/lib/webdav/webdav.js` | WebDAV upload implementation for the corresponding optional destination. |
| `src/lib/woleet/woleet.js` | Sends optional proof-of-existence requests and contains the public build's key placeholder. |
| `src/lib/yabson/yabson.js` | Serializes and parses structured or binary values sent through extension messaging. |
| `src/lib/mhtml-to-html/convert.js` | Resolves, converts and embeds resources from parsed MHTML into a usable HTML document. |
| `src/lib/mhtml-to-html/dom-parser-node.js` | Supplies the DOM adapter used for MHTML conversion outside the browser. |
| `src/lib/mhtml-to-html/mod.js` | Browser entry points for parsing and converting MHTML. |
| `src/lib/mhtml-to-html/mod-node.js` | Node.js entry points for MHTML parsing and conversion. |
| `src/lib/mhtml-to-html/mod-deno.js` | Deno entry points for MHTML parsing and conversion. |
| `src/lib/mhtml-to-html/mod.d.ts` | TypeScript definitions for the conversion API and document, resource and DOM types. |
| `src/lib/mhtml-to-html/parse.js` | Parses MIME headers, multipart boundaries and resources in the source archive. |
| `src/lib/mhtml-to-html/srcset-parser.js` | Reads and serializes candidate URLs in image srcset attributes during conversion. |
| `src/lib/mhtml-to-html/util.js` | Byte, MIME-header and content-transfer decoding helpers. |
| `src/lib/mhtml-to-html/vendor/csstree.esm.js` | Vendored CSSTree parser and generator used to process CSS during conversion. |
| `src/lib/mhtml-to-html/vendor/LICENSE.txt` | License notice redistributed with the vendored CSS parser. |
| `src/lib/mhtml-to-html/vendor/README.md` | Identifies the origin of the vendored CSS parser. |

### Compiled browser runtime

| File | Purpose |
| --- | --- |
| `lib/chrome-browser-polyfill.js` | Built version of the extension API polyfill. |
| `lib/single-file-archive.js` | Bundled upstream multi-page archive implementation. |
| `lib/single-file-background.js` | Built engine-to-extension background adapters for capture. |
| `lib/single-file-bootstrap.js` | Upstream document-start initialization for capture. |
| `lib/single-file-extension-background.js` | Production extension background bundle from src/core/bg/index.js. |
| `lib/single-file-extension-bootstrap.js` | Initializes autosave and provides the early conversation panel in the tab. |
| `lib/single-file-extension-core.js` | Built public extension integration entry point from src/index.js. |
| `lib/single-file-extension-editor-helper.js` | Upstream editor helper bundle used to display and manipulate saved documents. |
| `lib/single-file-extension-editor.js` | Built editor script injected into an editable document. |
| `lib/single-file-chatgpt-renderer.js` | On-demand Firefox module containing the renderer reader and rasterizer. |
| `lib/single-file-extension-frames.js` | Built extension-specific script for frame resource requests. |
| `lib/single-file-extension.js` | Production top-level content capture bundle. Rebuild when the collector or its caller changes. |
| `lib/single-file-frames.js` | Bundled upstream engine code for collecting frame contents. |
| `lib/single-file-hooks-frames.js` | Upstream page-world hooks installed at document start. |
| `lib/single-file-infobar.js` | Upstream information bar shown in saved pages when enabled. |
| `lib/single-file-notes.js` | Upstream note and highlight support. |
| `lib/single-file-z-worker.js` | Background worker used for ZIP operations. |
| `lib/single-file-zip.js` | ZIP library bundle used by extension pages and archive handling. |
| `lib/single-file-zip.min.js` | Minified ASCII-only ZIP code embedded in self-extracting saved pages. |
| `lib/single-file.js` | Upstream SingleFile page capture, serialization and resource embedding engine. |
| `lib/web-stream.js` | Built stream constructor fallbacks used by content scripts. |

### UI images

| File | Purpose |
| --- | --- |
| `src/ui/resources/button_cancel.png`, `src/ui/resources/button_ok.png` | Cancel and confirm icons. |
| `src/ui/resources/button_cut_inner.png`, `src/ui/resources/button_cut_outer.png` | Cut a selected part of the document or material outside it. |
| `src/ui/resources/button_delete.png`, `src/ui/resources/button_delete_all.png` | Delete one entry or all entries in the relevant toolbar. |
| `src/ui/resources/button_download.png`, `src/ui/resources/button_print.png` | Download and print controls. |
| `src/ui/resources/button_edit.png`, `src/ui/resources/button_infobar_edit.png` | Edit a configuration entry or edit the archive's information bar. |
| `src/ui/resources/button_import_mht.png`, `src/ui/resources/button_new.png` | Import an MHTML document or create a new item. |
| `src/ui/resources/button_highlighter_blue.png`, `src/ui/resources/button_highlighter_green.png`, `src/ui/resources/button_highlighter_pink.png`, `src/ui/resources/button_highlighter_yellow.png` | Highlight colors, identified by filename. |
| `src/ui/resources/button_highlighter_delete.png` | Removes an existing highlight. |
| `src/ui/resources/button_highlighter_hidden.png`, `src/ui/resources/button_highlighter_visible.png` | Indicate and toggle highlight visibility. |
| `src/ui/resources/button_note_blue.png`, `src/ui/resources/button_note_green.png`, `src/ui/resources/button_note_pink.png`, `src/ui/resources/button_note_yellow.png` | Note colors, identified by filename. |
| `src/ui/resources/button_note_edit.png`, `src/ui/resources/button_note_format.png` | Enable page editing or reformat the page as a readable article. |
| `src/ui/resources/button_note_hidden.png`, `src/ui/resources/button_note_visible.png` | Indicate and toggle note visibility. |
| `src/ui/resources/button_redo_cut.png`, `src/ui/resources/button_undo_all_cut.png`, `src/ui/resources/button_undo_cut.png` | Redo a cut, undo all cuts, or undo the most recent cut. |
| `src/ui/resources/icon_16.png`, `src/ui/resources/icon_32.png`, `src/ui/resources/icon_48.png`, `src/ui/resources/icon_64.png`, `src/ui/resources/icon_128.png` | Standard extension icons at the square pixel size in the filename. |
| `src/ui/resources/icon_128_wait0.png`, `src/ui/resources/icon_128_wait1.png`, `src/ui/resources/icon_128_wait2.png`, `src/ui/resources/icon_128_wait3.png`, `src/ui/resources/icon_128_wait4.png`, `src/ui/resources/icon_128_wait5.png`, `src/ui/resources/icon_128_wait6.png`, `src/ui/resources/icon_128_wait7.png`, `src/ui/resources/icon_128_wait8.png` | Sequential frames of the toolbar icon while a save is in progress. |

### Tests and supporting tools

| File | Purpose |
| --- | --- |
| `test/fixtures/chatgpt-scroll.html` | Local conversation fixture with a changing project layout and a scrollable window of rendered messages, including uploads, deleted image placeholders, mixed galleries, delayed opaque frames, canvases and a multi-viewport chart at known positions. |
| `test/fixtures/chatgpt-upload.png` | A 720-by-288-pixel landscape image that reveals whether the saved picture was cropped to its thumbnail. |
| `test/fixtures/chatgpt-bar-chart.html` | Supplies bar charts with direct and variable-based sizes, different heights, zero values and fixed-width labels for comparison before and after export. |
| `test/fixtures/chatgpt-references.html` | Inserts source badges into mounted paragraphs and reproduces four arrangements of hyperlinks and preview buttons. |
| `screenshots/Llaquet-SingleFile-Capturing.webp`, `screenshots/Llaquet-SingleFile-AddCurrentToBatch.webp`, `screenshots/Llaquet-SingleFile-BatchSave.webp` | Alfredo’s illustrations of the progress panel, Chrome context menu and batch list in the README. |
| `test/fixtures/chatgpt-appearance.html` | Supplies styled conversations with distinguishable message layout, padded dividers, colored bands and rich formatting for comparison with the saved archive. |
| `test/fixtures/appearance-marker.woff` | Original one-glyph web font used to test that the downloaded conversation can display an embedded font while Firefox is offline. |
| `test/fixtures/chatgpt-lazy-visuals.html` | Supplies a virtualized chat with 30 identifiable graphics that cancel pending mounts when scrolled away, plus a separate six-graphic case with retained frames, ordinary app blocks and a native chart. |
| `test/fixtures/chatgpt-reply-images.html` | Generates 30 original PNGs to check reply images at different stages of their fade, plus a three-picture case in which the middle image never loads. |
| `test/fixtures/chatgpt-renderer-content.html` | Supplies covered, late and empty drawings and a 30-chart variation with distinct colors. |
| `test/fixtures/chatgpt-graphic-colors.html` | Supplies charts with full-graphic fades and deliberately translucent colors, including nested renderers and a separately positioned frame. |
| `test/check-firefox.sh` | Runs the build and Firefox checks on a Debian desktop or in separate release jobs. |
| `test/firefox-upgrade.py` | Installs both extensions, updates the fork and checks their separate settings, keyboard shortcuts and saved pages. |
| `test/batch-save.py` | Checks tab titles and addresses, project chat startup, hidden tabs, redirects, cancellation and tab cleanup. Reopens the mixed batch offline in each browser. |
| `test/batch-urls.test.js` | Checks concurrent additions, missing and private titles, retries, scheduling, visibility and restart recovery. |
| `test/firefox-chatgpt.py` | Serves isolated HTTPS conversation fixtures, supports deliberately delayed image responses and checks keyboard and toolbar saves, visible tool messages, disclosure labels and icons, message order, recovery, and the ownership, placement and offline display of uploads, generated images and inline graphics. Checks graphic placement and color after reopening the file offline, including all 30 late-mounted charts and separate checks of the embedded PNG and its displayed opacity. |
| `test/firefox-chatgpt-order.py` | Checks the entire saved conversation offline in Firefox using 217 invented messages, then exercises missing overlap and contradictory displays. |
| `test/chatgpt-images.test.js` | Checks duplicate addresses, detached boxes, missing addresses, shifted photos, persistent report numbers, repeated visits to a prompt with uploads and failed requests. |
| `test/chatgpt-media.test.js` | Checks late icon loads and address changes, the three-second and 20-second limits, cancellation, simultaneous waits, Skip and grouped warnings. |
| `test/chatgpt-visualizations.test.js` | Checks SVG size boundaries and the distinction between icons, pictures and visualizations. |
| `test/firefox-chatgpt-startup.py` | Checks the panel before and after Firefox loads the main script. Exercises Pause, Cancel, script failure, navigation, selections and regular pages. |
| `test/firefox-chatgpt-placeholders.py` | Compares the live reply with its saved copy after a title replaces an image box. Checks active time, pictures that arrive later, uploads and neighboring photos. |
| `test/firefox-chatgpt-media.py` | Checks button placement, keyboard operation, references, an icon with a revoked address, image failures and Skip. Tests simultaneous image and drawing deadlines and offline display. |
| `test/firefox-chatgpt-image-layout.py` | Checks the distance between each picture and its caption, the position of labels over a photograph, the width of text beside missing pictures and the placement of a working thumbnail. |
| `test/firefox-chatgpt-history.py` | Counts actual clicks on replacement and original buttons, times retries, verifies the effect of Skip and reopens complete and partial copies offline. |
| `test/chatgpt-history.test.js` | Tests which errors and controls belong to an earlier-message failure and when recovery can be confirmed. |
| `test/firefox-chatgpt-fixed-width.py` | Compares the exact text with its offline copy and measures all three borders of a 75-line plain-text table in Firefox. |
| `test/chatgpt-code-blocks.test.js` | Checks the presentation and preservation of text inside code blocks. |
| `test/chatgpt-order.test.js` | Verifies that repeated identifiers, delayed speaker labels, changes to the layout and repeated visits preserve one record per displayed message. Tests how the collector identifies gaps and cycles, preserves debug evidence and confirms corrections. |
| `test/firefox-chatgpt-debug.py` | Exercises the real Firefox context menu, clipboard permissions, table layers, numbered reports for pictures whose waits start at different times, image changes during a pause, an empty reply with a toolbar, cancellation, continuation, archive resource errors including a genuine missing image at the conventional icon address, a refused WebDAV write, startup errors and the offline result. |
| `test/firefox-chatgpt-references.py` | Compares ordinary reply links, inert controls, long names and source positions before and after saving. |
| `test/firefox-chatgpt-shared-icons.py` | Generates 18 original icon designs, repeats them in two messages and checks file size and appearance offline. |
| `test/firefox-chatgpt-controls.py` | Checks reference-only prompts, visible controls, inactive links and exact URL text, including shortened labels. |
| `test/firefox-chatgpt-tab-icon.py` | Checks citation labels, links, missing and available icons, and a missing illustration at an icon address. Also tests tab icons, image settings and ordinary websites. |
| `test/firefox-chatgpt-appearance.py` | Compares the live conversation with the reopened offline archive, measures divider pixels away from the scrollbar in both themes and checks that message controls remain visible and inactive while the sidebar and composer stay out. |
| `test/chatgpt-debug.test.js` | Checks resizing, a picture loading in a frame, simultaneous failures, a recurring issue and cancellation with another report waiting. |
| `test/download-proof-bom.test.js` | Checks that a page’s proof matches the bytes actually saved when the UTF-8 byte order mark is enabled. |
| `test/proof-private.test.js` | Verifies that private windows leave no proof in the extension’s database. |
| `test/proofs-menu.test.js` | Checks when the proofs command appears as profiles and stored proofs change. |
| `test/profile-destinations.test.js` | Tests local upgrades, imports, profile changes and synchronized settings for the retired destinations. |
| `test/removed-destinations.test.js` | Stops packaging if a future update brings back the two clients, sign-in permissions, upload code or interface controls. |
| `test/domain-profile-menu.test.js` | Verifies that the selected profile shown in a context menu follows the active domain. |
| `test/fetch-headers.test.js` | Checks parsing of response headers returned by the extension fetch transport. |
| `test/fetch-referrer-retry.test.js` | Exercises the retry decision and referrer bookkeeping for failing resource requests. |
| `test/filename-replacement.test.js` | Compares filename replacement rules, preview behavior and download fallbacks. |
| `test/lazy-timeout.test.js` | Checks that frames can schedule and clear their own deferred loading timers without canceling timers in other frames. |
| `test/sync-storage.test.js` | Tests quota-aware synchronization, chunk cleanup and round trips including Unicode. |
| `test/upstream-sync.py` | Creates two temporary release histories to check how synchronization handles shared and browser-specific files. |
| `test/upstream-singlefile-variables.patch` | Makes the upstream functional suite compare the complete application identity in manual and automatic archives with the installed extension’s manifest. |
| `tools/amo-release-notes.mjs` | Reads the Gecko ID from the fork's manifest and updates a version's release notes on Mozilla Add-ons when explicitly run with credentials. |
| `tools/mcp-server/package.json` | Dependencies and startup command for the optional local filesystem MCP server. |
| `tools/mcp-server/package-lock.json` | Locked dependency tree for that separate server. |
| `tools/mcp-server/server.js` | Serves the filesystem tools used by the optional MCP destination. |
| `tools/mcp-server/start.sh` | Launches the local MCP server. |
