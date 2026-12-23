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
	const { run, order, ...failed } = (await send("get")).rows[0];
	assert.equal(run.group, options.batch.id);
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
		capture: { warnings: ["Two icons could not be saved."], stamp: "message/123", verifiedMessages: 12 }, download: { bytes: 19042, id: 8, startTime: "today" }
	});
	const [saved, waiting] = (await send("get")).rows;
	const { eligible } = await import("../src/core/bg/batch-deletion.js");
	assert.ok(eligible(saved));
	assert.ok(!eligible({ ...saved, copy: { ...saved.copy, verifiedMessages: undefined } }));
	assert.ok(!eligible({ ...saved, copy: { ...saved.copy, verifiedMessages: 0 } }));
	assert.ok(!eligible({ ...saved, copy: { ...saved.copy, bytes: undefined } }));
	assert.ok(!eligible(waiting));
	assert.ok(!eligible({ ...saved, url: "https://chatgpt.com/share/abc" }));
	assert.ok(!eligible({ ...saved, uncertain: true }));
	assert.ok(!eligible({ ...saved, copy: undefined }));
	assert.ok(!batchHeld({ options }));
	await send("control", { action: "pause", group }, business);
	assert.ok(batchHeld({ options }));
	await send("control", { action: "resume", group }, business);
	assert.ok(!batchHeld({ options }));
});

test("Skipped, rejected and unanswered deletions do not interrupt the next chat", async t => {
	const send = setup();
	const { eligible, recoverDeletion } = await import("../src/core/bg/batch-deletion.js");
	const list = [1, 2, 3, 4].map(id => ({
		url: "https://chatgpt.com/c/00000000-0000-4000-8000-00000000000" + id,
		title: "Same title", status: "saved",
		copy: { id, stamp: "message/final", verifiedMessages: 3, startTime: "today", bytes: 500 }
	}));
	await browser.storage.local.set({ chatDeletion: true, batchUrls: list });
	browser.storage.onChanged = { addListener() {}, removeListener() {} };
	browser.downloads = { search: async ({ id }) => id && id != 1 ?
		[{ id, startTime: "today", state: "complete", exists: true, fileSize: 500, filename: id + ".html" }] : [] };
	const requests = [];
	t.mock.method(globalThis, "fetch", async (url, options) => {
		if (url.endsWith("/session")) {
			return globalThis.Response.json({ accessToken: "synthetic" });
		}
		if (options.method == "GET") {
			return globalThis.Response.json({ id: url.split("/").pop(), current_node: "final",
				mapping: { final: { message: { id: "final", status: "finished_successfully" } } } });
		}
		requests.push(url.at(-1));
		if (url.endsWith("3")) {
			throw new Error("Connection closed");
		}
		return new globalThis.Response(null, { status: url.endsWith("2") ? 403 : 204 });
	});
	const copies = list.map(row => ({ url: row.url, ...row.copy }));
	assert.deepEqual(await send("deletion", { action: "start", copies }), {});
	let rows;
	for (let attempt = 0; attempt < 50; attempt++) {
		({ rows } = await send("get"));
		if (!rows.some(row => row.deleting)) {
			break;
		}
		assert.ok(!rows.some(row => row.deletionPaused));
	}
	assert.deepEqual(requests, ["2", "3", "4"]);
	assert.deepEqual(rows.map(row => row.lastDeletion), ["skipped", "failed", "unknown", "deleted"]);
	assert.match(rows[1].deletionError, /403/);
	assert.equal(eligible(rows[1]), true);
	assert.equal(eligible(rows[2]), false);
	assert.equal(rows[3].deleted, true);
	const interrupted = { ...list[0], deleting: "old", uncertain: true };
	recoverDeletion(interrupted);
	assert.equal(interrupted.lastDeletion, "unknown");
	assert.equal(eligible(interrupted), false);
});
