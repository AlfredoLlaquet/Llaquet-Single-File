// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { createConversationDebug } from "../src/core/content/chatgpt-debug.js";

function startCapture(showStop) {
	const doc = {
		defaultView: { navigator: { userAgent: "Test browser" } },
		documentElement: { outerHTML: "<html>First state</html>" },
		querySelectorAll: () => []
	};
	const controller = new globalThis.AbortController();
	const debug = createConversationDebug({ doc, version: "test", showStop, signal: controller.signal });
	return { debug, doc, controller };
}

function watchedElement(localName, children = []) {
	return {
		localName, isConnected: true, textContent: "", width: 578, height: 147,
		ownerDocument: { defaultView: { getComputedStyle: () => ({ opacity: "1" }) } },
		getBoundingClientRect() { return { width: this.width, height: this.height }; },
		getAttribute: () => null,
		matches: () => localName == "img" || localName == "iframe",
		getElementsByTagName: () => children,
		querySelectorAll: () => children
	};
}

test("A resize stays in the report without announcing that a graphic changed", async () => {
	const box = watchedElement("div");
	const { debug } = startCapture(({ sample, report }) => {
		const original = report();
		box.width = 478;
		assert.equal(sample(), 0);
		assert.equal(sample(), 0);
		assert.ok(report().startsWith(original));
		const changes = JSON.parse(report().split("Changes observed while paused\n")[1]);
		assert.equal(changes.length, 1);
		assert.equal(changes[0].sizeOnly, true);
		assert.equal(changes[0].artwork.width, 478);
		box.textContent = "The chart is ready.";
		assert.equal(sample(), 1);
		box.height = 210;
		assert.equal(sample(), 1);
	});
	await debug.stop("visualization", "Empty space", { watch: true, watchNode: () => box });
});

test("A picture loading inside a resized frame still prompts a new copy", async () => {
	const image = watchedElement("img");
	image.naturalWidth = image.naturalHeight = 0;
	const frame = watchedElement("iframe");
	frame.contentDocument = { readyState: "complete", documentElement: watchedElement("html", [image]) };
	const { debug } = startCapture(({ sample, report }) => {
		frame.width = frame.contentDocument.documentElement.width = image.width = 478;
		assert.equal(sample(), 0);
		image.width = 200;
		image.naturalWidth = 640;
		image.naturalHeight = 360;
		assert.equal(sample(), 1);
		const changes = JSON.parse(report().split("Changes observed while paused\n")[1]);
		assert.deepEqual(changes.map(change => change.sizeOnly), [true, false]);
		image.complete = true;
		assert.equal(sample(), 2);
	});
	await debug.stop("visualization", "Waiting for a picture", { watch: true, watchNode: () => frame });
});

test("Two concurrent failures preserve separate snapshots and wait for separate decisions", async () => {
	const stops = [];
	const { debug, doc } = startCapture(stop => new Promise(resolve => stops.push({ ...stop, resolve })));
	const first = debug.stop("picture", "Picture unavailable");
	doc.documentElement.outerHTML = "<html>Second state</html>";
	const second = debug.stop("picture", "Another picture unavailable");
	doc.documentElement.outerHTML = "<html>Later change</html>";
	await setImmediate();
	assert.equal(stops.length, 1);
	assert.match(stops[0].report(), /<html>First state<\/html>/);
	stops[0].resolve();
	await first;
	await setImmediate();
	assert.deepEqual(stops.map(stop => stop.number), [1, 2]);
	assert.match(stops[1].report(), /<html>Second state<\/html>/);
	stops[1].resolve();
	await second;
});

test("The same picture stops capture again only after it recovered and failed again", async () => {
	const stops = [];
	const { debug } = startCapture(stop => stops.push(stop.number));
	const entry = { key: "reply", node: { hasAttribute: () => false, querySelector: () => null, closest: () => null } };
	for (const missing of [true, true, false, true]) {
		debug.beginMessage(entry.key);
		if (missing) {
			await debug.stop("picture", "Picture unavailable", { entry, occurrence: "picture:reply/1" });
		}
		debug.endMessage(entry.key);
	}
	assert.deepEqual(stops, [1, 2]);
});

test("Cancel discards waiting reports before they can replace the clipboard", async () => {
	const stops = [];
	const { debug, controller } = startCapture(stop => {
		stops.push(stop.number);
		controller.abort();
	});
	const results = await Promise.allSettled([debug.stop("picture", "First"), debug.stop("picture", "Second")]);
	assert.deepEqual(results.map(result => result.reason.name), ["AbortError", "AbortError"]);
	assert.deepEqual(stops, [1]);
});
