// SPDX-License-Identifier: AGPL-3.0-or-later
// A ChatGPT visualization can live in an opaque sandbox, or be painted into a
// canvas without a DOM mutation. Read its visible pixels before scrolling away.
import { REPLY_IMAGE_COMPONENT } from "./chatgpt-generated-images.js";

const ANCHOR = "[data-visualization-frame-anchor]";
const CHART = "[data-w-component='chart'],[data-d-component='chart'],[data-w-component='pie-chart'],[data-d-component='pie-chart']";
const HOST = [
	ANCHOR, CHART, "[data-wide-markdown-block-kind='visualization']", "[data-wide-markdown-block-kind='mermaid']",
	"[data-internal-render-app-block-state]", "[data-app-block-preview]", "[data-chart-content-reference]", "[data-mcp-app-origin-generated]",
	"[data-testid='inline-visualization']", "[data-testid='visualization']"
].join(",");
const STATUS = "[role='status'],[role='progressbar']";
const RESERVED = "div:empty,section:empty,figure:empty";
const GROUP = "[role='group'][aria-busy]";
const SKELETON = ".loading-shimmer-mask,.animate-pulse,[class*='skeleton' i]";
const BLOCK = [HOST, GROUP, SKELETON, "iframe", "canvas", STATUS, "[role='img'][aria-label]", "figure", RESERVED].join(",");
const UI = "nav,aside,form,dialog,[hidden],[inert],[role='toolbar'],[data-message-content-controls],[data-message-attribution]";
const AUTHORED = "[data-assistant-markdown],[data-response-body],[data-markdown-text-style],.markdown";
const IMAGE_TILE = REPLY_IMAGE_COMPONENT + ",[data-testid='generated-image-gallery'],[data-generated-image],[data-generated-image-thumbnail],[data-testid*='imagegen' i]";
const SPINNER = "[aria-busy='true'],[data-internal-render-app-block-state='pending'],[data-state='loading'],.animate-spin,.animate-pulse,.loading-shimmer-mask,[data-d-component='loading-block'],[class*='skeleton' i]";
const FAILED = "[data-internal-render-app-block-state='failed'],[data-app-block-ready-timeout='true'],[data-dil-render-failed]";
const VISUAL_LABEL = /visualiz|diagram|chart|gr[aá]fic|graphique/i;
const LOADING_TEXT = /^(?:loading|rendering|preparing|cargando|generando|chargement|laden|caricamento|carregando)(?:[. …]*$|\s+(?:the |your |an? |el |la )?(?:visual|diagram|chart|gr[aá]fic|widget|preview|content))/i;
const LOAD_WAIT = 15000;
// A sandbox can paint a stable, low-opacity preview before its full-color frame arrives.
const PALE_PAINT_WAIT = 7500;
const RETAINED_WAIT = 45000; // ChatGPT's sandbox allows 30 seconds for startup before it can report a ready frame.
const MARK = "data-capture-visualization";

function layoutNode(node) {
	if (node.getClientRects().length) {
		return node;
	}
	// The native chart reference is display:contents. Only its children have client boxes.
	return node.querySelector(CHART + ",iframe,canvas,svg,[data-d-component='loading-block']") || node.firstElementChild || node;
}

function positionOf(node) {
	const box = layoutNode(node).getBoundingClientRect();
	if (box.width || box.height || box.top || !node.matches("iframe[partition][sandbox]," + HOST)) {
		return box;
	}
	// A known sandbox can start at display:none. Use its in-flow container to hold
	// the viewport until a real frame appears; only the live surface supplies pixels.
	for (let parent = node.parentElement; parent; parent = parent.parentElement) {
		const rect = parent.getBoundingClientRect();
		if (rect.height && rect.width) {
			return rect;
		}
	}
	return box;
}

function isTableDecoration(node) {
	// ChatGPT puts an empty layer over a table. Its size follows the table even when
	// all the rows are ready. Keep looking for graphics in the cells and around it.
	return node.matches("[data-d-component='table'] > [data-d-table-viewport] + div:empty[aria-hidden='true']") &&
		!node.matches(SPINNER + ",[role],[aria-label],[data-response-widget-pending]") && !!node.previousElementSibling.querySelector("table");
}

