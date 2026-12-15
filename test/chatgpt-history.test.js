// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { clickHistoryRetry, earlierMessage, historyLoadFailed } from "../src/core/content/chatgpt-history.js";

test("A loading problem can refer to messages, history or the rest of a conversation", () => {
	for (const text of [
		"The rest of the conversation could not be loaded. Retry",
		"Could not load earlier messagesRetry",
		"Unable to load previous messages. Try again.",
		"We couldn’t load the rest of this chat.",
		"The rest of the chat could not be loaded. Retry",
		"Couldn't load the rest of your chat. Try again",
		"There was a problem fetching older messages.",
		"Something went wrong while loading more messages.",
		"There was an issue loading earlier messages.",
		"Chat history failed to load.",
		"ChatGPT could not retrieve more messages.",
		"Error loading messages",
		"No se pudo cargar el resto de la conversación. Reintentar",
		"No hemos podido cargar los mensajes anteriores.",
		"Algo salió mal al cargar los mensajes anteriores.",
		"No s’han pogut carregar els missatges anteriors. Torna-ho a provar",
		"Hi ha hagut un problema en carregar la resta de la conversa.",
		"Alguna cosa ha anat malament en carregar més missatges."
	]) {
		assert.ok(historyLoadFailed(text), text);
	}
});

test("A Retry attempt counts only when the intended button receives the click", () => {
	let listener;
	const button = {
		addEventListener(type, handler) {
			assert.equal(type, "click");
			listener = handler;
		},
		removeEventListener(type, handler) {
			assert.equal(type, "click");
			assert.equal(handler, listener);
			listener = undefined;
		},
		click() { listener({ target: button }); }
	};
	assert.equal(clickHistoryRetry(button), true);
	assert.equal(listener, undefined);
	button.click = () => listener({ target: {} });
	assert.equal(clickHistoryRetry(button), false);
	button.click = () => {};
	assert.equal(clickHistoryRetry(button), false);
	button.click = () => { throw new Error("Cannot click"); };
	assert.throws(() => clickHistoryRetry(button), /Cannot click/);
	assert.equal(listener, undefined);
});

test("Other failed operations and notices that ChatGPT is still loading do not trigger recovery", () => {
	for (const text of [
		"Retry",
		"Something went wrong. Retry",
		"Loading earlier messages…",
		"Failed to send message. Retry",
		"Failed to load images from earlier messages. Retry",
		"Failed to load conversation settings. Retry",
		"Unable to load your response. Retry",
		"An error occurred while generating the response. Try again.",
		"Error al cargar los archivos de la conversación. Reintentar",
		"Error en carregar les imatges dels missatges"
	]) {
		assert.equal(historyLoadFailed(text), false, text);
	}
});

function message(key, ordinal, text = "Repeated text") {
	return { key, ordinal, identity: key, node: { textContent: text, querySelector: () => null } };
}

test("Earlier numbered turns or a newly observed predecessor establish that older messages appeared", () => {
	const first = message("initial", 5);
	const numbered = message("earlier", 3);
	assert.equal(earlierMessage([numbered, message("next", 4)], first), numbered);
	const unnumbered = message("earlier");
	assert.equal(earlierMessage([unnumbered, first], first), unnumbered);
	const picture = message("picture", undefined, "");
	picture.node.querySelector = () => ({});
	assert.equal(earlierMessage([picture, first], first), picture);
});

test("The disappearance of the notice, a moved message or a new message at the bottom cannot prove recovery", () => {
	const first = message("initial");
	const different = message("different");
	for (const view of [
		[], [first], [{ ...first, position: 600 }], [first, different], [different],
		[{ ...different, conflict: true }, first], [message("placeholder", undefined, ""), first],
		[{ ...different, identity: undefined }, first]
	]) {
		assert.equal(earlierMessage(view, first), undefined);
	}
	assert.equal(earlierMessage([different, first], undefined), undefined);
});
