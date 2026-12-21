// SPDX-License-Identifier: AGPL-3.0-or-later
// Count a visualization only after the browser shows an SVG at the requested size.
// Frames and canvases can contain other useful artwork. Preserve those too.
import { browserName, isChrome } from "./chatgpt-browser.js";
import { isReferenceIcon } from "./chatgpt-controls.js";
import { FILE_TILE } from "./chatgpt-attachments.js";
import { replaceWithNotice } from "./chatgpt-image-layout.js";
import { isSvg, visualizationSize } from "./chatgpt-media.js";
import { generatedImageTile } from "./chatgpt-generated-images.js";

const ANCHOR = "[data-visualization-frame-anchor]";
const CHART = "[data-w-component='chart'],[data-d-component='chart'],[data-w-component='pie-chart'],[data-d-component='pie-chart']";
const HOST = [
	ANCHOR, CHART, "[data-wide-markdown-block-kind='visualization']", "[data-wide-markdown-block-kind='mermaid']",
	"[data-internal-render-app-block-state]", "[data-app-block-preview]", "[data-chart-content-reference]", "[data-mcp-app-origin-generated]",
	"[data-testid='inline-visualization']", "[data-testid='visualization']"
].join(",");
const STATUS = "[role='status'],[role='progressbar']";
const GROUP = "[role='group'][aria-busy]";
const UI = "nav,aside,form,dialog,[hidden],[inert],[role='toolbar'],[data-message-content-controls],[data-message-attribution]";
const AUTHORED = "[data-assistant-markdown],[data-response-body],[data-markdown-text-style],.markdown";
const SPINNER = "[aria-busy='true'],[data-internal-render-app-block-state='pending'],[data-state='loading'],.animate-spin,.animate-pulse,.loading-shimmer-mask,[data-d-component='loading-block'],[class*='skeleton' i]";
const FAILED = "[data-internal-render-app-block-state='failed'],[data-app-block-ready-timeout='true'],[data-dil-render-failed]";
const LOADING_TEXT = /^(?:loading|rendering|preparing|cargando|generando|chargement|laden|caricamento|carregando)(?:[. …]*$|\s+(?:the |your |an? |el |la )?(?:visual|diagram|chart|gr[aá]fic|widget|preview|content))/i;
const MARK = "data-capture-visualization";
const PENDING = "[data-response-widget-pending]";
const EXPLICIT = [ANCHOR, PENDING, "[data-internal-render-app-block-state='pending']", "[data-testid='inline-visualization']"].join(",");
const TARGETS = [EXPLICIT, "svg", "img", "iframe", "canvas", "[data-wide-markdown-block-kind='visualization']"].join(",");

// Firefox supplies a frame number. Chrome lets each content script inspect
// the positions of nested windows even when their documents are private.
// Pass only those positions through the extension's own messaging channel.
export function conversationFrameId(frame) {
	const path = [];
	try {
		if (globalThis.browser?.runtime?.getFrameId) {
			return globalThis.browser.runtime.getFrameId(frame);
		}
		let child = frame.contentWindow;
		while (child && child != child.parent) {
			const parent = child.parent;
			let index = 0;
			while (index < parent.length && parent[index] !== child) {
				index++;
			}
			if (index == parent.length) {
				return;
			}
			path.unshift(index);
			child = parent;
		}
		if (path.length) {
			return path;
		}
	} catch { /* A frame may have closed while its parent was being inspected. */ }
}

export function isConversationFrame(path, win) {
	try {
		return Array.isArray(path) && path.length > 0 && path.reduce((parent, index) => parent[index], win.top) === win;
	} catch {
		return false;
	}
}

export function isVisualizationSvg(node) {
	return isSvg(node) && !isReferenceIcon(node) && visualizationSize(node);
}

export function isSvgIcon(node) {
	return isSvg(node) && (isReferenceIcon(node) || !visualizationSize(node));
}

