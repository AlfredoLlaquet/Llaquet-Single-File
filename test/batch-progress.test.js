// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { captureTabOptions, returnToProgress, showProgress } from "../src/core/bg/batch-progress.js";
import { batchReport, duration, estimate } from "../src/ui/bg/batch-report.js";
import { imageQueue } from "../src/core/content/chatgpt-attachments.js";

test("Each batch has one report per window, even when two views open it together", async () => {
	const tabs = [], calls = [];
	const api = {
		async query({ windowId }) { return tabs.filter(tab => tab.windowId == windowId); },
		async create(properties) {
			const tab = { id: tabs.length + 1, ...properties };
			tabs.push(tab);
			return api.update(tab.id, properties);
		},
		async update(id, properties) {
			calls.push(id);
			const selected = tabs.find(tab => tab.id == id);
			if (properties.active) {
				for (const tab of tabs) {
					if (tab.windowId == selected.windowId) {
						tab.active = tab.id == id;
					}
				}
			}
			return selected;
		}
	};
	globalThis.browser = { tabs: api, runtime: { getURL: path => "moz-extension://fork/" + path } };
	const first = { windowId: 7, group: "one" };
	const [report, again] = await Promise.all([showProgress(7, "one"), showProgress(7, "one")]);
	assert.equal(report, again);
	assert.equal(tabs.length, 1);
	await showProgress(8, "one");
	await showProgress(7, "two");
	assert.equal(tabs.length, 3);
	assert.equal((await captureTabOptions(first, true)).active, false);
	await showProgress(7, "one");
	assert.equal(tabs.length, 3);
	assert.equal((await captureTabOptions(first, false)).active, false);
	const options = await captureTabOptions(first, true);
	assert.deepEqual(options, { windowId: 7, active: true, openerTabId: report.id });
	const chat = await api.create(options);
	await returnToProgress(chat.id, first);
	assert.equal(calls.at(-1), report.id);
	const unrelated = await api.create({ windowId: 7, active: true });
	await returnToProgress(chat.id, first);
	assert.equal(calls.at(-1), unrelated.id);
	tabs.shift();
	assert.deepEqual(await captureTabOptions(first, true), { windowId: 7, active: true });
});

test("Progress counts a recovered page once and separates warnings, exclusions, failures and cancellations", () => {
	const run = { started: 1000 }, report = batchReport([
		{ run, order: 0, url: "one", status: "saved", warnings: ["No icon"], events: [
			[1100, "saving"], [2200, "batchRetry", "Interrupted"], [3200, "queued"], [3400, "saving"], [4400, "saved"], [4400, "warning", "No icon"]] },
		{ run, order: 1, url: "two", status: "archived", events: [[1600, "saving"], [2500, "archived"]] },
		{ run, order: 2, url: "three", status: "batchSaveUrlsSkippedByRule", events: [[1000, "batchSaveUrlsSkippedByRule"]] },
		{ run, order: 3, url: "four", status: "batchRetry", events: [[5000, "saving"], [5500, "batchRetry"]] },
		{ run, order: 4, url: "five", status: "canceled", events: [[5500, "canceled"]] }
	]);
	assert.equal(report.processed, 4);
	assert.deepEqual(report.totals, { saved: 2, warnings: 1, skipped: 1, canceled: 1, failed: 1, remaining: 0, recovered: 1 });
	assert.equal(report.complete, true);
	assert.equal(report.work, 2900);
	assert.equal(report.entries.at(-1).line, "Stopped with unfinished pages");
	assert.ok(report.entries.some(entry => entry.line.includes("No icon")));
	assert.ok(report.entries.every((event, index) => !index || event.at >= report.entries[index - 1].at));
	assert.equal(estimate(report, 5000), "");
});

test("The active clock excludes a hidden chat and the estimate stops during pauses", () => {
	const run = { started: 100 };
	const report = batchReport([
		{ run, order: 0, status: "saved", events: [[100, "saving"], [1100, "saved"]] },
		{ run, order: 1, status: "saved", events: [[1200, "saving"], [2200, "capturePaused"], [5200, "captureResumed"], [7200, "saved"]] },
		{ run, order: 2, active: true, saving: "active", events: [[8200, "saving"]] }
	]);
	assert.equal(report.running, 8200);
	assert.equal(report.work, 4000);
	assert.equal(report.active.length, 1);
	assert.equal(estimate(report, 4000), "About 0:00:02 remaining");
	assert.equal(estimate(report, 4000, true), "");
	assert.equal(duration(3601000), "1:00:01");
});

test("A gallery starts at most three reads and skips canceled requests without allocating their pictures", async () => {
	const schedule = imageQueue(), started = [], finish = [];
	const items = Array.from({ length: 100 }, () => new globalThis.AbortController());
	const work = items.map(({ signal }, index) => schedule(signal, async () => {
		started.push(index);
		await new Promise(resolve => finish.push(resolve));
	}));
	assert.deepEqual(started, [0, 1, 2]);
	items[3].abort();
	finish.shift()();
	await setImmediate();
	assert.deepEqual(started, [0, 1, 2, 4]);
	items.forEach(item => item.abort());
	finish.forEach(resolve => resolve());
	await Promise.all(work);
	assert.equal(started.length, 4);
	await assert.rejects(schedule(new globalThis.AbortController().signal, async () => { throw new Error("offline"); }), /offline/);
	await schedule(new globalThis.AbortController().signal, async () => started.push(100));
	assert.equal(started.at(-1), 100);
});
