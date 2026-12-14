// SPDX-License-Identifier: AGPL-3.0-or-later
// Llaquetian Get Single File, 2026-12-01.
/* global document, URL */

import { copyTabIcon, finishCitationIcons, newArchive, snapshot } from "./chatgpt-appearance.js";
import { adjacentControls, TURN } from "./chatgpt-controls.js";
import { earlierMessage, findHistoryFailure, historyNoticeChanged } from "./chatgpt-history.js";
import { describe, rowIdentities, analyzeOrder, confirmOrder, missingTurns, reviewPositions } from "./chatgpt-order.js";

import { conversationVisualizations } from "./chatgpt-visualizations.js";
import { replyMediaLoading } from "./chatgpt-generated-images.js";

const TIMELINE = "[data-app-action-timeline-scroll]";
const SEARCH_UNITS = "[data-content-search-unit-key],[data-chatgpt-search-unit-key],[data-chatgpt-search-message-ids]";
const UNITS = [
	SEARCH_UNITS,
	"[data-testid^='conversation-turn-']", "[data-turn-id][data-turn]", "li[data-message-role]", "[data-message-author-role]",
	"[data-user-message-bubble]", "[data-response-body]", "[data-assistant-markdown]"
].join(",");
const STREAMING = [
	"[data-testid='stop-button']", "[data-testid='stop-generating-button']", "[data-talvt-turn-state='streaming']",
	"[data-message-streaming='true']", "[data-is-streaming='true']"
].join(",");
const EDGE_WAIT = 8500; // Older history can arrive in batches several seconds apart, without a loading marker.
const HISTORY_RETRY_DELAYS = [1000, 2000, 4000];
const READY_WAIT = 15000;
const REPEATED_EMPTY_WAIT = 4500;
// A reply's text can be fully rendered before the page inserts even an empty
// widget host. Give newly exposed reply content time in the viewport before
// leaving it. Once the conversation shows a widget, revisit earlier quick reads.
const EARLY_REPLY_WAIT = 5200;
const SIBLING_DISCOVERY_WAIT = 4800;
const EMPTY_REGION_WAIT = 12000;
const MAX_DISCOVERY_WAIT = 30000;
const TEXT_DISCOVERY_WAIT = 550;
const WIDGET_PENDING_WAIT = 45000;
const NO_PROGRESS_LIMIT = 60 * 60 * 1000;
const UNFINISHED = "[aria-busy='true'],[data-message-complete='false'],[data-is-streaming='true'],[data-message-streaming='true'],[data-talvt-turn-state='streaming']";

