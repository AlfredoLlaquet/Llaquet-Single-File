// SPDX-License-Identifier: AGPL-3.0-or-later
// The browser can collect icons while the conversation is being read. Neither the
// message copier nor the final save waits for one of these requests to finish.
import { imageURL, mountedPixels, readImageData } from "./chatgpt-attachments.js";

const ICONS = new WeakMap();
const SVG = "http://www.w3.org/2000/svg";
// Limit the synchronous backup to small bitmaps. A reference can point to
// a very large photo even when Firefox displays it in a tiny square.
const MAX_ICON_PIXELS = 96 * 96;

export function startIcons(doc, archive, maximumBytes, linkBlockedImages) {
	ICONS.set(archive, {
		doc, maximumBytes, linkBlockedImages, reads: new Map(), copies: new WeakMap(),
		active: 0, queue: [], stop: new doc.defaultView.AbortController()
	});
}

// Use one request per address, but count missing icons in the final messages.
// A message can have many provisional copies before it is saved.
function readIcon(state, url, signal) {
	if (!state.maximumBytes) {
		return { excluded: true };
	}
	if (!url) {
		return {};
	}
	if (!state.reads.has(url)) {
		const icon = {};
		state.reads.set(url, icon);
		state.queue.push({ url, icon, signal });
		startNext(state);
	}
	return state.reads.get(url);
}

async function startNext(state) {
	if (!state.queue.length || state.active >= 4 || state.stop.signal.aborted) {
		return;
	}
	const { doc, maximumBytes } = state, { url, icon, signal } = state.queue.shift();
	if (signal?.aborted) {
		state.queue.length = 0;
		return;
	}
	state.active++;
	try {
		const { AbortSignal } = doc.defaultView;
		// Release a stalled request's place in the queue while collecting long chats.
		const signals = [state.stop.signal, AbortSignal.timeout(1500)];
		if (signal) {
			signals.push(signal);
		}
		icon.data = await readImageData(doc, url, "", { signal: AbortSignal.any(signals), cache: "force-cache",
			maximumBytes, onExcluded: () => { icon.excluded = true; } });
	} catch { /* An icon is optional even if the request itself fails. */ }
	finally {
		state.active--;
		startNext(state);
	}
}

// Try only the page's actual tab icons. A single working choice is enough.
export function copyTabIcon(doc, archive, signal) {
	const state = ICONS.get(archive);
	const tab = state.tab = { candidates: [], ready: false, missing: false };
	for (const link of doc.head?.querySelectorAll("link[rel~='icon' i][href]") || []) {
		const url = imageURL(link.getAttribute("href").trim(), link.baseURI);
		if (url && (!link.media || doc.defaultView.matchMedia(link.media).matches)) {
			tab.candidates.push(readIcon(state, url, signal));
		}
	}
	return tab;
}

// In older citations the image floats over an empty, rounded box. When
// the size comes from a stylesheet, copying the image alone leaves the
// box with no width and can clip the entire icon.
function keepIconBox(source, { styles, layoutStyles }) {
	const box = source.parentElement;
	if (!box?.matches("span,div") || box.childElementCount != 1 || box.textContent.trim() || styles.get(source)?.position != "absolute") {
		return;
	}
	const style = styles.get(box);
	if (style && ["relative", "absolute"].includes(style.position) && parseFloat(style.width) > 0 && parseFloat(style.height) > 0) {
		layoutStyles.set(box, { width: style.width, height: style.height, ...layoutStyles.get(box) });
	}
}

export function copyIcon(source, target, context) {
	const { archive, signal } = context;
	const state = ICONS.get(archive);
	const image = target.localName == "img";
	if (image) {
		keepIconBox(source, context);
	}
	const src = image ? source.currentSrc || source.getAttribute("data-src") || source.getAttribute("src") :
		source.getAttribute("href") || source.getAttribute("xlink:href");
	const url = imageURL(src, source.baseURI);
	if (state.linkBlockedImages && image && /^https?:/.test(url) && source.complete && source.naturalWidth) {
		// The profile explicitly asks to load these icons from the original site on opening.
		target.src = url;
		return;
	}
	if (image && state.maximumBytes == Infinity && url?.startsWith("data:image/") && source.complete && source.naturalWidth) {
		target.src = url;
		return;
	}
	target.setAttribute("data-chatgpt-icon", "");
	if (target.localName == "use") {
		const [address, fragment] = (url || "").split("#");
		const local = src?.startsWith("#") || address == state.doc.URL.split("#")[0];
		state.copies.set(target, { fragment, icon: local ? { symbols: state.doc } : readIcon(state, address, signal) });
	} else {
		const icon = readIcon(state, url, signal);
		if (image && url && state.maximumBytes == Infinity && !icon.data && !Object.hasOwn(icon, "pixels")) {
			keepDisplayedIcon(source, url, icon, state, signal);
		}
		state.copies.set(target, { icon });
	}
}

