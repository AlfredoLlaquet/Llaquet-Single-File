// SPDX-License-Identifier: AGPL-3.0-or-later
/* global browser */

// The URL contains a random batch identifier. Titles and addresses stay in
// the list for the matching private or regular browser session.
const address = group => browser.runtime.getURL("src/ui/pages/batch-progress.html") + "#" + group;
const matching = (tab, group) => tab.url == address(group) || tab.pendingUrl == address(group);
const opening = new Map();

export async function showProgress(windowId, group) {
	const key = windowId + "/" + group;
	if (!opening.has(key)) {
		const open = async () => {
			const tabs = await browser.tabs.query({ windowId });
			const existing = tabs.find(tab => matching(tab, group));
			if (existing) {
				return browser.tabs.update(existing.id, { active: true });
			}
			return browser.tabs.create({ windowId, url: address(group), active: true });
		};
		opening.set(key, open().finally(() => opening.delete(key)));
	}
	return opening.get(key);
}

export async function captureTabOptions(batch, foreground) {
	const { windowId, group } = batch;
	const tabs = await browser.tabs.query({ windowId });
	const progress = tabs.find(tab => matching(tab, group));
	const options = { windowId, active: foreground };
	if (progress) {
		options.openerTabId = progress.id;
		// If the reader switched away, let a hidden conversation wait for
		// Return to conversation. Closing the progress tab removes this guard.
		options.active = foreground && progress.active;
	}
	return options;
}

export async function returnToProgress(id, batch) {
	const tabs = await browser.tabs.query({ windowId: batch.windowId });
	const progress = tabs.find(tab => matching(tab, batch.group));
	if (progress && tabs.some(tab => tab.id == id && tab.active)) {
		await browser.tabs.update(progress.id, { active: true });
	}
}

export function recordActivity(row, action, detail) {
	// Store each event only once, alongside the affected address. Removing
	// the address also removes its private log. No image or HTML goes here.
	if (row.run?.started) {
		const event = [Date.now(), action];
		if (detail) {
			event.push(detail);
		}
		(row.events ||= []).push(event);
	}
}
