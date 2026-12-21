// SPDX-License-Identifier: AGPL-3.0-or-later
// Loaded only for a graphic identified by the conversation collector. Drawing
// from its own document excludes the host's preview veil and placeholder.
/* global document, innerWidth, innerHeight */
import { createContext, destroyContext, domToCanvas } from "modern-screenshot";
import { isReferenceIcon } from "./chatgpt-controls.js";
import { conversationFrameId, drawingKind, isSvgIcon, svgHasDrawing, visualizationRevealing } from "./chatgpt-visualizations.js";

function visible(node) {
	return node.getClientRects().length && node.checkVisibility({ visibilityProperty: true, opacityProperty: true });
}

function coversFrame(node) {
	const box = node.getBoundingClientRect();
	return Math.abs(box.left) <= 2 && Math.abs(box.top) <= 2 &&
		Math.abs(box.right - innerWidth) <= 2 && Math.abs(box.bottom - innerHeight) <= 2;
}

function hasArtwork(body) {
	if (visible(body) && body.innerText.trim()) {
		return true;
	}
	if (Array.from(body.querySelectorAll("img,svg,canvas")).some(node => visible(node) &&
		(node.localName == "svg" ? svgHasDrawing(node) :
			node.localName == "canvas" ? node.width && node.height : node.complete && node.naturalWidth))) {
		return true;
	}
	// An empty transparent document over a patterned placeholder has no artwork.
	// Real HTML graphics can also consist entirely of colored or bordered boxes.
	return Array.from(body.querySelectorAll("div,span,figure,section")).some(node => {
		if (!visible(node)) {
			return false;
		}
		const css = document.defaultView.getComputedStyle(node);
		return css.backgroundImage != "none" || css.backgroundColor != "rgba(0, 0, 0, 0)" || parseFloat(css.borderTopWidth) > 0;
	}) || visible(body) && document.defaultView.getComputedStyle(body).backgroundImage != "none";
}

// Only opacity shared by the whole drawing is a preview signal. A translucent
// accent or a pale palette inside the artwork must retain its authored values.
function drawingDimmed(root) {
	let node = root;
	while (node) {
		if (Number(document.defaultView.getComputedStyle(node).opacity) < .98) {
			return true;
		}
		const children = Array.from(node.children).filter(visible);
		node = children.length == 1 ? children[0] : null;
	}
	return false;
}

export async function readRenderer(waitForOpacity) {
	const root = document.documentElement, body = document.body;
	let kind = drawingKind(document);
	if (kind == "icon" && (body?.innerText.trim() || body?.querySelector("canvas,video"))) {
		kind = undefined; // A small decorative SVG does not define the rest of the document.
	}
	if (!root || document.readyState == "loading" || !innerWidth || !innerHeight || kind != "icon" && visualizationRevealing(root)) {
		return { pending: true, kind };
	}
	if (!body) {
		return { kind }; // The tab can still supply the pixels of a standalone SVG.
	}
	const previews = body.querySelectorAll("iframe#root,iframe#codex-visualization");
	if (previews.length && (previews.length > 1 || !visible(previews[0]))) {
		return { pending: true, kind }; // A hidden replacement may still be initializing over the last preview.
	}
	const frames = Array.from(body.querySelectorAll("iframe")).filter(visible);
	if (frames.length == 1 && coversFrame(frames[0]) && (previews.length == 1 || !body.innerText.trim() && !body.querySelector("img,svg,canvas,video"))) {
		return { child: conversationFrameId(frames[0]) };
	}
	if (frames.length || innerWidth * innerHeight > 24 * 1024 * 1024 || body.querySelector("video,object,embed")) {
		return { kind }; // Use the visible tab for composite or unsupported surfaces.
	}
	if (kind == "icon") {
		return { kind }; // Copy only what the browser already displays. Never fetch an icon to prepare a still.
	}
	if (document.fonts?.status == "loading" || !hasArtwork(body) ||
		Array.from(body.querySelectorAll("img")).some(img => visible(img) && !img.complete && !isReferenceIcon(img) && !isSvgIcon(img)) ||
		Array.from(body.querySelectorAll("[aria-busy='true'],[role='progressbar'],.loading-shimmer-mask,.animate-pulse"))
			.some(node => visible(node) && !isReferenceIcon(node) && !isSvgIcon(node))) {
		return { pending: true, kind };
	}
	const result = await renderGraphic(root, innerWidth, innerHeight, waitForOpacity);
	return { ...result, kind };
}

export async function renderGraphic(root, width, height, waitForOpacity) {
	if (width < 2 || height < 2 || width * height > 24 * 1024 * 1024) {
		return;
	}
	const dimmed = drawingDimmed(root);
	if (waitForOpacity && dimmed) {
		return { pending: true };
	}
	let missingResource = false;
	const context = await createContext(root, {
		width, height, scale: 1, timeout: 2500,
		filter: node => node.localName != "iframe",
		fetch: { placeholderImage: () => { missingResource = true; return ""; } }
	});
	// A sandbox with a unique origin cannot read a nested helper's document.
	// A detached iframe makes the rasterizer copy the full computed styles.
	context.sandbox = document.createElement("iframe");
	try {
		const canvas = await domToCanvas(context);
		if (!missingResource && canvas.width == width && canvas.height == height) {
			return { data: canvas.toDataURL("image/png"), width, height, dimmed };
		}
	} finally {
		destroyContext(context);
	}
}
