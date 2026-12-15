import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { checkImageProgress, finishImages, stageImage } from "../src/core/content/chatgpt-attachments.js";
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
	assert.deepEqual(finishImages(current), { failed: 0, deleted: 0, skipped: 0 });
	assert.equal(target.src, url);
	media.close();
});
