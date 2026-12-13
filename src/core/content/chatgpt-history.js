// SPDX-License-Identifier: AGPL-3.0-or-later
// Llaquetian Get Single File, 2026-12-13.

import { TURN } from "./chatgpt-controls.js";

const NOTICE = "[role='alert'],[role='status'],[aria-live='polite'],[aria-live='assertive'],[data-testid*='error'],[data-testid*='retry']";
const BUTTON = "button,[role='button']";
const OUTSIDE_HISTORY = [
	TURN, "[data-message-id]", "[data-message-role]", "[data-turn]", "[data-accepted-prompt-id]", "[data-chatgpt-selection-message-id]",
	"[data-message-content-controls]", "[data-conversation-role]", "[role='toolbar']", ".turn-action-controls",
	"article", "aside", "nav", "form", "dialog", "[role='navigation']", "[role='dialog']", "[role='menu']", "[role='textbox']",
	"pre", "code", "blockquote", "a", "textarea", "[contenteditable]", ".markdown", ".sr-only"
].join(",");

function normalize(value) {
	return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").trim();
}

// Match the purpose of the notice. Color, a generic error, or a button named
// Retry alone cannot distinguish loading history from resending a prompt.
export function historyLoadFailed(text) {
	// Firefox can report adjacent inline text and button captions as a
	// single word, for example "messagesRetry".
	const message = normalize(text).replace(/(?:retry|try again|reintentar|volver a intentarlo|torna-ho a provar|torna-ho a intentar)$/, "");
	const loading = /\b(?:load(?:ing|ed)?|fetch(?:ing|ed)?|retriev(?:e|ing|ed)|cargar|cargado|cargando|carregar|carregat|carregant)\b/;
	const failure = /\b(?:fail(?:ed|ure)?|error|problem|issue|went wrong|trouble|unable|cannot|can't|couldn't|could not|did not|didn't|not able)\b/;
	const localizedFailure = /\b(?:no (?:se |s'|hem |hemos |es |ha |han )*(?:pud\w+|pued\w+|pogut|pot|pod\w+)|problema|salio mal|ha anat malament|imposible|impossible)\b/;
	const history = /\b(?:messages|conversation|chat history|rest of (?:this |the )?chat|mensajes|conversacion|historial|missatges|conversa)\b/;
	const otherAction = /\b(?:send\w*|sent|resend|generat\w*|responses?|upload\w*|files?|images?|attachments?|preview|voice|settings|title|search|enviar|respuestas?|imagen\w*|archivos?|fitxers?|imatges?|respostes?)\b/;
	return message.length <= 400 && loading.test(message) && (failure.test(message) || localizedFailure.test(message)) &&
		history.test(message) && !otherAction.test(message);
}

function retryLabel(element) {
	const retry = /^(?:retry|try again|retry loading (?:older |earlier |previous |more )?messages|reintentar|volver a intentarlo|intentar de nuevo|torna-ho a provar|torna-ho a intentar|tornar-ho a provar)$/;
	const text = element.textContent.trim();
	const label = element.getAttribute("aria-label") || text || element.getAttribute("title") || "";
	return retry.test(normalize(label)) && (!text || retry.test(normalize(text)));
}

// Do not search the whole document for every change in a scrolling timeline.
// Most mutations replace messages, animate controls or adjust spacer heights.
export function historyNoticeChanged(changes, units) {
	const excluded = units + "," + OUTSIDE_HISTORY;
	return changes.some(({ target, type, addedNodes }) => {
		const parent = target.nodeType == 1 ? target : target.parentElement;
		if (!parent || parent.closest(excluded)) {
			return false;
		}
		if (parent.closest(NOTICE) || parent.matches(BUTTON) && retryLabel(parent)) {
			return true;
		}
		if (type == "attributes") {
			return false;
		}
		for (const node of type == "characterData" ? [target] : addedNodes) {
			if (node.nodeType == 1 && node.matches(excluded)) {
				continue;
			}
			if (node.nodeType == 1 && (node.matches(NOTICE) || node.querySelector(NOTICE) || node.matches(BUTTON) && retryLabel(node)) ||
				historyLoadFailed(node.textContent.slice(0, 400))) {
				return true;
			}
		}
		return false;
	});
}

// A notice can be a sibling of the transcript, with no error-specific role
// or class. Start with alerts and retry buttons, then find the smallest local
// container with an explanation. Never borrow a control from a nearby turn.
export function findHistoryFailure(root, units, isDisplayed) {
	const doc = root.ownerDocument;
	const main = root.closest("main,[role='main']") || root;
	const excluded = units + "," + OUTSIDE_HISTORY;
	let first, failure;
	for (const source of doc.querySelectorAll(NOTICE + "," + BUTTON)) {
		const button = source.matches(BUTTON);
		if (button && !retryLabel(source) || source.closest(excluded)) {
			continue;
		}
		if (!main.contains(source) && !source.closest(NOTICE) && !source.parentElement?.querySelector(NOTICE) || !isDisplayed(source)) {
			continue;
		}
		for (let box = source; box && box != root && box != main && box != doc.body; box = box.parentElement) {
			if (box.querySelector(excluded) || box.querySelector("main,[role='main']")) {
				break;
			}
			const actions = box.matches(BUTTON) ? [box] : Array.from(box.querySelectorAll(BUTTON)).filter(isDisplayed);
			// A button can be flush against the warning. Keep its caption out of
			// the explanation, particularly when there are several controls.
			let text = box.innerText || box.getAttribute("aria-label") || "";
			for (const action of actions) {
				if (action.innerText) {
					text = text.replace(action.innerText, " ");
				}
			}
			if (!historyLoadFailed(text)) {
				if (!button || box != source && box.matches(NOTICE)) {
					break;
				}
				continue;
			}
			first ||= root.querySelector(units);
			// A conventional timeline starts with the oldest row. A reverse
			// layout can also place its banner last in document order.
			if (first && !(box.compareDocumentPosition(first) & doc.defaultView.Node.DOCUMENT_POSITION_FOLLOWING) &&
				box.getBoundingClientRect().top > first.getBoundingClientRect().top) {
				break;
			}
			const retry = actions.length == 1 && actions[0];
			const usable = retry && retryLabel(retry) && !retry.form && !retry.closest("[disabled],[aria-disabled='true'],[aria-busy='true']") &&
				!retry.matches("[form],[formaction],[type='submit'],[type='reset'],[popovertarget],[commandfor]");
			if (usable) {
				return { element: box, text, retry };
			}
			// A separate Retry button can share a wrapper with the alert. Keep
			// the warning even when no uniquely associated control is usable.
			failure ||= { element: box, text };
			break;
		}
	}
	return failure;
}

// A changed scroll height or a vanished alert is not proof of recovery.
// Look for a lower numbered turn, or a different readable message preceding
// the previous first message in a single view, including during the sweep.
export function earlierMessage(entries, boundary) {
	if (!boundary || entries.some(entry => entry.conflict)) {
		return;
	}
	const anchor = entries.findIndex(entry => entry.key == boundary.key);
	return entries.find((entry, index) => entry.key && entry.key != boundary.key &&
		(entry.ordinal < boundary.ordinal || index < anchor && (entry.identity || entry.ordinal !== undefined)) &&
		(entry.node.textContent.trim() || entry.node.querySelector("img,canvas,video,iframe")));
}