function targets(turn, slots) {
	const elements = new Set(turn.querySelectorAll(BLOCK)), tracked = new Set();
	// A reserved empty block can become ordinary HTML and reappear fully painted
	// in a fresh subtree without acquiring any widget attribute.
	for (const slot of slots) {
		const old = slot.node?.deref();
		const node = old && turn.contains(old) ? old : matchingNative(turn, slot);
		if (node) {
			elements.add(node);
			tracked.add(node);
		}
	}
	const list = [];
	for (const node of Array.from(elements).sort((a, b) => a == b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1)) {
		const startupFrame = node.matches("iframe[partition][sandbox]") && !node.parentElement.closest(UI + "," + IMAGE_TILE);
		if (list.at(-1)?.contains(node) || !startupFrame && node.closest(UI + "," + IMAGE_TILE)) {
			continue;
		}
		const known = tracked.has(node);
		if (!node.matches(ANCHOR) && node.querySelector(ANCHOR)) {
			continue; // Keep prose and multiple anchors inside a single surrounding layout block independent.
		}
		const box = positionOf(node);
		if (startupFrame || node.matches(HOST)) {
			if (startupFrame || node.getClientRects().length || node.ownerDocument.defaultView.getComputedStyle(node).display == "contents") {
				list.push(node); // A named anchor can have zero height until its first layout.
			}
		} else if (box.width > 12 && box.height > 8 && !isTableDecoration(node)) {
			const label = node.getAttribute("aria-label") || node.textContent.trim();
			const reserved = node.matches(RESERVED + "," + SKELETON) && node.closest(AUTHORED) && box.width >= 96 && box.height >= 36;
			if (known || node.matches("iframe,canvas") || reserved || node.matches(GROUP) && node.querySelector("iframe,[data-visualization-content-bounds]") || node.matches(STATUS) && VISUAL_LABEL.test(label) ||
				node.matches("[role='img'],figure") && (VISUAL_LABEL.test(label) || node.hasAttribute("aria-label") && box.width >= 96 && box.height >= 36) && !node.querySelector("img[src]")) {
				list.push(node);
			}
		}
	}
	return list;
}

// Match widgets whose DOM nodes are replaced while the app hydrates or virtualizes the reply.
// Two available widgets in one answer must keep their own position even if they appear out of order.
const PROSE = "p,pre,h1,h2,h3,h4,h5,h6,blockquote";
function neighbors(node, turn) {
	let before, after;
	for (const block of turn.querySelectorAll(PROSE)) {
		if (node.contains(block) || block.contains(node)) {
			continue;
		}
		const text = block.textContent.trim();
		if (text) {
			if (node.compareDocumentPosition(block) & 4) {
				after = text;
				break;
			}
			before = text;
		}
	}
	return { before, after };
}

function textOf(node) {
	return node.textContent.trim().replace(/\s+/g, " ");
}

function matchingNative(turn, slot) {
	if (!slot.nativeText || !slot.before && !slot.after) {
		return;
	}
	let match;
	// Only replace a layout block with the same complete text in the same gap.
	// Matching a value alone could remove an unrelated paragraph or repeated card.
	for (const block of turn.querySelectorAll("div,section,figure,svg,[role='img']")) {
		if (match?.contains(block) || textOf(block) != slot.nativeText) {
			continue;
		}
		const { before, after } = neighbors(block, turn);
		if (before == slot.before && after == slot.after) {
			if (match) {
				return; // Two independent candidates are ambiguous.
			}
			match = block;
		}
	}
	return match;
}

function displayLabel(node) {
	const frame = node.matches("iframe") ? node : node.querySelector("iframe");
	const nativeText = node.innerText?.trim();
	const label = frame?.title || node.getAttribute("aria-label") || node.querySelector("canvas[aria-label],figure[aria-label],[role='img'][aria-label]")?.getAttribute("aria-label") ||
		node.querySelector("svg title")?.textContent || (nativeText && nativeText.length <= 200 ? nativeText : undefined);
	return label && !LOADING_TEXT.test(label) ? label : undefined;
}

function visible(element) {
	return !element.closest("[hidden],[inert],[aria-hidden='true']") && element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
}

// Some renderers leave an empty layout anchor in the answer. The retained sandbox can
// paint above it elsewhere in the DOM. Match by its current footprint, never by frame order
// or by overlay owner alone (several visualizations can share an owner).
function aligned(frame, anchor) {
	const box = frame.getBoundingClientRect(), target = anchor.getBoundingClientRect();
	const tolerance = Math.max(16, Math.min(48, Math.min(target.width, target.height) * .12));
	return target.width > 0 && target.height > 0 && Math.abs(box.left - target.left) <= tolerance &&
		Math.abs(box.right - target.right) <= tolerance && Math.abs(box.top - target.top) <= tolerance &&
		Math.abs(box.bottom - target.bottom) <= tolerance;
}

function paintSurface(node, doc) {
	const local = node.matches("iframe") ? [node] : Array.from(node.querySelectorAll("iframe"));
	if (local.length) {
		const frame = local.find(visible) || local[0];
		return { frame, host: node, surface: local.length == 1 ? frame : node };
	}
	const anchor = node.matches(ANCHOR) ? node : node.querySelector(ANCHOR);
	if (anchor && !anchor.querySelector("canvas,iframe,img,svg")) {
		const owner = anchor.getAttribute("data-overlay-owner");
		const box = anchor.getBoundingClientRect();
		const y = Math.max(0, Math.min(doc.defaultView.innerHeight - 1, box.top + box.height / 2));
		const hit = doc.elementsFromPoint(box.left + box.width / 2, y)[0];
		let pending, best = 0, ambiguous = false;
		for (const frame of doc.querySelectorAll("iframe")) {
			const frameOwner = frame.closest("[data-overlay-owner]")?.getAttribute("data-overlay-owner");
			if (node.contains(frame) || frameOwner && owner && frameOwner != owner || !aligned(frame, anchor)) {
				continue;
			}
			// An overlay owner can cover an entire conversation. A second hit/geometry
			// check keeps a cached sandbox or the next chart out of this reply.
			const host = frame.closest("[data-internal-render-app-block-state]") || frame.closest(GROUP) || frame.parentElement;
			if (frameOwner && frameOwner == owner || hit && host.contains(hit) || frame.matches("[partition][sandbox]") && !frame.closest(AUTHORED)) {
				const rank = 1 + (visible(frame) ? 2 : 0) + (host.contains(hit) ? 1 : 0);
				if (rank > best) {
					best = rank;
					pending = { frame, host, surface: frame, anchor };
					ambiguous = false;
				} else if (rank == best) {
					ambiguous = true;
				}
			}
		}
		if (pending && !ambiguous) {
			return pending;
		}
		return { host: anchor, surface: anchor };
	}
	return { host: node, surface: layoutNode(node) };
}

