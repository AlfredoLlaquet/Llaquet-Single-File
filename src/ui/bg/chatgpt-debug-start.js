// SPDX-License-Identifier: AGPL-3.0-or-later
/* global browser, Blob, URL */

import { browserName } from "../../core/content/chatgpt-browser.js";

// A tab with no working content script cannot display the normal pause panel.
// Read the page before opening the report. Never include a different page
// if the tab navigated between the failure and this request.
export async function showDebugStartupError(tab, error, automaticCopy, offscreen) {
	const details = { time: new Date().toISOString(), extensionVersion: browser.runtime.getManifest().version,
		browser: globalThis.navigator.userAgent, page: tab.url, stage: "Starting or contacting the capture in " + browserName,
		message: error.message || String(error), stack: error.stack, automaticCopy };
	let html;
	try {
		if (offscreen) {
			const [frame] = await browser.scripting.executeScript({
				target: { tabId: tab.id, frameIds: [0] }, func: readCurrentPage, args: [tab.url]
			});
			html = frame?.result;
		} else {
			[html] = await browser.tabs.executeScript(tab.id, { frameId: 0, code:
				"(" + readCurrentPage.toString() + ")(" + JSON.stringify(tab.url) + ")" });
		}
	} catch (readError) {
		details.pageAccess = String(readError);
	}
	const report = "Llaquetian Get Single File — debug report\n\n" + JSON.stringify(details, null, 2) +
		"\n\nFull live page HTML at the stop\n\n" + (html || browserName + " could not read the conversation tab.");
	// Chrome's worker cannot create blob URLs. Its offscreen document holds
	// the bytes in memory until the report tab reads them or closes.
	const data = JSON.stringify({ report, automaticCopy });
	const url = offscreen ? await offscreen.getBlobURL(data, "application/json") : URL.createObjectURL(new Blob([data], { type: "application/json" }));
	const release = () => offscreen ? offscreen.revokeObjectURL(url).catch(() => {}) : URL.revokeObjectURL(url);
	try {
		const reportTab = await browser.tabs.create({ url: browser.runtime.getURL("src/ui/pages/chatgpt-debug-start.html") + "#" + encodeURIComponent(url) });
		const closed = id => {
			if (id == reportTab.id) {
				release();
				browser.tabs.onRemoved.removeListener(closed);
			}
		};
		browser.tabs.onRemoved.addListener(closed);
	} catch (openError) {
		await release();
		throw openError;
	}
}

// Both browsers run this function inside the conversation tab. It must
// be self-contained because only its source and argument go to that tab.
function readCurrentPage(address) {
	const { location, document, XMLSerializer } = globalThis;
	if (location.href === address && document.documentElement) {
		const doctype = document.doctype ? new XMLSerializer().serializeToString(document.doctype) + "\n" : "";
		return doctype + document.documentElement.outerHTML;
	}
}
