// SPDX-License-Identifier: AGPL-3.0-or-later
// Llaquet Single File, 2026-12-01.
/* global document, URL */

import { copyTabIcon, finishCitationIcons, newArchive, snapshot } from "./chatgpt-appearance.js";
import { messageStamp } from "./chatgpt-deletion.js";
import { trackVisibility } from "./chatgpt-visibility.js";
import { browserName } from "./chatgpt-browser.js";
import { adjacentControls, TURN } from "./chatgpt-controls.js";
import { clickHistoryRetry, earlierMessage, findHistoryFailure, historyNoticeChanged } from "./chatgpt-history.js";
import { describe, rowIdentities, analyzeOrder, confirmOrder, missingTurns, reviewPositions } from "./chatgpt-order.js";

import { conversationVisualizations } from "./chatgpt-visualizations.js";
import { checkImageProgress, finishImages } from "./chatgpt-attachments.js";
import { mediaWaits, mediaWarnings } from "./chatgpt-media.js";
import { shareRepeatedIcons } from "./chatgpt-shared-icons.js";

import { conversationKey, conversationRoot, getNodes, isDisplayed, TIMELINE, UNITS } from "./chatgpt-page.js";
export { isChatGPTConversation } from "./chatgpt-page.js";

const STREAMING = [
	"[data-testid='stop-button']", "[data-testid='stop-generating-button']", "[data-talvt-turn-state='streaming']",
	"[data-message-streaming='true']", "[data-is-streaming='true']"
].join(",");
const EDGE_WAIT = 8500; // Older history can arrive in batches several seconds apart, without a loading marker.
const HISTORY_RETRY_LIMIT = 5;
const HISTORY_RETRY_DELAY = 4000;
const READY_WAIT = 15000;
const BATCH_START_WAIT = 45000;
const BATCH_STABLE_TIME = browserName == "Chrome" ? 2000 : 600;
const REPEATED_EMPTY_WAIT = 4500;
// Allow newly mounted text a short time to settle. Pictures elsewhere in
// the conversation and empty margins never extend this interval.
const TEXT_SETTLE_TIME = 550;
const NO_PROGRESS_LIMIT = 60 * 60 * 1000;
const UNFINISHED = "[aria-busy='true'],[data-message-complete='false'],[data-is-streaming='true'],[data-message-streaming='true'],[data-talvt-turn-state='streaming']";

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

// Only these explanations can accompany a failed batch item in local storage.
export class ConversationLoadError extends Error {}
class CaptureInterrupted extends ConversationLoadError {}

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

export async function collectChatGPTConversation(options = {}) {
	const { doc = document, signal, pausedDuration, onVisibilityPause } = options;
	const visibility = trackVisibility(doc, signal,
		() => doc.defaultView.performance.now() - (pausedDuration?.() || 0), onVisibilityPause);
	try {
		const deadline = visibility.now() + (options.batchUrl ? BATCH_START_WAIT : READY_WAIT);
		// If the first read loses its message list before copying anything,
		// start with fresh observers and the remaining time on the same clock.
		let result;
		do {
			result = await readConversation(doc, visibility, options, deadline);
		} while (!result);
		return result;
	} finally {
		visibility.close();
	}
}