function visibleSlice(source, view, win, anchor) {
	const rect = (anchor || source).getBoundingClientRect();
	const fullLeft = Math.round(rect.left), top = Math.round(rect.top), fullWidth = Math.round(rect.width), height = Math.round(rect.height);
	const left = Math.max(0, fullLeft), width = Math.min(win.innerWidth, fullLeft + fullWidth) - left;
	const first = Math.max(0, Math.ceil(view.top), top), last = Math.min(win.innerHeight, Math.floor(view.top + view.size), top + height);
	if (last <= first || width < 2 || height < 2) {
		return;
	}
	// A sticky header, composer or open menu can cover part of the chat. Sample
	// only a contiguous band whose left, center and right still belong to this graphic.
	const inset = Math.min(12, Math.floor(width / 8));
	const xs = [left + inset, left + Math.floor(width / 2), left + width - inset - 1];
	const belongs = y => xs.every(x => {
		// Firefox's elementFromPoint can prefer a nearby text target on the last row
		// of a graphic. The top of the actual hit stack agrees with the painted pixel.
		const hit = source.ownerDocument.elementsFromPoint(x + .5, y + .5)[0];
		return hit && (source.contains(hit) || hit == source.parentElement || anchor?.contains(hit));
	});
	let start, bestStart = first, bestEnd = first;
	for (let y = first; y < last; y += 8) {
		const end = Math.min(y + 8, last);
		if (belongs(y) && belongs(end - 1)) {
			start ??= y;
			if (end - start > bestEnd - bestStart) {
				bestStart = start;
				bestEnd = end;
			}
		} else {
			start = undefined;
		}
	}
	if (bestEnd > bestStart) {
		return { x: left + Math.round(win.scrollX), y: bestStart + Math.round(win.scrollY), width, height: bestEnd - bestStart,
			offset: bestStart - top, fullHeight: height, clipped: width != fullWidth };
	}
}

// Wait for a reveal on the whole graphic, including a foreground veil. A small
// moving accent or an endlessly animated chart must still produce a usable still.
export function visualizationRevealing(surface) {
	const doc = surface.ownerDocument, win = doc.defaultView;
	const bounds = surface == doc.documentElement ? { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight } : surface.getBoundingClientRect();
	const area = (bounds.right - bounds.left) * (bounds.bottom - bounds.top);
	return doc.getAnimations().some(animation => {
		const effect = animation.effect, target = effect?.target;
		if (!target?.contains || !animation.playbackRate || !animation.pending && animation.playState != "running" ||
			!Number.isFinite(effect.getComputedTiming().endTime)) {
			return false;
		}
		if (!target.contains(surface)) {
			if (!area || !surface.contains(target) && !["absolute", "fixed", "sticky"].includes(win.getComputedStyle(target).position)) {
				return false;
			}
			const box = target.getBoundingClientRect();
			const visibleWidth = Math.min(bounds.right, box.right) - Math.max(bounds.left, box.left);
			const visibleHeight = Math.min(bounds.bottom, box.bottom) - Math.max(bounds.top, box.top);
			if (visibleWidth <= 0 || visibleHeight <= 0 || visibleWidth * visibleHeight < area * .7) {
				return false;
			}
		}
		const frames = effect.getKeyframes();
		return ["opacity", "filter", "backdropFilter", "maskImage", "maskPosition", "visibility", "backgroundColor"].some(name => {
			const values = frames.map(frame => frame[name]);
			return values.some(value => value !== undefined) && (frames.length == 1 || new Set(values).size > 1);
		});
	});
}

function compositedOpacity(surface) {
	const win = surface.ownerDocument.defaultView;
	let value = 1;
	for (let node = surface; node; node = node.parentElement) {
		value *= Number(win.getComputedStyle(node).opacity);
	}
	return value;
}

function nextPaint(win) {
	return new Promise(resolve => {
		let frame;
		function done() {
			win.clearTimeout(timer);
			win.cancelAnimationFrame(frame);
			resolve();
		}
		// Two frame callbacks put a painted frame between hiding our UI and Firefox's
		// screenshot request. A backgrounded tab may stop delivering animation frames.
		const timer = win.setTimeout(done, 250);
		frame = win.requestAnimationFrame(() => { frame = win.requestAnimationFrame(done); });
	});
}

function sameRegion(a, b) {
	return a && b && ["x", "y", "width", "height", "offset", "fullHeight", "clipped"].every(key => a[key] == b[key]);
}

