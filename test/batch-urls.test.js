// SPDX-License-Identifier: AGPL-3.0-or-later
/* global browser, structuredClone, EventTarget, AbortController, Event */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
globalThis.browser = { runtime: { getURL: () => "moz-extension://fork/" } };
const { addToBatch, openSelectedLinks, recoverBatch, finishBatchUrl, startBatchUrl, onBatchMessage, batchHeld } = await import("../src/core/bg/batch-urls.js");
import { trackVisibility } from "../src/core/content/chatgpt-visibility.js";

const page = "moz-extension://fork/src/ui/pages/batch-save-urls.html";
const chat = "https://chatgpt.com/c/abc";
const other = "https://example.org/article?q=Test#A";
function storage() {
	const data = {};
	return {
		async get(key) { await setImmediate(); return { [key]: structuredClone(data[key]) }; },
		async set(values) { await setImmediate(); Object.assign(data, structuredClone(values)); }
	};
}
function setup() {
	const tab = { id: 8, windowId: 7, url: chat };
	globalThis.browser = {
		runtime: { getURL: value => "moz-extension://fork/" + value },
		i18n: { getMessage: key => key },
		storage: { local: storage(), session: storage() },
		tabs: {
			async get() { return tab; },
			async query(filter) {
				if (!filter.highlighted) {
					return [];
				}
				assert.deepEqual(filter, { windowId: 7, highlighted: true });
				return [{ index: 3, url: other }, { index: 1, url: chat }, { index: 2, url: page }];
			}
		}
	};
	return (action, data, business) => onBatchMessage({ method: "ui.batch." + action, tabId: tab.id, ...data }, { url: page + "#side-panel" }, business);
}

test("Two windows can add URLs together. Each address keeps its query and fragment.", async () => {
	const send = setup();
	await send("add", { source: "selected" });
	assert.deepEqual((await send("get")).rows, [{ url: chat }, { url: other }]);
	await send("remove", { urls: [chat, other] });
	await Promise.all([send("add", { source: "selected" }), send("add", { source: "current" }), send("add", { urls: [other + "2"] })]);
	assert.deepEqual((await send("get")).rows.map(row => row.url).sort(), [chat, other, other + "2"].sort());
	assert.deepEqual(await addToBatch(["file:///tmp/test", "http://example.org", "http://example.org/", "about:blank",
		"chrome-extension://sample/page", "javascript:void(0)", "bad", page]), { added: 2, duplicates: 1, skipped: 5 });
	await addToBatch(["https://private.example/"], true);
	assert.equal((await send("get")).rows.length, 5);
	assert.deepEqual((await browser.storage.session.get("privateBatchUrls")).privateBatchUrls, [{ url: "https://private.example/" }]);
	assert.equal(await onBatchMessage({ method: "ui.batch.get" }, { url: other }), undefined);
});

test("A title can arrive after the URL. A failed save keeps the title and explains what happened until the next try.", async () => {
	const send = setup();
	await addToBatch([chat, other]);
	browser.tabs.query = async () => [
		{ url: chat, title: "Private title", incognito: true },
		{ url: other, title: "Ordinary article" }
	];
	assert.deepEqual((await send("get")).rows, [{ url: chat }, { url: other, title: "Ordinary article" }]);
	browser.tabs.get = async () => ({ windowId: 7, url: chat, title: "  Project notes  " });
	await send("add", { source: "current" });
	await addToBatch([chat, { url: chat, title: chat }]);
	browser.tabs.query = async () => [];
	let options;
	const business = { async saveUrls(urls, saved) { options = saved; return {}; } };
	await send("save", { urls: [chat] }, business);
	assert.equal(options.batchTitles.get(chat), "Project notes");
	const reason = "The conversation did not load.";
	await finishBatchUrl({ ...options, originalUrl: chat }, false, { title: "ChatGPT" }, reason);
	const { run, order, events, ...failed } = (await send("get")).rows[0];
	assert.equal(run.group, options.batch.id);
	assert.ok(events.length);
	assert.equal(order, 0);
	assert.deepEqual(failed, { url: chat, title: "Project notes", status: "batchRetry", reason });
	await send("save", { urls: [chat] }, business);
	const waiting = (await send("get")).rows[0];
	assert.deepEqual([waiting.url, waiting.title, waiting.saving, waiting.active, waiting.reason], [chat, "Project notes", options.batch.id, undefined, undefined]);
	await finishBatchUrl({ ...options, originalUrl: chat }, true);
	const [complete, remaining] = (await send("get")).rows;
	assert.equal(complete.status, "saved");
	assert.deepEqual(remaining, { url: other, title: "Ordinary article" });
});