async function readConversation(doc, visibility, { signal, onProgress, onVisualProgress, onPhase, onWarning, onWait,
	waitIfPaused, pausedDuration, captureRegion, captureSurface, output, citationIcons, tabIconByteLimit = 0, debug, batchUrl }, deadline) {
	const win = doc.defaultView, requestedChat = batchUrl && conversationKey(batchUrl);
	let url = new URL(doc.location.href);
	const wallTime = visibility.now;
	let pausedTime = 0, lastMutation = 0, phase;
	let debugPauses = 0, pauseStarted;
	const now = () => (debugPauses ? pauseStarted : wallTime()) - pausedTime;
	const started = now();
	let lastProgressAt = started, furthest = -1;
	const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
	const warnings = new Map(), announced = new Set();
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
	let reportedAttempt, reportedSeconds;
	function reportPhase(value, attempt, seconds) {
		if (phase != value || reportedAttempt != attempt || reportedSeconds != seconds) {
			reportedSeconds = seconds;
			phase = value;
			reportedAttempt = attempt;
			if (debug) {
				debug.phase = value;
			}
			onPhase?.(value, attempt, attempt && HISTORY_RETRY_LIMIT, seconds);
		}
	}

	let root, scroller, conversationId;
	function activeConversationId(container) {
		const owner = container.closest("[data-conversation-id]") || container.querySelector("[data-web-mobile-conversation][data-conversation-id]");
		return owner?.getAttribute("data-conversation-id");
	}
	function sameConversation() {
		if (!root && requestedChat) {
			return conversationKey(doc.location.href) == requestedChat;
		}
		if (doc.location.pathname != url.pathname || doc.location.origin != url.origin || doc.location.search != url.search ||
			root && !root.isConnected || scroller && !scroller.isConnected) {
			return false;
		}
		const current = root && activeConversationId(root);
		conversationId ||= current;
		return !conversationId || conversationId == current;
	}
	function check() {
		signal?.throwIfAborted();
		if (!sameConversation()) {
			if (!root && requestedChat) {
				throw new ConversationLoadError("ChatGPT opened a different page before the conversation finished loading.");
			}
			throw new CaptureInterrupted("The ChatGPT conversation changed or its message list was replaced during capture. Only messages already read from the original conversation could be saved.");
		}
		if (now() - lastProgressAt > NO_PROGRESS_LIMIT) {
			throw new CaptureInterrupted("ChatGPT went one hour without revealing another message or a new part of the conversation. The archive includes the messages reached.");
		}
	}
	async function checkpoint() {
		signal?.throwIfAborted();
		const before = wallTime();
		// Either pause can start while we wait for the other to end.
		let resume;
		while ((resume = visibility.wait() || waitIfPaused?.(signal))) {
			await resume;
			signal?.throwIfAborted();
			lastMutation = Math.min(lastMutation, now());
		}
		if (waitIfPaused && !pausedDuration) {
			pausedTime += wallTime() - before;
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

	reportPhase(batchUrl ? "waitingForMessages" : "seeking");
	onProgress?.(0);
	// A browser can finish loading the document while ChatGPT is still
	// replacing its empty layout. Only bind the collector to a readable list.
	let first, candidate;
	while (!root) {
		await checkpoint();
		const container = conversationRoot(doc);
		const owner = activeConversationId(container);
		const wrongChat = requestedChat && requestedChat.startsWith("c/") && owner && owner != requestedChat.slice(2);
		first = !wrongChat && getNodes(container).find(node => isDisplayed(node) && (!batchUrl ||
			node.textContent.trim() || node.querySelector("img,video,audio,canvas,svg,iframe,[data-image-deleted]")));
		if (first) {
			const scrollArea = getScroller(doc, container, first);
			const key = batchUrl && describe(first).key;
			if (candidate?.container != container || candidate.scrollArea != scrollArea || candidate.owner != owner || candidate.key != key) {
				candidate = { container, scrollArea, owner, key, since: now() };
			}
			if (!batchUrl || now() - candidate.since >= BATCH_STABLE_TIME) {
				root = container;
				scroller = scrollArea;
				conversationId = owner;
				url = new URL(doc.location.href);
				break;
			}
		} else {
			candidate = undefined;
		}
		if (now() >= deadline) {
			throw new ConversationLoadError(batchUrl ?
				"ChatGPT did not finish loading the requested messages. Check that you can open this chat in the same browser profile." :
				"No recognized ChatGPT messages appeared. Open a conversation and wait for its messages to load.");
		}
		await wait(200);
	}
	reportPhase("seeking");
	const view = scrollView(doc, scroller);
	const originalRaw = scroller.scrollTop, originallyAtEnd = view.max - view.position <= 2;
	const identify = rowIdentities(debug);
	let historyFailure;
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
	const records = new Map(), scanned = new WeakMap();
	const pending = new Map(), reservedShells = new Map(), furniture = new Set(), ordinals = new Set();
	const delayedReplyImages = new Set(), settledReplies = new Set();
	let sawPermanentEmpty = false, checkingOrder = false, orderReview;
	const archive = newArchive(doc, first, citationIcons);
	const tabIconReady = tabIconByteLimit > 0 && copyTabIcon(doc, archive, signal);
	const media = mediaWaits(win, now, signal, onWait);
	const visuals = conversationVisualizations(doc, captureRegion, now, signal, captureSurface, debug && debugStop, media);
	let reportedVisuals, recovery = false;
	if (debug) {
		debug.readState = () => ({ scrollPosition: view.position, scrollHeight: view.max + view.size, viewportHeight: view.size,
			startingScrollPosition: originalRaw, history: historyReports, recovery, orderReview, pendingMessages: Array.from(pending.keys()),
			picturesStillLoadingIn: Array.from(delayedReplyImages), visualizations: visuals.counts(), captureNotes: Array.from(warnings.values()),
			messagesCollected: Array.from(records.values(), item => ({ key: item.key, role: item.article.getAttribute("aria-label"),
				numberedTurn: item.ordinal, turnId: item.turnId, messageId: item.messageId, position: item.position, followingMessages: Array.from(item.next),
				savedHTML: item.article.outerHTML })) });
	}
	function reportVisuals({ captured = 0, detected = 0 } = {}) {
		const counts = visuals.counts();
		counts.captured += captured;
		counts.detected += detected;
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
			"data-d-component", "data-d-image-loading", "data-image-deleted",
			"data-visualization-frame-anchor", "data-response-widget-pending", "data-response-body", "data-internal-render-app-block-state", "inert",
			"hidden", "class", "alt", "title", "data-prompt-link-label", "aria-expanded", "checked", "open", "selected"] });

	async function settle(minimum = 130) {
		const start = now();
		do {
			await wait(65);
			await checkpoint();
		} while (now() - start < minimum || (now() - lastMutation < 100 && now() - start < 1200));
	}

	async function capture(waitForMessages = true) {
		const start = now();
		let reportedCount = records.size;
		while (true) {
			await checkpoint();
			await checkGeneration();
			media.beginPass();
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
					await announce("visual-delay", "The extension could not save a graphic. It will continue saving the conversation.");
				}
				if (waitForMessages && entry.onScreen && entry.role == "assistant" && !settledReplies.has(key)) {
					if (now() - start < TEXT_SETTLE_TIME) {
						waiting = true;
					} else {
						settledReplies.add(key);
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
						copy = await snapshot(entry, archive, signal, record, marks, projections, debug && ((message, source, error) =>
							debugStop("media-read", message, { entry, watch: true, occurrence: JSON.stringify(["media", key, source, message]),
								details: { source, exception: String(error), stack: error?.stack } })), adjacentControls(node, UNITS), media);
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
				if (!record?.imageSlots?.length) {
					delayedReplyImages.delete(key);
				} else if (entry.onScreen && waitForMessages) {
					const progress = checkImageProgress(entry, record, view);
					waiting ||= progress.waiting;
					if (progress.timedOut) {
						delayedReplyImages.add(key);
					} else {
						delayedReplyImages.delete(key);
					}
					if (progress.failed || progress.timedOut) {
						if (!announced.has("image-loading")) {
							announced.add("image-loading");
							onWarning?.("An image could not be loaded. The extension is saving the rest of the conversation.", "image-loading");
						}
						if (debug) {
							for (const { index, element, url, httpStatus } of progress.failures) {
								await debugStop("archive-resource", browserName + " could not load an image for the saved conversation.",
									{ entry, watch: true, occurrence: "image-error:" + key + "/" + index,
										details: { url, httpStatus, pictureNumber: index + 1, pictureHTML: element?.outerHTML } });
							}
							for (const { index, element, waitedMilliseconds, attachment } of progress.loadingPictures) {
								await debugStop(attachment ? "image-loading" : "reply-image-loading", "An image was still loading when its wait ended.",
									{ entry, watch: true, occurrence: "picture:" + key + "/" + index, details: { pictureNumber: index + 1,
										waitedMilliseconds, pictureHTML: element?.outerHTML, savedMessageHTML: record.article.outerHTML } });
							}
						}
					}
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
			reportVisuals();
			media.endPass();
			// A temporary blank viewport is common while the virtualizer replaces its rows.
			waiting ||= !entries.length && now() - start < 1800;
			if (!waitForMessages || !waiting) {
				if (waitForMessages) {
					reportPhase(checkingOrder ? "checkingOrder" : "collecting");
				}
				return { sequence, step };
			}
			reportPhase(waitingForVisuals ? "waitingForVisuals" : "waitingForMessages");
			await wait(media.nextCheckIn(160));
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
		if (!notice) {
			return;
		}
		if (historyFailure) {
			// A disappearing banner can return during verification. Resume
			// the same failure without granting another five clicks.
			if (notice.retry && historyFailure.attempts < HISTORY_RETRY_LIMIT && historyFailure.visits < HISTORY_RETRY_LIMIT) {
				historyFailure.verifying = false;
			}
		} else {
			// Preserve the notice immediately. ChatGPT can remove or replace it
			// before the current message finishes saving, or while paused.
			historyFailure = { attempts: 0, visits: 0 };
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
		// ChatGPT can report a new failure as soon as the preceding batch
		// arrives. Only a readable earlier message renews the retry allowance.
		if (earlier) {
			if (debug) {
				historyFailure.report.status = "ChatGPT displayed earlier messages.";
				historyFailure.report.earlierMessage = earlier.key;
			}
			historyFailure = undefined;
			return true;
		}
	}

	async function warnAboutHistory() {
		const { attempts, skipped, clickFailed, loading, unavailable, ambiguous } = historyFailure;
		let reason;
		if (skipped) {
			reason = "You skipped loading earlier messages.";
		} else if (clickFailed) {
			reason = browserName + " could not click Retry to load earlier messages.";
		} else if (attempts) {
			reason = "The extension clicked Retry " + (attempts == 1 ? "once" : attempts + " times") + " but could not confirm that ChatGPT loaded earlier messages.";
		} else if (loading) {
			reason = "ChatGPT was still trying to load earlier messages.";
		} else if (unavailable) {
			reason = "The Retry button for earlier messages was unavailable.";
		} else if (ambiguous) {
			reason = "The extension could not tell which Retry button would load earlier messages.";
		} else {
			reason = "The extension could not find a Retry button for earlier messages.";
		}
		const message = "This copy may be missing the beginning of the conversation. " + reason;
		if (debug) {
			historyFailure.report.status = message;
		}
		await warn("history", message, { details: historyFailure.report });
		historyFailure = undefined;
	}

	async function retryHistory(first) {
		const failure = historyFailure;
		failure.visits++;
		reportPhase("retryingHistory");
		failure.boundary ||= first && { key: first.key, ordinal: first.ordinal };
		// A retry can replace the whole list. Save the readable top window
		// before the first click even if we started at the other end.
		await capture(false);
		const report = failure.report;
		if (debug && failure.visits == 1) {
			report.startingMessage = first?.key;
			await debugStop("history", report.status, { occurrence: "history/" + historyReports.length,
				related: first ? [first.key] : [], details: report });
		}
		let lastAttempt = now(), readySince;
		onWait?.({ kind: "history", skip: () => { failure.skipped = true; } });
		try {
			while (true) {
				await checkpoint();
				if (view.position > 1) {
					view.move(0);
					await settle();
				}
				if (confirmEarlierMessages(readWindow())) {
					return;
				}
				if (failure.skipped) {
					break;
				}
				// Always rediscover the live button. ChatGPT can replace it
				// between clicks, during the countdown or while paused.
				const notice = historyNotice();
				const checkedAt = now();
				const elapsed = checkedAt - lastAttempt;
				if (view.position <= 1 && notice?.retry && failure.attempts < HISTORY_RETRY_LIMIT) {
					readySince ??= checkedAt;
					const remaining = HISTORY_RETRY_DELAY - (checkedAt - readySince);
					if (remaining > 0) {
						reportPhase("retryingHistory", failure.attempts + 1, Math.ceil(remaining / 1000));
					} else {
						const noticeHTML = debug && notice.element.outerHTML;
						try {
							failure.clickFailed = !clickHistoryRetry(notice.retry);
						} catch (error) {
							failure.clickFailed = true;
							if (report) {
								report.error = String(error);
							}
						}
						if (failure.clickFailed) {
							break;
						}
						failure.attempts++;
						reportPhase("retryingHistory", failure.attempts);
						report?.attempts.push({ attempt: failure.attempts, waitedMilliseconds: elapsed, noticeHTML });
						lastAttempt = now();
						readySince = undefined;
					}
				} else {
					// Start a fresh countdown when loading ends. A button
					// that stays busy or absent must not block the archive.
					readySince = undefined;
					reportPhase("retryingHistory", failure.attempts || undefined);
					if (notice) {
						failure.loading = notice.loading;
						failure.unavailable = notice.unavailable;
						failure.ambiguous = notice.ambiguous;
					}
					if (elapsed >= EDGE_WAIT) {
						if (!notice) {
							failure.verifying = true;
							return;
						}
						break;
					}
				}
				await wait(140);
			}
		} finally {
			onWait?.();
		}
		await warnAboutHistory();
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
				if (first && (warnings.has("history") || historyFailure?.verifying || now() - unchangedSince >= (numberedStart ? 400 : EDGE_WAIT))) {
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
		// Revisit only identified, incomplete graphics with time left on
		// their original clocks. Text-only replies have nothing to recover.
		const pending = visuals.pendingKeys();
		const candidates = Array.from(records.values()).filter(record => pending.has(record.key))
			.sort((a, b) => a.position - b.position);
		if (!candidates.length) {
			return;
		}
		visuals.retry();
		recovery = true;
		for (const row of candidates) {
			if (!visuals.pendingKeys().has(row.key)) {
				continue;
			}
			const approach = row.height < view.size ? (view.size - row.height) / 2 : 0;
			view.move(Math.min(view.max, Math.max(0, row.position - approach)));
			await settle();
			while (true) {
				const { step } = await capture();
				const end = Math.min(view.max, row.position + row.height - view.size / 2);
				if (view.position + 2 >= end || !visuals.pendingKeys().has(row.key)) {
					break;
				}
				const previous = view.position;
				view.move(Math.min(end, previous + step));
				await settle();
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
			if (error instanceof CaptureInterrupted && !records.size && requestedChat && now() < deadline &&
				(!root.isConnected || !scroller.isConnected) && conversationKey(doc.location.href) == requestedChat) {
				return;
			}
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
		const totals = { icons: 0, captured: 0, detected: 0, images: 0, deleted: 0, skippedImages: 0, visualizations: 0, skippedVisualizations: 0, graphics: 0, skippedGraphics: 0 };
		for (const record of ordered) {
			const images = finishImages(record, totals, output.assign);
			const drawings = visuals.finish(record);
			totals.images += images.failed + (drawings.imageFailed || 0);
			totals.deleted += images.deleted;
			totals.skippedImages += images.skipped + (drawings.imageSkipped || 0);
			totals.visualizations += drawings.failed;
			totals.skippedVisualizations += drawings.skipped;
			totals.graphics += drawings.graphicFailed || 0;
			totals.skippedGraphics += drawings.graphicSkipped || 0;
			archive.body.append(record.article);
		}
		// Preserve the existing in-document notes. The progress panel groups
		// media by outcome without repeating those notes or adding a report.
		const panel = Array.from(warnings.values());
		if (ordered.some(record => record.missingReplyPictures)) {
			await warn("reply-images", "Some pictures in replies were unavailable when the extension saved this conversation.",
				debug && { related: ordered.filter(record => record.missingReplyPictures).map(record => record.key) });
		}
		const unavailableImages = ordered.reduce((count, record) => count + (record.missingAttachments || 0), 0);
		if (unavailableImages) {
			await warn("images", unavailableImages + " attached image" + (unavailableImages == 1 ? " could" : "s could") +
				" not be embedded. The archive keeps the available labels or links with their messages.");
		}
		if (totals.visualizations) {
			await warn("visualizations", totals.visualizations + " inline visualization" + (totals.visualizations == 1 ? " could" : "s could") +
				" not be captured in full. The archive keeps the available parts and the surrounding messages.");
		}
		if (totals.graphics) {
			await warn("pending-widgets", totals.graphics + " embedded graphic" + (totals.graphics == 1 ? " was" : "s were") +
				" still loading. The archive keeps the available content.");
		}
		appendWarnings(archive, Array.from(warnings.values()), warnings.get("history"));
		totals.icons += finishCitationIcons(archive) + (tabIconReady?.missing ? 1 : 0);
		shareRepeatedIcons(archive);
		const hasTabIcon = !!tabIconReady?.ready;
		panel.push(...mediaWarnings(totals, panel.length));
		signal?.throwIfAborted();
		return { content: output.prepare(archive, ordered.map(record => record.article)), url: url.href, turnCount: ordered.length,
			stamp: messageStamp(ordered.at(-1)), warnings: panel, visualizationCounts: reportVisuals(totals), hasTabIcon };
	} catch (error) {
		await debug?.error(error, "Reading the conversation");
		throw error;
	} finally {
		media.close();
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