function nativeSurface(host) {
	if (host.matches("canvas,svg,img")) {
		return host;
	}
	// Capture the whole painting before a ChatGPT preview cover is composited.
	// A card with its own caption or several drawings needs the complete card.
	if (!host.matches(HOST) || !host.firstElementChild) {
		return;
	}
	const drawings = host.querySelectorAll("canvas,svg,img");
	if (drawings.length == 1 && host.textContent.trim() == drawings[0].textContent.trim()) {
		const box = host.getBoundingClientRect(), art = drawings[0].getBoundingClientRect();
		if (["top", "left", "bottom", "right"].every(key => Math.abs(box[key] - art[key]) <= 1)) {
			return drawings[0];
		}
	}
}

async function readArtwork(binding, captureSurface, signal, waitForOpacity, onFailure) {
	const { frame, surface, anchor } = binding;
	const art = frame || nativeSurface(surface);
	if (!art || frame && frame != surface || !captureSurface) {
		return;
	}
	const source = art.getAttribute("src"), inline = art.getAttribute("srcdoc");
	const expiry = art.ownerDocument.defaultView.AbortSignal.timeout(5000);
	const stop = signal ? art.ownerDocument.defaultView.AbortSignal.any([signal, expiry]) : expiry;
	const result = await new Promise((resolve, reject) => {
		stop.throwIfAborted();
		const abort = () => reject(stop.reason);
		stop.addEventListener("abort", abort, { once: true });
		captureSurface(art, waitForOpacity).then(resolve, reject).finally(() => stop.removeEventListener("abort", abort));
	}).catch(async error => {
		signal?.throwIfAborted();
		await onFailure?.("Firefox could not read the drawing directly.", error);
	});
	if (!art.isConnected || !surface.contains(art) || source != art.getAttribute("src") || inline != art.getAttribute("srcdoc") ||
		anchor && (!anchor.isConnected || !aligned(frame, anchor))) {
		return { revealing: true };
	}
	if (result?.pending) {
		return { revealing: true };
	}
	const box = art.getBoundingClientRect();
	const width = frame ? frame.clientWidth : Math.round(box.width), height = frame ? frame.clientHeight : Math.round(box.height);
	if (result?.data && result.width == width && result.height == height) {
		return { data: result.data, source: true, dimmed: result.dimmed, region: { x: 0, y: 0, width: result.width, height: result.height,
			fullHeight: result.height, offset: 0, clipped: false } };
	}
}

async function readPixels(binding, marker, turn, view, slot, captureRegion, signal, checkFrame) {
	const { surface, anchor, frame } = binding;
	const doc = surface.ownerDocument, win = doc.defaultView;
	const panels = Array.from(doc.querySelectorAll("singlefile-mask,singlefile-logs-window,singlefile-conversation-progress"),
		element => [element, element.style.getPropertyValue("display"), element.style.getPropertyPriority("display")]);
	// A full-opacity screenshot inside these shared wrappers will be composited
	// once by their saved CSS. Keep the opacity of the graphic itself in its pixels.
	const shared = [];
	for (let parent = marker.parentElement; parent && turn.contains(parent); parent = parent.parentElement) {
		if (parent.contains(surface) && Number(win.getComputedStyle(parent).opacity) < 1) {
			shared.push([parent, parent.hasAttribute("style"), parent.style.getPropertyValue("opacity"), parent.style.getPropertyPriority("opacity"),
				parent.style.getPropertyValue("transition-property"), parent.style.getPropertyPriority("transition-property")]);
		}
	}
	try {
		for (const [element] of panels) {
			element.style.setProperty("display", "none", "important");
		}
		for (const [element] of shared) {
			element.style.setProperty("transition-property", "none", "important");
			element.style.setProperty("opacity", "1", "important");
		}
		if (panels.length || shared.length) {
			await nextPaint(win);
			signal?.throwIfAborted();
		}
		const region = visibleSlice(surface, view, win, anchor);
		if (!region || region.width * region.fullHeight > 24 * 1024 * 1024) {
			return;
		}
		if (slot.rows?.length == region.fullHeight && slot.canvas.width == region.width &&
			slot.rows.subarray(region.offset, region.offset + region.height).every(Boolean)) {
			return { covered: true };
		}
		const { x, y, width, height } = region;
		const expired = win.AbortSignal.timeout(3000);
		const stop = signal ? win.AbortSignal.any([signal, expired]) : expired;
		const data = await new Promise((resolve, reject) => {
			stop.throwIfAborted();
			const abort = () => reject(stop.reason);
			stop.addEventListener("abort", abort, { once: true });
			captureRegion({ x, y, width, height }, checkFrame ? frame : undefined).then(resolve, reject).finally(() => stop.removeEventListener("abort", abort));
		});
		if (data === null) {
			return { revealing: true }; // The frame's own content script saw an active reveal.
		}
		if (surface.isConnected && (!anchor || anchor.isConnected && aligned(surface, anchor)) && sameRegion(region, visibleSlice(surface, view, win, anchor))) {
			return { region, data };
		}
	} finally {
		for (const [element, hadStyle, opacity, priority, transition, transitionPriority] of shared) {
			// ChatGPT may update the live inline style while Firefox is capturing. Only
			// remove declarations that still have our exact override value and priority.
			if (element.style.getPropertyValue("opacity") == "1" && element.style.getPropertyPriority("opacity") == "important") {
				element.style.setProperty("opacity", opacity, priority);
				win.getComputedStyle(element).opacity; // Apply it before re-enabling the original transition.
			}
			if (element.style.getPropertyValue("transition-property") == "none" && element.style.getPropertyPriority("transition-property") == "important") {
				element.style.setProperty("transition-property", transition, transitionPriority);
			}
			if (!hadStyle && element.getAttribute("style") == "") {
				element.removeAttribute("style");
			}
		}
		for (const [element, display, priority] of panels) {
			element.style.setProperty("display", display, priority);
		}
	}
}

