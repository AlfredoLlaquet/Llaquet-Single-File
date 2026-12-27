// SPDX-License-Identifier: AGPL-3.0-or-later
// Adapted from SingleFile-MV3 1.50.0 on December 27, 2026.
// Some versions of Chromium supply only the chrome object. Check the assembled
// pages so a shared page cannot depend on the browser object before it exists.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";

const ROOT_PATH = fileURLToPath(new URL("../.staging/chrome/", import.meta.url));
const PAGES_PATH = join(ROOT_PATH, "src", "ui", "pages");
const POLYFILL_PATH = join(ROOT_PATH, "lib", "chrome-browser-polyfill.js");
const SOURCES_PATH = join(ROOT_PATH, "src");
const built = existsSync(PAGES_PATH);
const pages = built ? readdirSync(PAGES_PATH).filter(name => name.endsWith(".html")) : [];

for (const page of pages) {
	const scripts = getScripts(page);
	const scriptIndex = scripts.findIndex(path => usesBrowser(path));
	if (scriptIndex != -1) {
		test(page + " loads the polyfill before the scripts using `browser`", () => {
			const polyfillIndex = scripts.indexOf(POLYFILL_PATH);
			assert.ok(polyfillIndex != -1, "the polyfill is not loaded");
			assert.ok(polyfillIndex < scriptIndex, "the polyfill is loaded too late");
		});
	}
}

test("The Chrome viewer and settings page both use the browser API", { skip: !built }, () => {
	assert.ok(existsSync(POLYFILL_PATH));
	assert.ok(getScripts("viewer.html").some(path => usesBrowser(path)));
	assert.ok(getScripts("options.html").some(path => usesBrowser(path)));
});

function getScripts(page) {
	const content = readFileSync(join(PAGES_PATH, page), "utf8");
	return Array.from(content.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g), ([, src]) => src.startsWith("/") ? join(ROOT_PATH, src) : resolve(PAGES_PATH, src));
}

function usesBrowser(path, visited = new Set()) {
	if (visited.has(path) || !path.startsWith(SOURCES_PATH) || !existsSync(path)) {
		return false;
	}
	visited.add(path);
	const content = readFileSync(path, "utf8");
	return /(?<![\w.$"'/-])browser\.\w/.test(content) ||
		Array.from(content.matchAll(/^(?:import|export)\b[^"']*["'](\.[^"']+)["']/gm)).some(([, specifier]) => usesBrowser(resolve(dirname(path), specifier), visited));
}
