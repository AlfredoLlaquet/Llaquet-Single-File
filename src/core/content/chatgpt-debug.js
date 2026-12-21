// SPDX-License-Identifier: AGPL-3.0-or-later
// Llaquetian Get Single File, 2026-12-14.

import { browserName } from "./chatgpt-browser.js";

// HTML omits the documents inside frames and the contents of shadow roots.
// Keep their locations and explicitly record frames that the browser cannot read.
function documentHTML(doc) {
	const doctype = doc.doctype ? new doc.defaultView.XMLSerializer().serializeToString(doc.doctype) + "\n" : "";
	return doctype + doc.documentElement.outerHTML;
}

function elementPath(node) {
	const parts = [];
	for (let element = node; element?.localName; element = element.parentElement) {
		let position = 1;
		for (let sibling = element.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
			position++;
		}
		parts.unshift(element.localName + ":nth-child(" + position + ")");
	}
	return parts.join(" > ");
}

function additionalDocuments(root, location, sections) {
	for (const element of root.querySelectorAll("*")) {
		if (element.localName.startsWith("singlefile-")) {
			continue;
		}
		if (element.shadowRoot) {
			const name = location + " / shadow root at " + elementPath(element);
			sections.push(name, element.shadowRoot.innerHTML);
			additionalDocuments(element.shadowRoot, name, sections);
		}
		if (element.matches("frame,iframe")) {
			const name = location + " / frame at " + elementPath(element);
			sections.push(name);
			try {
				const frame = element.contentDocument;
				if (frame?.documentElement) {
					sections.push(documentHTML(frame));
					additionalDocuments(frame, name, sections);
				} else {
					sections.push(browserName + " did not expose a document for this frame.");
				}
			} catch (error) {
				sections.push(String(error));
			}
		}
	}
}

function messageEvidence(entry) {
	const node = entry.node;
	const names = ["data-message-id", "data-accepted-prompt-id", "data-chatgpt-search-message-ids", "data-chatgpt-selection-message-id", "data-message-author-role"];
	const identifiers = [];
	for (const name of names) {
		const owner = node.hasAttribute(name) ? node : node.querySelector("[" + name + "]");
		if (owner) {
			identifiers.push({ attribute: name, value: owner.getAttribute(name), element: elementPath(owner) });
		}
	}
	const turn = node.closest("[data-turn-key]");
	for (const [owner, name] of [[node, "data-turn-id"], [node, "data-testid"], [node, "data-content-search-unit-key"],
		[node, "data-chatgpt-search-unit-key"], [node, "id"], [turn, "data-turn-key"]]) {
		if (owner?.hasAttribute(name)) {
			identifiers.push({ attribute: name, value: owner.getAttribute(name), element: elementPath(owner) });
		}
	}
	return { key: entry.key, role: entry.role, numberedTurn: entry.ordinal, fromPage: identifiers, aliases: entry.aliases,
		position: entry.position, html: node.outerHTML };
}

const MEDIA = "img,iframe,canvas,svg,[data-d-component='image'],[data-response-widget-pending],[data-visualization-frame-anchor],[data-internal-render-app-block-state]";
function artworkState(node) {
	if (!node?.isConnected) {
		return { present: false };
	}
	const elements = node.matches(MEDIA) ? [node, ...node.querySelectorAll(MEDIA)] : Array.from(node.querySelectorAll(MEDIA));
	const box = node.getBoundingClientRect(), style = node.ownerDocument.defaultView.getComputedStyle(node);
	return { present: true, elements: node.getElementsByTagName("*").length, textLength: node.textContent.length,
		width: box.width, height: box.height, opacity: style.opacity, picturesAndGraphics: elements.map(element => {
			const style = element.ownerDocument.defaultView.getComputedStyle(element), box = element.getBoundingClientRect();
			const item = { kind: element.localName, label: element.getAttribute("alt") || element.getAttribute("aria-label"),
				width: box.width, height: box.height, opacity: style.opacity, visibility: style.visibility, display: style.display,
				state: element.getAttribute("data-internal-render-app-block-state") || element.getAttribute("aria-busy") };
			if (element.localName == "img") {
				Object.assign(item, { source: element.currentSrc, complete: element.complete, imageWidth: element.naturalWidth, imageHeight: element.naturalHeight });
			} else if (element.localName == "iframe") {
				item.source = element.getAttribute("src");
				try {
					const frame = element.contentDocument;
					item.frame = frame ? { ready: frame.readyState, artwork: artworkState(frame.documentElement) } : browserName + " could not read the frame.";
				} catch (error) {
					item.frame = String(error);
				}
			} else if (element.localName == "canvas") {
				try {
					const sample = element.ownerDocument.createElement("canvas");
					sample.width = sample.height = 16;
					sample.getContext("2d").drawImage(element, 0, 0, 16, 16);
					item.paintSample = sample.toDataURL();
				} catch (error) {
					item.paintSample = String(error);
				}
			} else if (element.localName == "svg") {
				item.drawingElements = element.childElementCount;
			}
			return item;
		}) };
}

// Resizing Firefox can change the displayed dimensions of a whole reply, its
// pictures and the contents of its frames. Keep the image's own pixel dimensions
// (imageWidth and imageHeight). They tell us when Firefox has decoded the image.
function artworkWithoutLayoutSizes(artwork) {
	return JSON.stringify(artwork, (key, value) => key == "width" || key == "height" ? undefined : value);
}

