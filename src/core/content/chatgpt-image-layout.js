// SPDX-License-Identifier: AGPL-3.0-or-later
// ChatGPT positions controls over pictures and often puts a description beside
// a thumbnail. The offline copy needs the picture or a notice in its place.
import { isReferenceIcon } from "./chatgpt-controls.js";

const descriptions = new WeakMap();
const MEDIA = "[data-chatgpt-image],[data-capture-visualization],video,canvas";
const FRAME = "div,span,figure,picture,a";
const FIT = { "min-height": "0", height: "auto", "min-width": "0", "max-width": "100%" };

function hasDirectText(box) {
	return Array.from(box.childNodes).some(node => node.nodeType == 3 && node.data.trim());
}

// Allow for borders and fractional pixels when Firefox stretches a layer
// across a picture. A caption below the picture occupies a different area.
function coversFrame(layer, box) {
	const cover = layer.getBoundingClientRect();
	return box.width > 0 && box.height > 0 && Math.abs(cover.width - box.width) <= 2 && Math.abs(cover.height - box.height) <= 2 &&
		Math.abs(cover.left - box.left) <= 2 && Math.abs(cover.top - box.top) <= 2;
}

function emptyOverlay(layer, win) {
	const content = "[role='separator'],[role='img'],[data-image-status],[data-prompt-link-label]";
	if (layer.textContent.trim() || layer.matches(content) || layer.querySelector(":not(div,span,button,a)," + content)) {
		return false;
	}
	for (const element of [layer, ...layer.querySelectorAll("*")]) {
		for (const pseudo of ["::before", "::after"]) {
			if (!["none", "normal", "\"\"", "''"].includes(win.getComputedStyle(element, pseudo).content)) {
				return false;
			}
		}
	}
	return true;
}

// The empty button that opens a photograph and its shade can each add a
// full picture height below it if the archive places them in ordinary rows.
// Preserve visible labels over the photo and let the photo set the height.
export function prepareImageFrames({ turn, win, omitted, layoutStyles }) {
	const checked = new Set();
	for (const image of turn.querySelectorAll("img")) {
		const picture = image.parentElement.matches("picture") ? image.parentElement : image;
		const frame = picture.parentElement;
		if (!frame?.matches(FRAME) || frame.childElementCount < 2 || checked.has(frame) || omitted.has(image) || isReferenceIcon(image)) {
			continue;
		}
		checked.add(frame);
		const layers = Array.from(frame.children).filter(child => child != picture && !child.hidden && win.getComputedStyle(child).display != "none");
		if (!layers.length || hasDirectText(frame) || layers.some(child => !child.matches("div,span,button,a"))) {
			continue;
		}
		const grid = win.getComputedStyle(frame).display.includes("grid");
		const box = frame.getBoundingClientRect();
		if (!layers.every(layer => (grid || win.getComputedStyle(layer).position == "absolute") && coversFrame(layer, box))) {
			continue;
		}
		const frameWidth = win.getComputedStyle(frame).maxWidth;
		layoutStyles.set(frame, { ...FIT, display: "block", position: "relative", "max-width": frameWidth == "none" ? "100%" : frameWidth });
		layoutStyles.set(image, { ...FIT, display: "block" });
		for (const layer of layers) {
			if (emptyOverlay(layer, win)) {
				omitted.add(layer);
			} else {
				layoutStyles.set(layer, { ...FIT, position: "absolute", inset: "0", width: "auto" });
				for (const button of layer.querySelectorAll("button,[role='button']")) {
					if (coversFrame(button, box)) {
						layoutStyles.set(button, { width: "100%", height: "100%", "box-sizing": "border-box" });
					}
				}
			}
		}
	}
}

// The browser resolves grid columns to pixels. Remember the two-column
// layout while the live message is still available. Keep successful images
// beside their descriptions and leave ordinary columns and tables alone.
export function rememberImageRow(target, style) {
	if (target.childElementCount != 2 || !target.matches("div,span,section,figure") || hasDirectText(target)) {
		return;
	}
	const horizontal = style.display.includes("flex") ? style.flexDirection.startsWith("row") :
		style.gridTemplateColumns.replace(/\[.*?\]/g, "").trim().split(/\s+/).length > 1;
	if (!horizontal) {
		return;
	}
	const [first, second] = target.children;
	const firstPicture = first.matches(MEDIA) || !!first.querySelector(MEDIA);
	const secondPicture = second.matches(MEDIA) || !!second.querySelector(MEDIA);
	if (firstPicture != secondPicture) {
		const text = firstPicture ? second : first;
		if (text.textContent.trim() && !text.matches("img,picture,svg")) {
			descriptions.set(firstPicture ? first : second, text);
		}
	}
}

// Stop at the first sibling or piece of text. Captions, table cells and
// neighboring pictures have their own dimensions.
export function collapseEmptyFrame(target) {
	let frame = target;
	while (frame.parentElement?.matches(FRAME) && frame.parentElement.childElementCount == 1 && !hasDirectText(frame.parentElement)) {
		frame = frame.parentElement;
		frame.style.cssText = "min-height:0;height:auto;min-width:0;max-width:100%;aspect-ratio:auto;opacity:1;overflow:visible;grid-template-rows:auto";
	}
	return frame;
}

export function replaceWithNotice(target, notice) {
	const frame = collapseEmptyFrame(target), text = descriptions.get(frame);
	if (text && text.parentElement == frame.parentElement) {
		// Release the thumbnail's column and keep the original reading order.
		// Leave any link around the image usable on the replacement text.
		const row = frame.parentElement;
		row.style.cssText = "display:block;min-width:0;max-width:100%;height:auto;min-height:0";
		text.style.cssText = "box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin-inline:0;height:auto;min-height:0";
		notice.style.display = "block";
		for (let box = target.parentElement; box != row; box = box.parentElement) {
			box.style.display = "contents";
		}
	}
	target.replaceWith(notice);
}
