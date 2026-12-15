// SPDX-License-Identifier: AGPL-3.0-or-later
// ChatGPT uses the same HTML controls for the contents of a prompt and for
// actions on a reply. Keep their visible contents without carrying over actions.

export const TURN = "[data-turn-key],[data-content-search-turn-key],[data-talvt-turn-state]";
const ACTIONS = "[data-message-content-controls],[role='toolbar'],.turn-action-controls,[data-testid$='turn-action-button']";
const REFERENCE = "[data-prompt-link-label],[data-prompt-link-href]";
export const FAVICON = "[data-d-component='favicon'],[data-w-component='favicon'],[data-testid*='favicon' i],[data-user-message-file-icon]";
const CITATION = "[data-testid='webpage-citation-pill']";
const FILE = "[data-attachment-id],[data-file-id],[data-testid='attachment-card'],[data-testid='file-attachment'],[class~='group/file-tile']";
const POPOVER = "[data-d-component='popover-trigger'],[data-w-component='popover-trigger']";
const BADGE = "[data-d-component='badge'],[data-w-component='badge'],[data-pill]";
const BUTTON = "button,[role='button'],[aria-haspopup],[aria-expanded],[popovertarget]," + POPOVER;
const DECORATIVE = "[role='presentation'],[role='none'],[aria-hidden='true']";
export const CONTROL = [
	REFERENCE, POPOVER, "button", "input", "select", "textarea", "summary", "label", "[role='button']", "[role='checkbox']",
	"[role='switch']", "[role='radio']", "[role='tab']", "[role='combobox']", "[role='textbox']",
	"[role='slider']", "[role='menuitem']", "[role='option']", "[aria-haspopup]", "[aria-expanded]", "[popovertarget]"
].join(",");
const GROUP = "form,details,nav,dialog,[role='navigation'],[role='menu'],[role='listbox'],[role='tablist']," + ACTIONS;
const ADJACENT = CONTROL + "," + ACTIONS;
const OUTSIDE_MESSAGE = "aside,nav,form,dialog,[role='navigation'],[role='dialog'],[contenteditable='true'],textarea,#prompt-textarea";

// Older citations put the name and web address in the button's accessible
// label. Their only visible contents may be an unmarked picture and a name.
// A button that opens a photograph has no source name beside the picture.
export function isReferenceButton(source) {
	if (source.matches(REFERENCE)) {
		return true;
	}
	if (!source.matches(BUTTON)) {
		return false;
	}
	return !!(source.closest(CITATION) || source.querySelector(BADGE + "," + FAVICON) ||
		source.textContent.trim() && (source.matches(POPOVER) || /(?:^|[\s,])https?:\/\/\S+/i.test(source.getAttribute("aria-label"))));
}

// Check each occurrence before deciding whether to wait for an image. An
// illustration elsewhere in the conversation can have the same address.
export function isReferenceIcon(node) {
	if (node.closest(FAVICON + "," + REFERENCE)) {
		return true;
	}
	const button = node.closest(BUTTON);
	if (button && (isReferenceButton(button) || button.closest(ACTIONS) || button.textContent.trim() && node.closest(DECORATIVE))) {
		return true;
	}
	// In an ordinary citation link a picture with its own description can
	// illustrate the reply. Keep it separate from decorative source icons.
	return !!node.closest(CITATION) && !(node.localName == "img" && node.alt.trim() &&
		!node.matches(DECORATIVE + ",[draggable='false']"));
}

// A failed icon can leave an empty image component in the reference. Require
// an explicit marker and count a nested placeholder only once.
export function isEmptyReferenceIcon(source, target) {
	return source.matches("div,span") && (source.matches(FAVICON) ||
		source.matches("[role='img'],[data-d-component='image'],[data-w-component='image']") && isReferenceIcon(source)) &&
		!target.querySelector("img,svg,canvas,[data-chatgpt-icon]") && !target.textContent.trim();
}

// Keep links to attached files distinct from the words a writer typed or
// pasted into the prompt. A literal URL may be the entire prompt.
export function isPromptLink(source) {
	return source.matches("a,[role='link']") && !source.closest(FILE + ",[data-message-author-role='assistant']");
}

export function restorePromptLabel(source, target) {
	if (!source.matches(REFERENCE)) {
		return;
	}
	const label = source.getAttribute("data-prompt-link-label") || source.getAttribute("aria-label");
	if (!label) {
		return;
	}
	// The title inside a decorative SVG is not a visible link label.
	const text = [];
	function collectText(node) {
		if (node.nodeType == 3 && node.data.trim()) {
			text.push(node);
		} else if (node.nodeType == 1 && node.localName != "svg") {
			node.childNodes.forEach(collectText);
		}
	}
	collectText(target);
	if (!text.length) {
		target.append(label);
	} else if (text.length == 1 && source.hasAttribute("data-prompt-link-label")) {
		const shortened = /^(.+?)(?:…|\.\.\.)(.*)$/.exec(text[0].data.trim());
		if (shortened && label.startsWith(shortened[1]) && label.endsWith(shortened[2])) {
			text[0].data = text[0].data.replace(shortened[0], () => label);
		}
	}
}

