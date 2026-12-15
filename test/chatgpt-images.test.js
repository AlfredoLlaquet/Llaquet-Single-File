import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { awaitingImageAddress, checkImageProgress, copyUserAttachments, finishImages, stageImage, stageImageNotice } from "../src/core/content/chatgpt-attachments.js";
import { deletedImage } from "../src/core/content/chatgpt-generated-images.js";
import { mediaWaits } from "../src/core/content/chatgpt-media.js";

test("Only explicit evidence of deletion belongs in the deleted count", () => {
	const plain = { matches: () => false };
	for (const text of ["Image deleted", "Deleted image", "The image was removed.", "Imagen eliminada", "Imatge esborrada", "L’imatge s’ha esborrat", "La imagen se ha eliminado"]) {
		assert.ok(deletedImage(plain, text), text);
	}
	for (const text of ["Image unavailable", "Old illustration (image unavailable)", "Imagen no disponible", "Photos I deleted"]) {
		assert.equal(deletedImage(plain, text), false, text);
	}
});

test("Two pictures with the same address load together and can be skipped independently", async () => {
	const requests = [];
	const win = { fetch: (url, { signal }) => new Promise(resolve => requests.push({ signal, resolve })) };
	const state = { doc: { defaultView: win }, attachmentData: new Map(), imageByteLimit: Infinity };
	let current;
	const media = mediaWaits(globalThis, () => 0, undefined, next => { current = next; });
	const entry = { key: "reply" }, view = { top: 0, size: 600 }, labels = [];
	function picture(label, record) {
		const source = { alt: label, currentSrc: "https://example.org/shared.png", closest: () => null,
			getBoundingClientRect: () => ({ top: 20, bottom: 60 }) };
		const target = { setAttribute() {}, ownerDocument: { createElement: () => ({ style: {} }) },
			replaceWith(note) { labels.push(note.textContent); } };
		stageImage(source, target, record);
	}
	const record = { entry, media, state, imageSlots: [], article: { contains: () => true } };
	picture("Cliff", record);
	picture("Shore", record);
	assert.equal(requests.length, 2);
	assert.ok(checkImageProgress(entry, record, view).waiting);
	assert.equal(current.label, "Cliff");
	current.skip();
	assert.ok(requests[0].signal.aborted);
	assert.equal(current.label, "Shore");
	assert.ok(!requests[1].signal.aborted);
	for (const request of requests) {
		request.resolve({ ok: false, status: 404 });
	}
	await setImmediate();
	const progress = checkImageProgress(entry, record, view);
	assert.equal(progress.waiting, false);
	assert.equal(progress.failures[0].httpStatus, 404);
	assert.equal(current, undefined);
	const revisit = { ...record, imageSlots: [], pictureIndex: 0 };
	picture("Cliff", revisit);
	picture("Shore", revisit);
	assert.equal(requests.length, 2);
	assert.deepEqual(finishImages(revisit), { deleted: 0, skipped: 1, failed: 1 });
	assert.deepEqual(labels, ["Cliff (picture skipped)", "Shore (picture unavailable)"]);
	media.close();
});

test("A remounted picture with no address can keep a matching earlier copy", () => {
	const media = mediaWaits(globalThis, () => 0);
	const entry = { key: "reply" };
	const state = { imageByteLimit: Infinity, attachmentData: new Map() };
	const previous = { entry, media, state, imageSlots: [] };
	const url = "data:image/png;base64,abc";
	const source = { localName: "img", currentSrc: url, alt: "The inlet", naturalWidth: 100, getAttribute: () => null, getBoundingClientRect: () => ({ width: 100, height: 50 }),
		ownerDocument: { defaultView: { getComputedStyle: () => ({ width: "100px", height: "50px" }) } } };
	const target = { setAttribute() {}, removeAttribute() {} };
	stageImage(source, target, previous);
	const current = { entry, media, state, imageSlots: [], previous, article: { contains: () => true } };
	stageImage({ ...source, currentSrc: "", naturalWidth: 0 }, target, current);
	assert.equal(awaitingImageAddress(current.imageSlots[0]), false);
	assert.deepEqual(finishImages(current), { failed: 0, deleted: 0, skipped: 0 });
	assert.equal(target.src, url);
	media.close();
});

test("A completed reply drops a detached loading box even if the earlier copy has more text", () => {
	let time = 0, current, removed = false;
	const media = mediaWaits(globalThis, () => time, undefined, next => { current = next; });
	const source = { localName: "div", getAttribute: () => null, closest: () => null, isConnected: true,
		getBoundingClientRect: () => ({ top: 20, bottom: 60 }) };
	const entry = { key: "reply", node: { contains: () => source.isConnected } };
	const archive = { createElement: () => ({ setAttribute() {}, remove() { removed = true; } }) };
	const record = { entry, media, archive, state: { imageByteLimit: Infinity }, imageSlots: [], article: { contains: () => !removed } };
	stageImageNotice(source, undefined, record);
	const view = { top: 0, size: 600 };
	assert.ok(awaitingImageAddress(record.imageSlots[0]));
	assert.ok(checkImageProgress(entry, record, view).waiting);
	assert.equal(current.kind, "image");
	time += 100;
	source.isConnected = false;
	const progress = checkImageProgress(entry, record, view);
	assert.ok(removed && !progress.waiting && !progress.timedOut);
	assert.equal(current, undefined);
	assert.deepEqual(finishImages(record), { deleted: 0, skipped: 0, failed: 0 });
	media.close();
});

