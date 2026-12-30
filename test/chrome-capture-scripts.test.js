// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { URL } from "node:url";

const chrome = new URL("../.staging/chrome/", import.meta.url);
const ready = existsSync(new URL("lib/single-file-frames.bundle.js", chrome));

// Use the same mix of shared modules and Chrome modules as the extension.
// Only the browser APIs are replaced. No Firefox-only APIs are available.
test("Chrome starts saves from the toolbar, keyboard, and debug menu", {
	skip: !ready && "Build the Chrome extension first",
	timeout: 10000
}, async t => {
	const tab = { id: 12, index: 1, active: true, url: "https://chatgpt.com/c/abc", title: "Our conversation", windowId: 5 };
	const items = new Map(), messages = [], scripts = [], reports = [], opened = [], requests = [];
	const stored = { rules: [] }, activations = [];
	const storage = {
		async get(keys) {
			return keys ? Object.fromEntries([].concat(keys).map(key => [key, stored[key]])) : { ...stored };
		},
		async set(values) { Object.assign(stored, values); },
		async remove(keys) { [].concat(keys).forEach(key => delete stored[key]); }
	};
	let menuClick, command, actionClick, failScript, firstSaveId, installed = true;
	globalThis.browser = {
		storage: { local: storage, session: storage, onChanged: { addListener() {} } },
		tabs: {
			async query(filter) { return filter.highlighted || filter.active ? [tab] : []; },
			async get(id) { return { id, status: "loading" }; },
			async update(id, properties) { activations.push({ id, properties }); },
			async sendMessage(tabId, message, target) {
				messages.push({ tabId, target, ...message });
				if (message.method == "content.prepareConversation") {
					if (!installed) {
						throw new Error("No content script in this tab.");
					}
					return { id: "panel" };
				}
				return { taskEnded: true };
			},
			async create(options) { opened.push(options.url); return { id: 50 }; },
			onRemoved: { addListener() {}, removeListener() {} }
		},
		i18n: { getMessage(key) { return key; } },
		commands: { onCommand: { addListener(callback) { command = callback; } } },
		action: { onClicked: { addListener(callback) { actionClick = callback; } } },
		contextMenus: {
			onClicked: { addListener(callback) { menuClick = callback; } },
			create(item) { items.set(item.id, { ...item }); },
			async update(id, changes) { Object.assign(items.get(id), changes); },
			async removeAll() { items.clear(); }
		},
		permissions: { async request(options) { requests.push(options); return true; } },
		runtime: {
			getURL: path => "chrome-extension://test/" + path,
			getManifest: () => ({ version: "1.48.0.5" }),
			getContexts: async () => [{}],
			async sendMessage(message) { reports.push(message); return "blob:chrome-extension://test/report"; }
		},
		scripting: {
			async executeScript(options) {
				scripts.push(options);
				if ((failScript && options.files?.includes(failScript)) || (!installed && options.target.allFrames)) {
					throw new Error("Chrome denied " + failScript);
				}
				if (options.files?.includes("lib/single-file-bootstrap.bundle.js")) {
					installed = true;
				}
				return [{ result: options.args ? "<html>Live conversation</html>" : installed }];
			}
		}
	};
	const business = await import(new URL("src/core/bg/business.js", chrome));
	const menuItemId = "save-conversation-in-debug-mode";
	await setImmediate();
	await t.test("the shortcut starts preparation and connects the panel to the save", async () => {
		await command("save-selected-tabs");
		await setImmediate();
		assert.deepEqual(messages.map(message => message.method), ["content.prepareConversation", "content.save"]);
		assert.deepEqual(messages[0].target, { frameId: 0 });
		assert.equal(messages[0].optionallySelected, true);
		assert.equal(messages[1].preparationId, "panel");
		firstSaveId = messages[1].options.taskId;
		assert.deepEqual(activations, [{ id: tab.id, properties: { active: true } }]);
		assert.equal(stored.processInForeground, false);
		assert.deepEqual(scripts[1].files, ["lib/single-file.js", "lib/single-file-extension.js"]);
		assert.equal((await business.getTasksInfo()).tasks.length, 0);
	});
	await t.test("the toolbar starts a separate save", async () => {
		const previous = messages.at(-1).options.taskId;
		await actionClick(tab);
		await setImmediate();
		assert.equal(messages.at(-1).options.buttonClicked, true);
		assert.notEqual(messages.at(-1).options.taskId, previous);
	});
	await t.test("only ChatGPT gets the debugging command, which requests clipboard access on click", async () => {
		const contexts = [...items.values()].flatMap(item => item.contexts);
		assert.ok(contexts.includes("action"));
		assert.ok(!contexts.includes("browser_action") && !contexts.includes("tab"));
		assert.deepEqual(items.get(menuItemId).documentUrlPatterns, ["https://chatgpt.com/*", "https://chat.openai.com/*"]);
		assert.deepEqual(requests, []);
		messages.length = 0;
		await menuClick({ menuItemId }, tab);
		await setImmediate();
		assert.deepEqual(requests, [{ permissions: ["clipboardWrite"] }]);
		assert.deepEqual(messages.map(message => message.method), ["content.save"]);
		assert.equal(messages[0].options.conversationDebug, true);
		assert.equal(messages[0].options.debugAutomaticCopy, true);
	});
	await t.test("a failed start dismisses the preparation panel or opens a debug report", async () => {
		failScript = "lib/single-file-extension.js";
		await business.saveTabs([tab]);
		assert.equal(messages.at(-1).method, "content.dismissPreparation");
		assert.equal(messages.at(-1).id, "panel");
		await menuClick({ menuItemId }, tab);
		assert.equal(reports[0].method, "getBlobURL");
		assert.equal(reports[0].mimeType, "application/json");
		const { report, automaticCopy } = JSON.parse(reports[0].data);
		assert.equal(automaticCopy, true);
		assert.match(report, /Chrome denied lib\/single-file-extension.js/);
		assert.match(report, /Live conversation/);
		assert.match(opened[0], /chatgpt-debug-start.html#blob%3A/);
		assert.equal((await business.getTasksInfo()).tasks.length, 0);
	});
	await t.test("a tab opened before installation can save even if Chrome blocks a frame hook", async () => {
		const { injectScript } = await import(new URL("src/core/bg/capture-scripts.js", chrome));
		scripts.length = 0;
		failScript = "lib/single-file-hooks-frames.js";
		t.mock.method(globalThis.browser.scripting, "executeScript", async () => [{ result: false }], { times: 1 });
		const options = { conversationDebug: true, frameId: 7 };
		assert.equal(await injectScript(tab.id, options), true);
		assert.deepEqual(scripts[0].target, { tabId: tab.id, allFrames: true });
		assert.deepEqual(scripts[0].files, ["lib/single-file-frames.bundle.js"]);
		assert.deepEqual(scripts[1].files, ["lib/single-file-bootstrap.bundle.js"]);
		assert.equal(scripts[2].world, "MAIN");
		assert.match(options.debugFrameError.message, /Chrome denied/);
		assert.deepEqual(scripts[3].files, ["lib/single-file.js", "lib/single-file-extension.js"]);
		assert.deepEqual(scripts[4].target, { tabId: tab.id, frameIds: [7] });
	});
	await t.test("a first save retries preparation after installing the scripts in an existing tab", async () => {
		scripts.length = messages.length = 0;
		installed = false;
		failScript = undefined;
		await business.saveTabs([tab]);
		await setImmediate();
		assert.deepEqual(messages.map(message => message.method), [
			"content.prepareConversation", "content.prepareConversation", "content.save"
		]);
		assert.equal(messages.at(-1).preparationId, "panel");
		const attempts = scripts.filter(script => script.files?.includes("lib/single-file-frames.bundle.js"));
		assert.deepEqual(attempts.map(script => script.target), [{ tabId: tab.id, allFrames: true }, { tabId: tab.id }]);
		assert.deepEqual(scripts.at(-1).files, ["lib/single-file.js", "lib/single-file-extension.js"]);
	});
	await t.test("the keyboard and menu queue URLs without opening or saving them", async () => {
		const link = [...items.values()].find(item => item.title == "menuBatchLink");
		assert.deepEqual(link.contexts, ["link"]);
		const selected = [...items.values()].find(item => item.title == "menuBatchSelected");
		const current = [...items.values()].find(item => item.title == "menuBatchCurrent");
		const before = opened.length;
		messages.length = 0;
		const linkUrl = "https://example.org/article#history";
		await menuClick({ menuItemId: link.id, linkUrl }, tab);
		await menuClick({ menuItemId: current.id, linkUrl }, tab);
		await command("add-current-tab-to-batch");
		await menuClick({ menuItemId: selected.id }, tab);
		assert.deepEqual(stored.batchUrls, [{ url: linkUrl }, { url: tab.url, title: tab.title }]);
		assert.deepEqual(messages.map(message => message.text), ["batchAddedOne", "batchAddedOne", "batchDuplicate", "batchDuplicate"]);
		assert.equal(opened.length, before);
	});
	await t.test("the scheduler respects a foreground preference that was already on", async () => {
		stored.processInForeground = true;
		activations.length = 0;
		const ordinary = { ...tab, id: 18, url: "https://example.org/page" };
		await business.saveTabs([tab, ordinary]);
		await setImmediate();
		assert.deepEqual(activations.map(entry => entry.id), [tab.id, ordinary.id]);
		assert.equal(stored.processInForeground, true);
		stored.processInForeground = false;
		activations.length = 0;
		await business.saveTabs([tab, ordinary]);
		await setImmediate();
		assert.deepEqual(activations.map(entry => entry.id), [tab.id]);
		assert.equal(stored.processInForeground, false);
	});
	await t.test("a delayed download cannot finish a paused save after Chrome restarts its worker", async () => {
		const url = "https://example.com/queued";
		stored.pausedTasks = { tasks: [{ url, optionsIndex: 0 }], options: ["{}"], endedTasksCount: 1 };
		const restarted = await import(new URL("src/core/bg/business.js?restart", chrome));
		const { paused, tasks } = await restarted.getTasksInfo();
		assert.ok(paused);
		assert.equal(tasks.length, 1);
		assert.equal(tasks[0].url, url);
		restarted.onSaveEnd(firstSaveId);
		assert.equal((await restarted.getTasksInfo()).tasks.length, 1);
		let loaded;
		globalThis.browser.tabs.onUpdated = { addListener(callback) { loaded = callback; }, removeListener() {} };
		await restarted.resumeTasks();
		await setImmediate();
		assert.equal(opened.at(-1), url);
		loaded(50, { status: "complete" });
		await setImmediate();
		assert.equal(messages.at(-1).options.taskId, tasks[0].id);
		assert.equal((await restarted.getTasksInfo()).tasks.length, 0);
		assert.equal(stored.pausedTasks, undefined);
	});
	await t.test("Chrome closes each temporary batch tab once, including archive and canceled tasks", async t => {
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const { tabs } = globalThis.browser;
		const removed = [], created = [];
		tabs.create = async properties => {
			created.push(properties);
			return { id: 100 + created.length, ...properties };
		};
		tabs.remove = async id => { removed.push(id); };
		tabs.get = async id => ({ id, status: "complete", url: tab.url });
		const options = { batch: { id: "batch", windowId: tab.windowId, privateWindow: false } };
		tabs.sendMessage = async (id, message) => {
			if (message.method == "content.save") {
				assert.equal(message.options.tabId, id);
				business.addArchivePage(message.options.taskId, { saved: true });
				return { taskEnded: false };
			}
		};
		await business.addUrlsToArchive([tab.url], undefined, tab, options);
		await setImmediate();
		assert.deepEqual(removed, [101]);
		assert.deepEqual(created[0], { url: tab.url, windowId: tab.windowId, active: true });
		await business.saveUrls([tab.url], options);
		await setImmediate();
		assert.equal(created.length, 1);
		t.mock.timers.tick(2999);
		await setImmediate();
		assert.equal(created.length, 1);
		t.mock.timers.tick(1);
		await setImmediate();
		const [download] = (await business.getTasksInfo()).tasks;
		assert.equal(download.tabId, 102);
		assert.deepEqual(removed, [101]);
		business.onSaveEnd(download.id);
		business.onSaveEnd(download.id);
		await setImmediate();
		assert.deepEqual(removed, [101, 102]);
		t.mock.timers.tick(3000);
		await setImmediate();
		tabs.get = async id => ({ id, status: "loading" });
		await business.saveUrls([tab.url], options);
		await setImmediate();
		await business.cancelAllTasks();
		await setImmediate();
		assert.deepEqual(removed, [101, 102, 103]);
		t.mock.timers.tick(3000);
		await setImmediate();
		let finishCreating;
		tabs.create = () => new Promise(resolve => { finishCreating = resolve; });
		await business.saveUrls([tab.url], options);
		await setImmediate();
		await business.cancelAllTasks();
		finishCreating({ id: 104 });
		await setImmediate();
		assert.deepEqual(removed, [101, 102, 103, 104]);
		assert.equal((await business.getTasksInfo()).tasks.length, 0);
	});
	await t.test("Chrome retries a disconnected chat once and leaves the second failed tab open", async t => {
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const { tabs } = globalThis.browser;
		let nextId = 200;
		const attempts = [], removed = [];
		tabs.create = async properties => ({ id: ++nextId, ...properties });
		tabs.get = async id => ({ id, status: "complete", url: tab.url });
		tabs.remove = async id => { removed.push(id); };
		tabs.sendMessage = async (id, message) => {
			if (message.method == "content.save") {
				attempts.push({ id, taskId: message.options.taskId });
				if (attempts.length == 1) {
					throw new Error("The message port closed before a response was received.");
				}
			}
		};
		await business.saveUrls([tab.url], {
			backgroundSave: true, batch: { id: "retry", group: "test", windowId: tab.windowId, privateWindow: false }
		});
		await setImmediate();
		assert.deepEqual(removed, [201]);
		assert.equal(attempts.length, 1);
		t.mock.timers.tick(3000);
		await setImmediate();
		business.onSaveEnd(attempts[0].taskId);
		t.mock.timers.tick(3000);
		await setImmediate();
		assert.deepEqual(attempts.map(a => a.id), [201, 202]);
		assert.notEqual(attempts[0].taskId, attempts[1].taskId);
		assert.deepEqual(removed, [201]);
		assert.equal((await business.getTasksInfo()).tasks.length, 0);
	});
});