function sample(image, doc) {
	const canvas = doc.createElement("canvas");
	canvas.width = 48;
	canvas.height = 36;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	// Ignore a frame's outline. A flat blank canvas can be "complete" for seconds before it draws.
	const inset = Math.min(4, Math.floor(Math.min(image.width, image.height) / 8));
	ctx.drawImage(image, inset, inset, image.width - 2 * inset, image.height - 2 * inset, 0, 0, canvas.width, canvas.height);
	const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
	let contrast = 0, light = 0, dark = 0, hash = 0;
	for (let i = 0; i < data.length; i += 4) {
		contrast = Math.max(contrast, Math.abs(data[i] - data[0]), Math.abs(data[i + 1] - data[1]), Math.abs(data[i + 2] - data[2]), Math.abs(data[i + 3] - data[3]));
		if (Math.min(data[i], data[i + 1], data[i + 2]) >= 198) {
			light++;
		} else if (Math.max(data[i], data[i + 1], data[i + 2]) <= 57) {
			dark++;
		}
		hash = (Math.imul(hash, 31) + (data[i] >> 2) * 4096 + (data[i + 1] >> 2) * 64 + (data[i + 2] >> 2) + (data[i + 3] << 18)) | 0;
	}
	const pale = Math.max(light, dark) >= data.length / 4 * .985;
	// A pale original still has real (sometimes very subtle) variation. Its actual
	// bytes are retained after a longer look. A uniformly blank frame keeps waiting.
	return { ink: contrast > (pale ? 2 : 8), pale, hash, data };
}

// Opacity moving across the entire scene preserves shapes: the same affine
// change in RGB explains most of the change at the very same sampled locations.
// Ordinary chart motion changes individual features, so it can settle on a still.
function changingOpacity(previous, current) {
	if (!previous) {
		return false;
	}
	let x = 0, y = 0, xx = 0, yy = 0, xy = 0;
	for (let i = 0; i < current.length; i++) {
		if (i % 4 == 3) {
			continue;
		}
		const a = previous[i], b = current[i];
		x += a;
		y += b;
		xx += a * a;
		yy += b * b;
		xy += a * b;
	}
	const count = current.length * .75, change = xx + yy - 2 * xy, variance = xx - x * x / count;
	if (change <= count || variance <= count) {
		return false;
	}
	const covariance = xy - x * y / count;
	const slope = covariance / variance;
	const residual = yy - y * y / count - covariance * slope;
	return slope > 0 && Math.abs(slope - 1) > .008 && residual <= Math.max(count, change * .12);
}

function addSlice(slot, region, image, doc) {
	if (!region.clipped && region.offset == 0 && region.height == region.fullHeight) {
		slot.png = image.src;
		delete slot.canvas;
		delete slot.rows;
		return;
	}
	if (slot.canvas?.width != region.width || slot.canvas.height != region.fullHeight) {
		slot.canvas = doc.createElement("canvas");
		slot.canvas.width = region.width;
		slot.canvas.height = region.fullHeight;
		slot.rows = new Uint8Array(region.fullHeight);
	}
	slot.canvas.getContext("2d").drawImage(image, 0, region.offset, region.width, region.height);
	slot.rows.fill(1, region.offset, region.offset + region.height);
	if (!region.clipped && slot.rows.every(Boolean)) {
		slot.png = slot.canvas.toDataURL();
		delete slot.canvas;
		delete slot.rows;
	}
}

function loading(host, frame) {
	if (host.matches(SPINNER + "," + STATUS)) {
		return true;
	}
	for (const marker of host.querySelectorAll(SPINNER + "," + STATUS)) {
		if (marker.closest(UI + ",button,[role='button'],.sr-only") || !visible(marker)) {
			continue;
		}
		if (!marker.matches("[role='status']") || marker.matches(SPINNER) || LOADING_TEXT.test(marker.getAttribute("aria-label") || marker.textContent.trim())) {
			return true;
		}
	}
	if (frame) {
		if (!visible(frame)) {
			return true;
		}
		const page = frame.contentDocument;
		return !(frame.getAttribute("src") || frame.getAttribute("srcdoc")?.trim() || page?.body?.childElementCount) ||
			!!page && page.readyState == "loading";
	}
	const label = host.innerText?.trim() || host.getAttribute("aria-label") || "";
	if (LOADING_TEXT.test(label)) {
		return true;
	}
	return !host.matches("canvas,svg,[data-internal-render-app-block-state='ready']") &&
		!host.querySelector("canvas,svg:not([aria-hidden='true']),img") && !host.innerText?.trim() && !host.shadowRoot;
}

