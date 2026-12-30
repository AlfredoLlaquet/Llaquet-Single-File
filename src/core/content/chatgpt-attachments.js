// SPDX-License-Identifier: AGPL-3.0-or-later
// Llaquet Single File, 2026-12-15.
/* global URL */

import { shareImage, storeImage } from "./chatgpt-archive.js";
import { isReferenceIcon } from "./chatgpt-controls.js";
import { deletedImage, generatedImageStatus, REPLY_IMAGE_COMPONENT } from "./chatgpt-generated-images.js";
import { collapseEmptyFrame, replaceWithNotice } from "./chatgpt-image-layout.js";
import { IMAGE_ADDRESS_WAIT_LIMIT, isSvg, visualizationSize, WAIT_LIMIT } from "./chatgpt-media.js";

const IMAGE_TILE = "[class~='group/message-image'],[data-testid='image-thumbnail-static-wrapper']";
const FILE_CARD = "[class~='group/file-tile'],[data-attachment-id],[data-file-id],[data-testid='attachment-card'],[data-testid='file-attachment']";
export const FILE_TILE = IMAGE_TILE + "," + FILE_CARD + ",[data-testid*='attachment' i],[data-testid*='upload' i]";
const UI = "nav,aside,form,dialog,[hidden],[inert],[role='dialog'],[role='toolbar'],[role='menu'],[data-message-content-controls]," +
	"[data-message-attribution],[data-testid$='turn-action-button'],[data-testid*='avatar' i],[data-testid*='citation' i],[data-testid*='favicon' i]," +
	"[data-message-author-role]:not([data-message-author-role='user']),[data-message-role]:not([data-message-role='user']),[data-response-body],[data-assistant-markdown]";