export function isChatGPTConversation(value, doc) {
	try {
		const url = new URL(value);
		if (url.protocol != "https:" || !["chatgpt.com", "chat.openai.com"].includes(url.hostname)) {
			return false;
		}
		if (/^\/(?:(?:uc|c|share)\/[^/]+|g\/[^/]+\/c\/[^/]+)\/?$/.test(url.pathname)) {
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

function isDisplayed(element) {
	return !element.closest("[hidden],[inert],[aria-hidden='true']") && element.getClientRects().length > 0 &&
		element.ownerDocument.defaultView.getComputedStyle(element).visibility == "visible";
}

function conversationRoot(doc) {
	const mains = Array.from(doc.querySelectorAll("main,[role='main']")).filter(isDisplayed);
	const main = mains.find(node => node.matches("[data-slot='conversation']")) || mains[0] || doc.body;
	const timelines = Array.from(main.querySelectorAll(TIMELINE)).filter(isDisplayed);
	return timelines.find(node => node.getAttribute("role") == "region") || timelines[0] ||
		Array.from(main.querySelectorAll("ol[data-conversation-transcript]")).find(isDisplayed) || main;
}

function getNodes(root) {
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

function getScroller(doc, root, first) {
	let fallback;
	for (let node = first.parentElement; node; node = node.parentElement) {
		const overflow = doc.defaultView.getComputedStyle(node).overflowY;
		if (node.clientHeight && (node.matches(TIMELINE) || /^(auto|scroll|overlay)$/.test(overflow))) {
			fallback ||= node;
			if (node.scrollHeight > node.clientHeight + 1) {
				return node;
			}
		}
	}
	const page = doc.scrollingElement;
	return page.scrollHeight > page.clientHeight + 1 ? page : fallback || (root.matches(TIMELINE) ? root : page);
}

function scrollView(doc, element) {
	const reversed = doc.defaultView.getComputedStyle(element).flexDirection == "column-reverse" || element.scrollTop < 0;
	return {
		get size() { return element.clientHeight; },
		get max() { return Math.max(0, element.scrollHeight - element.clientHeight); },
		get position() { return Math.max(0, Math.min(this.max, element.scrollTop + (reversed ? this.max : 0))); },
		get top() { return element == doc.scrollingElement ? 0 : element.getBoundingClientRect().top + element.clientTop; },
		move(position) {
			element.scrollTo({ top: position - (reversed ? this.max : 0), behavior: "instant" });
		}
	};
}

function visibleEntries(root, view) {
	const top = view.top, size = view.size, margin = size / 4;
	const entries = [];
	for (const node of getNodes(root)) {
		if (!isDisplayed(node)) {
			continue;
		}
		const rect = node.getBoundingClientRect();
		const offset = rect.top - top;
		if (rect.bottom >= top - margin && offset <= size + margin) {
			entries.push({ ...describe(node), offset, position: view.position + offset, onScreen: rect.bottom > top && offset < size });
		}
	}
	return entries.sort((a, b) => a.offset - b.offset);
}

function covers(bands, first, last) {
	return bands.some(([start, end]) => start <= first + 2 && end >= last - 2);
}

function rememberBand(bands, first, last) {
	for (let i = bands.length - 1; i >= 0; i--) {
		const [start, end] = bands[i];
		if (end + 2 >= first && start <= last + 2) {
			first = Math.min(first, start);
			last = Math.max(last, end);
			bands.splice(i, 1);
		}
	}
	bands.push([first, last]);
}

const REPLY_BODY = "[data-response-body],[data-assistant-markdown],[data-markdown-text-style],.markdown,[data-message-author-role='assistant']";

function authoredBounds(node, fallback, includeLayout = false) {
	// Turn containers can have a minimum height of an entire screen beneath
	// one line of text. Put the discovery opportunity on the reply itself.
	const elements = node.matches(REPLY_BODY) ? [node] : Array.from(node.querySelectorAll(REPLY_BODY));
	// Keep margins and reservations inside the message, along with any widget
	// mounted beside the authored body. The outer turn alone may have a screen
	// of trailing whitespace after a fully captured answer.
	if (includeLayout) {
		elements.push(...node.children);
	}
	const range = node.ownerDocument.createRange();
	let top = Infinity, bottom = -Infinity;
	for (const element of elements) {
		range.selectNodeContents(element);
		const boxes = [range.getBoundingClientRect()];
		if (includeLayout) {
			boxes.push(element.getBoundingClientRect());
		}
		for (const rect of boxes) {
			if (rect.height && rect.width) {
				top = Math.min(top, rect.top);
				bottom = Math.max(bottom, rect.bottom);
			}
		}
	}
	return top < bottom ? { top, bottom } : fallback;
}

// Work in reply-relative coordinates. One long reply can contain many screens
// of prose and widgets, and a virtualizer can disconnect it between scrolls.
function discoverReply(entry, row, view, dwell, seen, now, started, stableSince, knownGraphic) {
	const rect = entry.node.getBoundingClientRect();
	const top = Math.max(view.top, 0), bottom = Math.min(view.top + view.size, entry.node.ownerDocument.defaultView.innerHeight);
	const margin = Math.min(72, (bottom - top) * 0.14);
	const low = top + (view.position <= 2 ? 0 : margin);
	const high = bottom - (view.max - view.position <= 2 ? 0 : margin);
	const quick = dwell == TEXT_DISCOVERY_WAIT || dwell == EARLY_REPLY_WAIT;
	const bands = quick ? row.quick : row.checked;
	const area = quick || knownGraphic ? authoredBounds(entry.node, rect, !quick) : rect;
	let first = Math.max(area.top, low) - rect.top, last = Math.min(area.bottom, high) - rect.top;
	if (last <= first || covers(row.checked, first, last) || covers(bands, first, last)) {
		return {};
	}
	if (quick && area.bottom - area.top <= (high - low) / 2) {
		const center = (area.top + area.bottom) / 2;
		if (center < low || center > high) {
			return {}; // With overlapping steps this point reaches the clear window on another visit.
		}
		first = area.top - rect.top;
		last = area.bottom - rect.top;
	}
	// An incoming, short answer can be shown in full. Stop where its center is
	// visible instead of spending its one opportunity on a sliver at the edge.
	if (!quick && area.bottom - area.top <= high - low && area.bottom > high && view.max - view.position > 2) {
		return { nextOffset: Math.max(1, Math.ceil((area.top + area.bottom - low - high) / 2)) };
	}
	let visit = seen.get(entry.key);
	if (!visit || visit.node != entry.node || Math.abs(visit.position - view.position) > 2) {
		visit = { node: entry.node, position: view.position, at: visit ? now : stableSince };
		seen.set(entry.key, visit);
	}
	// Replacing a whole row restarts an intersection observer's dwell timer.
	// Bound pathological lists which replace their children continuously.
	if (now - visit.at < dwell && now - started < dwell * 2) {
		return { waiting: true };
	}
	rememberBand(bands, first, last);
	return { inspected: true };
}

function hasAuthoredGap(node, top, bottom, gaps) {
	// Some lazy widgets reserve a band using only margins on the adjacent prose.
	// A gap earns more discovery time, without being counted as a visualization.
	const blocks = "p,pre,h1,h2,h3,h4,h5,h6,blockquote";
	for (const block of node.querySelectorAll(blocks)) {
		const previous = block.previousElementSibling;
		if (previous?.matches(blocks)) {
			const first = previous.getBoundingClientRect(), last = block.getBoundingClientRect();
			if (first.width && last.width && Math.min(last.top, bottom) - Math.max(first.bottom, top) >= 64) {
				if (!gaps) {
					return true;
				}
				gaps.push({ after: previous.textContent, before: block.textContent, height: last.top - first.bottom,
					blockNumber: Array.prototype.indexOf.call(block.parentElement.children, block), top: first.bottom });
			}
		}
	}
	return !!gaps?.length;
}

function pendingWidgetVisible(marker, turn, top, bottom) {
	const rect = marker.getBoundingClientRect();
	if (rect.height && rect.width) {
		return Math.min(bottom, rect.bottom) - Math.max(top, rect.top) >= Math.min(rect.height / 2, (bottom - top) / 3);
	}
	// The page deliberately gives some pending widgets a *hidden* sentinel.
	// Locate its insertion point between neighboring rendered elements. A
	// marker several screens below the reader should wait when we reach it.
	for (let branch = marker; branch && branch != turn; branch = branch.parentElement) {
		for (const previous of [true, false]) {
			const sibling = previous ? "previousElementSibling" : "nextElementSibling";
			for (let other = branch[sibling]; other; other = other[sibling]) {
				const box = other.getBoundingClientRect();
				if (box.width && box.height) {
					const y = previous ? box.bottom : box.top;
					return y >= top && y <= bottom;
				}
			}
		}
	}
	const row = turn.getBoundingClientRect();
	return row.top < bottom && row.bottom > top;
}

async function orderedMessages(records, ordinals, warn, debug) {
	const gaps = missingTurns(ordinals);
	if (gaps.length) {
		const examples = gaps.slice(0, 5).map(([first, last]) => first == last ? first : first + "–" + last);
		await warn("numbered", "ChatGPT did not display some numbered turns (" + examples.join(", ") + (gaps.length > 5 ? ", …" : "") + "). The archive includes the turns it displayed.");
	}
	const { ordered, gaps: uncertain, conflicts } = analyzeOrder(records);
	for (const [kind, groups, message] of [
		["order-conflict", conflicts, "The extension recorded conflicting orders for some messages. The archive uses turn numbers and displayed positions where the order is uncertain."],
		["order", uncertain, "The extension could not see enough messages together to confirm their order. The archive uses displayed positions where the order is uncertain."]
	]) {
		if (groups.length) {
			await warn(kind, message, debug && { occurrence: kind, related: groups.flat(),
				details: { groups, proposedOrder: ordered.map(record => record.key) } });
		}
	}
	return ordered;
}

class CaptureInterrupted extends Error {}

function appendWarnings(archive, warnings, historyWarning) {
	if (historyWarning) {
		const notice = archive.createElement("div");
		notice.setAttribute("data-chatgpt-history-warning", "");
		notice.setAttribute("role", "alert");
		notice.style.cssText = "box-sizing:border-box;max-width:50rem;margin:1rem auto;padding:1rem;border:2px solid #b42318;border-radius:.5rem;background:#fff2f0;color:#7a1710;font:600 1rem/1.5 system-ui,sans-serif";
		notice.textContent = historyWarning;
		archive.body.prepend(notice);
	}
	if (warnings.length) {
		const footer = archive.createElement("footer");
		footer.setAttribute("data-capture-warnings", "");
		footer.setAttribute("aria-label", "Capture notes");
		footer.style.cssText = "max-width:50rem;margin:2rem auto 1rem;padding:1rem;border-block-start:1px solid currentColor;font-size:.875rem";
		const heading = archive.createElement("h2");
		heading.textContent = "Capture notes";
		heading.style.cssText = "margin:0;font-size:1em";
		const list = archive.createElement("ul");
		for (const message of warnings) {
			const item = archive.createElement("li");
			item.textContent = message;
			list.append(item);
		}
		footer.append(heading, list);
		archive.body.append(footer);
	}
}

function unfinishedMessage(node) {
	if (node.matches(UNFINISHED)) {
		return true;
	}
	// ChatGPT also puts aria-busy on icons in feedback buttons. Only a message
	// or its content container can declare that an otherwise readable turn is unfinished.
	return Array.from(node.querySelectorAll(UNFINISHED)).some(element => element.matches(
		"[data-message-author-role],[data-message-role],[data-response-body],[data-assistant-markdown],[data-user-message-bubble],[data-turn]"
	) && !element.closest("button,[role='button'],[role='toolbar'],[data-message-content-controls]") && isDisplayed(element));
}

// If an unusual rendered element cannot be copied, retain any readable text safely.
// The failed visual snapshot must not discard the other messages in the conversation.
function plainSnapshot(entry, archive) {
	const doc = entry.node.ownerDocument;
	const omit = "script,style,noscript,template,textarea,select,dialog:not([open]),[hidden],.sr-only,[data-message-attribution]";
	const walker = doc.createTreeWalker(entry.node, doc.defaultView.NodeFilter.SHOW_TEXT);
	const range = doc.createRange();
	let text = "", group;
	for (let source = walker.nextNode(); source; source = walker.nextNode()) {
		const parent = source.parentElement;
		range.selectNodeContents(source);
		if (!parent.closest(omit) && range.getClientRects().length && doc.defaultView.getComputedStyle(parent).visibility == "visible") {
			const block = parent.closest("p,div,li,pre,h1,h2,h3,h4,h5,h6,blockquote,tr");
			text += (text && block != group ? "\n" : "") + source.data;
			group = block;
		}
	}
	text = text.trim();
	if (text) {
		const article = archive.createElement("article");
		article.setAttribute("data-message-author-role", entry.role);
		article.setAttribute("aria-label", { user: "You", assistant: "ChatGPT" }[entry.role] || entry.role);
		if (entry.testId) {
			article.setAttribute("data-testid", entry.testId);
		}
		if (entry.identity) {
			article.setAttribute("data-message-id", entry.identity);
		}
		article.style.whiteSpace = "pre-wrap";
		article.textContent = text;
		return { article, textLength: text.length, mediaCount: 0, plainText: true };
	}
}

export async function collectChatGPTConversation({ doc = document, signal, onProgress, onVisualProgress, onPhase, onWarning, waitIfPaused, captureRegion, captureSurface, imageByteLimit = Infinity, tabIconByteLimit = 0, debug } = {}) {
	const url = new URL(doc.location.href), win = doc.defaultView;
	const wallTime = () => win.performance.now();
	let pausedTime = 0, lastMutation = 0, phase;
	const now = () => wallTime() - pausedTime;
	const started = now();
	let lastProgressAt = started, furthest = -1;
	const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
	const warnings = new Map(), announced = new Set();
	let debugPauses = 0, pauseStarted;
	async function debugStop(key, message, evidence) {
		if (!debugPauses++) {
			pauseStarted = wallTime();
		}
		try {
			await debug.stop(key, message, evidence);
		} finally {
			if (!--debugPauses) {
				pausedTime += wallTime() - pauseStarted;
			}
			lastMutation = Math.min(lastMutation, now());
		}
	}
	async function announce(key, message, evidence) {
		if (debug && key != "visual-delay") {
			await debugStop(key, message, { ...evidence, occurrence: evidence?.occurrence || key + "/" + (evidence?.entry?.key || "conversation") });
		}
		if (!announced.has(key)) {
			announced.add(key);
			onWarning?.(message, key);
		}
	}
	async function warn(key, message, evidence) {
		warnings.set(key, message);
		await announce(key, message, evidence);
	}
	let reportedAttempt;
	function reportPhase(value, attempt) {
		if (phase != value || reportedAttempt != attempt) {
			phase = value;
			reportedAttempt = attempt;
			if (debug) {
				debug.phase = value;
			}
			onPhase?.(value, attempt, attempt && HISTORY_RETRY_DELAYS.length);
		}
	}

	let root, scroller, conversationId;
	function activeConversationId() {
		const owner = root.closest("[data-conversation-id]") || root.querySelector("[data-web-mobile-conversation][data-conversation-id]");
		return owner?.getAttribute("data-conversation-id");
	}
	function sameConversation() {
		if (doc.location.pathname != url.pathname || doc.location.origin != url.origin || doc.location.search != url.search ||
			root && !root.isConnected || scroller && !scroller.isConnected) {
			return false;
		}
		const current = root && activeConversationId();
		conversationId ||= current;
		return !conversationId || conversationId == current;
	}
	function check() {
		signal?.throwIfAborted();
		if (!sameConversation()) {
			throw new CaptureInterrupted("The ChatGPT conversation changed or its message list was replaced during capture. Only messages already read from the original conversation could be saved.");
		}
		if (doc.hidden) {
			throw new CaptureInterrupted("The ChatGPT tab stopped being visible. Only messages rendered before the tab was hidden could be saved.");
		}
		if (now() - lastProgressAt > NO_PROGRESS_LIMIT) {
			throw new CaptureInterrupted("ChatGPT went one hour without revealing another message or a new part of the conversation. The archive includes the messages reached.");
		}
	}
	async function checkpoint() {
		signal?.throwIfAborted();
		const before = wallTime();
		const resume = waitIfPaused?.(signal);
		if (resume) {
			await resume;
			pausedTime += wallTime() - before;
			lastMutation = Math.min(lastMutation, now());
		}
		check();
	}
	function generating() {
		return Array.from(doc.querySelectorAll(STREAMING)).some(isDisplayed);
	}
	const streamWarning = "ChatGPT was still responding during capture. The last response may be incomplete.";
	let streaming = false;
	async function checkGeneration() {
		streaming = generating();
		if (streaming) {
			await announce("streaming", streamWarning);
		}
	}

	reportPhase("seeking");
	onProgress?.(0);
	let first;
	while (!first) {
		await checkpoint();
		root = conversationRoot(doc);
		first = getNodes(root).find(isDisplayed);
		if (!first) {
			if (now() - started > READY_WAIT) {
				throw new Error("No recognized ChatGPT messages appeared. Open a conversation and wait for its messages to load.");
			}
			await wait(200);
		}
	}
	scroller = getScroller(doc, root, first);
	conversationId = activeConversationId();
	const view = scrollView(doc, scroller);
	const originalRaw = scroller.scrollTop, originallyAtEnd = view.max - view.position <= 2;
	const identify = rowIdentities(debug);
	let historyFailure, historyAttempts = 0, historyVisits = 0;
	const historyReports = [];
	const readWindow = () => {
		const entries = identify(visibleEntries(root, view));
		debug?.recordWindow(entries, view.position);
		// In a virtualized transcript the former first message may be several
		// screens away. Keep looking for the overlap as we scroll back down.
		if (historyFailure?.verifying) {
			confirmEarlierMessages(entries);
		}
		return entries;
	};
	const initialEntries = readWindow().filter(entry => entry.onScreen);
	const origin = initialEntries.find(entry => entry.key);
	const records = new Map(), blobs = new Map(), scanned = new WeakMap();
	const pending = new Map(), reservedShells = new Map(), furniture = new Set(), ordinals = new Set();
	const waitingForUploads = new Map(), delayedReplyImages = new Set();
	let sawPermanentEmpty = false, checkingOrder = false, orderReview;
	const archive = newArchive(doc, first, imageByteLimit);
	const tabIconReady = tabIconByteLimit > 0 && copyTabIcon(doc, archive, signal, tabIconByteLimit);
	const visuals = conversationVisualizations(doc, captureRegion, now, signal, captureSurface, debug && debugStop);
	const replyViews = new Map(), firstReplies = new Set();
	let sawVisualization = false, reportedVisuals, recovery = false, observedWait = EMPTY_REGION_WAIT, settledAt = now();
	if (debug) {
		debug.readState = () => ({ scrollPosition: view.position, scrollHeight: view.max + view.size, viewportHeight: view.size,
			startingScrollPosition: originalRaw, history: historyReports, recovery, orderReview, pendingMessages: Array.from(pending.keys()),
			picturesStillLoadingIn: Array.from(delayedReplyImages), visualizations: visuals.counts(), captureNotes: Array.from(warnings.values()),
			messagesCollected: Array.from(records.values(), item => ({ key: item.key, role: item.article.getAttribute("aria-label"),
				numberedTurn: item.ordinal, turnId: item.turnId, messageId: item.messageId, position: item.position, followingMessages: Array.from(item.next),
				savedHTML: item.article.outerHTML })) });
	}
	function reportVisuals() {
		const counts = visuals.counts();
		if (counts.captured != reportedVisuals?.captured || counts.detected != reportedVisuals?.detected) {
			reportedVisuals = counts;
			onVisualProgress?.(counts.captured, counts.detected);
		}
		return counts;
	}
	function invalidate(source) {
		lastMutation = now();
		let node = source.nodeType == 1 ? source : source.parentElement;
		// A toolbar or disclosure can arrive outside the message after we first read it.
		if (node && !node.closest(UNITS)) {
			const turn = node.closest(TURN);
			turn?.querySelectorAll(UNITS).forEach(unit => scanned.delete(unit));
		}
		while (node && node != root) {
			scanned.delete(node);
			node = node.parentElement;
		}
	}
	const observer = new win.MutationObserver(changes => changes.forEach(change => invalidate(change.target)));
	const mediaChanged = event => invalidate(event.target);
	root.addEventListener("load", mediaChanged, true);
	root.addEventListener("error", mediaChanged, true);
	observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true,
		attributeFilter: ["src", "srcset", "data-src", "href", "download", "aria-busy", "data-message-complete", "data-is-streaming", "data-message-streaming",
			"aria-label", "data-testid", "data-message-id", "data-turn-id", "data-turn", "data-content-search-unit-key", "data-chatgpt-search-unit-key",
			"data-chatgpt-search-message-ids", "data-chatgpt-selection-message-id", "data-accepted-prompt-id", "data-turn-key",
			"data-message-role", "data-message-author-role", "data-conversation-role", "data-talvt-turn-state", "data-image-status", "data-state", "data-markdown-media-loading",
			"data-visualization-frame-anchor", "data-response-widget-pending", "data-response-body", "data-internal-render-app-block-state", "inert",
			"hidden", "class", "alt", "title", "data-prompt-link-label", "aria-expanded", "checked", "open", "selected"] });

	async function settle(minimum = 130) {
		const start = now();
		do {
			await wait(65);
			await checkpoint();
		} while (now() - start < minimum || (now() - lastMutation < 100 && now() - start < 1200));
		settledAt = Math.max(start, lastMutation);
	}

	async function capture(waitForMessages = true) {
		const start = now();
		const visits = new Map();
		let reportedCount = records.size, capturedCount = visuals.counts().captured;
		while (true) {
			await checkpoint();
			await checkGeneration();
			const entries = readWindow(), sequence = [];
			// Validate the whole window before admitting any new rows from it. A branch
			// change can reuse an ordinal while replacing several neighboring messages.
			for (const entry of entries) {
				const previous = records.get(entry.key);
				if (entry.conflict) {
					const error = new CaptureInterrupted("ChatGPT changed message identities during capture. Only messages verified before the change are included.");
					if (debug) {
						error.evidence = { entry, related: entry.conflictingKeys || [entry.key], details: {
							comparison: previous?.turnId && previous.turnId != entry.turnId ? "Different turn identifiers for the same numbered turn." : "Different message identifiers for the same numbered turn.",
							previousTurnId: previous?.turnId, previousMessageId: previous?.messageId, currentTurnId: entry.turnId, currentMessageId: entry.messageId } };
					}
					throw error;
				}
			}
			const visibleHeight = Math.min(view.top + view.size, win.innerHeight) - Math.max(0, view.top);
			let waiting = false, waitingForVisuals = false, step = Math.max(1, Math.floor(visibleHeight * 0.55));
			for (const entry of entries) {
				const { node, key, ordinal } = entry;
				if (debug && waitForMessages && entry.onScreen) {
					debug.beginMessage(key);
				}
				if (ordinal !== undefined) {
					ordinals.add(ordinal);
				}
				const { marks, projections, capturedStill, waiting: visualLoading, unavailable, nextOffset } = await visuals.read(entry, view, waitForMessages);
				await checkpoint();
				if (!node.isConnected) {
					waiting ||= now() - start < READY_WAIT;
					continue;
				}
				if (nextOffset > 0) {
					step = Math.min(step, nextOffset);
				}
				waiting ||= visualLoading;
				waitingForVisuals ||= visualLoading;
				if (unavailable) {
					await announce("visual-delay", "An inline visualization has not finished rendering. Capture is continuing with the rest of the conversation.");
				}
				const sentinels = node.querySelectorAll("[data-response-widget-pending]");
				sawVisualization ||= marks.size > 0 || sentinels.length > 0;
				if (entry.role == "assistant" || marks.size || sentinels.length || entry.role != "user" && node.querySelector(REPLY_BODY)) {
					let row = replyViews.get(key);
					if (!row) {
						row = { quick: [], checked: [] };
						replyViews.set(key, row);
					}
					row.position = entry.position;
					row.height = node.getBoundingClientRect().height;
					if (waitForMessages && entry.onScreen) {
						const top = Math.max(view.top, 0), bottom = Math.min(view.top + view.size, win.innerHeight);
						if (firstReplies.size < 3) {
							firstReplies.add(key);
						}
						if (sentinels.length) {
							row.pendingSince ||= new Map();
							for (const [index, marker] of sentinels.entries()) {
								if (pendingWidgetVisible(marker, node, top, bottom)) {
									if (!row.pendingSince.has(index)) {
										row.pendingSince.set(index, now());
									}
									if (now() - row.pendingSince.get(index) < (recovery ? WIDGET_PENDING_WAIT / 2 : WIDGET_PENDING_WAIT)) {
										waiting = waitingForVisuals = true;
									} else {
										row.widgetTimedOut = true;
										await announce("widget-delay", "ChatGPT still shows an inline widget as loading. Capture is continuing with the rest of the conversation.",
											{ entry, watch: true, occurrence: "widget:" + key + "/" + index, details: { widgetNumber: index + 1,
												waitedMilliseconds: now() - row.pendingSince.get(index), markerHTML: debug && marker.outerHTML } });
									}
								}
							}
						} else {
							row.pendingSince?.clear();
							row.widgetTimedOut = false;
						}
						const gaps = debug ? [] : undefined;
						let dwell = TEXT_DISCOVERY_WAIT;
						const gapVisible = (debug || !sawVisualization) && hasAuthoredGap(node, top, bottom, gaps);
						if (gapVisible || sawVisualization) {
							const visibleGraphic = Array.from(marks.keys()).some(element => {
								const rect = element.getBoundingClientRect();
								return Math.min(bottom, rect.bottom) - Math.max(top, rect.top) > Math.min(64, rect.height / 2);
							});
							dwell = visibleGraphic ? SIBLING_DISCOVERY_WAIT : observedWait;
						} else if (firstReplies.has(key)) {
							dwell = EARLY_REPLY_WAIT;
						}
						const discovery = discoverReply(entry, row, view, dwell, visits, now(), start, Math.max(settledAt, lastMutation), marks.size > 0 && !sentinels.length);
						if (discovery.inspected && gaps?.length && !sentinels.length) {
							for (const gap of gaps) {
								await debugStop("reserved-space", "A space between two parts of this reply stayed blank while the extension waited for a possible visualization.",
									{ entry, watch: true, occurrence: "gap:" + key + "/" + gap.blockNumber + "/" + gap.before, details: { ...gap, waitedMilliseconds: dwell } });
							}
						}
						waiting ||= discovery.waiting;
						waitingForVisuals ||= dwell > TEXT_DISCOVERY_WAIT && discovery.waiting;
						if (discovery.nextOffset > 0) {
							step = Math.min(step, discovery.nextOffset);
						}
					}
				}
				let busy = unfinishedMessage(node);
				let record = records.get(key);
				let state = scanned.get(node);
				// A CSS reveal can finish without a DOM mutation. Sample the final styles
				// when a still is accepted or a native-only graphic finishes its wait.
				const visualSettled = state?.visualLoading && !visualLoading && waitForMessages && entry.onScreen;
				if (capturedStill || visualSettled || state?.key != key || state.marks.size != marks.size || Array.from(marks).some(([target, index]) => state.marks.get(target) != index)) {
					debug?.remember(entry);
					state = { key, marks };
					scanned.set(node, state); // A change during an asynchronous snapshot must invalidate this entry.
					let copy;
					try {
						copy = await snapshot(entry, archive, blobs, signal, record, marks, projections, debug && ((message, source, error) =>
							debugStop("media-read", message, { entry, watch: true, occurrence: JSON.stringify(["media", key, source, message]),
								details: { source, exception: String(error), stack: error?.stack } })), adjacentControls(node, UNITS));
					} catch (error) {
						signal?.throwIfAborted();
						await announce("render", "A message could not be copied in its original format. Capture is continuing with the available content.",
							{ entry, details: { exception: String(error), stack: error.stack } });
						await checkpoint();
						copy = plainSnapshot(entry, archive);
					}
					await checkpoint(); // A blob read or a pause can outlive the original conversation.
					state.empty = !copy;
					if (copy) {
						if (copy.removedImages && !copy.textLength && !node.matches("[data-message-complete='false']") && !node.querySelector("[data-message-complete='false']")) {
							busy = false; // An image-only tombstone is a complete, readable turn.
						}
						if (copy.missingAttachments > copy.pendingAttachments) {
							await announce("image-loading", "An attached image could not be opened. Capture is continuing with the rest of the conversation.", { entry, watch: true });
						}
						furniture.delete(key);
						const shell = reservedShells.get(entry.turnKey);
						if (shell && shell != key) {
							pending.delete(shell);
							furniture.add(shell);
							reservedShells.delete(entry.turnKey);
						}
						if (!record) {
							record = { key, ordinal, busy, turnId: entry.turnId, messageId: entry.messageId, next: new Set(), ...copy };
							records.set(key, record);
							lastProgressAt = now();
						} else {
							record.ordinal ??= ordinal;
							record.turnId ||= entry.turnId;
							record.messageId ||= entry.messageId;
							if ((record.busy || !busy) && (!copy.plainText || record.plainText) && (record.busy && !busy || record.plainText && !copy.plainText ||
								copy.textLength >= record.textLength && (copy.mediaCount >= record.mediaCount || copy.removedImages > (record.removedImages || 0) ||
									(copy.removedImages || record.removedImages) && copy.textLength > record.textLength))) {
								Object.assign(record, copy, { busy, plainText: !!copy.plainText });
							}
						}
					}
				}
				if (visualLoading || visualSettled) {
					state.visualLoading = visualLoading;
				}
				if (record) {
					record.position = entry.position;
					record.height = node.getBoundingClientRect().height;
					sequence.push(key);
				}
				const loadingPictures = debug ? [] : undefined;
				const loadingImage = entry.onScreen && waitForMessages ? replyMediaLoading(node, view.top, view.top + view.size, loadingPictures) : undefined;
				if (loadingImage === false) {
					delayedReplyImages.delete(key);
				}
				if ((record?.pendingAttachments || loadingImage) && entry.onScreen && waitForMessages) {
					if (!waitingForUploads.has(key)) {
						waitingForUploads.set(key, now());
					}
					if (now() - waitingForUploads.get(key) < READY_WAIT) {
						waiting = true;
					} else if (loadingImage) {
						delayedReplyImages.add(key);
						await Promise.all((loadingPictures || [undefined]).map(picture =>
							announce("reply-image-loading", "A picture in a reply is still loading. The extension is saving the rest of the conversation.",
								{ entry, watch: true, occurrence: "picture:" + key + "/" + picture?.index, details: { pictureNumber: picture && picture.index + 1,
									waitedMilliseconds: now() - waitingForUploads.get(key), pictureHTML: picture?.element.outerHTML, savedMessageHTML: debug && record?.article.outerHTML } })));
					} else {
						await announce("image-loading", "An attached image could not be opened. Capture is continuing with the rest of the conversation.", { entry, watch: true });
					}
				} else if (!record?.pendingAttachments && !loadingImage) {
					waitingForUploads.delete(key);
				}
				if (debug && record?.missingReplyPictures && entry.onScreen && waitForMessages && !loadingImage) {
					await debugStop("picture-placeholder", "The copy of this reply contains a picture marked unavailable.", { entry, watch: true,
						occurrence: "picture-placeholder:" + key, details: { missingPictures: record.missingReplyPictures, savedMessageHTML: record.article.outerHTML } });
				}
				if (!record && state.empty && !busy && (["tool", "system", "developer"].includes(entry.role) ||
					node.querySelector("[data-message-content-controls],[role='toolbar']") && !node.querySelector("[data-message-author-role],[data-user-message-bubble],[data-response-body]"))) {
					furniture.add(key);
					pending.delete(key);
				} else if (record && !record.busy) {
					// Virtualizers can briefly remount the provisional version of a response
					// whose completed copy is already in the archive.
					pending.delete(key);
				} else if (entry.onScreen) {
					if (entry.turnKey && node.hasAttribute("data-turn-key") && !node.matches(UNITS)) {
						reservedShells.set(entry.turnKey, key);
					}
					if (pending.get(key) === undefined) {
						// The initial snapshot does not start a deadline until the sweep reaches this row.
						pending.set(key, waitForMessages ? now() : undefined);
					}
					// After a confirmed empty row, later blanks among readable neighbors get a
					// shorter grace period. Continue to accept updates on every overlapping visit.
					const otherContent = entries.some(other => other.key != key && records.has(other.key));
					const grace = sawPermanentEmpty && !busy && !record && otherContent ? REPEATED_EMPTY_WAIT : READY_WAIT;
					if (pending.get(key) === undefined || now() - pending.get(key) < grace) {
						waiting = true;
					} else {
						sawPermanentEmpty ||= !busy && !record;
						await announce("unready", "A ChatGPT message has not finished loading. Capture is continuing with the available messages.", { entry,
							details: { waitedMilliseconds: now() - pending.get(key), messageStillBusy: busy, hasSavedCopy: !!record } });
					}
				}
				debug?.endMessage(key);
			}
			for (let i = 1; i < sequence.length; i++) {
				records.get(sequence[i - 1]).next.add(sequence[i]);
			}
			if (records.size != reportedCount) {
				reportedCount = records.size;
				onProgress?.(reportedCount);
			}
			const { captured } = reportVisuals();
			if (captured > capturedCount) {
				// A slow actual render is evidence of how long a subsequent blank area
				// might need. Give such areas more time without delaying plain-text chats.
				observedWait = Math.min(MAX_DISCOVERY_WAIT, Math.max(observedWait, (now() - start) * 1.5));
				capturedCount = captured;
			}
			// A temporary blank viewport is common while the virtualizer replaces its rows.
			waiting ||= !entries.length && now() - start < 1800;
			if (!waitForMessages || !waiting) {
				if (waitForMessages) {
					reportPhase(checkingOrder ? "checkingOrder" : "collecting");
				}
				return { sequence, step };
			}
			reportPhase(waitingForVisuals ? "waitingForVisuals" : "waitingForMessages");
			await wait(160);
		}
	}

	function historyNotice() {
		return findHistoryFailure(root, UNITS, isDisplayed);
	}

	function rememberHistoryFailure() {
		if (needsHistoryRetry() || warnings.has("history") || !sameConversation()) {
			return;
		}
		const notice = historyNotice();
		if (notice && (!historyFailure || notice.retry && historyAttempts < HISTORY_RETRY_DELAYS.length &&
			historyVisits < HISTORY_RETRY_DELAYS.length)) {
			// Preserve the notice immediately. ChatGPT can remove or replace it
			// before the current message finishes saving, or while paused.
			historyFailure = {};
			if (debug) {
				historyFailure.report = { status: "ChatGPT could not load earlier messages.", scrollPosition: view.position,
					noticeText: notice.text, noticeHTML: notice.element.outerHTML, attempts: [] };
				historyReports.push(historyFailure.report);
			}
		}
	}

	// The loading notice can sit outside the transcript. Ignore changes inside
	// messages and keep this observer separate from the layout settling timer.
	const historyObserver = new win.MutationObserver(changes => {
		if (!needsHistoryRetry() && !warnings.has("history") && historyNoticeChanged(changes, UNITS)) {
			rememberHistoryFailure();
		}
	});

	function needsHistoryRetry() {
		return historyFailure && !historyFailure.verifying;
	}

	function confirmEarlierMessages(entries) {
		const earlier = earlierMessage(entries, historyFailure.boundary);
		if (earlier && !historyNotice()) {
			if (debug) {
				historyFailure.report.status = "ChatGPT displayed earlier messages.";
				historyFailure.report.earlierMessage = earlier.key;
			}
			historyFailure = undefined;
			return true;
		}
	}

	async function warnAboutHistory() {
		const message = "This conversation is incomplete. ChatGPT could not load earlier messages. The extension could not verify how many messages are missing from the beginning.";
		if (debug) {
			historyFailure.report.status = "The extension could not confirm that ChatGPT loaded earlier messages.";
		}
		await warn("history", message, { details: historyFailure.report });
		historyFailure = undefined;
	}

	async function retryHistory(first) {
		historyVisits++;
		reportPhase("retryingHistory");
		historyFailure.boundary = first && { key: first.key, ordinal: first.ordinal };
		// A retry can replace the whole list. Save the readable top window
		// before the first click even if we started at the other end.
		await capture(false);
		const report = historyFailure.report;
		if (debug) {
			report.startingMessage = first?.key;
			await debugStop("history", report.status, { occurrence: "history/" + historyReports.length,
				related: first ? [first.key] : [], details: report });
		}
		let lastAttempt = now();
		while (true) {
			await checkpoint();
			if (view.position > 1) {
				view.move(0);
				await settle();
			}
			const entries = readWindow();
			if (confirmEarlierMessages(entries)) {
				return;
			}
			const notice = historyNotice();
			const elapsed = now() - lastAttempt;
			if (view.position <= 1 && notice?.retry && historyAttempts < HISTORY_RETRY_DELAYS.length && elapsed >= HISTORY_RETRY_DELAYS[historyAttempts]) {
				// Recheck the live control on every attempt. Never reuse a button
				// reference across a pause, a diagnostic stop or a page update.
				historyAttempts++;
				reportPhase("retryingHistory", historyAttempts);
				report?.attempts.push({ attempt: historyAttempts, waitedMilliseconds: elapsed, noticeHTML: notice.element.outerHTML });
				lastAttempt = now();
				try {
					notice.retry.click();
				} catch (error) {
					if (debug) {
						report.attempts.at(-1).error = String(error);
					}
				}
			} else if (elapsed >= EDGE_WAIT) {
				if (notice) {
					await warnAboutHistory();
				} else {
					historyFailure.verifying = true;
				}
				return;
			}
			await wait(140);
		}
	}

	async function findStart() {
		reportPhase("seeking");
		let lastSignature, unchangedSince = now(), lastProgress = now();
		while (true) {
			await checkpoint();
			if (view.position > 1) {
				reportPhase("seeking");
				view.move(0);
				unchangedSince = now();
			}
			await settle();
			const first = readWindow().find(entry => entry.key && !entry.conflict);
			rememberHistoryFailure();
			if (needsHistoryRetry()) {
				await retryHistory(first);
				continue;
			}
			const signature = view.max + "/" + (first?.key || "");
			if (signature != lastSignature) {
				unchangedSince = now();
				lastProgress = unchangedSince;
				lastSignature = signature;
			}
			const numberedStart = first?.ordinal === 0 || first?.ordinal === 1;
			if (view.position <= 1) {
				reportPhase("waitingAtStart");
				if (first && (warnings.has("history") || now() - unchangedSince >= (numberedStart ? 400 : EDGE_WAIT))) {
					return first.key;
				}
			}
			if ((!first || view.position > 1) && now() - lastProgress > READY_WAIT) {
				await warn("start", "ChatGPT did not show a settled beginning. The archive starts with the earliest messages that could be read.");
				return first?.key;
			}
			await wait(140);
		}
	}

	async function sweepToEnd() {
		reportPhase("collecting");
		let atEndSince, tailStarted, lastEnd, lastPosition = -1, progressTime = now(), lastCount = records.size;
		while (true) {
			if (view.position > furthest + 1) {
				furthest = view.position;
				lastProgressAt = now();
			}
			const beforeCapture = now();
			const { sequence, step } = await capture();
			if (needsHistoryRetry()) {
				return;
			}
			progressTime += now() - beforeCapture; // Loading media is not a stalled scroll.
			if (view.max - view.position <= 2) {
				tailStarted ??= now();
				const end = view.max + "/" + (sequence.at(-1) || "");
				if (end != lastEnd) {
					atEndSince = now();
				}
				lastEnd = end;
				if (now() - atEndSince >= (originallyAtEnd || !view.max ? 1000 : EDGE_WAIT)) {
					return;
				}
			} else {
				lastEnd = undefined;
				if (view.position > lastPosition + 1 || records.size > lastCount) {
					progressTime = now();
				}
				if (now() - progressTime > READY_WAIT) {
					throw new CaptureInterrupted("ChatGPT stopped scrolling before the end. The archive includes the messages that were reached.");
				}
				lastPosition = view.position;
				lastCount = records.size;
				view.move(Math.min(view.max, view.position + step));
			}
			if (streaming && tailStarted !== undefined && now() - tailStarted >= READY_WAIT) {
				return;
			}
			await settle(300);
		}
	}

	async function revisitVisuals() {
		if (!sawVisualization) {
			return;
		}
		// The first visual may have appeared halfway down the conversation.
		// Recheck replies that only got the short text-only visit, along with
		// known graphics that Firefox could not yet copy in full.
		const pending = visuals.pendingKeys(true);
		const needsDiscovery = row => row.quick.some(([first, last]) => !covers(row.checked, first, Math.min(last, row.height)));
		const candidates = Array.from(replyViews).filter(([key, row]) => pending.has(key) || row.widgetTimedOut || needsDiscovery(row))
			.sort((a, b) => a[1].position - b[1].position);
		if (!candidates.length) {
			return;
		}
		visuals.retry();
		recovery = true;
		for (const [key, row] of candidates) {
			if (!needsDiscovery(row) && !row.widgetTimedOut && !visuals.pendingKeys(true).has(key)) {
				continue; // An overlapping visit already recovered this reply.
			}
			row.pendingSince?.clear();
			// Center short replies. For long replies, sweep their full height again.
			const approach = row.height < view.size * 0.7 ? (view.size - row.height) / 2 : view.size / 5;
			view.move(Math.min(view.max, Math.max(0, row.position - approach)));
			await settle(300);
			while (true) {
				const { step } = await capture();
				const end = Math.min(view.max, row.position + row.height - view.size / 2);
				if (view.position + 2 >= end || !needsDiscovery(row) && !row.widgetTimedOut && !visuals.pendingKeys(true).has(key)) {
					break;
				}
				const previous = view.position;
				view.move(Math.min(end, previous + step));
				await settle(300);
				if (view.position <= previous + 0.5) {
					break;
				}
			}
		}
		recovery = false;
	}

	async function revisitOrder() {
		const order = analyzeOrder(records), missing = missingTurns(ordinals);
		const targets = reviewPositions(records, order, missing, view);
		if (!targets.length) {
			return;
		}
		const visits = [], positions = [];
		if (debug) {
			orderReview = { gaps: order.gaps, conflicts: order.conflicts, missingTurns: missing, targets, positions, visits };
		}
		checkingOrder = true;
		reportPhase("checkingOrder");
		try {
			for (const target of targets) {
				await checkpoint();
				view.move(target);
				await settle(300);
				if (positions.some(position => Math.abs(view.position - position) < 1)) {
					continue;
				}
				positions.push(view.position);
				visits.push((await capture()).sequence);
				if (!order.conflicts.length) {
					const current = analyzeOrder(records);
					if (!current.gaps.length && !current.conflicts.length && !missingTurns(ordinals).length) {
						break;
					}
				}
			}
			const removed = confirmOrder(records, visits);
			if (debug) {
				orderReview.supersededLinks = removed;
			}
		} finally {
			checkingOrder = false;
		}
	}

	try {
		try {
			historyObserver.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true,
				attributeFilter: ["hidden", "aria-hidden", "aria-label", "role", "class", "style"] });
			rememberHistoryFailure();
			// Preserve the starting window even if navigation interrupts the search for the beginning.
			await capture(false);
			do {
				let start = await findStart();
				while (true) {
					const initialHeight = view.max;
					await sweepToEnd();
					if (needsHistoryRetry() || view.max == initialHeight || records.get(start)?.ordinal <= 1 || streaming) {
						break;
					}
					// Prepending older history during the sweep shifts the original start away from the top.
					const newStart = await findStart();
					if (newStart == start) {
						break;
					}
					start = newStart;
				}
				if (!needsHistoryRetry()) {
					await revisitVisuals();
					await revisitOrder();
				}
				await checkpoint();
				rememberHistoryFailure();
			} while (needsHistoryRetry());
		} catch (error) {
			signal?.throwIfAborted();
			if (!(error instanceof CaptureInterrupted) || !records.size) {
				throw error;
			}
			await warn("interrupted", error.message, { ...error.evidence, details: { stack: error.stack, ...error.evidence?.details } });
		}
		if (historyFailure) {
			await warnAboutHistory();
		}
		reportPhase("finalizing");
		if (!records.size) {
			throw new Error("No readable ChatGPT messages were available to save.");
		}
		if (streaming) {
			await warn("streaming", streamWarning);
		}
		const missing = Array.from(pending.keys()).filter(key => !records.has(key)).length;
		const incomplete = Array.from(pending.keys()).filter(key => records.has(key)).length;
		if (missing) {
			await warn("empty", missing + " message" + (missing == 1 ? " stayed" : "s stayed") + " empty or unavailable and could not be included.",
				debug && { related: Array.from(pending.keys()).filter(key => !records.has(key)) });
		}
		if (incomplete) {
			await warn("incomplete", incomplete + " message" + (incomplete == 1 ? " was" : "s were") + " still loading. The available content is included and may be incomplete.");
		}
		const plain = Array.from(records.values()).filter(record => record.plainText).length;
		if (plain) {
			await warn("format", plain + " message" + (plain == 1 ? " was" : "s were") + " saved as plain text because the original formatting could not be copied.");
		}
		if (initialEntries.some(entry => entry.key && !records.has(entry.key) && !pending.has(entry.key) && !furniture.has(entry.key))) {
			await warn("initial", "Some messages visible before scrolling could not be collected.");
		}
		const ordered = await orderedMessages(records, ordinals, warn, debug);
		if (delayedReplyImages.size || ordered.some(record => record.missingReplyPictures)) {
			await warn("reply-images", "Some pictures in replies were unavailable when the extension saved this conversation.",
				debug && { related: [...delayedReplyImages, ...ordered.filter(record => record.missingReplyPictures).map(record => record.key)] });
		}
		const unavailableImages = ordered.reduce((count, record) => count + (record.missingAttachments || 0), 0);
		if (unavailableImages) {
			await warn("images", unavailableImages + " attached image" + (unavailableImages == 1 ? " could" : "s could") +
				" not be embedded. The archive keeps the available labels or links with their messages.");
		}
		let missingVisuals = 0;
		for (const record of ordered) {
			missingVisuals += visuals.finish(record);
			archive.body.append(record.article);
		}
		if (missingVisuals) {
			await warn("visualizations", missingVisuals + " inline visualization" + (missingVisuals == 1 ? " could" : "s could") +
				" not be captured in full. The archive keeps the available parts and the surrounding messages.");
		}
		const pendingVisuals = visuals.pendingKeys();
		const pendingWidgets = Array.from(replyViews).filter(([key, row]) => row.widgetTimedOut && !pendingVisuals.has(key)).length;
		if (pendingWidgets) {
			await warn("pending-widgets", "ChatGPT still marked an inline widget as loading in " + pendingWidgets +
				(pendingWidgets == 1 ? " response" : " responses") + ". The archive keeps their available content.");
		}
		const notes = Array.from(warnings.values());
		appendWarnings(archive, notes, warnings.get("history"));
		await finishCitationIcons(archive);
		const hasTabIcon = await tabIconReady;
		signal?.throwIfAborted();
		return { content: "<!DOCTYPE html>\n" + archive.documentElement.outerHTML, url: url.href, turnCount: ordered.length,
			warnings: notes, visualizationCounts: reportVisuals(), hasTabIcon };
	} catch (error) {
		await debug?.error(error, "Reading the conversation");
		throw error;
	} finally {
		historyObserver.disconnect();
		observer.disconnect();
		root.removeEventListener("load", mediaChanged, true);
		root.removeEventListener("error", mediaChanged, true);
		if (sameConversation()) {
			const anchor = origin && records.get(origin.key);
			if (originallyAtEnd) {
				view.move(view.max);
			} else if (anchor) {
				view.move(anchor.position - origin.offset);
			} else {
				scroller.scrollTo({ top: originalRaw, behavior: "instant" });
			}
		}
	}
}