// This object belongs to one explicitly requested save. Ordinary captures never
// allocate a history. Keep one previous source copy per message, even after removal.
export function createConversationDebug({ doc, version, showStop, signal }) {
	const windows = [], retained = new Map(), handledErrors = new WeakSet(), reported = new Set();
	const lastIssues = new Map(), firstOwner = new Map(), identityEvidence = new Map();
	let previousWindow, currentMessage, currentIssues, number = 0, pendingStop = Promise.resolve();
	const debug = {
		phase: "Starting the capture",
		beginMessage(key) {
			currentMessage = key;
			currentIssues = new Set();
		},
		endMessage(key) {
			if (key == currentMessage) {
				for (const issue of lastIssues.get(key) || []) {
					if (!currentIssues.has(issue)) {
						reported.delete(issue);
					}
				}
				lastIssues.set(key, currentIssues);
				currentMessage = currentIssues = undefined;
			}
		},
		recordWindow(entries, position) {
			const visible = new Map(entries.filter(entry => !entry.conflict).map(entry => [entry.key, entry]));
			for (const entry of entries) {
				if (!entry.key || entry.conflict) {
					continue;
				}
				if (!retained.has(entry.key)) {
					debug.remember(entry);
				}
				// Freeze both sources at the first collision, before a later
				// snapshot or virtualized page can replace either of them.
				for (const name of ["messageId", "unitKey", "turnKey", "turnId", "ordinal"]) {
					if (entry[name] == null) {
						continue;
					}
					const label = JSON.stringify([name, entry.role, entry[name]]);
					const previous = firstOwner.get(label);
					if (previous && previous != entry.key) {
						for (const key of [previous, entry.key]) {
							if (!identityEvidence.has(key)) {
								identityEvidence.set(key, visible.has(key) ? messageEvidence(visible.get(key)) : retained.get(key));
							}
						}
					} else {
						firstOwner.set(label, entry.key);
					}
				}
			}
			const messages = entries.map(({ key, ordinal, role, turnId, turnKey, unitKey, messageId, resolvedIdentity, position, conflict }) =>
				({ key, numberedTurn: ordinal, role, turnId, turnKey, unitKey, messageId, resolvedIdentity, position, conflict }));
			const serialized = JSON.stringify([Math.round(position), messages]);
			if (serialized != previousWindow) {
				previousWindow = serialized;
				windows.push({ time: new Date().toISOString(), scrollPosition: position, messages });
			}
		},
		remember(entry) {
			retained.set(entry.key, messageEvidence(entry));
		},
		async stop(kind, message, { entry, related = [], occurrence, details, watch, watchNode } = {}) {
			signal.throwIfAborted();
			if (occurrence && entry && entry.key == currentMessage) {
				currentIssues.add(occurrence);
			}
			if (occurrence && reported.has(occurrence)) {
				return;
			}
			if (occurrence) {
				reported.add(occurrence);
			}
			const time = new Date();
			// Freeze everything synchronously before showing the panel or writing the clipboard.
			const sections = [];
			const state = { extensionVersion: version, browser: doc.defaultView.navigator.userAgent, page: doc.URL,
				phase: debug.phase, reason: kind, message, time: time.toISOString(), stop: ++number,
				visibility: doc.visibilityState, viewport: { width: doc.defaultView.innerWidth, height: doc.defaultView.innerHeight },
				details, currentMessage: entry && messageEvidence(entry),
				previousMessages: Array.from(new Set([entry?.key, ...related])).filter(key => retained.has(key)).map(key => retained.get(key)),
				identityEvidence: Array.from(identityEvidence.values()), capture: debug.readState?.(), observedWindows: windows };
			const readArtwork = watch && (() => artworkState(watchNode?.() || entry?.node));
			const initialArtwork = readArtwork?.();
			if (initialArtwork) {
				state.artworkAtStop = initialArtwork;
			}
			sections.push("Llaquetian Get Single File — debug report " + number, JSON.stringify(state, null, 2),
				"Full live page HTML at the stop", documentHTML(doc));
			additionalDocuments(doc, "Live page", sections);
			const original = sections.join("\n\n");
			const observations = [];
			let lastArtwork = JSON.stringify(initialArtwork);
			let lastContent = artworkWithoutLayoutSizes(initialArtwork), changesToAnnounce = 0;
			function sample() {
				const next = readArtwork(), serialized = JSON.stringify(next);
				if (serialized != lastArtwork) {
					const content = artworkWithoutLayoutSizes(next);
					const sizeOnly = content == lastContent;
					if (!sizeOnly) {
						changesToAnnounce++;
					}
					lastContent = content;
					lastArtwork = serialized;
					// Keep resizes in a manually copied report without prompting another copy.
					observations.push({ millisecondsAfterStop: Date.now() - time.getTime(), sizeOnly, artwork: next });
				}
				return changesToAnnounce;
			}
			const stopNumber = number;
			const present = () => {
				signal.throwIfAborted();
				return showStop({ number: stopNumber, message, signal, sample: readArtwork && sample, report: () => observations.length ?
					original + "\n\nChanges observed while paused\n" + JSON.stringify(observations, null, 2) : original });
			};
			// Concurrent image reads can fail in one turn. Freeze each immediately, but
			// let the reader finish with one clipboard report before showing the next.
			const currentStop = pendingStop.then(present);
			pendingStop = currentStop.catch(() => {});
			await currentStop;
			signal.throwIfAborted();
		},
		async error(error, stage) {
			if (signal.aborted || error && typeof error == "object" && handledErrors.has(error)) {
				return;
			}
			if (error && typeof error == "object") {
				handledErrors.add(error);
			}
			try {
				await debug.stop(stage, error?.message || String(error), { ...error?.evidence,
					details: { stack: error?.stack, remoteStack: error?.remoteStack, ...error?.evidence?.details } });
			} catch (failure) {
				if (!signal.aborted) {
					throw failure;
				}
			}
		}
	};
	return debug;
}
