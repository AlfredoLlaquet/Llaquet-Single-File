// SPDX-License-Identifier: AGPL-3.0-or-later
// Always use the tab identified by the browser. Firefox can send a request
// directly to a numbered frame. In Chrome each frame checks its position
// inside the tab before answering.
function askFrame(tabs, tabId, frameId, message) {
	if (Array.isArray(frameId) && frameId.length && frameId.every(index => Number.isInteger(index) && index >= 0)) {
		return tabs.sendMessage(tabId, { ...message, framePath: frameId });
	}
	if (Number.isInteger(frameId) && frameId > 0) {
		return tabs.sendMessage(tabId, message, { frameId });
	}
}

export async function readConversationRenderer(tabs, tabId, { frameId, waitForOpacity }) {
	const visited = new Set();
	while (frameId && !visited.has(String(frameId))) {
		visited.add(String(frameId));
		try {
			const result = await askFrame(tabs, tabId, frameId, { method: "content.readConversationRenderer", waitForOpacity });
			if (!result?.child) {
				// Chrome needs an explicit response even when the frame has gone.
				return result || {};
			}
			frameId = result.child;
		} catch { break; } // A closed frame can still have visible pixels in the tab.
	}
	return {};
}

export async function conversationGraphicRevealing(tabs, tabId, frameId, visited = new Set()) {
	if (!frameId || visited.has(String(frameId))) {
		return false;
	}
	visited.add(String(frameId));
	try {
		const paint = await askFrame(tabs, tabId, frameId, { method: "content.getConversationGraphicPaint" });
		if (paint?.revealing) {
			return true;
		}
		for (const child of paint?.frames || []) {
			if (await conversationGraphicRevealing(tabs, tabId, child, visited)) {
				return true;
			}
		}
	} catch { /* The tab still supplies pixels when the drawing itself is inaccessible. */ }
	return false;
}
