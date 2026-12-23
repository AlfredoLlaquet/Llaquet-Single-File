// SPDX-License-Identifier: AGPL-3.0-or-later
// ChatGPT positions controls over pictures and often puts a description beside
// a thumbnail. The offline copy needs the picture or a notice in its place.
import { isReferenceIcon } from "./chatgpt-controls.js";

const descriptions = new WeakMap();
const photoLabels = new WeakSet();
const ON_PHOTO = Symbol("label over a picture");
const MEDIA = "[data-chatgpt-image],[data-capture-visualization],video,canvas";
const FRAME = "div,span,figure,picture,a";
const FIT = { "min-height": "0", height: "auto", "min-width": "0", "max-width": "100%" };

function hasDirectText(box) {
	return Array.from(box.childNodes).some(node => node.nodeType == 3 && node.data.trim());
}

// Allow for borders and fractional pixels when Firefox stretches a layer
// across a picture. A caption below the picture occupies a different area.
function coversPhoto(rect, photo) {
	return Math.abs(rect.left - photo.left) <= 2 && Math.abs(rect.right - photo.right) <= 2 &&
		Math.abs(rect.top - photo.top) <= 2 && Math.abs(rect.bottom - photo.bottom) <= 2;
}

function contains(box, rect) {
	return rect.left >= box.left - 2 && rect.top >= box.top - 2 && rect.right <= box.right + 2 && rect.bottom <= box.bottom + 2;
}

function visibleContent(layer, win) {
	const style = win.getComputedStyle(layer);
	if (style.display == "none" || style.visibility != "visible" || style.opacity == "0") {
		return false;
	}
	if (hasDirectText(layer) || layer.matches(":not(div,span,button,a),[role='separator'],[role='img'],[data-image-status],[data-prompt-link-label]")) {
		return true;
	}
	for (const pseudo of ["::before", "::after"]) {
		if (!["none", "normal", "\"\"", "''"].includes(win.getComputedStyle(layer, pseudo).content)) {
			return true;
		}
	}
	return Array.from(layer.children).some(child => visibleContent(child, win));
}

// Keep a small credit beside the same corner when the picture shrinks.
// Zero margins avoid counting the gap measured from the edge twice.
function placeLabel(rect, frame) {
	const left = rect.left - frame.left, right = frame.right - rect.right;
	const top = rect.top - frame.top, bottom = frame.bottom - rect.bottom;
	const horizontal = left <= right ? "left" : "right", vertical = top <= bottom ? "top" : "bottom";
	return { ...FIT, [ON_PHOTO]: true, position: "absolute", inset: "auto", margin: "0", "box-sizing": "border-box",
		[horizontal]: Math.min(left, right) + "px", [vertical]: Math.min(top, bottom) + "px",
		width: rect.width + "px", "min-height": rect.height + "px", transform: "none", translate: "none" };
}

// The background can be wider than the photo now or only after resizing.
// Avoid changing the width of the message, a padded card or a whole column.
function backdrop(node, photo, win, turn) {
	if (!node?.matches(FRAME) || node == turn || node.matches("[data-message-author-role],[data-message-role],[data-turn],[data-response-body]")) {
		return false;
	}
	const rect = node.getBoundingClientRect(), style = win.getComputedStyle(node);
	return contains(rect, photo) && Math.abs(rect.height - photo.height) <= 2 && style.padding == "0px" &&
		!/^rgba\(.*?,\s*0\)$/.test(style.backgroundColor);
}

// An invisible Open button, sharing controls and a small source link can
// coexist on the same photo. Only elements that actually overlap it belong
// on it. A caption, adjacent picture or unrelated text stays in normal flow.
function measureLayers(frame, picture, photo, win) {
	const grid = win.getComputedStyle(frame).display.includes("grid");
	const bounds = frame.getBoundingClientRect(), layers = [], neighbors = [];
	for (const child of frame.children) {
		if (child == picture || child.hidden) {
			continue;
		}
		const style = win.getComputedStyle(child);
		if (style.display == "none") {
			continue;
		}
		const rect = child.getBoundingClientRect();
		// ChatGPT leaves an empty shopping overlay next to the preview button.
		// An absolutely positioned empty box takes no room beside the photo.
		if (style.position == "absolute" && !rect.width && !rect.height && !child.hasChildNodes()) {
			continue;
		}
		if ((grid || style.position == "absolute") && child.matches("div,span,button,a") && rect.width && rect.height &&
			(contains(photo, rect) || coversPhoto(rect, bounds) && contains(bounds, photo))) {
			layers.push({ child, rect });
		} else {
			neighbors.push(child);
		}
	}
	const text = hasDirectText(frame);
	const isolated = !neighbors.length && !text;
	const caption = grid && !text && neighbors.length == 1 && neighbors[0].matches("figcaption") &&
		neighbors[0].getBoundingClientRect().top >= photo.bottom - 2;
	return { bounds, layers, isolated, caption };
}

