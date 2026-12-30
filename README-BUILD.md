# Building Llaquet Single File

Version 1.51.1.1, December 30, 2026, builds on Gildas Lormeau’s [SingleFile](https://github.com/gildas-lormeau/SingleFile) and [SingleFile-MV3](https://github.com/gildas-lormeau/SingleFile-MV3). The [revision record](upstream-revisions.json) lists both commits. The fork uses the GNU Affero General Public License, version 3 or later. Each package includes [the license](LICENSE), [third-party notices](THIRD_PARTY_NOTICES.txt) and the licenses for the included libraries. The [installation guide](README.md) describes the two local installation methods.

## Load a checkout

The repository includes the Firefox runtime in `lib/`. In desktop Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `manifest.json` from the repository root. Firefox keeps this temporary installation until it restarts.

For Chrome, build the packages first. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select `.staging/chrome` inside the checkout. The top-level `chrome/` folder holds only the Chrome-specific source files. Rebuild and reload the extension after changing its code. For regular use, extract the Chrome ZIP in a separate folder so a future build cannot interrupt a save.

## Build the packages

Install Node.js 26 with npm, Bash and the `zip` command. If you downloaded the source ZIP, extract it first. Open a terminal in the folder containing `build-extension.sh` and run the following command.

```sh
./build-extension.sh --keyless
```

The script installs the dependencies pinned in `package-lock.json`, rebuilds `lib/` with Rollup, checks that the Google Drive and Dropbox integrations are absent, and creates three archives. The Chrome build copies the shared files, replaces only the files that differ for Chrome and builds the worker, offscreen document and tab scripts in a fresh directory. After every upstream merge, keep both clients and their application credentials out of the fork. The package build stops if `test/removed-destinations.test.js` finds their code, controls or browser permissions. Resolve any reintroduced code before packaging. Use `npm test` to check upgrades and imports of profiles from older versions.

| File | Contents |
| --- | --- |
| `singlefile-extension-firefox.zip` | Unsigned Firefox test package. Select this ZIP directly in **Load Temporary Add-on**. |
| `singlefile-extension-chrome.zip` | Local Manifest V3 extension. Extract it and choose the extracted directory in Chrome. |
| `singlefile-extension-source.zip` | Corresponding extension sources, the pinned `single-file-core` and `modern-screenshot` packages, build scripts, dependency lock, tests, and license notices. |

[The package lists](tools/installation-files.json) specify every file installed for each browser. Add a new runtime file to `shared`, `firefox` or `chrome` as appropriate. The build stops if any listed file is missing. Run `python3 test/installation-packages.py` to check the ZIPs. The source archive includes the lists and tests. The project’s Markdown pages and screenshots stay in the repository.

After editing `src/`, run the build again. If Firefox loaded the checkout's `manifest.json`, click **Reload** on the fork in `about:debugging`. If it loaded a ZIP, use **Load Temporary Add-on** and select the newly built Firefox ZIP. Refresh any open test conversation to pick up the new content scripts. [Update in Firefox](README.md#update-in-firefox).

The `--keyless` build keeps SingleFile’s public Woleet placeholder in all three archives. The Chrome build always uses the placeholder. The separate **Check credentials or submit to Mozilla** workflow runs the script without arguments. In that mode, a supplied `WOLEET_API_KEY` or `.woleet-key` goes only into the packaged extension. Run that workflow only when Alfredo explicitly requests a Mozilla check or submission. Leave `dry_run` checked for a credentials check. The ordinary Firefox downloads require neither a Mozilla submission nor a publisher key.

## Check a change on the Debian 13 QEMU desktop

Choose checks that exercise the behavior a change could affect. Use a clean session for browser tests. The tests use synthetic conversations and can replace the clipboard. They need a full checkout, including the previous Firefox ZIP in `downloads/`. The source ZIP alone is enough for the build and the Node.js tests.

Prepare three folders together on a machine with Internet access. Use `single-file` for this fork, `upstream` for SingleFile and `single-file-tests` for its companion suite. From the parent folder, run the following commands to get the two reference checkouts. Use fresh folders because the checks adapt the copy of the suite to read the fork’s name and version and to verify that completed batch entries remain in the list. When the test reopens the batch page, it waits for both saved rows before clicking the archive button. The new tab must show both page titles in order.

```sh
git clone --branch v1.51.1 --depth 1 https://github.com/gildas-lormeau/SingleFile.git upstream
git clone https://github.com/gildas-lormeau/single-file-tests.git single-file-tests
git -C single-file-tests checkout --detach 84a26eb5472baf8bd3dd446286c0ab2080511850
```

In the guest, keep those three folders together. Install Git, Node.js 26 with npm, Bash, zip, unzip, OpenSSL, Python 3, Selenium 4.54.0, Firefox and geckodriver 0.37.1. Set `FIREFOX_BINARY` and `GECKODRIVER` to the full paths of the two executables. For an offline guest, prepare the npm cache with `npm ci` in a matching Linux checkout with the same lockfile, copy the cache to the guest and set `npm_config_offline=true`. The browser tests use local pages.

Open a terminal in `single-file` and run `bash test/check-firefox.sh`. The script builds all three ZIPs, checks the generated files against the commit, runs ESLint and the Node.js tests, and checks the upgrade, conversations, controls, history, pictures and ordinary pages. For a full run, each group must pass. To repeat one group, give its name after the script, for example `bash test/check-firefox.sh pictures`. Use `history` for loading earlier messages and retrying an incomplete save. The `functional` group tests the packaged add-on on ordinary pages, in private windows and when creating and viewing proofs. The `unpacked` group repeats those tests with the extension loaded from the checkout.

## Test in Chrome

Use a private Linux desktop. The tests send real keystrokes to Chrome and replace the clipboard. Install Xvfb, xauth, xdotool, DejaVu fonts, OpenSSL, Python 3 and Selenium 4.54.0. Use Google Chrome or [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) with a matching ChromeDriver. Set `CHROME_BINARY` and `CHROMEDRIVER` to the full paths of the executables. The release workflow uses the Google Chrome and ChromeDriver installations on GitHub’s Ubuntu machines. It compares their build numbers and opens a blank page first so a browser startup failure shows up separately from an extension failure.

From the directory containing the three ZIPs, run the following command.

```sh
xvfb-run -a -s '-screen 0 1600x1200x24' bash test/check-chrome.sh all
```

For a shorter check, replace `all` with `smoke`. The release divides the longer checks into `batch`, `conversations`, `streaming`, `window-500`, `reverse-500`, `long`, `graphics`, `frames`, `delayed`, `controls`, `history` and `layout`. The tests install the contents of the actual ZIP in a disposable profile. They serve synthetic pages on the local computer and reopen the saved conversations offline. The debug test exercises the report and the clipboard. It selects the debug setting through the extension’s profile controls, so it does not check Chrome’s native permission prompt.

To check the batch list alone after building, run `bash test/check-firefox.sh batch` and `xvfb-run -a bash test/check-chrome.sh batch`. Both commands use the same local test pages. The test adds two tabs with the same title and checks that their addresses stay distinct. It replaces the loading screen of a project chat, switches tabs, checks the waiting conversation and reopens the downloads offline. The test also saves twelve pictures in one HTML file, compares each picture with the original and opens the file offline. The offline gallery check measures the gradient and both controls against the picture. A redirect pauses the batch and leaves the failed tab open. Successful saves and cancellations close the temporary tabs.

On an isolated Linux desktop, run `SINGLEFILE_TEST_BROWSER=chrome python3 test/batch-memory.py singlefile-extension-chrome.zip` to measure a save with 100 distinct 1920 × 1080 pictures. The test saves the gallery alone, then starts a fresh browser and saves 15 short conversations followed by the same gallery. It checks every picture against the original PNG and samples proportional memory use across the driver and browser processes once a second. Only the test server supplies pages. The test leaves Chrome open for one minute after the batch download, samples memory at 6, 30 and 60 seconds and checks that the browser returned to the report. The samples can miss brief peaks. Append `--only single` or `--only batch` to repeat one part of the comparison.

To check the Chrome viewer by itself, run `xvfb-run -a python3 test/chrome-viewer.py singlefile-extension-chrome.zip`. The test opens a plain HTML page and a compressed copy in separate tabs. It checks that both headings appear and that the scripts in the saved pages stay inactive. The `conversations` group includes this check.

## Check the conversation column

After building both packages, run `python3 test/firefox-chatgpt-appearance.py ./singlefile-extension-firefox.zip column` for Firefox. For Chrome, run `SINGLEFILE_TEST_BROWSER=chrome xvfb-run -a -s '-screen 0 1600x1200x24' python3 test/firefox-chatgpt-appearance.py ./singlefile-extension-chrome.zip column`. Each browser saves a synthetic conversation in a narrow pane with padding on both sides. A fresh browser profile opens the saved HTML offline and checks each message at two window widths.

## Build the public packages on GitHub

For an upstream update, select **all**. Use the same Firefox revision in `upstream-revisions.json` and the upgrade job. When updating the companion tests, change the commit in this guide, `test/check-firefox.sh` and the workflow together. Both patches in `test/` must still apply to that revision.

Both GitHub workflows start manually. For a release, open **Actions** in Alfredo’s fork, select **Build and verify the Firefox and Chrome release**, choose **Run workflow** and select the branch containing the candidate. Choose **deletion** for a change limited to adding projects or deleting saved chats or **all** for the complete suite. Confirm the commit on the run page. Leave the separate Mozilla workflow alone unless Alfredo specifically asks for it.

The **deletion** option runs the batch, request and package tests in Node.js. The package tests check that both browsers include **Add current project** and that only Firefox includes the project menu command and the code that watches for a right-click. The browser tests add a project from a local HTTPS server through the extension’s side panel. They then right-click a second project in ChatGPT’s simulated sidebar. Firefox adds that project through the menu. In Chrome, the page handles the click and the batch stays unchanged. The tests clear the project entries and save five invented chats from the same server. The tests remove the copies, delete a filtered selection and check that each request goes to the conversation endpoint without any file options. The server rejects one request, drops a connection and accepts another. The test closes the panel during the fourth request, then reopens it and checks that the fifth chat remains untouched. A full browser tab with the same list must never offer deletion.

To repeat these checks with the release packages on a clean desktop, run the following commands from the repository root.

```sh
node --test test/batch-urls.test.js test/chatgpt-recovery.test.js
python3 test/chat-deletion.py singlefile-extension-firefox.zip firefox
SINGLEFILE_TEST_BROWSER=chrome xvfb-run -a python3 test/chat-deletion.py singlefile-extension-chrome.zip
```

The **all** option adds the rest of the Node.js and browser tests and rehearses both upstream merges in an isolated Git repository with `python3 -B test/upstream-sync.py`. For either option, the workflow builds all three ZIPs and rebuilds both extensions from the source ZIP. Every file inside each rebuilt package must match its original. The browser jobs verify the SHA-256 checksums before testing the same downloads. The full Firefox suite covers the upgrade, conversations and ordinary SingleFile pages. The Chrome jobs use a fresh display for each group. The workflow stores the ZIPs and `SHA256SUMS` in the `browser-packages` artifact.

## Refresh the public downloads

After every browser job passes, the workflow on the candidate branch checks that only the maintenance record changed during testing. If the fork already contains the reviewed Chrome files but lacks their upstream history, the workflow fetches the tag from SingleFile-MV3. It checks the commit against `upstream-revisions.json`, records the merge and verifies that the merge left every tested file unchanged. The workflow then adds the three versioned ZIPs and two unversioned copies of each package to `downloads/` in one commit on that branch. It refuses to overwrite an existing version or push over a concurrent change. The default branch is excluded from that step. This repository distributes the files directly from GitHub without a separate store submission.

The current names start with `Llaquet-Single-File`. Keep the old unversioned names beginning with `Llaquetian-Get-Single-File` for existing bookmarks. Compare the nine files with the checksums in the artifact. Link directly to the versioned Firefox, Chrome and source ZIPs on `raw.githubusercontent.com` in the README. A link through GitHub’s file viewer can open an error page before the browser starts the download. Record the results and the run link in `BETTER_AGENTS.md`. After authorization, fast-forward the default branch and verify the three public links against the same checksums.