const PROSE = "p,pre,code,.markdown,[data-markdown-text-style]";
const IMAGE_FILE = /\.(avif|bmp|gif|ico|jpe?g|jfif|png|svg|webp)(?=$|[\s?#])/i;
const FILE_EXTENSION = /\.[a-z][a-z0-9]{0,8}(?=$|[\s?#])/i;

export function imageURL(value, base) {
	try {
		const url = value && new URL(value, base);
		if (url && (["https:", "http:", "blob:"].includes(url.protocol) || /^data:image\//i.test(url.href))) {
			return url.href;
		}
	} catch { /* An empty or unusable source can still have a visible filename. */ }
}

function fileLabel(link) {
	return link.getAttribute("download") || link.textContent.trim() || link.getAttribute("aria-label") || "";
}

function imageLink(link) {
	return link && (/^image\//i.test(link.type || "") || IMAGE_FILE.test(fileLabel(link)) || IMAGE_FILE.test(link.pathname) ||
		/^data:image\//i.test(link.getAttribute("href") || ""));
}

function otherFile(card) {
	if (!card) {
		return false;
	}
	const type = card.getAttribute("data-mime-type") || card.getAttribute("type") || "";
	const name = card.getAttribute("download") || card.getAttribute("data-file-name") || card.textContent.trim();
	return (type.includes("/") && !type.toLowerCase().startsWith("image/")) ||
		(!imageLink(card) && (FILE_EXTENSION.test(name) || FILE_EXTENSION.test(card.pathname || "")));
}

// A linked image file can be exposed without an img. A URL in the prompt is part of the text.
function findUploads(turn) {
	const uploads = [];
	for (const source of turn.querySelectorAll("img,a[href]," + IMAGE_TILE)) {
		const style = source.ownerDocument.defaultView.getComputedStyle(source);
		if (isReferenceIcon(source) || source.closest(UI) || (!source.getClientRects().length && style.display != "contents") || style.visibility != "visible") {
			continue;
		}
		const tile = source.closest(FILE_TILE), link = source.closest("a[href]");
		if (!tile && isSvg(source)) {
			continue; // Outside an upload tile, keep the SVG in the text where it appeared.
		}
		if (source.matches(IMAGE_TILE) && source.localName != "img") {
			// A real upload has a tile even before its URL arrives. On failure ChatGPT replaces
			// the spinner with a labeled status image. Keep the distinction without reading English UI text.
			if (!source.querySelector("img," + IMAGE_TILE + ",a[href]")) {
				const status = source.querySelector("[role='img'],[role='status'],[data-image-status]");
				uploads.push({ source, original: imageLink(link) ? imageURL(link.href, source.baseURI) : undefined,
					label: status?.getAttribute("aria-label") || status?.getAttribute("title") || status?.textContent.trim(), notice: status });
			}
			continue;
		}
		if (source.localName == "a") {
			if (!source.querySelector("img," + IMAGE_TILE) && (tile || source.hasAttribute("download") && !source.closest(PROSE)) && imageLink(source)) {
				uploads.push({ source, original: imageURL(source.getAttribute("href"), source.baseURI), label: fileLabel(source) });
			}
			continue;
		}
		// In older ChatGPT layouts the only upload marker is a picture button beside the prompt.
		// Explicit upload markup also occurs inside the prompt, sometimes without a button.
		const preview = imageURL(source.currentSrc || source.getAttribute("data-src") || source.getAttribute("src"), source.baseURI);
		const tagged = tile || /^(uploaded|attached) image\b/i.test(source.alt) ||
			preview && /\/backend-api\/(?:estuary\/content|files\/[^/]+\/download)(?:[/?#]|$)/.test(preview);
		const button = source.closest("button,[role='button']");
		if (!tagged) {
			const box = source.getBoundingClientRect();
			if (source.closest(PROSE) || !(IMAGE_FILE.test(source.alt) ||
				button && (button.getAttribute("aria-haspopup") == "dialog" || Math.max(box.width, box.height) >= 40))) {
				continue;
			}
		}
		if (otherFile(link) || otherFile(source.closest(FILE_CARD))) {
			continue;
		}
		const original = imageLink(link) ? imageURL(link.getAttribute("href"), source.baseURI) : undefined;
		uploads.push({ source, preview, original, label: source.alt || (link && fileLabel(link)) || "Attached image" });
	}
	return uploads;
}

// A message picture and a tab icon both need bytes that Firefox can display offline.
// The caller decides how long to wait, whether to retry and whether a failure affects the conversation.
export async function readImageData(doc, url, label, { signal, cache, onStatus, onExcluded, maximumBytes = Infinity, pool }) {
	const win = doc.defaultView;
	const response = await win.fetch(url, { signal, cache });
	onStatus?.(response.status, response.ok && response.headers.get("Content-Type"));
	if (response.status >= 500 || response.status == 408 || response.status == 429) {
		throw new Error("The image server returned HTTP " + response.status);
	}
	if (!response.ok) {
		return;
	}
	if (Number(response.headers.get("Content-Length")) > maximumBytes) {
		onExcluded?.();
		return;
	}
	let blob = await response.blob();
	if (blob.size > maximumBytes) {
		onExcluded?.();
		return;
	}
	if (!blob.size) {
		return;
	}
	if (!/^image\//i.test(blob.type)) {
		const ext = IMAGE_FILE.exec(label)?.[1] || IMAGE_FILE.exec(new URL(url).pathname)?.[1];
		if (blob.type && !/^application\/octet-stream(?:;|$)/i.test(blob.type)) {
			return;
		}
		if (ext) {
			const type = { jpg: "jpeg", jfif: "jpeg", svg: "svg+xml", ico: "x-icon" }[ext.toLowerCase()] || ext.toLowerCase();
			blob = blob.slice(0, blob.size, "image/" + type);
		}
	}
	// Some signed file URLs return a login page or non-image bytes. Check the browser can
	// actually display the result before substituting it for an available preview.
	const data = await decode();
	return pool ? shareImage(pool.images, data) : data;

	async function decode() {
		const probe = doc.createElement("img");
		const objectURL = win.URL.createObjectURL(blob);
		try {
			probe.src = objectURL;
			await probe.decode();
			signal?.throwIfAborted();
			if (!/^image\//i.test(blob.type)) {
				return mountedPixels(probe);
			}
		} catch {
			return;
		} finally {
			probe.removeAttribute("src");
			win.URL.revokeObjectURL(objectURL);
		}
		// Release the decoded surface before reading any Base64 blocks.
		if (pool && blob.size >= 64 * 1024 && /^image\/[a-z0-9.+-]+$/i.test(blob.type)) {
			return encodeImage(blob, win, signal);
		}
		return blobDataURL(blob, win);
	}
}

// A multiple of three bytes keeps Base64 padding on the final block only.
export async function encodeImage(blob, win, signal) {
	const pieces = ["data:" + blob.type + ";base64,"], block = 384 * 1024;
	for (let start = 0; start < blob.size; start += block) {
		signal?.throwIfAborted();
		const data = await blobDataURL(blob.slice(start, start + block), win);
		pieces.push(new win.Blob([data.slice(data.indexOf(",") + 1)]));
	}
	return { bytes: new win.Blob(pieces), svg: blob.type == "image/svg+xml" };
}

function blobDataURL(blob, win) {
	return new Promise((resolve, reject) => {
		const reader = new win.FileReader();
		reader.onload = () => resolve(reader.result);
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

export function mountedPixels(source) {
	if (source.naturalWidth && source.naturalHeight) {
		const canvas = source.ownerDocument.createElement("canvas");
		canvas.width = source.naturalWidth;
		canvas.height = source.naturalHeight;
		try {
			canvas.getContext("2d").drawImage(source, 0, 0);
			return canvas.toDataURL();
		} catch { /* The browser may allow display while restricting access to the pixels. */ }
		finally { canvas.width = canvas.height = 0; }
	}
}

function omitPreview(source, turn, omitted) {
	const tile = source.closest(IMAGE_TILE);
	if (tile && !tile.textContent.trim() && tile.querySelectorAll("img").length <= 1) {
		source = tile;
	}
	omitted.add(source);
	// Remove empty thumbnail frames. Stop as soon as a caption, another file or the prompt shares
	// the wrapper, preserving their ordinary placement and the rest of the turn's layout.
	for (let parent = source.parentElement; parent && parent != turn && Array.from(parent.childNodes).every(node =>
		omitted.has(node) || node.nodeType == 8 || node.nodeType == 3 && !node.textContent.trim() ||
		parent.localName == "picture" && node.localName == "source"); parent = parent.parentElement) {
		omitted.add(parent);
	}
}

// A gallery can contain hundreds of signed addresses. Queue the addresses,
// not downloaded files. Keep the same limit through decoding and conversion.
export function imageQueue() {
	const waiting = new Set();
	let active = 0;
	return function schedule(signal, work) {
		return new Promise((resolve, reject) => {
			function cancel() {
				waiting.delete(start);
				resolve();
			}
			function start() {
				waiting.delete(start);
				signal.removeEventListener("abort", cancel);
				if (signal.aborted) {
					return cancel();
				}
				active++;
				work().then(resolve, reject).finally(() => {
					active--;
					waiting.values().next().value?.();
				});
			}
			if (active < 3 || signal.aborted) {
				start();
			} else {
				waiting.add(start);
				signal.addEventListener("abort", cancel, { once: true });
			}
		});
	};
}

// Each occurrence has its own deadline and Skip button. We can reuse downloaded
// bytes across the conversation. Sharing an unfinished request would let one
// skip cancel a different picture that happened to have the same address.
const reads = new WeakMap();
function startRead(url, label, source, item, state) {
	let requests = reads.get(item);
	if (!requests) {
		requests = new Map();
		reads.set(item, requests);
	}
	if (requests.has(url)) {
		return requests.get(url);
	}
	if (item.stopped) {
		return;
	}
	const { doc, attachmentData, imageByteLimit } = state;
	const read = { url, data: attachmentData.get(url) };
	requests.set(url, read);
	if (read.data) {
		return read;
	}
	if (url.startsWith("data:image/") && imageByteLimit == Infinity && source.currentSrc == url && source.naturalWidth) {
		read.data = state.separate ? storeImage(url) : url;
		return read;
	}
	read.pending = true;
	read.queued = true;
	state.scheduleImage ||= imageQueue();
	state.scheduleImage(item.signal, async () => {
		read.queued = false;
		// An earlier occurrence may have completed while this one waited.
		read.data = attachmentData.get(url);
		if (!read.data && !item.stopped) {
			const finish = item.startRead();
			try {
				await load();
			} finally {
				finish();
			}
		}
	}).finally(() => {
		read.pending = false;
		read.timedOut = !read.data && item.expired;
	});
	return read;

	async function load() {
		for (const cache of ["force-cache", "reload"]) {
			if (item.stopped) {
				return;
			}
			try {
				const data = await readImageData(doc, url, label, {
					signal: item.signal, cache, maximumBytes: imageByteLimit,
					pool: state.separate && (state.pool ||= { images: new Map() }),
					onExcluded() { read.excluded = true; },
					onStatus(status, type) {
						read.httpStatus = status;
						read.svg = /^image\/svg\+xml\b/i.test(type);
					}
				});
				if (data && !item.stopped) {
					read.data = state.separate ? storeImage(data) : data;
					attachmentData.set(url, read.data);
					// The message owns its copy. Keep only a few recent addresses
					// for reuse if ChatGPT replaces a thumbnail or an entire turn.
					if (attachmentData.size > 24) {
						attachmentData.delete(attachmentData.keys().next().value);
					}
				}
				return;
			} catch (error) {
				read.error = String(error);
				if (item.stopped || cache == "reload") {
					return;
				}
				await new Promise(resolve => doc.defaultView.setTimeout(resolve, 350));
			}
		}
	}
}

// When ChatGPT replaces an empty box with text, the next picture moves up
// one place. Keep its clock, Skip decision and original debug report number.
function pictureIdentity(context, source, address, attachment, position) {
	const { previous, imageSlots, media, entry } = context;
	const earlier = previous?.imageSlots?.filter(slot => slot.attachment == attachment) || [];
	let match = earlier.find(slot => slot.element.deref() == source);
	if (!match && address) {
		const candidates = earlier.filter(slot => slot.address == address);
		if (candidates.length == 1) {
			match = candidates[0];
		}
	}
	const prefix = attachment ? "upload/" : "picture/";
	match ||= earlier[position];
	let index = match?.index ?? position;
	let item = match?.item || media.item(entry.key, "image", prefix + index);
	// Two occurrences of the same photo can be skipped independently.
	while (imageSlots.some(slot => slot.item == item)) {
		item = media.item(entry.key, "image", prefix + ++index);
	}
	return { item, index };
}

function stage(source, target, context, { label, preview, original, status, attachment = false }) {
	const { state, imageSlots } = context;
	const position = attachment ? imageSlots.length : context.pictureIndex || 0;
	if (!attachment) {
		context.pictureIndex = position + 1;
	}
	const address = original || preview;
	const { item, index } = pictureIdentity(context, source, address, attachment, position);
	const slot = { target, label, item, index, attachment, status, element: new WeakRef(source), reads: [], address };
	if (source.localName == "img" || source.localName == "a") {
		// A temporary URL may disclose the format only in the response headers.
		// Measure the live picture now, while Firefox can still see the message.
		slot.large = visualizationSize(source);
		slot.svg = (!original || original == preview) && isSvg(source);
	}
	imageSlots.push(slot);
	// A picture with no URL yet can be the only content of the message.
	target.setAttribute("data-chatgpt-image", "");
	if (status) {
		item.done();
		if (status == "deleted") {
			item.cancel();
		}
	} else if (!state.imageByteLimit) {
		slot.status = "excluded";
		if (state.linkBlockedImages && /^https?:/.test(preview || original)) {
			slot.remote = preview || original;
		}
	} else if (!attachment && !preview && label && source.localName == "img") {
		// ChatGPT may restore a picture's description before restoring its address.
		// Reuse a previous copy only at the same position with the same description.
		const previous = context.previous?.imageSlots?.find(other => other.item == item && other.label == label);
		if (previous?.reads.some(read => read.data)) {
			slot.reads = previous.reads;
		}
	} else {
		for (const url of new Set([original, preview])) {
			if (url) {
				const read = startRead(url, label, source, item, state);
				if (read) {
					slot.reads.push(read);
				}
			}
		}
	}
	return slot;
}

// A remounted thumbnail may have no address of its own but still have a
// successful read from the previous visit. Keep those bytes in the archive.
export function awaitingImageAddress(slot) {
	return !slot.address && !slot.status && !slot.reads.length;
}

export function stageImage(source, target, context) {
	const preview = imageURL(source.currentSrc || source.getAttribute("data-src") || source.getAttribute("src"), source.baseURI);
	stage(source, target, context, { label: source.alt || source.getAttribute("aria-label") || source.title, preview });
}

export function stageImageNotice(source, label, context) {
	const note = context.archive.createElement("span");
	if (label) {
		note.textContent = label;
		context.statusLength += label.length;
		context.removedImages++;
	}
	const status = label ? deletedImage(source, label) ? "deleted" : "failed" : undefined;
	stage(source, note, context, { label: label || source.getAttribute("aria-label"), status });
	return note;
}

export function copyUserAttachments(turn, context, previous) {
	const uploads = findUploads(turn);
	const earlier = previous?.attachments;
	if (!uploads.length) {
		if (earlier) {
			// The prompt can return before its attachments. Carry forward only
			// pictures and notices, keeping each source beside its own copy.
			const group = earlier.group.cloneNode(false), sources = [], slots = [];
			for (const [index, slot] of earlier.slots.entries()) {
				const box = earlier.group.children[index];
				if (awaitingImageAddress(slot) || !box?.firstElementChild) {
					continue;
				}
				const copy = box.cloneNode(true);
				group.append(copy);
				sources.push(earlier.sources[index]);
				slots.push({ ...slot, target: copy.firstElementChild });
			}
			if (slots.length) {
				context.imageSlots.push(...slots);
				return { group, sources, slots };
			}
		}
		return;
	}
	const { archive, omitted } = context;
	const group = archive.createElement("div");
	group.setAttribute("data-chatgpt-attachments", "");
	const sources = uploads.map(upload => upload.original || upload.preview);
	const sameSlots = earlier?.sources.length == sources.length &&
		sources.every((url, index) => !url || !earlier.sources[index] || url == earlier.sources[index]);
	const slots = [];
	for (const [index, { source, original, preview, label, notice }] of uploads.entries()) {
		const box = archive.createElement("div");
		const image = archive.createElement("img");
		image.alt = label || "Attached image";
		box.append(image);
		group.append(box);
		omitPreview(source, turn, omitted);
		const unavailable = generatedImageStatus(source) || (notice && generatedImageStatus(notice));
		// A status can simply say “Loading”. Only a finished notice or a
		// replacement icon for an unavailable upload should end the wait.
		let status;
		if (unavailable) {
			status = deletedImage(source, unavailable) || notice && deletedImage(notice, unavailable) ? "deleted" : "failed";
		} else if (!original && notice?.matches("[role='img']:not([aria-busy='true'])") &&
			label && !/^(?:loading|uploading|cargando|subiendo|carregant|pujant)\b/i.test(label)) {
			status = "failed";
		}
		const slot = stage(source, image, context, { original, preview, label: unavailable || label, status, attachment: true });
		if (sameSlots && !sources[index] && !status) {
			// Keep an earlier successful read when a remounted row has only a spinner.
			slot.reads = earlier.slots[index].reads;
			sources[index] = earlier.sources[index];
		}
		slots.push(slot);
	}
	return { group, sources, slots };
}

function outcome(slot) {
	const displayed = slot.reads.find(read => read.data || read.pending) || slot.reads[0];
	if (slot.large !== undefined && (slot.svg || displayed?.svg || displayed?.data?.svg || displayed?.data?.startsWith?.("data:image/svg+xml"))) {
		slot.item.kind = slot.large ? "visualization" : "icon";
	}
	if (slot.item.skipped) {
		return "skipped";
	}
	if (slot.status) {
		return slot.status;
	}
	// Give an attached original priority over its thumbnail. Keep a working
	// preview when the original has expired or its remaining time runs out.
	for (const read of slot.reads) {
		if (read.data) {
			slot.data = read.data;
			return "saved";
		}
		if (read.pending && !slot.item.stopped) {
			return "loading";
		}
	}
	if (slot.reads.some(read => read.excluded)) {
		return "excluded";
	}
	if (!slot.reads.length || slot.reads.some(read => read.pending || read.timedOut)) {
		return "loading";
	}
	// A temporary URL can expire while its pixels remain visible in Firefox.
	if (!slot.pixelsTried) {
		const source = slot.element.deref();
		if (source?.naturalWidth && slot.reads.some(read => read.url == source.currentSrc)) {
			slot.pixelsTried = true;
			slot.data = mountedPixels(source);
		}
	}
	return slot.data ? "saved" : "failed";
}

export function checkImageProgress(entry, record, view) {
	const loadingPictures = [], failures = [];
	let waiting = false, skipped = 0, deleted = 0;
	for (const slot of record?.imageSlots || []) {
		const { item, index, attachment } = slot;
		const element = slot.element.deref();
		const result = outcome(slot);
		if (item.kind == "icon") {
			item.done();
			continue;
		}
		if (result == "loading") {
			const placeholder = awaitingImageAddress(slot);
			// A richer earlier copy can still contain a loading box that the
			// completed message no longer has. Its old rectangle is meaningless.
			if (placeholder && !record.busy && (!element || element.isConnected === false || entry.node && !entry.node.contains(element))) {
				item.done();
				if (slot.target && record.article.contains(slot.target)) {
					collapseEmptyFrame(slot.target);
					slot.target.remove();
				}
				continue;
			}
			const box = element?.closest(REPLY_IMAGE_COMPONENT + "," + FILE_TILE) || element || entry.node;
			const rect = box.getBoundingClientRect();
			if (rect.bottom < view.top || rect.top > view.top + view.size) {
				continue;
			}
			if (slot.reads.some(read => read.queued && read.pending) && !slot.reads.some(read => read.pending && !read.queued)) {
				waiting = true;
				continue;
			}
			const limit = placeholder ? IMAGE_ADDRESS_WAIT_LIMIT : WAIT_LIMIT;
			if (item.wait(slot.label, limit)) {
				waiting = true;
			} else if (!item.skipped && !item.remaining(limit)) {
				loadingPictures.push({ index, element: box, attachment, waitedMilliseconds: limit });
			}
		} else {
			item.done();
			if (result == "failed") {
				const { url, httpStatus, error } = slot.reads[0] || {};
				failures.push({ element: element || entry.node, index, attachment, url, httpStatus, error });
			} else if (result == "skipped") {
				skipped++;
			} else if (result == "deleted") {
				deleted++;
			}
		}
	}
	return { waiting, loadingPictures, timedOut: !!loadingPictures.length, failures, failed: failures.length, skipped, deleted };
}

function replacePicture(slot, result) {
	const { target, label, attachment } = slot;
	const address = attachment && result == "failed" && slot.reads.find(read => /^https?:/.test(read.url))?.url;
	const note = target.ownerDocument.createElement(address ? "a" : "span");
	if (address) {
		note.href = address;
	}
	const reason = result == "skipped" ? "skipped" : result == "excluded" ? "omitted" : "unavailable";
	const name = slot.item.kind == "visualization" ? "Visualization" : "Picture";
	note.textContent = label && (slot.status || attachment && result == "failed") ? label :
		label ? label + " (" + name.toLowerCase() + " " + reason + ")" : name + " " + reason;
	note.style.cssText = "font-size:.9em;overflow-wrap:anywhere;opacity:.85";
	replaceWithNotice(target, note);
}

// Count the actual copies in the chosen messages, even after revisiting a
// response or moving an attachment to the beginning of a prompt.
export function finishImages(record, totals = {}, assign = (target, data) => target.src = data) {
	const counts = { failed: 0, deleted: 0, skipped: 0 };
	record.missingReplyPictures = record.missingAttachments = 0;
	for (const slot of record.imageSlots || []) {
		if (!record.article.contains(slot.target)) {
			continue;
		}
		let result = outcome(slot);
		if (result == "loading") {
			result = "failed";
		}
		const kind = slot.item.kind;
		if (kind == "visualization" && result != "excluded") {
			totals.detected++;
			if (result == "saved") {
				totals.captured++;
			}
		}
		if (result == "saved" || slot.remote) {
			assign(slot.target, slot.data || slot.remote);
			slot.target.removeAttribute("data-chatgpt-image");
			continue;
		}
		if (kind == "icon") {
			collapseEmptyFrame(slot.target);
			slot.target.remove();
			if (result != "excluded") {
				totals.icons++;
			}
			continue;
		}
		replacePicture(slot, result);
		if (kind == "visualization" && (result == "failed" || result == "skipped")) {
			totals[result == "failed" ? "visualizations" : "skippedVisualizations"]++;
		} else if (result != "excluded") {
			counts[result]++;
			if (result == "failed") {
				if (slot.attachment) {
					record.missingAttachments++;
				} else {
					record.missingReplyPictures++;
				}
			}
		}
	}
	return counts;
}