// A batch can reach an icon before the tab has decoded it. Keep a backup
// when the browser finishes, even if the separate request has timed out.
// Never wait for the icon or copy a new image from a recycled message.
function keepDisplayedIcon(source, url, icon, state, signal) {
	function remember() {
		if (!icon.data && !Object.hasOwn(icon, "pixels") && source.currentSrc == url && source.naturalWidth &&
			source.naturalWidth * source.naturalHeight <= MAX_ICON_PIXELS) {
			icon.pixels = mountedPixels(source);
		}
	}
	if (source.complete) {
		remember();
	} else {
		icon.watched ||= new WeakSet();
		if (!icon.watched.has(source)) {
			icon.watched.add(source);
			const stop = signal ? state.doc.defaultView.AbortSignal.any([state.stop.signal, signal]) : state.stop.signal;
			source.addEventListener("load", remember, { once: true, signal: stop });
		}
	}
}

// Some buttons draw their icon from a shared SVG symbol. Handing the original
// address to SingleFile would cause a second, blocking download. Copy only the
// drawing's shapes and paint attributes into the saved SVG.
function copyShape(source, parent) {
	if (!/^(symbol|svg|g|path|circle|ellipse|line|polyline|polygon|rect)$/.test(source.localName)) {
		return;
	}
	const shape = parent.ownerDocument.createElementNS(SVG, source.localName);
	for (const { name, value } of source.attributes) {
		if (/^(viewBox|preserveAspectRatio|transform|d|points|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|width|height|opacity|fill|fill-rule|fill-opacity|stroke|stroke-width|stroke-opacity|stroke-linecap|stroke-linejoin)$/.test(name) &&
			!/url\s*\(/i.test(value)) {
			shape.setAttribute(name, value);
		}
	}
	parent.append(shape);
	for (const child of source.children) {
		copyShape(child, shape);
	}
	return shape;
}

function installSymbol(target, icon, fragment, state) {
	const archive = target.ownerDocument, win = state.doc.defaultView;
	if (icon.symbols == state.doc && fragment && archive.getElementById(fragment)) {
		target.removeAttribute("xlink:href");
		target.setAttribute("href", "#" + fragment);
		return true;
	}
	try {
		if (!icon.symbols && icon.data?.startsWith("data:image/svg+xml")) {
			const bytes = Uint8Array.from(win.atob(icon.data.split(",")[1]), character => character.charCodeAt(0));
			icon.symbols = new win.DOMParser().parseFromString(new win.TextDecoder().decode(bytes), "image/svg+xml");
		}
		const source = fragment ? icon.symbols?.getElementById(decodeURIComponent(fragment)) : icon.symbols?.documentElement;
		if (source?.namespaceURI != SVG) {
			return false;
		}
		const definitions = archive.createElementNS(SVG, "defs");
		const shape = copyShape(source, definitions);
		if (!shape || !definitions.querySelector("path,circle,ellipse,line,polyline,polygon,rect")) {
			return false;
		}
		do {
			shape.id = "chatgpt-icon-" + ++state.symbolIndex;
		} while (archive.getElementById(shape.id));
		target.closest("svg").prepend(definitions);
		target.removeAttribute("xlink:href");
		target.setAttribute("href", "#" + shape.id);
		return true;
	} catch { return false; }
}

function removeIcon(target) {
	// Remove the fixed-size favicon box and any empty wrapper around it. Stop
	// at the label, a neighboring graphic or the button itself.
	let box = target.parentElement;
	target.remove();
	while (box && box.matches("span,div,picture,g,svg") && !box.hasAttribute("data-chatgpt-control") &&
		!box.childElementCount && !box.textContent.trim()) {
		const parent = box.parentElement;
		box.remove();
		box = parent;
	}
}

export function finishCitationIcons(archive) {
	const state = ICONS.get(archive);
	state.stop.abort();
	state.queue.length = 0;
	state.symbolIndex = 0;
	const { tab } = state;
	if (tab) {
		const available = tab.candidates.find(icon => icon.data);
		if (available) {
			const link = archive.createElement("link");
			link.rel = "icon";
			link.href = available.data;
			archive.head.append(link);
			tab.ready = true;
		} else {
			tab.missing = tab.candidates.some(icon => !icon.excluded);
		}
	}
	const missing = new Set();
	for (const target of archive.querySelectorAll("[data-chatgpt-icon]")) {
		target.removeAttribute("data-chatgpt-icon");
		const copy = state.copies.get(target);
		if (!copy) {
			continue;
		}
		const { icon, fragment } = copy;
		const data = icon.data || (target.localName == "img" && icon.pixels);
		if (target.localName == "use" ? installSymbol(target, icon, fragment, state) : data) {
			if (target.localName == "img") {
				target.src = data;
			} else if (target.localName == "image") {
				target.removeAttribute("xlink:href");
				target.setAttribute("href", icon.data);
			}
		} else {
			if (!icon.excluded) {
				missing.add(target.closest("svg") || target);
			}
			removeIcon(target);
		}
	}
	ICONS.delete(archive);
	return missing.size;
}
