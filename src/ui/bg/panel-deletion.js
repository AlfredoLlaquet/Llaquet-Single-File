// SPDX-License-Identifier: AGPL-3.0-or-later
/* global browser, document, window */
import { createPanelSession } from "../../core/bg/batch-deletion.js";

// Both browsers load the session before the first view reads its settings.
window.batchPanel = openPanel();
document.getElementById("view-panel").src = "options.html#side-panel";

// Only the top-level panel hosts the session. Opening panel.html or a
// #side-panel address in a browser tab must never create one.
async function openPanel() {
	const api = browser.tabs.getCurrent ? browser : globalThis.chrome;
	if (window.top != window || await api.tabs.getCurrent()) {
		return;
	}
	const { id, incognito } = await api.windows.getCurrent();
	const key = incognito ? "privateBatchUrls" : "batchUrls";
	const area = incognito ? "session" : "local";
	const record = (item, result) => browser.runtime.sendMessage({
		method: "ui.batch.recordDeletion", privateWindow: !!incognito,
		url: item.url, group: item.group, result
	}).catch(() => {});
	// A spanning extension may have only the ordinary profile's cookies
	// even inside a private window. Never send those for a private batch.
	const panel = createPanelSession(record, !incognito || api.extension.inIncognitoContext === true);
	const close = () => {
		const sent = panel.current?.sent;
		panel.close();
		if (sent) {
			record(sent, { state: "unknown" });
		}
	};
	window.addEventListener("pagehide", close, { once: true });
	api.sidePanel?.onClosed?.addListener(event => {
		if (event.windowId == id) {
			close();
		}
	});
	browser.storage.onChanged.addListener((changes, name) => {
		if (name == "local" && changes.chatDeletion) {
			panel.setEnabled(changes.chatDeletion.newValue === true);
		}
		if (name == area && changes[key]) {
			panel.setRows(changes[key].newValue || []);
		}
	});
	panel.setEnabled((await browser.storage.local.get("chatDeletion")).chatDeletion === true);
	panel.save = async message => {
		const result = await browser.runtime.sendMessage(message);
		if (result?.group && !result.error && result.privateWindow == !!incognito) {
			panel.launched(result.group);
		}
		return result;
	};
	return panel;
}