export function svgHasDrawing(node) {
	const parts = "path,rect,line,circle,ellipse,polygon,polyline,text,image,use,foreignObject";
	for (const shape of node.querySelectorAll(parts)) {
		if (!shape.closest("defs,symbol,clipPath,mask,marker,pattern,[hidden]")) {
			return true;
		}
	}
	return false;
}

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

// A hidden loading marker has no rectangle of its own. Find the adjacent
// element ChatGPT can use to detect when the widget reaches the viewport.
function pendingLocation(marker, turn) {
	for (let branch = marker; branch && branch != turn; branch = branch.parentElement) {
		for (const sibling of ["previousElementSibling", "nextElementSibling"]) {
			for (let other = branch[sibling]; other; other = other[sibling]) {
				const box = other.getBoundingClientRect();
				if (box.width && box.height) {
					return box;
				}
			}
		}
	}
	return turn.getBoundingClientRect();
}

// A hidden loading marker can remain beside its new frame until the frame is
// ready. The two occupy one place in the reply and share a single deadline.
function targets(turn) {
	const list = [];
	const excluded = UI + "," + FILE_TILE;
	for (const node of turn.querySelectorAll(TARGETS)) {
		if (list.at(-1)?.contains(node) || node.ownerSVGElement || isReferenceIcon(node) || generatedImageTile(node) ||
			node.closest("[data-d-image-loading]")) {
			continue;
		}
		const marker = node.matches(PENDING);
		const startup = node.matches("iframe[partition][sandbox]");
		if ((marker || startup ? node.parentElement : node).closest(excluded)) {
			continue;
		}
		if (node.matches("svg,img")) {
			if (!isVisualizationSvg(node) || !node.getClientRects().length) {
				continue;
			}
		} else if (node.matches("iframe,canvas")) {
			if (!startup && !node.getClientRects().length) {
				continue;
			}
		} else {
			// Give each drawing its own marker. A parent can also hold paragraphs,
			// several graphics or a citation whose label must remain searchable.
			if (node.querySelector("svg,img,iframe,canvas," + ANCHOR + "," + PROSE)) {
				continue;
			}
			if (!node.matches(PENDING + "," + ANCHOR + ",[data-internal-render-app-block-state='pending']") &&
				!node.innerText?.trim() && !node.matches(SPINNER) && !node.querySelector(SPINNER + "," + STATUS)) {
				continue;
			}
		}
		list.push(node);
	}
	return list.filter(node => {
		if (!node.matches(PENDING)) {
			return true;
		}
		for (const sibling of [node.previousElementSibling, node.nextElementSibling]) {
			if (sibling && !sibling.matches(PROSE + "," + PENDING) &&
				(sibling.matches("img,svg,iframe,canvas," + ANCHOR) || sibling.querySelector("img,svg,iframe,canvas," + ANCHOR))) {
				return false;
			}
		}
		return true;
	});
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

function displayLabel(node) {
	const frame = node.matches("iframe") ? node : node.querySelector("iframe");
	const nativeText = node.innerText?.trim();
	const label = frame?.title || node.getAttribute("aria-label") || node.querySelector("canvas[aria-label],figure[aria-label],[role='img'][aria-label]")?.getAttribute("aria-label") ||
		node.getAttribute("alt") || node.querySelector("svg title")?.textContent || (nativeText && nativeText.length <= 200 ? nativeText : undefined);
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
	// Chrome can report the next paragraph when we test halfway across the
	// drawing's last pixel row. Keep testing the center of each pixel in Firefox.
	const offset = isChrome ? 0 : .5;
	const belongs = y => xs.every(x => {
		const hit = source.ownerDocument.elementsFromPoint(x + offset, y + offset)[0];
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
			left, top: bestStart, scale: win.devicePixelRatio,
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

function nextPaint(win) {
	return new Promise(resolve => {
		let frame;
		function done() {
			win.clearTimeout(timer);
			win.cancelAnimationFrame(frame);
			resolve();
		}
		// Two frame callbacks put a painted frame between hiding our UI and the
		// screenshot request. A backgrounded tab may stop delivering animation frames.
		const timer = win.setTimeout(done, 250);
		frame = win.requestAnimationFrame(() => { frame = win.requestAnimationFrame(done); });
	});
}

function sameRegion(a, b) {
	// Chrome crops a viewport screenshot. The drawing can keep the same
	// document coordinates while scrolling or zooming moves it on screen.
	return a && b && ["x", "y", "left", "top", "scale", "width", "height", "offset", "fullHeight", "clipped"].every(key => a[key] == b[key]);
}

async function readArtwork(binding, captureSurface, signal, waitForOpacity, onFailure) {
	const { frame, surface, anchor } = binding;
	const art = frame || (surface.matches("canvas,img,svg") && surface);
	if (!art || frame && frame != surface || !captureSurface) {
		return;
	}
	const source = art.getAttribute("src"), inline = art.getAttribute("srcdoc");
	const frameId = frame && conversationFrameId(frame);
	const expiry = art.ownerDocument.defaultView.AbortSignal.timeout(5000);
	const stop = signal ? art.ownerDocument.defaultView.AbortSignal.any([signal, expiry]) : expiry;
	const result = await new Promise((resolve, reject) => {
		stop.throwIfAborted();
		const abort = () => reject(stop.reason);
		stop.addEventListener("abort", abort, { once: true });
		captureSurface(art, waitForOpacity).then(resolve, reject).finally(() => stop.removeEventListener("abort", abort));
	}).catch(async error => {
		signal?.throwIfAborted();
		await onFailure?.(browserName + " could not read the drawing directly.", error);
	});
	if (!art.isConnected || !surface.contains(art) || source != art.getAttribute("src") || inline != art.getAttribute("srcdoc") ||
		frame && String(frameId) != String(conversationFrameId(frame)) || anchor && (!anchor.isConnected || !aligned(frame, anchor))) {
		return { revealing: true };
	}
	if (result?.pending) {
		return { revealing: true, kind: result.kind };
	}
	const box = art.getBoundingClientRect();
	const width = frame ? frame.clientWidth : Math.round(box.width), height = frame ? frame.clientHeight : Math.round(box.height);
	if (result?.data && result.width == width && result.height == height) {
		return { data: result.data, source: true, kind: result.kind, dimmed: result.dimmed, region: { x: 0, y: 0, width: result.width, height: result.height,
			fullHeight: result.height, offset: 0, clipped: false } };
	}
	if (result?.kind) {
		return { kind: result.kind };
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
			return { revealing: true }; // The drawing was fading in or the view changed during capture.
		}
		if (surface.isConnected && (!anchor || anchor.isConnected && aligned(surface, anchor)) && sameRegion(region, visibleSlice(surface, view, win, anchor))) {
			return { region, data };
		}
	} finally {
		for (const [element, hadStyle, opacity, priority, transition, transitionPriority] of shared) {
			// ChatGPT may update the live inline style during capture. Only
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

function hasContrast(image, doc) {
	const canvas = doc.createElement("canvas");
	canvas.width = 48;
	canvas.height = 36;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	const inset = Math.min(4, Math.floor(Math.min(image.width, image.height) / 8));
	ctx.drawImage(image, inset, inset, image.width - 2 * inset, image.height - 2 * inset, 0, 0, canvas.width, canvas.height);
	const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
	for (let i = 4; i < data.length; i++) {
		if (Math.abs(data[i] - data[i % 4]) > 2) {
			return true;
		}
	}
	return false;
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

// Keep a usable inline SVG as searchable vector content, even if it is a
// single solid color. Never treat a loading label as a finished drawing.
export function nativeVisualization(node) {
	if (node.matches(FAILED) || node.querySelector(FAILED) || loading(node)) {
		return false;
	}
	return node.matches("svg") ? svgHasDrawing(node) :
		!node.matches("iframe,canvas,img," + PENDING) && !node.querySelector("iframe,canvas,img,svg") && !!node.innerText?.trim();
}

function identity(node) {
	const anchor = node.closest(ANCHOR);
	const chart = node.closest("[data-chart-content-reference]");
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

function frameKind(frame) {
	const document = frame?.contentDocument;
	return document && drawingKind(document);
}

// The browser runs this test inside the drawing frame as well as in the main
// document. Frame dimensions and chart titles say nothing about the artwork.
export function drawingKind(doc) {
	let other;
	for (const node of doc.querySelectorAll("svg,img")) {
		if (node.ownerSVGElement || !node.getClientRects().length || !node.checkVisibility({ visibilityProperty: true })) {
			continue;
		}
		if (isVisualizationSvg(node)) {
			return "visualization";
		}
		if (isSvgIcon(node) || isReferenceIcon(node)) {
			other ||= "icon";
		} else {
			other = "image";
		}
	}
	return other;
}

function copyExternalSvg(node, doc) {
	const source = node.currentSrc || node.src;
	if (/^data:image\/svg\+xml(?:;|,)/i.test(source)) {
		return source;
	}
	const canvas = doc.createElement("canvas");
	const box = node.getBoundingClientRect();
	canvas.width = Math.round(box.width);
	canvas.height = Math.round(box.height);
	if (canvas.width * canvas.height <= 24 * 1024 * 1024) {
		try {
			canvas.getContext("2d").drawImage(node, 0, 0, canvas.width, canvas.height);
			return canvas.toDataURL();
		} catch { /* The browser can still copy a cross-origin drawing from the tab. */ }
	}
}

function nativeStatus(node) {
	if (node.matches("svg")) {
		return nativeVisualization(node) && !visualizationRevealing(node) ? "ready" : "loading";
	}
	if (node.matches("img")) {
		if (!node.complete || !node.currentSrc && !node.getAttribute("src")) {
			return "loading";
		}
		if (!node.naturalWidth) {
			return "failed";
		}
	}
}

export function conversationVisualizations(doc, captureRegion, now, signal, captureSurface, debugStop, media) {
	const messages = new Map(), win = doc.defaultView;
	let detected = 0, captured = 0, screen = Promise.resolve();
	function classify(slot, kind) {
		if (kind == "visualization" && slot.item.kind != "visualization") {
			detected++;
			slot.item.kind = kind;
		} else if (kind == "image" && slot.item.kind == "graphic") {
			slot.item.kind = kind;
		}
	}
	function completed(slot) {
		if (!slot.saved && slot.item.kind == "visualization") {
			captured++;
		}
		slot.saved = true;
		slot.item.done();
	}
	async function read(entry, view, collecting) {
		const slots = messages.get(entry.key) || [];
		const elements = targets(entry.node), candidates = new Set(elements);
		const marks = new Map(), projections = new Map(), used = new Set();
		let capturedStill = false, waiting = false, unavailable = false, nextOffset;
		const top = Math.max(0, view.top), bottom = Math.min(win.innerHeight, view.top + view.size);
		function approach(delta) {
			if (delta > 2 && view.position + 2 < view.max) {
				nextOffset = Math.min(nextOffset ?? Infinity, Math.ceil(delta));
				return true;
			}
		}

		// Start all visible waits together. Only the fallback screen capture
		// needs exclusive access while it temporarily hides the progress panel.
		async function inspect(node) {
			const slot = findSlot(node, entry.node, slots, candidates, used);
			slot.item ||= media.item(entry.key, "graphic", slot.index);
			const item = slot.item;
			messages.set(entry.key, slots);
			const vector = node.matches("svg,img");
			if (vector) {
				classify(slot, "visualization");
			}
			slot.label = displayLabel(node) || slot.label;
			slot.marker = node.matches(PENDING);
			marks.set(node, slot.index);
			if (slot.png && slot.projection) {
				projections.set(node, slot.projection.deref() || null);
			}
			if (slot.saved || slot.failure || item.skipped || !collecting || !entry.onScreen) {
				return;
			}
			const surfaceBox = positionOf(node);
			const box = surfaceBox.width && surfaceBox.height ? surfaceBox : pendingLocation(node, entry.node);
			const exposure = Math.min(box.bottom, bottom) - Math.max(box.top, top);
			const span = Math.min(box.height, bottom - top);
			const center = box.top - top - ((bottom - top) - span) / 2;
			// A waiting widget can be visible yet still below the page's threshold for
			// starting the download. Bring it fully into view before starting its clock.
			if (box.bottom <= top || box.top > bottom + view.size / 4 ||
				exposure < span * .93 && approach(center) || box.top >= bottom ||
				slot.marker && exposure < span * .8 && view.position > 1 && view.position + 1 < view.max) {
				return;
			}
			const binding = paintSurface(node, doc);
			const { frame, host, surface, anchor } = binding;
			const owner = node.closest(HOST);
			const explicit = !!owner || slot.marker || frame?.hasAttribute("partition");
			slot.label = displayLabel(frame || host) || slot.label;
			classify(slot, frameKind(frame));

			async function fail(message, error) {
				item.done();
				if (item.skipped || slot.failure) {
					return;
				}
				if (slot.png) {
					completed(slot);
					return; // A dim but real still is better than a missing drawing.
				}
				slot.failure = true;
				unavailable = true;
				await debugStop?.("visualization", message, {
					entry, watch: true, watchNode: () => surface.isConnected ? surface : entry.node,
					occurrence: JSON.stringify([entry.key, slot.index, message]),
					details: { graphicNumber: slot.index + 1, label: slot.label, kind: item.kind, positionInReply: slot.offset,
						waitedMilliseconds: now() - (slot.started ?? now()), visibleHeight: exposure, graphicHeight: box.height,
						recoveryVisit: !!slot.retry, placeholderHTML: node.outerHTML, surfaceHTML: surface.outerHTML,
						exception: error && String(error), stack: error?.stack } });
			}
			function pending() {
				slot.started ??= now();
				if (item.wait(slot.label)) {
					waiting = true;
				} else {
					return fail("The wait for the drawing ended before " + browserName + " could save it.");
				}
			}
			if (item.stopped) {
				return fail("The wait for the drawing ended before " + browserName + " could save it.");
			}
			if (node.closest(FAILED) || host.matches(FAILED) || host.querySelector(FAILED)) {
				return fail("ChatGPT marked this drawing as unavailable.");
			}
			if (slot.marker) {
				return pending();
			}
			if (vector) {
				const status = nativeStatus(node);
				if (status == "failed") {
					return fail(browserName + " could not load the SVG.");
				}
				if (status == "loading") {
					return pending();
				}
				if (status == "ready") {
					// Capture text and vector paths together with the surrounding reply.
					completed(slot);
					capturedStill = true;
					return;
				}
				slot.png = copyExternalSvg(node, doc);
				if (slot.png) {
					completed(slot);
					capturedStill = true;
					return;
				}
			}
			if (!frame && !vector && !node.matches("canvas")) {
				if (nativeVisualization(node)) {
					completed(slot);
					capturedStill = true;
					return;
				}
				return pending();
			}

			const busy = !vector && loading(host, frame);
			const inspectHidden = busy && captureSurface && frame == surface && frame?.clientWidth && frame.clientHeight &&
				(frame.hasAttribute("srcdoc") || frame.hasAttribute("src")) && explicit;
			if (busy && !inspectHidden) {
				if (explicit || item.kind != "graphic") {
					return pending();
				}
				return;
			}
			if (item.kind == "visualization" && (visualizationRevealing(surface) || anchor && visualizationRevealing(anchor))) {
				return pending();
			}

			try {
				const read = promise => item.kind != "graphic" || slot.started !== undefined ? item.run(promise) : promise;
				let result = await read(readArtwork(binding, captureSurface, item.signal, !!slot.png));
				signal?.throwIfAborted();
				if (item.stopped) {
					return fail("The wait for the drawing ended before " + browserName + " could save it.");
				}
				classify(slot, result?.kind);
				const mayWait = (explicit || item.kind != "graphic") && result?.kind != "icon";
				if (result?.revealing || mayWait && (visualizationRevealing(surface) || anchor && visualizationRevealing(anchor))) {
					if (mayWait) {
						return pending();
					}
					return;
				}
				if (!result?.data && captureRegion && !busy) {
					const request = screen.then(() => !item.stopped && readPixels(binding, node, entry.node, view, slot, captureRegion, item.signal, mayWait));
					screen = request.catch(() => {});
					result = await read(request);
					signal?.throwIfAborted();
				}
				if (result?.covered) {
					item.done();
					approach(box.top - top + slot.rows.indexOf(0) - (bottom - top) * .35);
					return;
				}
				if (!result?.data) {
					if (mayWait) {
						return pending();
					}
					return;
				}
				const image = new win.Image();
				image.src = result.data;
				await read(image.decode());
				signal?.throwIfAborted();
				if (item.stopped) {
					return fail(browserName + " could not finish reading the drawing in time.");
				}
				const { region } = result;
				if ((!result.source || node.matches("canvas")) && !slot.rows && !hasContrast(image, doc) && mayWait) {
					if (region.height < Math.min(region.fullHeight, 48)) {
						item.done();
						return;
					}
					return pending();
				}
				addSlice(slot, region, image, doc);
				if (slot.png && !node.contains(surface)) {
					slot.projection = new WeakRef(surface);
					projections.set(node, surface);
				}
				if (slot.png) {
					capturedStill = true;
					if (result.dimmed && item.kind == "visualization") {
						return pending();
					}
					completed(slot);
				} else {
					item.done();
				}
			} catch (error) {
				signal?.throwIfAborted();
				return fail(browserName + " could not capture the drawing.", error);
			}
		}
		await Promise.all(elements.map(inspect));
		for (const slot of slots) {
			if (slot.marker && !used.has(slot) && !slot.item.stopped) {
				// The loading marker can resolve to ordinary text or an image.
				slot.item.done();
				slot.retired = true;
			} else if (used.has(slot)) {
				slot.retired = false;
			}
		}
		return { marks, projections, capturedStill, waiting, unavailable, nextOffset };
	}

	function finish(record) {
		const totals = { failed: 0, skipped: 0, imageFailed: 0, imageSkipped: 0, graphicFailed: 0, graphicSkipped: 0 };
		for (const slot of messages.get(record.key) || []) {
			const article = record.article;
			const marker = article.querySelector("[" + MARK + "='" + slot.index + "']");
			const { skipped, kind } = slot.item;
			if (slot.retired) {
				marker?.remove();
				continue;
			}
			const native = marker?.hasAttribute("data-native-visualization") && marker.firstElementChild;
			if (!slot.png && !skipped && native) {
				marker.replaceWith(native);
				completed(slot);
				continue;
			}
			const output = article.ownerDocument;
			const label = slot.label || { visualization: "Visualization", image: "Image", graphic: "Embedded graphic" }[kind];
			let replacement;
			if (slot.png && !skipped) {
				replacement = output.createElement("img");
				replacement.alt = label;
				replacement.src = slot.png;
				replacement.style.cssText = "display:block;max-width:100%;height:auto";
			} else {
				if (kind == "visualization" && slot.saved) {
					captured--;
				}
				if (kind == "visualization") {
					totals[skipped ? "skipped" : "failed"]++;
				} else {
					totals[kind + (skipped ? "Skipped" : "Failed")]++;
				}
				replacement = output.createElement("span");
				replacement.textContent = label + (skipped ? " (skipped)" : " (unavailable)");
				replacement.style.cssText = "display:block;max-width:100%;overflow-wrap:anywhere";
			}
			if (marker) {
				if (replacement.localName == "span") {
					replaceWithNotice(marker, replacement);
				} else {
					marker.replaceWith(replacement);
				}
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
		}
		return totals;
	}
	function pendingKeys() {
		return new Set(Array.from(messages).filter(([, slots]) => slots.some(slot =>
			!slot.saved && !slot.failure && !slot.retired && !slot.item.stopped)).map(([key]) => key));
	}
	function retry() {
		for (const slots of messages.values()) {
			for (const slot of slots) {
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