export function prepareImageFrames({ turn, win, omitted, layoutStyles }) {
	const checked = new Set();
	for (const image of turn.querySelectorAll("img")) {
		// ChatGPT puts Edit and Share beside the button containing the image.
		// Its parent is the positioning frame for the gradient and both controls.
		const preview = image.closest("button[data-testid='generated-image-preview']");
		const tile = preview?.parentElement;
		const generated = tile?.matches("[data-image-preview-tile],[data-web-image-tile]") &&
			preview.querySelectorAll("img").length == 1;
		const picture = generated ? preview : image.parentElement.matches("picture") ? image.parentElement : image;
		const frame = picture.parentElement;
		if (!frame?.matches(FRAME) || frame == turn || checked.has(frame) || omitted.has(image) || isReferenceIcon(image)) {
			continue;
		}
		checked.add(frame);
		const photo = image.getBoundingClientRect();
		if (!photo.width || !photo.height) {
			continue;
		}
		const { bounds, layers, isolated, caption } = measureLayers(frame, picture, photo, win);
		const outer = frame.parentElement;
		const background = isolated && outer?.childElementCount == 1 && !hasDirectText(outer) && backdrop(outer, photo, win, turn);
		if (!layers.length && !(isolated && (background || backdrop(frame, photo, win, turn)))) {
			continue;
		}
		// In a figure with a caption below the photo, let Firefox resize the
		// two rows independently. Keep the floating labels in the first row.
		const cell = caption ? { "grid-area": "1 / 1 / 2 / 2" } : {};
		if (isolated) {
			const size = { ...FIT, width: photo.width + "px" };
			layoutStyles.set(frame, { ...size, display: "block", position: "relative" });
			if (background) {
				layoutStyles.set(outer, size);
			}
		} else if (caption) {
			layoutStyles.set(frame, { ...FIT, position: "relative", "grid-template-columns": "minmax(0, 1fr)", "grid-template-rows": "auto" });
			if (picture != image) {
				layoutStyles.set(picture, cell);
			}
		} else {
			layoutStyles.set(frame, { position: "relative" });
		}
		layoutStyles.set(image, { ...FIT, display: "block", ...(picture == image ? cell : {}) });
		if (generated && isolated) {
			layoutStyles.set(picture, { ...FIT, display: "block", width: "100%", position: "relative", inset: "auto" });
			layoutStyles.set(frame, { ...layoutStyles.get(frame), "flex-shrink": "1" });
			layoutStyles.set(image, { ...layoutStyles.get(image), width: "100%" });
		}
		const box = isolated || caption ? photo : bounds;
		for (const { child, rect } of layers) {
			if (!visibleContent(child, win)) {
				omitted.add(child);
			} else if (generated && isolated && Math.abs(rect.width - box.width) <= 2 && Math.abs(rect.bottom - box.bottom) <= 2) {
				layoutStyles.set(child, { ...FIT, [ON_PHOTO]: true, position: "absolute", inset: "auto 0 0", margin: "0",
					width: "auto", height: rect.height + "px", "min-height": "0", "max-height": "100%", overflow: "hidden" });
				for (const bar of child.children) {
					if (coversPhoto(bar.getBoundingClientRect(), rect)) {
						layoutStyles.set(bar, { height: "100%", "box-sizing": "border-box" });
					}
				}
			} else if (coversPhoto(rect, box) || coversPhoto(rect, bounds)) {
				layoutStyles.set(child, { ...FIT, ...cell, [ON_PHOTO]: true, position: "absolute", inset: "0", width: "auto" });
				for (const button of child.querySelectorAll("button,[role='button']")) {
					if (coversPhoto(button.getBoundingClientRect(), rect)) {
						layoutStyles.set(button, { width: "100%", height: "100%", "box-sizing": "border-box" });
					}
				}
			} else {
				layoutStyles.set(child, { ...cell, ...placeLabel(rect, box) });
			}
		}
	}
}

// Retain the identity of labels so they can move if a download fails.
// The browser resolves grid columns to pixels. Remember the two-column
// layout while the live message is still available. Keep successful images
// beside their descriptions and leave ordinary columns and tables alone.
export function rememberImageLayout(layout, target, style) {
	if (layout?.[ON_PHOTO]) {
		photoLabels.add(target);
	}
	if (!/flex|grid/.test(style.display)) {
		return;
	}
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

// Move a floating credit into the text flow beside a notice. Stop at
// captions, table cells and neighboring pictures, which have their own size.
export function collapseEmptyFrame(target) {
	let frame = target;
	while (frame.parentElement?.matches(FRAME) && !hasDirectText(frame.parentElement)) {
		const siblings = Array.from(frame.parentElement.children).filter(node => node != frame);
		if (siblings.some(node => !photoLabels.has(node))) {
			break;
		}
		for (const label of siblings) {
			label.style.cssText = "position:static;display:block;width:auto;height:auto;min-height:0;max-width:100%";
		}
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
