// SPDX-License-Identifier: AGPL-3.0-or-later
/* global browser, document */
// Consent belongs to this installation. Changing profiles or importing
// someone else's settings must never turn on conversation deletion.
const input = document.getElementById("chatDeletion");
if (globalThis.frameElement?.id == "view-panel") {
	globalThis.parent.batchPanel?.then(panel => {
		if (panel) {
			input.parentElement.hidden = false;
		}
	});
}
browser.storage.local.get("chatDeletion").then(settings => {
	input.checked = settings.chatDeletion === true;
	input.disabled = false;
});
input.addEventListener("change", async event => {
	event.stopPropagation();
	input.disabled = true;
	try {
		await browser.storage.local.set({ chatDeletion: input.checked });
	} catch {
		input.checked = !input.checked;
		globalThis.alert("The browser could not save the chat deletion setting.");
	} finally {
		input.disabled = false;
	}
});
browser.storage.onChanged.addListener((changes, area) => {
	if (area == "local" && changes.chatDeletion) {
		input.checked = changes.chatDeletion.newValue === true;
	}
});
