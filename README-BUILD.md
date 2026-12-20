# Building Llaquetian Get Single File for Firefox

This fork of Gildas Lormeau’s SingleFile was modified on December 20, 2026. Its Firefox add-on ID is `llaquetian-get-single-file@extensions.thecrumbs.org`. Firefox assigns it separate settings and a separate entry in the Add-ons Manager. The fork assigns Ctrl+Alt+E (Control+Option+E on macOS) to “Save the selected tabs or their selected contents.” Its other commands start unassigned. Firefox’s **Manage Extension Shortcuts** page can assign shortcuts to the fork. The source and Firefox packages include the GNU Affero General Public License, the upstream credits, and the fork’s modification notice. The extension and its changes use AGPL-3.0-or-later. [README.md](README.md) explains the Firefox capture command. [LICENSE](LICENSE) and [the third-party notices](THIRD_PARTY_NOTICES.txt) contain the applicable terms and attributions.

## Load a checkout

The repository includes the Firefox runtime in `lib/`. In desktop Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `manifest.json` from the repository root. Firefox keeps this temporary installation until it restarts.

## Build the packages

Install Node.js 26 with npm, Bash and the `zip` command. If you downloaded the source ZIP, extract it first. Open a terminal in the folder containing `build-extension.sh` and run the following command.

```sh
./build-extension.sh --keyless
```

The script installs the dependencies pinned in `package-lock.json`, rebuilds `lib/` with Rollup, checks that the Google Drive and Dropbox integrations are absent, and creates two archives. After every upstream merge, keep both clients and their application credentials out of the fork. The package build stops if `test/removed-destinations.test.js` finds their code, controls or browser permissions. Resolve any reintroduced code before packaging. Use `npm test` to check upgrades and imports of profiles from older versions.

| File | Contents |
| --- | --- |
| `singlefile-extension-firefox.zip` | Unsigned Firefox test package. Select this ZIP directly in **Load Temporary Add-on**. |
| `singlefile-extension-source.zip` | Corresponding extension sources, the pinned `single-file-core` and `modern-screenshot` packages, build scripts, dependency lock, tests, and license notices. |

After editing `src/`, run the build again. If Firefox loaded the checkout's `manifest.json`, click **Reload** on the fork in `about:debugging`. If it loaded a ZIP, use **Load Temporary Add-on** and select the newly built Firefox ZIP. Refresh any open test conversation to pick up the new content scripts. [Update in Firefox](README.md#update-in-firefox).

The `--keyless` build keeps SingleFile’s public Woleet placeholder in both archives. The separate **Check credentials or submit to Mozilla** workflow runs the script without arguments. In that mode, a supplied `WOLEET_API_KEY` or `.woleet-key` goes only into the packaged extension. Run that workflow only when Alfredo explicitly requests a Mozilla check or submission. Leave `dry_run` checked for a credentials check. The ordinary Firefox downloads require neither a Mozilla submission nor a publisher key.

## Check a change on the Debian 13 QEMU desktop

After changing the software, before integrating a proposed change, and before publishing a new version, check the extension in a clean session. The tests use synthetic conversations and can replace the clipboard. They need a full checkout, including the previous Firefox ZIP in `downloads/`. The source ZIP alone is enough for the build and the Node.js tests.

Prepare three folders together on a machine with Internet access. Use `single-file` for this fork, `upstream` for SingleFile and `single-file-tests` for its companion suite. From the parent folder, run the following commands to get the two reference checkouts. Use fresh folders because the checks adapt the copy of the suite to read the fork’s name and version.

```sh
git clone --branch v1.48.0 --depth 1 https://github.com/gildas-lormeau/SingleFile.git upstream
git clone https://github.com/gildas-lormeau/single-file-tests.git single-file-tests
git -C single-file-tests checkout --detach 04d33c5db3cc7fa5d6487ebbb8d7f2e107c75b74
```

In the guest, keep those three folders together. Install Git, Node.js 26 with npm, Bash, zip, unzip, OpenSSL, Python 3, Selenium 4.54.0, Firefox and geckodriver 0.37.1. Set `FIREFOX_BINARY` and `GECKODRIVER` to the full paths of the two executables. For an offline guest, prepare the npm cache with `npm ci` in a matching Linux checkout with the same lockfile, copy the cache to the guest and set `npm_config_offline=true`. The browser tests use local pages.

Open a terminal in `single-file` and run `bash test/check-firefox.sh`. The script builds both ZIPs, checks the generated files against the commit, runs ESLint and the Node.js tests, and checks the upgrade, conversations, controls, history, pictures and ordinary pages. Each group must pass. To repeat one group, give its name after the script, for example `bash test/check-firefox.sh pictures`. Use `history` for loading earlier messages and retrying an incomplete save. The `functional` group tests the packaged add-on on ordinary pages, in private windows and when creating and viewing proofs. The `unpacked` group repeats those tests with the extension loaded from the checkout.

## Build the public packages on GitHub

Both GitHub workflows start manually. For a release, open **Actions** in Alfredo’s fork, select **Build and verify the Firefox release**, choose **Run workflow** and select the branch containing the candidate. Confirm the commit on the run page. GitHub builds both ZIPs, then makes a second build in a temporary folder from the source ZIP. Every file inside the rebuilt Firefox package must match its counterpart in the original. Each Firefox job checks the original package checksums. The two 500-message tests run separately. Four more Firefox sessions divide the shorter cases among them. Wait for every job to pass, then download the `firefox-packages` artifact and extract it in the matching checkout. Run `sha256sum --check SHA256SUMS` there. Both filenames must show `OK`.

## Refresh the public downloads

Include the four-part Firefox version in both public ZIP filenames and in their README links. Keep the existing unversioned addresses working for readers who bookmarked them. After the release checks pass, copy the two verified ZIPs into `downloads/`.

```sh
version=$(node -p 'require("./manifest.json").version')
cp singlefile-extension-firefox.zip "downloads/Llaquetian-Get-Single-File-Firefox-$version.zip"
cp singlefile-extension-source.zip "downloads/Llaquetian-Get-Single-File-Source-$version.zip"
cp singlefile-extension-firefox.zip downloads/Llaquetian-Get-Single-File-Firefox.zip
cp singlefile-extension-source.zip downloads/Llaquetian-Get-Single-File-Source.zip
```

Commit the packages alongside the source and runtime that produced them. Record the workflow run and the two checksums in `BETTER_AGENTS.md`. Verify the versioned packages before publication. Load the Firefox ZIP and check a saved conversation offline. Use relative README links to the versioned files in `./downloads/` with `?raw=true` appended. GitHub then serves the tested ZIP from the branch the reader is viewing. When Alfredo authorizes publication, fast-forward `main` to the verified commit. Follow **Download for Firefox** in the published README and compare the download with the installer you tested.
