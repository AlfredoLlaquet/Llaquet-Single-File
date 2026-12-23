// SPDX-License-Identifier: AGPL-3.0-or-later
/* global browser, document, location */
import { conversationKey, conversationRoot, getNodes } from "./chatgpt-page.js";
import { describe } from "./chatgpt-order.js";

// Use the final message in the collected order, even when ChatGPT has
// already unloaded that message from the page. Store no conversation text.
export function messageStamp(record) {
	return record?.messageId ? "message/" + record.messageId : record?.turnId ? "turn/" + record.turnId : undefined;
}

function latest(root = conversationRoot(document)) {
	if (!root.isConnected) {
		return;
	}
	const owner = root.closest("[data-conversation-id]") || root.querySelector("[data-web-mobile-conversation][data-conversation-id]");
	if (owner && "c/" + owner.dataset.conversationId != conversationKey(location.href)) {
		return;
	}
	const nodes = getNodes(root).filter(node => node.getClientRects().length).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
	if (nodes.length && !document.querySelector("[data-testid=\"stop-button\"],[data-is-streaming=\"true\"],[data-message-streaming=\"true\"]")) {
		return messageStamp(describe(nodes.at(-1)));
	}
}

function visible(parent, selector) {
	return Array.from(parent.querySelectorAll(selector)).filter(node => node.getClientRects().length && !node.closest("[hidden],[inert]"));
}

function unique(nodes) {
	return nodes.length == 1 ? nodes[0] : undefined;
}

const sleep = ms => new Promise(resolve => globalThis.setTimeout(resolve, ms));
async function wait(read, count = 40) {
	for (let index = 0; index < count; index++) {
		const value = read();
		if (value) {
			return value;
		}
		await sleep(150);
	}
}

const dialogs = "[role=\"dialog\"],[role=\"alertdialog\"],dialog[open]";
const checks = "input[type=\"checkbox\"],[role=\"checkbox\"],[role=\"switch\"]";
function checked(control) {
	return control.matches("input") ? control.checked : control.getAttribute("aria-checked") != "false";
}
function outsideChat(node) {
	return !node.closest("main article,[data-message-author-role],[data-message-id],[data-turn-key],[data-testid^=\"conversation-turn-\"],[contenteditable=\"true\"]");
}

export async function deleteSavedChat({ id, key, stamp }) {
	const problem = error => ({ error });
	const changed = { changed: true, error: "The conversation has changed since it was saved." };
	const here = () => location.origin == "https://chatgpt.com" && key.startsWith("c/") && conversationKey(location.href) == key;
	if (!stamp || !here() || !await wait(latest, 150)) {
		return { error: "The requested chat could not be verified." };
	}
	await sleep(1200);
	if (!here() || document.hidden || visible(document, dialogs + ",[role=\"menu\"]").length) {
		return problem("Keep this chat visible and close any open menus or dialogs before retrying.");
	}
	// Dialogs can hide the rest of the app from accessibility tools.
	// Keep checking the very same message list behind the dialog.
	const root = conversationRoot(document);
	if (latest(root) != stamp) {
		return changed;
	}
	// The active conversation's header can identify an older chat that is
	// absent from the sidebar. Never open a menu by matching title text.
	const links = () => visible(document, "nav a[href],aside a[href],[role=\"navigation\"] a[href]")
		.filter(link => link.origin == location.origin && conversationKey(link.href) == key && outsideChat(link));
	const link = unique(links());
	const header = unique(visible(document, [
		"main header button[data-chat-title-menu=\"true\"][aria-haspopup=\"menu\"]",
		"header [data-testid=\"conversation-options-button\"]", "#page-header [data-testid=\"conversation-options-button\"]",
		"header button[aria-label=\"Conversation options\"]"
	].join(",")).filter(outsideChat));
	const row = link?.closest("[data-sidebar-archive-chatgpt-id]");
	if (row && row.getAttribute("data-sidebar-archive-chatgpt-id") !== key.slice(2)) {
		return problem("The sidebar identifies a different conversation. Nothing was deleted.");
	}
	const actions = "button[aria-haspopup=\"menu\"],button[data-testid$=\"-options\"],button[aria-label*=\"options\" i]";
	const opener = header || (link && unique(visible(row || link, actions).filter(button =>
		!row || button.closest("[data-sidebar-archive-chatgpt-id]") == row)));
	if (!opener || !outsideChat(opener)) {
		return problem("The extension could not find a unique actions menu for this chat.");
	}
	if (opener.hasAttribute("data-state") && opener.getAttribute("aria-haspopup") == "menu") {
		opener.dispatchEvent(new globalThis.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
		await sleep(150);
	}
	if (!visible(document, "[role=menu]").length && opener.getAttribute("aria-expanded") != "true") {
		opener.click();
	}
	const menu = await wait(() => unique(visible(document, "[role=\"menu\"]").filter(outsideChat)));
	if (!menu || (opener.getAttribute("aria-controls") && opener.getAttribute("aria-controls") != menu.id)) {
		return problem("The extension could not verify which chat menu opened.");
	}
	const remove = unique(visible(menu, "[role=\"menuitem\"],button").filter(node =>
		node.matches("[data-testid=\"delete-conversation-menu-item\"]") || /^(Delete|Delete chat|Eliminar|Eliminar chat)$/.test(node.innerText.trim())));
	if (!remove) {
		return problem("The chat menu did not contain a unique Delete command.");
	}
	if (!here() || latest(root) != stamp || document.hidden) {
		return problem("The chat changed or became hidden before the extension could select Delete.");
	}
	remove.click();
	const dialog = await wait(() => unique(visible(document, dialogs).filter(outsideChat)));
	if (!dialog || !/delete (this )?(chat|conversation)|eliminar (este )?(chat|conversación)/i.test(dialog.innerText)) {
		return problem("The extension could not identify the chat deletion dialog.");
	}
	const confirm = unique(visible(dialog, "button").filter(node =>
		/^(Delete chat|Delete|Eliminar chat|Eliminar)$/.test(node.innerText.trim()) || node.matches("[data-testid=\"delete-conversation-confirm-button\"]")));
	if (!confirm) {
		return problem("The extension could not identify a unique confirmation button.");
	}
	for (const box of visible(dialog, checks)) {
		if (checked(box) && !box.disabled) {
			box.click();
			await sleep(100);
		}
	}
	if (Array.from(dialog.querySelectorAll(checks)).some(checked)) {
		return problem("The extension could not clear the option to delete files. Nothing was deleted.");
	}
	const ready = () => here() && !document.hidden && confirm.isConnected && !confirm.disabled && dialog.contains(confirm) &&
		!Array.from(dialog.querySelectorAll(checks)).some(checked) && latest(root) == stamp;
	if (!ready() || !await browser.runtime.sendMessage({ method: "ui.batch.authorizeDeletion", id }) || !ready()) {
		return problem("The extension could not confirm the chat, saved copy and file options.");
	}
	confirm.click();
	const verified = await wait(() => !dialog.isConnected && location.origin == "https://chatgpt.com" && !here() && !links().length &&
		(link || visible(document, "[role=\"status\"],[role=\"alert\"],[data-sonner-toast]").some(node =>
			/chat (was )?deleted|conversation (was )?deleted|chat eliminado/i.test(node.innerText))));
	return verified ? { deleted: true } : problem("ChatGPT did not confirm deletion.");
}