test("The debug report identifies the three-second wait when no image address ever appears", () => {
	let time = 0;
	const media = mediaWaits(globalThis, () => time);
	const entry = { key: "reply" }, view = { top: 0, size: 600 };
	const source = { localName: "img", currentSrc: "", getAttribute: () => null, closest: () => null,
		getBoundingClientRect: () => ({ top: 20, bottom: 60, width: 180, height: 100 }) };
	const record = { entry, media, state: { imageByteLimit: Infinity }, imageSlots: [] };
	stageImage(source, { setAttribute() {} }, record);
	assert.ok(checkImageProgress(entry, record, view).waiting);
	time = 3000;
	const progress = checkImageProgress(entry, record, view);
	assert.ok(progress.timedOut && !progress.waiting);
	assert.equal(progress.loadingPictures[0].waitedMilliseconds, 3000);
	assert.equal(record.imageSlots[0].item.kind, "image");
	media.close();
});

test("A photo keeps its own copy when a skipped box before it turns into text", () => {
	let current;
	const media = mediaWaits(globalThis, () => 0, undefined, next => { current = next; });
	const entry = { key: "reply" };
	const state = { imageByteLimit: Infinity, attachmentData: new Map() };
	const empty = { localName: "div", getAttribute: () => null, closest: () => null, getBoundingClientRect: () => ({ top: 10, bottom: 60 }) };
	const photo = { ...empty, localName: "img", currentSrc: "data:image/png;base64,abc", alt: "The inlet", naturalWidth: 100 };
	const archive = { createElement: () => ({ setAttribute() {}, removeAttribute() {} }) };
	const previous = { entry, media, archive, state, imageSlots: [] };
	stageImageNotice(empty, undefined, previous);
	stageImage(photo, archive.createElement(), previous);
	assert.ok(checkImageProgress(entry, previous, { top: 0, size: 600 }).waiting);
	current.skip();
	for (const source of [photo, { ...photo }]) {
		const next = { entry, media, state, previous, imageSlots: [], article: { contains: () => true } };
		const target = archive.createElement();
		stageImage(source, target, next);
		assert.equal(next.imageSlots[0].item, previous.imageSlots[1].item);
		assert.deepEqual(finishImages(next), { failed: 0, deleted: 0, skipped: 0 });
		assert.equal(target.src, photo.currentSrc);
	}
	media.close();
});

test("The second missing picture keeps its report number if the first turns into an icon", () => {
	let time = 0;
	const media = mediaWaits(globalThis, () => time);
	const entry = { key: "reply" }, view = { top: 0, size: 600 };
	const empty = { localName: "img", currentSrc: "", getAttribute: () => null, closest: () => null,
		getBoundingClientRect: () => ({ top: 20, bottom: 60, width: 140, height: 40 }) };
	const second = { ...empty, alt: "Lake" }, target = { setAttribute() {} };
	const record = { entry, media, state: { imageByteLimit: Infinity }, imageSlots: [] };
	stageImage(empty, target, record);
	assert.ok(checkImageProgress(entry, record, view).waiting);
	time = 750;
	stageImage(second, target, record);
	assert.ok(checkImageProgress(entry, record, view).waiting);
	time = 3000;
	assert.deepEqual(checkImageProgress(entry, record, view).loadingPictures.map(slot => slot.index), [0]);
	const next = { entry, media, state: record.state, imageSlots: [], previous: record };
	stageImage(second, target, next);
	assert.ok(checkImageProgress(entry, next, view).waiting);
	time = 3750;
	assert.deepEqual(checkImageProgress(entry, next, view).loadingPictures.map(slot => slot.index), [1]);
	media.close();
});

test("A prompt that returns twice without its attachments keeps only the usable thumbnail", () => {
	const url = "https://example.org/bay.png";
	function group() {
		return { children: [], append(box) { this.children.push(box); }, cloneNode: group };
	}
	function box() {
		return { firstElementChild: {}, cloneNode: box };
	}
	const strip = group();
	strip.append(box());
	strip.append(box());
	const turn = { querySelectorAll: () => [] };
	let previous = { attachments: { group: strip, sources: [undefined, url], slots: [
		{ reads: [], index: 0 }, { address: url, reads: [{ data: "data:image/png;base64,abc" }], index: 1 }
	] } };
	for (let visit = 0; visit < 2; visit++) {
		const context = { imageSlots: [] };
		const attachments = copyUserAttachments(turn, context, previous);
		assert.deepEqual(attachments.sources, [url]);
		assert.equal(attachments.group.children.length, 1);
		assert.equal(context.imageSlots.length, 1);
		assert.equal(context.imageSlots[0].target, attachments.group.children[0].firstElementChild);
		assert.equal(context.imageSlots[0].index, 1);
		previous = { attachments };
	}
});