// Only native HTML or vector content with something readable/paintable can be a complete
// fallback. A canvas, an external frame, a skeleton or an empty marker needs verified pixels.
export function nativeVisualization(node) {
	if (node.matches("iframe,canvas") || node.querySelector("iframe,canvas") || node.matches(FAILED) || node.querySelector(FAILED) || loading(node)) {
		return false;
	}
	return !!node.innerText?.trim() || node.matches("svg") || !!node.querySelector("svg:not([aria-hidden='true'])") ||
		Array.from(node.querySelectorAll("img")).some(image => image.complete && image.naturalWidth);
}

function identity(node) {
	const anchor = node.matches(ANCHOR) ? node : node.querySelector(ANCHOR);
	const chart = node.matches("[data-chart-content-reference]") ? node : node.querySelector("[data-chart-content-reference]");
	return anchor?.getAttribute("data-visualization-frame-anchor") || (chart && "chart:" + chart.getAttribute("data-chart-content-reference"));
}

function findSlot(node, turn, slots, candidates, used) {
	const id = identity(node), offset = positionOf(node).top - turn.getBoundingClientRect().top;
	const available = slots.filter(slot => !used.has(slot) && (!id || !slot.id || slot.id == id));
	let slot = id && available.find(item => item.id == id) || available.find(item => item.node?.deref() == node);
	slot ||= available.find(item => {
		const previous = item.node?.deref();
		return previous && !candidates.has(previous) && (node.contains(previous) || previous.contains(node));
	});
	if (!slot) {
		const { before, after } = neighbors(node, turn);
		// Reserve already-mounted siblings for themselves. Inserting a missing first chart
		// must never assign the previously saved second chart's ID to its new neighbor.
		const matches = available.filter(item => !candidates.has(item.node?.deref()) &&
			item.before == before && item.after == after);
		slot = matches.sort((a, b) => Math.abs(a.offset - offset) - Math.abs(b.offset - offset))[0];
		if (!slot) {
			slot = { index: slots.length, before, after };
			slots.push(slot);
		}
	}
	if (slot.node?.deref() != node) {
		slot.node = new WeakRef(node);
	}
	slot.id ||= id;
	slot.offset = offset;
	used.add(slot);
	return slot;
}