test("Submitting the same list twice saves once. A rule, a canceled save and a late addition keep their places.", async () => {
	const send = setup();
	await addToBatch([chat, other]);
	const submitted = [];
	const business = { async saveUrls(urls, options) {
		submitted.push({ urls, options });
		return { skippedUrls: [other] };
	} };
	const requests = [1, 2].map(() => send("save", { urls: [chat, other] }, business));
	await addToBatch([other + "2"]);
	await Promise.all(requests);
	assert.equal(submitted.length, 1);
	assert.deepEqual(submitted[0].urls, [chat, other]);
	await send("remove", { urls: [chat] });
	await finishBatchUrl({ ...submitted[0].options, originalUrl: chat }, false);
	assert.deepEqual((await send("get")).rows.map(({ url, status }) => status ? { url, status } : { url }), [{ url: chat, status: "batchRetry" }, { url: other, status: "batchSaveUrlsSkippedByRule" }, { url: other + "2" }]);
	await send("save", { urls: [chat] }, business);
	await finishBatchUrl({ ...submitted[0].options, originalUrl: chat }, true);
	assert.ok((await send("get")).rows[0].saving);
	await finishBatchUrl({ ...submitted[1].options, originalUrl: chat }, true);
	assert.deepEqual((await send("get")).rows.map(row => row.url), [chat, other, other + "2"]);
	await send("save", { urls: [chat] }, business);
	assert.equal(submitted.length, 2);
	await send("remove", { urls: [chat, other], saved: true });
	assert.deepEqual((await send("get")).rows.map(row => row.url), [other, other + "2"]);
});

