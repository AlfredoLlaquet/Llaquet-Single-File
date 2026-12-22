import test from "node:test";
import assert from "node:assert/strict";
import { IMAGE_ADDRESS_WAIT_LIMIT, mediaWaits, mediaWarnings } from "../src/core/content/chatgpt-media.js";
import { copyIcon, finishCitationIcons, startIcons } from "../src/core/content/chatgpt-icons.js";

test("A small icon can finish loading after the first copy without delaying the save or copying a different picture", async () => {
	const url = "https://chatgpt.com/icon.svg";
	for (const scenario of ["loaded", "late", "replaced", "large", "canceled", "finished", "limited", "blocked"]) {
		const controller = new globalThis.AbortController();
		const target = { localName: "img", closest() {}, setAttribute() {}, removeAttribute() {}, remove() {} };
		const archive = { querySelectorAll: () => [target] };
		let copies = 0;
		const doc = {
			defaultView: {
				AbortController: globalThis.AbortController, AbortSignal: globalThis.AbortSignal,
				async fetch() { throw new Error("The separate icon request failed."); }
			},
			createElement() {
				return {
					getContext: () => ({ drawImage() { copies++; } }),
					toDataURL: () => "data:image/png;base64,backup"
				};
			}
		};
		const source = Object.assign(new globalThis.EventTarget(), {
			ownerDocument: doc, currentSrc: url, complete: scenario == "loaded",
			naturalWidth: scenario == "large" ? 300 : 8, naturalHeight: scenario == "large" ? 200 : 8
		});
		startIcons(doc, archive, scenario == "blocked" ? 0 : scenario == "limited" ? 1024 : Infinity, false);
		copyIcon(source, target, { archive, signal: controller.signal });
		await Promise.resolve();
		if (scenario == "replaced") {
			source.currentSrc = "https://chatgpt.com/other.svg";
		}
		if (scenario == "canceled") {
			controller.abort();
		}
		const loaded = scenario == "loaded" || scenario == "late";
		if (scenario != "finished" && scenario != "loaded") {
			source.complete = true;
			source.dispatchEvent(new globalThis.Event("load"));
		}
		finishCitationIcons(archive);
		source.dispatchEvent(new globalThis.Event("load"));
		assert.equal(copies, loaded ? 1 : 0, scenario);
		assert.equal(target.src, loaded ? "data:image/png;base64,backup" : undefined, scenario);
	}
});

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

test("A missing address gets three seconds across visits without canceling a later download", () => {
	let time = 0, current;
	const media = mediaWaits(globalThis, () => time, undefined, next => { current = next; });
	const picture = media.item("reply", "image", "picture/0");
	assert.equal(IMAGE_ADDRESS_WAIT_LIMIT, 3000);
	media.beginPass();
	assert.ok(picture.wait("The inlet", IMAGE_ADDRESS_WAIT_LIMIT));
	time += 2900;
	assert.equal(media.nextCheckIn(160), 100);
	media.beginPass();
	media.endPass();
	assert.equal(current, undefined);
	time += 100;
	const revisit = media.item("reply", "image", "picture/0");
	assert.equal(revisit.wait("The inlet", IMAGE_ADDRESS_WAIT_LIMIT), false);
	assert.equal(revisit.signal.aborted, false);
	assert.ok(revisit.wait("The inlet"));
	assert.equal(current.label, "The inlet");
	assert.equal(revisit.remaining(), 17000);
	time += 17000;
	assert.equal(revisit.wait("The inlet"), false);
	assert.equal(current, undefined);
	media.close();
});

test("Finishing a placeholder wait reveals the next picture without skipping it", () => {
	let time = 0, current;
	const media = mediaWaits(globalThis, () => time, undefined, next => { current = next; });
	const missing = media.item("first", "image", 0), slow = media.item("second", "image", 0);
	missing.wait("The hill", IMAGE_ADDRESS_WAIT_LIMIT);
	slow.wait("The coast");
	time += 3000;
	assert.equal(missing.wait("The hill", IMAGE_ADDRESS_WAIT_LIMIT), false);
	assert.equal(current.label, "The coast");
	assert.ok(!missing.skipped && !slow.skipped);
	assert.ok(slow.wait());
	assert.equal(slow.remaining(), 17000);
	media.close();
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