export function conversationVisualizations(doc, captureRegion, now, signal, captureSurface, debugStop) {
	const messages = new Map(), win = doc.defaultView;
	let detected = 0, captured = 0;
	async function read(entry, view, collecting) {
		const slots = messages.get(entry.key) || [];
		const elements = targets(entry.node, slots), candidates = new Set(elements);
		const marks = new Map(), projections = new Map(), used = new Set();
		let capturedStill = false, waiting = false, unavailable = false, nextOffset;
		const top = Math.max(0, view.top), bottom = Math.min(win.innerHeight, view.top + view.size);
		function approach(delta) {
			if (delta > 2 && view.position + 2 < view.max) {
				nextOffset = Math.min(nextOffset ?? Infinity, Math.ceil(delta));
				return true;
			}
		}
		for (const node of elements) {
			const slot = findSlot(node, entry.node, slots, candidates, used);
			if (!slot.known && (node.matches(HOST + ",iframe,canvas," + STATUS + ",[role='img'],figure[aria-label]") ||
				node.querySelector(HOST + ",iframe,canvas") || nativeVisualization(node))) {
				slot.known = true;
				detected++;
			}
			messages.set(entry.key, slots);
			slot.label = displayLabel(node) || slot.label || "Visualization";
			if (slot.known) {
				marks.set(node, slot.index);
				if (slot.png && slot.projection) {
					projections.set(node, slot.projection.deref() || null);
				}
			}
			const box = positionOf(node);
			if (slot.png && !(slot.retry && slot.recheckColor) || !collecting || box.bottom < top || box.top > bottom + view.size / 4) {
				continue;
			}
			const exposure = Math.min(box.bottom, bottom) - Math.max(box.top, top);
			const span = Math.min(box.height, bottom - top);
			const center = box.top - top - ((bottom - top) - span) / 2;
			if (exposure < span * .93 && approach(center)) {
				continue; // A sliver can never trigger the app's viewport threshold.
			}
			if (!entry.onScreen || box.top >= bottom || box.bottom <= top) {
				continue;
			}
			const binding = paintSurface(node, doc);
			const { frame, host, surface, anchor } = binding;
			slot.label = displayLabel(frame || host) || slot.label;
			slot.started ??= now();
			const retained = !!anchor || node.matches("[data-visualization-frame-anchor][data-overlay-owner]") || frame?.hasAttribute("partition");
			const dimPreview = slot.recheckColor && slot.rendererDimAt !== undefined;
			const budget = !slot.known ? 7500 : (slot.retry ? dimPreview : retained) ? RETAINED_WAIT : LOAD_WAIT;
			const mayWait = now() - slot.started < budget;
			const issue = debugStop && ((message, error) => debugStop("visualization", message, {
				entry, watch: true, watchNode: () => surface.isConnected ? surface : entry.node,
				occurrence: JSON.stringify([entry.key, slot.index, message, !!slot.retry]),
				details: { graphicNumber: slot.index + 1, label: slot.label, reservedSpaceOnly: !slot.known, positionInReply: slot.offset,
					waitedMilliseconds: now() - slot.started, waitingLimitMilliseconds: budget, visibleHeight: exposure, graphicHeight: box.height,
					recoveryVisit: !!slot.retry, firefoxCapturedPixels: !!slot.png, previouslyDimmed: !!slot.recheckColor,
					savedPicture: slot.png, placeholderHTML: node.outerHTML, surfaceHTML: surface.outerHTML,
					exception: error && String(error), stack: error?.stack } }));
			if (!mayWait && !slot.known) {
				await issue?.("A possible visualization stayed blank until the extension finished waiting.");
			}
			if (slot.png && !mayWait) {
				if (slot.recheckColor) {
					await issue?.("The visualization was still dim when its second visit ended.");
				}
				slot.recheckColor = false;
				continue;
			}
			if (host.matches(FAILED) || host.querySelector(FAILED)) {
				await issue?.("ChatGPT marked this visualization as unavailable.");
				slot.recheckColor = false;
				unavailable ||= !!slot.known && !slot.png;
				continue;
			}
			const busy = loading(host, frame);
			const inspectHidden = busy && captureSurface && frame == surface && frame?.clientWidth && frame.clientHeight &&
				(frame.hasAttribute("srcdoc") || frame.hasAttribute("src")) && (retained || host.matches(HOST));
			if (busy && !inspectHidden) {
				slot.readySince = undefined;
				waiting ||= mayWait;
				unavailable ||= !!slot.known && !mayWait;
				if (!mayWait && slot.known) {
					await issue?.("The visualization still showed its loading indicator when the wait ended.");
				}
				continue;
			}
			if (mayWait && (visualizationRevealing(surface) || anchor && visualizationRevealing(anchor))) {
				slot.probe = undefined;
				waiting = true;
				continue;
			}
			// Before the transition starts, a mounted app can sit at low opacity with no
			// active animation. Observe that live style before removing copied alpha to
			// collect its pixels. A permanently translucent chart retains its real opacity.
			const alpha = compositedOpacity(surface);
			if (!(captureSurface && frame == surface) && alpha > 0 && alpha < .98) {
				slot.dimSince ??= now();
				if (mayWait && now() - slot.dimSince < PALE_PAINT_WAIT) {
					waiting = true;
					continue;
				}
			} else {
				slot.dimSince = undefined;
			}
			if (!frame && !node.matches("canvas") && !node.querySelector("canvas")) {
				slot.nativeText = textOf(node);
			}
			if (!captureRegion) {
				unavailable ||= !!slot.known && !nativeVisualization(node);
				if (slot.known && !nativeVisualization(node)) {
					await issue?.("Firefox had no way to copy this visualization.");
				}
				continue;
			}
			if (slot.surface?.deref() != surface || slot.readySince === undefined) {
				slot.surface = new WeakRef(surface);
				slot.readySince = now();
				slot.probe = undefined;
			}
			const confirmed = host.matches("[data-internal-render-app-block-state='ready']") ||
				frame?.hasAttribute("partition") && !!frame.closest("[role='group'][aria-busy='false']");
			// An ordinary opaque frame exposes no document-ready signal for its painted
			// chart. Give it a paint interval after it actually appeared, not after its anchor.
			if (mayWait && now() - slot.readySince < (frame && !confirmed ? 1400 : 450)) {
				waiting ||= mayWait;
				continue;
			}
			try {
				// The final chart can reach the recovery visit only seconds after its first
				// sample. Allow the same renderer startup interval from the first observed
				// global opacity, regardless of how little conversation follows it.
				const waitForOpacity = slot.retry && dimPreview && now() - slot.rendererDimAt < RETAINED_WAIT;
				const result = await readArtwork(binding, captureSurface, signal, waitForOpacity, issue) ||
					!busy && await readPixels(binding, node, entry.node, view, slot, captureRegion, signal, mayWait);
				if (result?.revealing) {
					slot.probe = undefined;
					waiting ||= mayWait;
					unavailable ||= !mayWait;
					if (!mayWait && slot.known) {
						await issue?.("The visualization was still appearing when the wait ended.");
					}
					continue;
				}
				if (result?.covered) {
					approach(box.top - top + slot.rows.indexOf(0) - (bottom - top) * .35);
					continue;
				}
				if (!result) {
					if (Math.abs(center) > 2 && approach(center)) {
						continue;
					}
					waiting ||= mayWait;
					unavailable ||= !mayWait;
					if (!mayWait && slot.known) {
						await issue?.("Firefox had no usable drawing when the wait ended.");
					}
					continue;
				}
				const { region, data } = result;
				const image = new win.Image();
				image.src = data;
				await image.decode();
				const paint = sample(image, doc);
				const { ink, hash } = paint;
				const sameBand = sameRegion(slot.probe?.region, region) && slot.probe.source == result.source;
				if (!sameBand) {
					slot.probe = { region, source: result.source, since: now() };
				}
				const observed = now();
				if (result.dimmed) {
					slot.rendererDimAt ??= observed;
				}
				const stable = sameBand && slot.probe.hash == hash && observed - slot.probe.at >= 350;
				if (slot.probe.hash != hash && changingOpacity(slot.probe.pixels, paint.data)) {
					slot.probe.fadeAt = observed;
				}
				slot.probe.pixels = paint.data;
				if (ink && paint.pale) {
					slot.probe.paleAt ??= observed;
				} else {
					slot.probe.paleAt = undefined;
				}
				const watchingPale = mayWait && !(slot.retry && dimPreview) && slot.probe.paleAt !== undefined && (!slot.hasInk || slot.recheckColor) && observed - slot.probe.paleAt < PALE_PAINT_WAIT;
				const fading = slot.probe.fadeAt !== undefined && observed - slot.probe.fadeAt < 750;
				// A ready sandbox can still show a flat blank while its chart paints. A blank
				// band is usable after some of a tall graphic has demonstrably rendered.
				const painted = ink || !slot.png && slot.hasInk;
				if (painted) {
					if (!mayWait || !watchingPale && !fading && (stable || observed - slot.probe.since >= 2000)) {
						const previous = slot.png;
						if (!previous || result.source && !result.dimmed && (!paint.pale || dimPreview)) {
							addSlice(slot, region, image, doc);
						}
						if (slot.png) {
							// Keep a valid pale original. One later visit can replace it with a
							// settled full-color rendering supplied by the drawing itself.
							slot.recheckColor = !slot.retry && result.source && (paint.pale || result.dimmed);
							capturedStill ||= previous != slot.png;
							if (!node.contains(surface)) {
								slot.projection = new WeakRef(surface);
								projections.set(node, surface);
							}
							if (!previous) {
								captured++;
							}
						}
						slot.started = now();
						slot.hasInk ||= ink;
						slot.probe = undefined;
						continue;
					}
				} else if (region.height < Math.min(region.fullHeight, 48)) {
					continue; // A thin blank edge cannot establish whether the graphic is ready.
				}
				if (slot.probe.hash != hash) {
					slot.probe.hash = hash;
					slot.probe.at = now();
				}
				waiting ||= mayWait;
				unavailable ||= !mayWait && !painted;
				if (!mayWait && !painted && slot.known) {
					await issue?.("The drawing area was still blank when the wait ended.");
				}
			} catch (error) {
				signal?.throwIfAborted();
				await issue?.("Firefox could not capture the visualization.", error);
				waiting ||= mayWait;
				unavailable ||= !mayWait;
			}
		}
		return { marks, projections, capturedStill, waiting, unavailable, nextOffset };
	}

	function finish(record) {
		let missing = 0;
		for (const slot of messages.get(record.key) || []) {
			if (!slot.known) {
				continue; // A blank layout reservation alone is not evidence of a missing graphic.
			}
			const article = record.article;
			const marker = article.querySelector("[" + MARK + "='" + slot.index + "']");
			const native = marker ? marker.hasAttribute("data-native-visualization") && marker.firstElementChild : matchingNative(article, slot);
			if (!slot.png && native) {
				// A full static copy with its original text is preferable to an incomplete still.
				if (marker) {
					marker.replaceWith(native);
				}
				if (!slot.savedNative) {
					slot.savedNative = true;
					captured++;
				}
				continue;
			}
			const output = article.ownerDocument;
			let data = slot.png;
			if (!data && slot.canvas) {
				try { data = slot.canvas.toDataURL(); } catch { /* Keep the fallback below. */ }
			}
			let replacement;
			if (data && data != "data:,") {
				const image = output.createElement("img");
				image.alt = slot.label;
				image.src = data;
				image.style.cssText = "display:block;max-width:100%;height:auto";
				replacement = image;
				if (!slot.png) {
					const caption = output.createElement("figcaption");
					caption.textContent = slot.label + " (partially captured)";
					replacement = output.createElement("figure");
					replacement.append(image, caption);
				}
			} else {
				replacement = output.createElement("span");
				replacement.textContent = slot.label + " (unavailable)";
			}
			const target = marker || native;
			if (target) {
				target.replaceWith(replacement);
			} else {
				const blocks = Array.from(article.querySelectorAll(PROSE));
				const after = blocks.find(block => block.textContent.trim() == slot.after);
				const before = blocks.findLast(block => block.textContent.trim() == slot.before);
				if (after) {
					after.before(replacement);
				} else if (before) {
					before.after(replacement);
				} else {
					article.append(replacement);
				}
			}
			if (!slot.png && !slot.savedNative) {
				missing++;
			}
		}
		return missing;
	}
	function pendingKeys(recheckColors = false) {
		return new Set(Array.from(messages).filter(([, slots]) => slots.some(slot => slot.known && (!slot.png && !slot.savedNative || recheckColors && slot.recheckColor))).map(([key]) => key));
	}
	function retry() {
		for (const slots of messages.values()) {
			for (const slot of slots) {
				slot.started = slot.readySince = slot.probe = undefined;
				slot.retry = true;
			}
		}
	}
	return { read, finish, pendingKeys, retry, counts: () => ({ captured, detected }) };
}

export function visualizationMarker(archive, index) {
	const mark = archive.createElement("span");
	mark.setAttribute(MARK, index);
	return mark;
}