// A prompt reference is part of the message even if ChatGPT wraps it in
// controls that it omits from its own Copy command.
export function isActionArea(source, prompt) {
	if (source.matches(ACTIONS) || source.matches("[data-markdown-copy='exclude']") && source.querySelector(CONTROL)) {
		return !source.matches(REFERENCE) && !source.querySelector(REFERENCE) &&
			!(prompt && !source.matches(ACTIONS) && source.querySelector("a,[role='link']"));
	}
	return false;
}

// Some timelines put the disclosure between the prompt and answer and the
// action bar after the answer. Neither belongs to the page header or composer.
// Assign each such block once, even when both messages share the same turn.
export function adjacentControls(node, unitSelector) {
	const turn = node.closest(TURN);
	const before = [], after = [];
	if (turn && turn != node) {
		let previous, waiting = [];
		visit(turn);
		if (previous == node) {
			after.push(...waiting);
		}
		function visit(container) {
			for (const child of container.children) {
				if (child.matches(OUTSIDE_MESSAGE)) {
					continue;
				}
				if (child.matches(unitSelector)) {
					if (child == node) {
						before.push(...waiting);
					}
					waiting = [];
					previous = child;
				} else if (child.querySelector(unitSelector) || !child.matches(ADJACENT) && child.querySelector(ADJACENT)) {
					// Collect only the controls. Their wrapper may also contain
					// unrelated text or an unsent draft.
					visit(child);
				} else if (child.matches(ADJACENT)) {
					if (child.matches(ACTIONS) && previous) {
						if (previous == node) {
							after.push(child);
						}
					} else {
						waiting.push(child);
					}
				}
			}
		}
	}
	return { before, after };
}

export function controlKind(source) {
	if (source.matches(CONTROL) || source.localName == "a" && source.querySelector(CONTROL)) {
		return "control";
	}
	if (source.matches(GROUP)) {
		return "group";
	}
}

// Use a fresh element rather than disabling the live one. Firefox styles
// disabled buttons differently and a cloned form can still be submitted.
export function staticControl(source, archive, group) {
	const name = source.localName;
	const nativeField = name == "input" && ["checkbox", "radio", "range", "color"].includes(source.type);
	const target = archive.createElement(nativeField ? "input" : group ? "div" : "span");
	for (const attribute of ["id", "lang", "dir", "title", "aria-label"]) {
		if (source.hasAttribute(attribute)) {
			target.setAttribute(attribute, source.getAttribute(attribute));
		}
	}
	if (nativeField) {
		// Let Firefox paint the indicator. SingleFile rebuilds the state from
		// its own capture attributes when processing a preassembled document.
		target.type = source.type;
		target.inert = true;
		if (source.type == "checkbox" || source.type == "radio") {
			target.toggleAttribute("checked", source.checked);
			target.setAttribute("data-single-file-input-checked", source.checked);
		} else {
			for (const attribute of ["min", "max", "step"]) {
				if (source.hasAttribute(attribute)) {
					target.setAttribute(attribute, source.getAttribute(attribute));
				}
			}
			target.setAttribute("value", source.value);
			target.setAttribute("data-single-file-input-value", source.value);
		}
	} else if (name == "input" || name == "textarea") {
		if (source.type == "password") {
			target.textContent = "•".repeat(Math.min(source.value.length, 12));
		} else if (source.type == "file") {
			target.textContent = source.getAttribute("aria-label") || "";
		} else if (source.type == "image") {
			const image = archive.createElement("img");
			if (/^(https?:|blob:|data:image\/)/i.test(source.src)) {
				image.src = source.src;
			}
			image.alt = source.alt;
			target.append(image);
		} else {
			target.textContent = source.value || source.placeholder;
		}
	} else if (name == "select") {
		target.textContent = Array.from(source.selectedOptions, option => option.label).join(", ");
	}
	return target;
}

// ChatGPT can put a link preview around a real hyperlink, or make the
// preview part of the link label. Only preserve the anchor's own address.
// The preview, prompt references and commands such as Share stay inactive.
export function isReplyLink(source, turn) {
	if (!source.matches("a[href]") || !source.getAttribute("href").trim() || !turn.contains(source) ||
		source.matches("[role]:not([role='link'])") || source.closest(GROUP + "," + REFERENCE + ",[data-user-message-bubble]")) {
		return false;
	}
	const preview = POPOVER + ",[aria-haspopup='dialog']";
	for (let element = source; element && element != turn; element = element.parentElement) {
		if (element.matches(CONTROL) && !element.matches(preview)) {
			return false;
		}
	}
	return Array.from(source.querySelectorAll(CONTROL)).every(child => child.matches(preview));
}
