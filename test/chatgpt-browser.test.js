// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";

const address = "https://chatgpt.com/c/first";
const extension = "chrome-extension://example/";
const runtime = {
	getURL: path => extension + path,
	getManifest: () => ({ version: "test" })
};
globalThis.browser = { runtime };
const { browserName, updatedResourcesForSave } = await import("../src/core/content/chatgpt-browser.js");
const { canCaptureConversation, conversationKey, isChatGPTConversation } = await import("../src/core/content/chatgpt-page.js");
const { showDebugStartupError } = await import("../src/ui/bg/chatgpt-debug-start.js");

test("Chrome uses the conversation collector only for whole pages on supported hosts", () => {
	assert.equal(browserName, "Chrome");
	for (const url of [address, "https://chat.openai.com/share/second", "https://chatgpt.com/g/work/c/third"]) {
		assert.ok(canCaptureConversation({}, url) && isChatGPTConversation(url));
	}
	for (const url of ["https://example.test/c/first", "https://chatgpt.com.example.test/c/first", "http://chatgpt.com/c/first"]) {
		assert.equal(canCaptureConversation({}, url), false);
	}
	for (const options of [{ selected: true }, { frameId: 1 }, { selectedElementsSelector: "main" }, { saveRawPage: true }]) {
		assert.equal(canCaptureConversation(options, address), false);
	}
});

test("A project conversation can open at its regular address without accepting another chat or a shared copy", () => {
	const key = conversationKey(address);
	assert.equal(key, "c/first");
	assert.equal(conversationKey("https://chatgpt.com/g/g-p-example/c/first/?src=project#turn"), key);
	assert.equal(conversationKey("https://chat.openai.com/c/first"), key);
	for (const path of ["/", "/g/g-p-example", "/g/g-p-example/c/second", "/share/first", "/uc/first"]) {
		assert.notEqual(conversationKey("https://chatgpt.com" + path), key);
	}
	assert.equal(conversationKey("https://example.test/c/first"), undefined);
});

test("Chrome acknowledges a skipped preparation, keeps Developer Tools edits and autosaves on pagehide", async () => {
	const listeners = new Set();
	let receive;
	globalThis.singlefileBootstrap = {};
	globalThis.addEventListener = name => listeners.add(name);
	globalThis.document = { addEventListener() {} };
	globalThis.location = { href: address };
	globalThis.getSelection = () => ({ isCollapsed: false });
	runtime.onMessage = { addListener: listener => { receive = listener; } };
	runtime.sendMessage = async () => ({ autoSaveEnabled: true, optionsAutoSave: { autoSaveUnload: true } });
	await import("../src/core/content/content-bootstrap.js");
	assert.ok(listeners.has("pagehide") && !listeners.has("unload"));
	assert.deepEqual(await receive({ method: "content.prepareConversation", optionallySelected: true }), {});
	assert.deepEqual(await receive({ method: "content.prepareConversation" }), {});
	const url = "https://example.test/style.css";
	await receive({ method: "devtools.resourceCommitted", url, content: "body {color: red}", type: "stylesheet" });
	const info = globalThis.singlefileBootstrap.pageInfo;
	const first = updatedResourcesForSave(info);
	assert.equal(first[url].content, "body {color: red}");
	first[url].retrieved = true;
	assert.equal(updatedResourcesForSave(info)[url].retrieved, false);
});

test("Chrome keeps a failed startup report in memory and excludes a page opened after the failure", async () => {
	let report, opened, closed;
	const revoked = [];
	const source = "blob:" + extension + "unique";
	const offscreen = {
		async getBlobURL(content, type) {
			assert.equal(type, "application/json");
			report = JSON.parse(content);
			return source;
		},
		async revokeObjectURL(url) { revoked.push(url); }
	};
	globalThis.location = { href: address };
	globalThis.document = { documentElement: { outerHTML: "<html>First reply.</html>" } };
	globalThis.browser.scripting = {
		async executeScript({ target, func, args }) {
			assert.deepEqual(target, { tabId: 11, frameIds: [0] });
			return [{ result: func(...args) }];
		}
	};
	globalThis.browser.tabs = {
		async create({ url }) { opened = url; return { id: 12 }; },
		onRemoved: {
			addListener(listener) { closed = listener; },
			removeListener(listener) { assert.equal(listener, closed); closed = undefined; }
		}
	};
	const show = () => showDebugStartupError({ url: address, id: 11 }, new Error("Missing script"), true, offscreen);
	await show();
	assert.match(report.report, /First reply/);
	assert.match(report.report, /contacting the capture in Chrome/);
	assert.equal(report.automaticCopy, true);
	assert.equal(opened, extension + "src/ui/pages/chatgpt-debug-start.html#" + encodeURIComponent(source));
	closed(10);
	assert.deepEqual(revoked, []);
	closed(12);
	assert.deepEqual(revoked, [source]);
	assert.equal(closed, undefined);
	globalThis.location.href = "https://chatgpt.com/c/second";
	globalThis.document.documentElement.outerHTML = "<html>Other conversation</html>";
	await show();
	assert.doesNotMatch(report.report, /Other conversation/);
	assert.match(report.report, /Chrome could not read the conversation tab/);
	closed(12);
	globalThis.browser.tabs.create = async () => { throw new Error("Tab unavailable"); };
	await assert.rejects(show(), /Tab unavailable/);
	assert.deepEqual(revoked, [source, source, source]);
});
