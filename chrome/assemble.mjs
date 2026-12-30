// SPDX-License-Identifier: AGPL-3.0-or-later
// Build a fresh, self-contained Chrome directory. No generated file is an
// input to the next build, and the Firefox source tree stays untouched.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import { execFileSync } from "node:child_process";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const target = join(root, ".staging", "chrome");
const firefox = JSON.parse(readFileSync(join(root, "manifest.json")));
const chrome = JSON.parse(readFileSync(join(root, "chrome/manifest.json")));
for (const key of ["name", "version", "homepage_url"]) {
	if (chrome[key] !== firefox[key]) {
		throw new Error("The two extension manifests disagree about " + key + ".");
	}
}
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
const firefoxOnly = new Set(["src/core/bg/background.html", "src/core/bg/requests.js", "src/lib/single-file/core", "src/lib/web-stream"]);
cpSync(join(root, "src"), join(target, "src"), {
	recursive: true, filter: source => !firefoxOnly.has(relative(root, source).replaceAll("\\", "/"))
});
cpSync(join(root, "chrome/src"), join(target, "src"), { recursive: true });
cpSync(join(root, "chrome/manifest.json"), join(target, "manifest.json"));
cpSync(join(root, "_locales"), join(target, "_locales"), { recursive: true });

const shortcut = chrome.commands["save-selected-tabs"].suggested_key.default;
const firefoxShortcut = firefox.commands["save-selected-tabs"].suggested_key.default;
for (const locale of readdirSync(join(target, "_locales"))) {
	const path = join(target, "_locales", locale, "messages.json");
	const labels = JSON.parse(readFileSync(path));
	delete labels.menuBatchProject;
	for (const entry of Object.values(labels)) {
		entry.message = entry.message.replaceAll("Firefox", "Chrome").replaceAll(firefoxShortcut, shortcut);
		if (entry.description) {
			entry.description = entry.description.replaceAll(firefoxShortcut, shortcut);
		}
	}
	writeFileSync(path, JSON.stringify(labels, null, "\t") + "\n");
}
for (const name of ["help.html", "help_it.html", "help_zh_CN.html"]) {
	const path = join(target, "src/ui/pages", name);
	writeFileSync(path, readFileSync(path, "utf8").replaceAll(firefoxShortcut, shortcut));
}
execFileSync(join(root, "node_modules/.bin/rollup"), ["-c", join(root, "chrome/rollup.config.js")], {
	cwd: target, stdio: "inherit"
});
// Each entry declared in the manifest must run as one file at document start.
for (const [bundle, scripts] of Object.entries({
	"single-file-frames.bundle.js": ["chrome-browser-polyfill.js", "single-file-frames.js", "single-file-extension-frames.js"],
	"single-file-bootstrap.bundle.js": ["chrome-browser-polyfill.js", "single-file-bootstrap.js", "single-file-extension-bootstrap.js", "single-file-infobar.js"]
})) {
	writeFileSync(join(target, "lib", bundle), scripts.map(file => readFileSync(join(target, "lib", file), "utf8")).join("\n"));
}
