import test from "node:test";
import assert from "node:assert/strict";
import { mediaWaits, mediaWarnings } from "../src/core/content/chatgpt-media.js";

test("Only a visible wait starts the clock, and a later visit keeps the original deadline", () => {
	let time = 0, current;
	const media = mediaWaits(globalThis, () => time, undefined, next => { current = next; });
	const first = media.item("one", "image", 1);
	time = 42000;
	assert.equal(first.remaining(), 20000);
	media.beginPass();
	assert.ok(first.wait("First"));
	assert.ok(media.endPass());
	time += 16500;
	media.beginPass();
	assert.ok(!media.endPass());
	assert.equal(current, undefined);
	const revisit = media.item("one", "image", 1);
	assert.equal(first, revisit);
	assert.ok(revisit.wait());
	assert.equal(revisit.remaining(), 3500);
	time += 3500;
	assert.equal(first.wait(), false);
	assert.ok(first.expired && first.signal.aborted && !first.skipped);
	assert.equal(current, undefined);
});

test("Each click skips only the current item, even if a browser operation is still pending", async () => {
	let current, time = 0;
	const media = mediaWaits(globalThis, () => time, undefined, next => { current = next; });
	const first = media.item("one", "image", 1);
	const second = media.item("one", "visualization", 1);
	const third = media.item("two", "image", 1);
	const reading = first.run(new Promise(() => {}));
	const firstButton = current;
	second.wait("Chart");
	third.wait("Photo");
	time += 10000;
	firstButton.skip();
	assert.equal(await reading, undefined);
	assert.equal(current.label, "Chart");
	firstButton.skip();
	assert.ok(first.skipped && !second.skipped);
	assert.equal(first.wait(), false);
	assert.equal(second.remaining(), 10000);
	second.done();
	assert.equal(current.label, "Photo");
	time += 10000;
	assert.equal(third.wait(), false);
	assert.equal(current, undefined);
});

test("Cancel releases every pending read, including work staged before scrolling", async () => {
	const controller = new globalThis.AbortController();
	const media = mediaWaits(globalThis, () => 0, controller.signal);
	const read = media.item("one", "visualization", 1).run(new Promise(() => {}));
	const staged = media.item("two", "image", 1);
	controller.abort();
	assert.equal(await read, undefined);
	assert.ok(staged.signal.aborted);
	assert.equal(media.endPass(), false);
});

test("The final panel lists the affected media once and stays closed after a clean save", () => {
	assert.deepEqual(mediaWarnings({}), []);
	assert.deepEqual(mediaWarnings({ deleted: 2 }), []);
	assert.deepEqual(mediaWarnings({ icons: 1 }), ["1 icon failed to load."]);
	assert.deepEqual(mediaWarnings({ icons: 2, images: 3, visualizations: 1, deleted: 1, skippedImages: 1, skippedVisualizations: 2 }),
		["2 icons, 3 images and 1 visualization failed to load.", "ChatGPT marked 1 image as deleted.", "You skipped 1 image and 2 visualizations."]);
	assert.deepEqual(mediaWarnings({ deleted: 2 }, true), ["ChatGPT marked 2 images as deleted."]);
});
