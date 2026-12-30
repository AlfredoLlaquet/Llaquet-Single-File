// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";

const firefox = new URL("../", import.meta.url);
const chrome = new URL("../.staging/chrome/", import.meta.url);
const read = (root, path) => readFileSync(new URL(path, root), "utf8");
const manifest = root => JSON.parse(read(root, "manifest.json"));
const built = existsSync(new URL("lib/single-file-frames.bundle.js", chrome));

test("Each package has one save shortcut and an independent extension identity", () => {
	const ff = manifest(firefox), mv3 = manifest(new URL("../chrome/", import.meta.url));
	assert.equal(mv3.version, ff.version);
	assert.equal(ff.name, "Llaquet Single File");
	assert.equal(mv3.name, ff.name);
	assert.equal(ff.manifest_version, 2);
	assert.equal(mv3.manifest_version, 3);
	assert.equal(ff.browser_specific_settings.gecko.id, "llaquetian-get-single-file@extensions.thecrumbs.org");
	assert.ok(!mv3.key && !mv3.update_url && !mv3.browser_specific_settings);
	for (const [config, key] of [[ff, "Ctrl+Alt+E"], [mv3, "Ctrl+Shift+E"]]) {
		assert.deepEqual(Object.keys(config.commands).filter(name => config.commands[name].suggested_key), ["save-selected-tabs"]);
		assert.equal(config.commands["add-current-tab-to-batch"].description, "__MSG_menuBatchCurrent__");
		assert.equal(config.commands["save-selected-tabs"].suggested_key.default, key);
	}
	assert.ok(mv3.background.service_worker && mv3.action && mv3.side_panel);
	for (const permission of ["offscreen", "scripting", "downloads", "contextMenus"]) {
		assert.ok(mv3.permissions.includes(permission));
	}
});

test("Chrome uses the shared collector and declares every script it needs", { skip: !built }, () => {
	const config = manifest(chrome);
	const resources = config.web_accessible_resources.flatMap(item => item.resources);
	assert.ok(resources.includes("lib/single-file-chatgpt-renderer.js"));
	for (const file of [config.background.service_worker, config.side_panel.default_path, config.options_ui.page,
		config.devtools_page, ...resources, ...Object.values(config.icons), ...config.content_scripts.flatMap(item => item.js)]) {
		assert.ok(existsSync(new URL(file, chrome)), "Missing Chrome file " + file);
	}
	for (const directory of ["src/core/content/", "src/ui/content/", "src/ui/pages/", "src/core/bg/", "src/ui/bg/"]) {
		for (const name of readdirSync(new URL(directory, firefox)).filter(file => file.startsWith("chatgpt-"))) {
			assert.ok(!existsSync(new URL("chrome/" + directory + name, firefox)), "Duplicate shared file " + name);
			assert.equal(read(chrome, directory + name), read(firefox, directory + name));
		}
	}
	for (const path of ["lib/single-file-chatgpt-renderer.js", "lib/single-file-extension.js", "src/core/content/content-bootstrap.js", "lib/single-file-extension-frames.js"]) {
		assert.equal(read(chrome, path), read(firefox, path), "Different conversation scripts in " + path);
	}
	for (const path of ["src/ui/pages/help.html", "src/ui/pages/help_it.html", "src/ui/pages/help_zh_CN.html"]) {
		assert.ok(read(chrome, path).includes("Ctrl+Shift+E") && !read(chrome, path).includes("Ctrl+Alt+E"));
	}
	assert.ok(!read(chrome, "lib/single-file-extension-background.js").includes("moz-extension://singlefile"));
});

test("Both browsers include the panel button. Only Firefox installs the project menu and watches sidebar clicks.", { skip: !built }, () => {
	for (const root of [firefox, chrome]) {
		const firefoxMenu = root == firefox;
		const labels = JSON.parse(read(root, "_locales/en/messages.json"));
		assert.equal(labels.batchCurrentProject.message, "Add current project");
		assert.match(read(root, "src/ui/pages/batch-save-urls.html"), /id="addCurrentProject"/);
		assert.equal(!!labels.menuBatchProject, firefoxMenu);
		const background = read(root, "lib/single-file-extension-background.js");
		const bootstrap = read(root, firefoxMenu ? "lib/single-file-extension-bootstrap.js" : "lib/single-file-bootstrap.bundle.js");
		assert.equal(background.includes("add-project-to-batch"), firefoxMenu);
		assert.equal(background.includes("ui.projectMenu"), firefoxMenu);
		assert.equal(bootstrap.includes("data-app-action-sidebar-project-id"), firefoxMenu);
		assert.equal(bootstrap.includes("content.projectTarget"), firefoxMenu);
		assert.ok(background.includes("ui.batch.project"));
		assert.ok(background.includes("save-conversation-in-debug-mode"));
	}
});

test("Frame replies preserve every image byte through each browser’s messaging format", { skip: !built }, async () => {
	const original = new Uint8Array([0, 1, 128, 255]);
	globalThis.frameId = "0.1";
	try {
		for (const root of [firefox, chrome]) {
			let receive;
			const protocol = root == chrome ? "chrome-extension:" : "moz-extension:";
			globalThis.browser = { runtime: {
				getURL: () => protocol + "//example/",
				onMessage: { addListener: listener => receive = listener }
			} };
			globalThis.window = { fetch: async () => new globalThis.Response(original) };
			await import(new URL("src/lib/single-file/fetch/content/content-fetch.js", root));
			const reply = await receive({ method: "singlefile.fetchFrame", frameId: "0.1", url: "https://example.test/image" });
			const received = root == chrome ? JSON.parse(JSON.stringify(reply)) : globalThis.structuredClone(reply);
			assert.ok(root == chrome ? Array.isArray(received.array) : received.array instanceof Uint8Array);
			assert.deepEqual(new Uint8Array(received.array), original);
		}
	} finally {
		delete globalThis.frameId;
		delete globalThis.window;
		delete globalThis.browser;
	}
});
