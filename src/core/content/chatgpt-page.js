// SPDX-License-Identifier: AGPL-3.0-or-later
// Check the same address and message layout before showing the
// preparation panel and before the collector starts reading the conversation.
/* global URL */

import { browserName } from "./chatgpt-browser.js";
import { describe } from "./chatgpt-order.js";

export const TIMELINE = "[data-app-action-timeline-scroll]";
const SEARCH_UNITS = "[data-content-search-unit-key],[data-chatgpt-search-unit-key],[data-chatgpt-search-message-ids]";
export const UNITS = [
	SEARCH_UNITS,
	"[data-testid^='conversation-turn-']", "[data-turn-id][data-turn]", "li[data-message-role]", "[data-message-author-role]",
	"[data-user-message-bubble]", "[data-response-body]", "[data-assistant-markdown]"
].join(",");

export function canCaptureConversation(options, address) {
	return !options.selected && !options.frameId && !options.selectedElementsSelector && !options.saveRawPage &&
		!!browserName && !!chatGPTAddress(address);
}

function chatGPTAddress(value) {
	try {
		const url = new URL(value);
		if (url.protocol == "https:" && ["chatgpt.com", "chat.openai.com"].includes(url.hostname)) {
			return url;
		}
	} catch { /* The tab may not have an address yet. */ }
}

// A project chat can open at /c/id after a redirect. A shared link has
// its own identifier and must never be confused with a private chat.
export function conversationKey(value) {
	const url = chatGPTAddress(value);
	const match = url && /^\/(?:g\/[^/]+\/)?(c|uc|share)\/([^/]+)\/?$/.exec(url.pathname);
	if (match && (match[1] == "c" || !url.pathname.startsWith("/g/"))) {
		return match[1] + "/" + match[2];
	}
}

export function isChatGPTConversation(value, doc) {
	try {
		const url = chatGPTAddress(value);
		if (!url) {
			return false;
		}
		if (conversationKey(value)) {
			return true;
		}
		if (doc && /^\/(?:g\/[^/]+\/?)?$/.test(url.pathname)) {
			const root = conversationRoot(doc);
			return root != doc.body && getNodes(root).some(node => node.matches(UNITS) && isDisplayed(node) && (describe(node).key || node.textContent.trim()));
		}
		return false;
	} catch {
		return false;
	}
}

export function isDisplayed(element) {
	return !element.closest("[hidden],[inert],[aria-hidden='true']") && element.getClientRects().length > 0 &&
		element.ownerDocument.defaultView.getComputedStyle(element).visibility == "visible";
}

export function conversationRoot(doc) {
	const mains = Array.from(doc.querySelectorAll("main,[role='main']")).filter(isDisplayed);
	const main = mains.find(node => node.matches("[data-slot='conversation']")) || mains[0] || doc.body;
	const timelines = Array.from(main.querySelectorAll(TIMELINE)).filter(isDisplayed);
	return timelines.find(node => node.getAttribute("role") == "region") || timelines[0] ||
		Array.from(main.querySelectorAll("ol[data-conversation-transcript]")).find(isDisplayed) || main;
}

export function getNodes(root) {
	if (root.matches("ol[data-conversation-transcript]")) {
		return Array.from(root.children).filter(node => node.matches("li") && (node.matches(UNITS) || node.querySelector(UNITS)));
	}
	const units = Array.from(root.querySelectorAll(UNITS)).filter(node =>
		!node.parentElement.closest(UNITS) && !node.closest("aside,nav,form,dialog,[role='navigation'],[role='dialog']"));
	// A virtualizer can reserve a turn before it inserts the prompt or answer units.
	for (const shell of root.querySelectorAll("[data-turn-key]")) {
		if (!shell.matches(UNITS) && !shell.parentElement.closest(UNITS) && !shell.querySelector(UNITS) &&
			!shell.closest("aside,nav,form,dialog,[role='navigation'],[role='dialog']")) {
			units.push(shell);
		}
	}
	// A turn wrapper can itself match an older message selector. When it
	// encloses separate search units, read each one, without counting its
	// nested text and controls as additional messages.
	return units.flatMap(node => {
		if (node.hasAttribute("data-turn-key") && !node.matches(SEARCH_UNITS)) {
			const children = Array.from(node.querySelectorAll(SEARCH_UNITS)).filter(child =>
				!child.parentElement.closest(SEARCH_UNITS) && !child.closest("aside,nav,form,dialog,[role='navigation'],[role='dialog']"));
			if (children.length > 1) {
				return children;
			}
		}
		return node;
	});
}
