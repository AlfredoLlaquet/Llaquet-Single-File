// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { conversationFrameId, isConversationFrame } from "../src/core/content/chatgpt-visualizations.js";
import { conversationGraphicRevealing, readConversationRenderer } from "../src/core/bg/chatgpt-frames.js";
import { captureDrawing, drawingBounds, screenshotQueue } from "../chrome/src/core/bg/chatgpt-graphics.js";

test("Only the addressed Chrome frame answers, even with multiple identical nested charts", () => {
	const top = [];
	top.parent = top;
	const first = [], second = [];
	top.push(first, second);
	for (const frame of top) {
		frame.parent = top;
		frame.push({ parent: frame, top });
	}
	const chart = second[0];
	const path = conversationFrameId({ contentWindow: chart });
	assert.deepEqual(path, [1, 0]);
	assert.equal(isConversationFrame(path, chart), true);
	assert.equal(isConversationFrame(path, first[0]), false);
	top.shift();
	assert.equal(isConversationFrame(path, chart), false);
	assert.deepEqual(conversationFrameId({ contentWindow: chart }), [0, 0]);
	second.pop();
	assert.equal(conversationFrameId({ contentWindow: chart }), undefined);
});

test("The renderer follows nested frames in the sending tab and checks the inner fade", async () => {
	for (const chrome of [true, false]) {
		const outer = chrome ? [0] : 3, child = chrome ? [0, 2] : 4;
		const requests = [];
		const tabs = {
			async sendMessage(tabId, message, options) {
				const address = chrome ? message.framePath : options.frameId;
				requests.push([tabId, address]);
				const nested = String(address) === String(child);
				if (message.method == "content.readConversationRenderer") {
					return nested ? { data: "png" } : { child };
				}
				return nested ? { revealing: true } : { frames: [child] };
			}
		};
		assert.deepEqual(await readConversationRenderer(tabs, 29, { tabId: 54, frameId: outer }), { data: "png" });
		assert.equal(await conversationGraphicRevealing(tabs, 29, outer), true);
		assert.deepEqual(requests, [[29, outer], [29, child], [29, outer], [29, child]]);
	}
});

test("Closed or looping frames leave the screen available for a second attempt", async () => {
	for (const sendMessage of [async () => { throw new Error("The frame is gone."); }, async () => ({ child: [0], frames: [[0]] })]) {
		assert.deepEqual(await readConversationRenderer({ sendMessage }, 1, { frameId: [0] }), {});
		assert.equal(await conversationGraphicRevealing({ sendMessage }, 1, [0]), false);
	}
});

test("Crop the visible part of a scrolled drawing at fractional zoom. Successive bands share an edge", () => {
	const viewport = { width: 800, height: 600, scrollX: 90, scrollY: 930, scale: 1.25 };
	const image = { width: 1000, height: 750 };
	const rect = { x: 110, y: 935, width: 300, height: 193 };
	const upper = drawingBounds(rect, viewport, image);
	assert.deepEqual(upper, { left: 25, top: 6, width: 375, height: 242 });
	const lower = drawingBounds({ ...rect, y: rect.y + rect.height }, viewport, image);
	assert.equal(upper.top + upper.height, lower.top);
	assert.deepEqual(drawingBounds(rect, viewport, { width: 800, height: 600 }),
		{ left: 20, top: 5, width: 300, height: 193 });
	assert.equal(drawingBounds(rect, viewport, { width: 599, height: 750 }), undefined);
	for (const invalid of [{ x: 89 }, { y: 890 }, { height: 610 }, { width: 820 }, { width: -1 }, { y: NaN }]) {
		assert.equal(drawingBounds({ ...rect, ...invalid }, viewport, image), undefined);
	}
});

function fakeWindow() {
	const tab = { id: 8, windowId: 16, active: true, url: "https://chatgpt.com/c/example" };
	const times = [], listeners = {};
	let time = 0;
	const tabs = {
		onActivated: { addListener: fn => { listeners.activate = fn; } },
		onUpdated: { addListener: fn => { listeners.update = fn; } },
		async get() { return tab; },
		async captureVisibleTab(windowId) {
			times.push([windowId, time]);
			return "screenshot";
		}
	};
	const capture = screenshotQueue(tabs, () => time, async delay => { time += delay; });
	return { capture, times, tabs, tab, listeners };
}

test("Concurrent screenshot requests share Chrome's limit. An expired request takes no screenshot", async () => {
	const { capture, times, tab } = fakeWindow();
	const results = await Promise.all([capture(tab), capture(tab), capture(tab), capture(tab, 1200)]);
	assert.deepEqual(results, ["screenshot", "screenshot", "screenshot", null]);
	assert.deepEqual(times, [[16, 0], [16, 510], [16, 1020]]);
});

test("Never copy pixels from another tab, a redirected page or an interrupted screen capture", async () => {
	const { capture, times, tab, tabs, listeners } = fakeWindow();
	for (const changes of [{ active: false }, { url: "https://example.org/" }, { windowId: 8 }]) {
		assert.equal(await capture({ ...tab, ...changes }), null);
	}
	assert.equal(times.length, 0);
	tabs.captureVisibleTab = async () => {
		listeners.activate({ windowId: 16, tabId: 12 });
		listeners.activate({ windowId: 16, tabId: 8 });
		return "another tab";
	};
	assert.equal(await captureDrawing(capture, tab, {}), null);
	tabs.captureVisibleTab = async () => {
		listeners.update(tab.id, { status: "loading" });
		return "a different document";
	};
	assert.equal(await captureDrawing(capture, tab, {}), null);
	tabs.captureVisibleTab = async () => { throw new Error("The browser refused the screenshot."); };
	await assert.rejects(capture(tab), /refused/);
	tabs.captureVisibleTab = async () => "next attempt";
	assert.equal(await capture(tab), "next attempt");
});