test("Saving selected links honors their reading order and leaves the other addresses in place", async () => {
	const send = setup();
	const remaining = "https://example.org/still-waiting";
	await addToBatch([remaining, chat, other]);
	browser.tabs.create = async options => options;
	const view = await openSelectedLinks({ windowId: 7 }, [other, chat, other]);
	assert.equal(view.windowId, 7);
	assert.match(view.url, /^\/src\/ui\/pages\/batch-save-urls\.html#selectedBatch-[a-f0-9-]+$/);
	const key = view.url.split("#")[1];
	const selected = (await browser.storage.session.get(key))[key];
	assert.deepEqual(selected, [other, chat]);
	await send("save", { urls: selected, archive: true }, { async addUrlsToArchive(urls, profile, tab, options) {
		assert.deepEqual(urls, [other, chat]);
		for (const url of urls) {
			await finishBatchUrl({ ...options, originalUrl: url }, true);
		}
		return {};
	} });
	assert.deepEqual((await send("get")).rows.map(row => [row.url, row.status]), [[remaining, undefined], [chat, "archived"], [other, "archived"]]);
});

test("A restart keeps restored tasks and releases interrupted ones. An archive error allows another try.", async () => {
	const send = setup();
	await addToBatch([chat, other]);
	let options;
	await send("save", { urls: [chat, other] }, { async saveUrls(urls, saved) { options = saved; return {}; } });
	await recoverBatch([{ options: { ...options, originalUrl: chat } }]);
	const { rows } = await send("get");
	assert.ok(rows[0].saving);
	assert.equal(rows[1].status, "canceled");
	const result = await send("save", { urls: [other], archive: true }, { async addUrlsToArchive() { return { error: "Private archive" }; } });
	assert.equal(result.error, "Private archive");
	assert.equal((await send("get")).rows[1].saving, undefined);
});

test("The browser runs only one ChatGPT save at a time and uses free slots for ordinary pages", async () => {
	setup();
	const { nextSave, needsConversationTab } = await import("../src/core/bg/chatgpt-tasks.js");
	const task = (url, options = {}) => ({ method: "content.save", tab: { url }, options });
	for (const url of [chat, "https://chatgpt.com/g/one/c/two", "https://chat.openai.com/share/1", "https://chatgpt.com/uc/1"]) {
		assert.ok(needsConversationTab(task(url)));
	}
	for (const item of [task(other), task(chat, { selected: true }), task(chat, { saveRawPage: true }), task(chat, { frameId: 123 }),
		task("https://chatgpt.com/settings"), task("https://chatgpt.com.example/c/abc")]) {
		assert.equal(needsConversationTab(item), false);
	}
	const active = { conversation: true, status: "processing" };
	const waiting = { conversation: true, status: "pending" };
	const page = { conversation: false, status: "pending" };
	assert.equal(nextSave([active, waiting, page], 3), page);
	assert.equal(nextSave([active, waiting, page], 1), undefined);
	assert.equal(nextSave([waiting, page], 1), waiting);
});

test("A hidden chat can resume or be canceled. Overlapping manual pauses count only once.", async () => {
	const doc = new EventTarget(), changes = [], controller = new AbortController();
	let clock = 20;
	const visibility = trackVisibility(doc, controller.signal, () => clock, hidden => changes.push(hidden));
	doc.hidden = true;
	doc.dispatchEvent(new Event("visibilitychange"));
	const waiting = visibility.wait();
	clock += 60000;
	assert.equal(visibility.now(), 20);
	// The supplied clock stops while the reader's manual pause is in effect.
	doc.hidden = false;
	doc.dispatchEvent(new Event("visibilitychange"));
	await waiting;
	clock += 30;
	assert.equal(visibility.now(), 50);
	doc.hidden = true;
	doc.dispatchEvent(new Event("visibilitychange"));
	const aborted = visibility.wait();
	controller.abort();
	await aborted;
	doc.hidden = false;
	doc.dispatchEvent(new Event("visibilitychange"));
	assert.deepEqual(changes, [true, false, true]);
});

test("Only the active URL says Saving. Retry goes first. A warning does not stop another save.", async () => {
	const send = setup();
	const submissions = [];
	const business = {
		async saveUrls(urls, options, profile) {
			submissions.push({ urls, options, profile });
			return {};
		},
		runTasks() {}
	};
	await addToBatch([chat, other]);
	await send("save", { urls: [chat, other], profileName: "Local" }, business);
	const options = { ...submissions[0].options, originalUrl: chat };
	const group = options.batch.group;
	await startBatchUrl(options);
	assert.deepEqual((await send("get")).rows.map(row => !!row.active), [true, false]);
	await finishBatchUrl(options, false, {}, "The chat did not load.", { stop: true });
	assert.ok(batchHeld({ options }));
	assert.ok(!batchHeld({ options: { batch: { group: "other" } } }));
	await send("control", { action: "retry", group, url: chat }, business);
	assert.equal(submissions.length, 2);
	assert.deepEqual(submissions[1].urls, [chat]);
	assert.equal(submissions[1].profile, "Local");
	assert.ok(!batchHeld({ options }));
	const retry = { ...submissions[1].options, originalUrl: chat };
	await finishBatchUrl(retry, true, {}, undefined, {
		capture: { warnings: ["Two icons could not be saved."] }
	});
	const [saved, waiting] = (await send("get")).rows;
	assert.equal(saved.status, "saved");
	assert.deepEqual(saved.warnings, ["Two icons could not be saved."]);
	assert.equal(saved.run.group, group);
	assert.equal(saved.copy, undefined);
	assert.equal(waiting.status, undefined);
	assert.ok(!batchHeld({ options }));
	await send("control", { action: "pause", group }, business);
	assert.ok(batchHeld({ options }));
	await send("control", { action: "resume", group }, business);
	assert.ok(!batchHeld({ options }));
});

test("The launch reply identifies only the new batch. Historical results cannot start a deletion.", async () => {
	const send = setup();
	await addToBatch([chat]);
	let options;
	const panel = { url: browser.runtime.getURL("src/ui/pages/panel.html") };
	const reply = await onBatchMessage({ method: "ui.batch.save", tabId: 8, urls: [chat] }, panel, {
		async saveUrls(urls, saved) { options = saved; return { skippedUrls: [] }; }
	});
	const { group } = reply;
	assert.equal(group, options.batch.group);
	assert.equal(reply.privateWindow, false);
	await finishBatchUrl({ ...options, originalUrl: chat }, true);
	const receipt = { method: "ui.batch.recordDeletion", group, url: chat, result: { state: "unknown" } };
	await onBatchMessage(receipt, { url: page });
	assert.equal((await send("get")).rows[0].lastDeletion, undefined);
	await onBatchMessage(receipt, panel);
	assert.equal((await send("get")).rows[0].lastDeletion, "unknown");
	assert.equal(await send("deletion", { action: "start" }), undefined);
	await send("remove", { urls: [chat] });
	await addToBatch([chat]);
	await send("save", { urls: [chat] }, {
		async saveUrls(urls, saved) { options = saved; return {}; }
	});
	await finishBatchUrl({ ...options, originalUrl: chat }, true);
	await onBatchMessage(receipt, panel);
	assert.equal((await send("get")).rows[0].lastDeletion, undefined);
});

test("Existing copies and interrupted deletions retain no permission after a restart", async () => {
	const send = setup();
	await browser.storage.local.set({ batchUrls: [{ url: chat, status: "saved", deleting: "old", uncertain: true, copy: { stamp: "message/old" } }] });
	await recoverBatch([]);
	const [row] = (await send("get")).rows;
	assert.equal(row.lastDeletion, "unknown");
	assert.equal(row.copy, undefined);
	assert.equal(row.deleting, undefined);
});

const project = "g-p-0123456789abcdef0123456789abcdef";
const projectUrl = "https://chatgpt.com/g/" + project + "/project";

test("Only a ChatGPT project home enables the panel. The menu takes the actual clicked row once.", async () => {
	const { projectPageId, watchProjectRows } = await import("../src/core/content/chatgpt-project.js");
	for (const url of [projectUrl, projectUrl + "/?tab=files#top", projectUrl.replace("/project", "-my-project/project")]) {
		assert.equal(projectPageId(url), project);
	}
	for (const url of [undefined, chat, projectUrl + "/c/a", projectUrl.replace("/project", "/c/a"),
		projectUrl.replace(".com", ".com.example"), projectUrl.replace("g-p-", "g-"), projectUrl.replace("https:", "http:")]) {
		assert.equal(projectPageId(url), undefined);
	}
	const events = {}, visibility = [];
	let read;
	watchProjectRows({ addEventListener(type, fn) { events[type] = fn; } }, {
		async sendMessage(message) { visibility.push(message.visible); },
		onMessage: { addListener(fn) { read = fn; } }
	});
	const click = (type, id, isTrusted = true) => events[type]({ type, isTrusted, stopImmediatePropagation() {},
		target: { closest: selector => selector == "[data-app-action-sidebar-project-id]" && { getAttribute: () => id } } });
	const target = async consume => (await read({ method: "content.projectTarget", consume })).id;
	click("pointerover", project);
	assert.equal(await target(), undefined);
	click("contextmenu", project);
	click("contextmenu", null, false);
	click("pointerover", null);
	assert.equal(await target(), project);
	assert.equal(await target(true), project);
	assert.equal(await target(), undefined);
	assert.deepEqual(visibility, [true, true, false]);
	click("contextmenu", project);
	click("contextmenu", "bad/id");
	assert.equal(await target(), undefined);
});

test("The project adds titles across pages and skips project aliases, saved rows and duplicate IDs without saving", async t => {
	const send = setup();
	const tab = { active: true, url: projectUrl, id: 8 };
	browser.tabs.get = async () => tab;
	browser.tabs.sendMessage = async () => {};
	const saved = { url: "https://chatgpt.com/g/" + project + "/c/abc?view=1", title: "Original", status: "saved", run: { group: "old" } };
	await browser.storage.local.set({ batchUrls: [saved] });
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, options) => {
		calls.push(url);
		assert.equal(options.method, "GET");
		if (url.endsWith("/api/auth/session")) {
			return globalThis.Response.json({ accessToken: "test", account: { id: "example" } });
		}
		assert.equal(options.headers.Authorization, "Bearer test");
		assert.equal(options.headers["ChatGPT-Account-ID"], "example");
		return globalThis.Response.json(url.endsWith("cursor=0") ?
			{ items: [{ id: "abc" }, { id: "b", title: "Same" }, { id: "../bad" }], cursor: "+/= " } :
			{ items: [{ id: "b" }, { id: "c", title: "Same" }], cursor: null });
	});
	const prefix = "https://chatgpt.com/backend-api/gizmos/" + project + "/conversations?cursor=";
	assert.ok((await send("project", { project: "other" })).error);
	assert.equal(calls.length, 0);
	const result = await send("project", { project });
	assert.match(result.notice, /Added 2 conversations.*2.*Skipped 1/);
	assert.deepEqual(calls, ["https://chatgpt.com/api/auth/session", prefix + "0", prefix + "%2B%2F%3D%20"]);
	assert.deepEqual((await send("get")).rows, [saved, ...["b", "c"].map(id => ({ url: "https://chatgpt.com/c/" + id, title: "Same" }))]);
	assert.match((await send("project", { project })).notice, /Added 0/);
	tab.incognito = true;
	assert.match((await send("project", { project })).error, /private/);
	assert.equal(calls.length, 6);
});

test("Empty projects, unavailable sessions, interrupted pages and repeated cursors have distinct outcomes", async t => {
	const send = setup();
	browser.tabs.get = async () => ({ active: true, url: projectUrl, id: 8 });
	browser.tabs.sendMessage = async () => {};
	const replies = [{}, { accessToken: "test" }, { items: [], cursor: null },
		{ accessToken: "test" }, { items: [{ id: "1" }], cursor: "0" },
		{ accessToken: "test" }, { items: [{ id: "2" }], cursor: "next" }, { bad: "shape" }];
	t.mock.method(globalThis, "fetch", async () => globalThis.Response.json(replies.shift()));
	assert.match((await send("project", { project })).error, /Sign in/);
	assert.match((await send("project", { project })).notice, /no conversations/);
	for (let n = 1; n <= 2; n++) {
		assert.match((await send("project", { project })).error, /Added 1 conversation.*could not finish/);
		assert.equal((await send("get")).rows.length, n);
	}
	assert.equal(replies.length, 0);
});
