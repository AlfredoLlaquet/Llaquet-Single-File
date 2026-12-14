# Building Llaquetian Get Single File for Firefox

This fork of Gildas Lormeau’s SingleFile was modified on December 14, 2026. Its Firefox add-on ID is `llaquetian-get-single-file@extensions.thecrumbs.org`. Firefox assigns it separate settings and a separate entry in the Add-ons Manager. The fork assigns Ctrl+Alt+E (Control+Option+E on macOS) to “Save the selected tabs or their selected contents.” Its other commands start unassigned. Firefox’s **Manage Extension Shortcuts** page can assign shortcuts to the fork. The source and Firefox packages include the GNU Affero General Public License, the upstream credits, and the fork’s modification notice. The extension and its changes use AGPL-3.0-or-later. [README.md](README.md) explains the Firefox capture command. [LICENSE](LICENSE) and [the third-party notices](THIRD_PARTY_NOTICES.txt) contain the applicable terms and attributions.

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

The `--keyless` build keeps SingleFile’s public Woleet placeholder in both archives. The inherited publishing workflow runs the same script without arguments. In that mode, a supplied `WOLEET_API_KEY` or `.woleet-key` is injected only into the packaged extension.

## Refresh the public downloads

Include the four-part Firefox version in both public ZIP filenames and in their README links. Keep the existing unversioned addresses working for readers who bookmarked them. After a keyless build, test the Firefox ZIP and copy the exact files from that build into `downloads/`.

```sh
version=$(node -p 'require("./manifest.json").version')
cp singlefile-extension-firefox.zip "downloads/Llaquetian-Get-Single-File-Firefox-$version.zip"
cp singlefile-extension-source.zip "downloads/Llaquetian-Get-Single-File-Source-$version.zip"
cp singlefile-extension-firefox.zip downloads/Llaquetian-Get-Single-File-Firefox.zip
cp singlefile-extension-source.zip downloads/Llaquetian-Get-Single-File-Source.zip
```

Commit the packages with the source, runtime and documentation they contain. Verify the versioned packages before publication. Load the Firefox ZIP and check a saved conversation offline. Use relative README links to the versioned files in `./downloads/` with `?raw=true` appended. GitHub then serves the tested ZIP from the branch the reader is viewing. When Alfredo authorizes publication, fast-forward `main` to the verified commit. Follow **Download for Firefox** in the published README and compare the download with the installer you tested.
