// SPDX-License-Identifier: AGPL-3.0-or-later
/* global browser */

// Only the background writes the list. A panel may close at any point, and
// two windows can submit changes before either sees a storage notification.
let changes = Promise.resolve();
function change(privateWindow, edit) {
	const pending = changes.then(async () => {
		const storage = privateWindow ? browser.storage.session : browser.storage.local;
		const key = privateWindow ? "privateBatchUrls" : "batchUrls";
		const rows = (await storage.get(key))[key] || [];
		const previous = JSON.stringify(rows);
		const result = await edit(rows);
		if (previous != JSON.stringify(rows)) {
			await storage.set({ [key]: rows });
		}
		return result;
	});
	changes = pending.catch(() => {});
	return pending;
}

function address(value) {
	try {
		const url = new globalThis.URL(value);
		if (["http:", "https:", "file:"].includes(url.protocol)) {
			return url.href;
		}
	} catch { /* Report skipped addresses together after the last addition. */ }
}

function listedAddresses(values) {
	return Array.from(new Set(values.map(address).filter(Boolean)));
}

// Save selected links starts with just that selection in view. Use a short
// reference in the address bar so a private link never becomes part of it.
export async function openSelectedLinks(tab, links) {
	const urls = listedAddresses(links);
	await addToBatch(urls, tab.incognito);
	const key = "selectedBatch-" + globalThis.crypto.randomUUID();
	await browser.storage.session.set({ [key]: urls });
	try {
		return await browser.tabs.create({
			active: true, windowId: tab.windowId, url: "/src/ui/pages/batch-save-urls.html#" + key
		});
	} catch (error) {
		await browser.storage.session.remove(key);
		throw error;
	}
}

export function addToBatch(values, privateWindow) {
	return change(privateWindow, rows => {
		const existing = new Set(rows.map(row => row.url));
		let added = 0, duplicates = 0, skipped = 0;
		for (const value of values) {
			const url = address(value);
			if (!url) {
				skipped++;
			} else if (existing.has(url)) {
				duplicates++;
			} else {
				rows.push({ url });
				existing.add(url);
				added++;
			}
		}
		return { added, duplicates, skipped };
	});
}

export function describeAddition({ added, duplicates, skipped }) {
	const report = [];
	if (added) {
		report.push(browser.i18n.getMessage(added == 1 ? "batchAddedOne" : "batchAddedMany", String(added)));
	}
	if (duplicates) {
		report.push(browser.i18n.getMessage(duplicates == 1 ? "batchDuplicate" : "batchDuplicates", String(duplicates)));
	}
	if (skipped || !report.length) {
		report.push(browser.i18n.getMessage("batchUnsupported"));
	}
	return report.join(" ");
}

async function selectedUrls(tab) {
	const tabs = await browser.tabs.query({ windowId: tab.windowId, highlighted: true });
	// The full batch tab necessarily belongs to the selection. Omit it
	// before counting skipped pages in the confirmation.
	const ownPage = browser.runtime.getURL("src/ui/pages/batch-save-urls.html");
	return tabs.sort((left, right) => left.index - right.index)
		.map(item => item.url).filter(url => url?.split("#")[0] != ownPage);
}

export async function queueFromTab(action, tab, linkUrl) {
	let text;
	try {
		const urls = action == "add-selected-tabs-to-batch" ? await selectedUrls(tab) :
			[action == "add-link-to-batch" ? linkUrl : tab.url];
		text = describeAddition(await addToBatch(urls, tab.incognito));
	} catch {
		text = browser.i18n.getMessage("batchChangeFailed");
	}
	try {
		await browser.tabs.sendMessage(tab.id, { method: "content.batchNotice", text }, { frameId: 0 });
	} catch { /* A restricted page cannot display the notice. */ }
}

// A restarted background can resume paused work. Anything else left in the
// middle of a save stays in the list so the reader can try again.
export function recoverBatch(tasks) {
	return Promise.all([false, true].map(privateWindow => change(privateWindow, rows => {
		const active = new Map(tasks.filter(task => task.options.batch?.privateWindow == privateWindow)
			.map(task => [task.options.originalUrl, task.options.batch.id]));
		for (const row of rows) {
			if (row.saving && active.get(row.url) != row.saving) {
				delete row.saving;
				row.status = "batchRetry";
			}
		}
	})));
}

export function finishBatchUrl({ batch, originalUrl }, success) {
	return change(batch.privateWindow, rows => {
		const index = rows.findIndex(row => row.url == originalUrl && row.saving == batch.id);
		if (index != -1) {
			if (success) {
				rows.splice(index, 1);
			} else {
				rows[index] = { url: originalUrl, status: "batchRetry" };
			}
		}
	});
}

export async function onBatchMessage(message, sender, business) {
	const page = browser.runtime.getURL("src/ui/pages/batch-save-urls.html");
	if (sender.url?.split("#")[0] != page) {
		return;
	}
	try {
		const tab = await browser.tabs.get(message.tabId);
		const privateWindow = Boolean(tab.incognito);
		const selected = new Set(message.urls);
		switch (message.method) {
			case "ui.batch.get":
				return await change(privateWindow, rows => ({ rows, privateWindow }));
			case "ui.batch.add": {
				const urls = message.source == "current" ? [tab.url] : message.source == "selected" ? await selectedUrls(tab) : message.urls;
				return { notice: describeAddition(await addToBatch(urls, privateWindow)), addresses: listedAddresses(urls) };
			}
			case "ui.batch.remove":
				return await change(privateWindow, rows => {
					for (let index = rows.length - 1; index >= 0; index--) {
						if (!rows[index].saving && selected.has(rows[index].url)) {
							rows.splice(index, 1);
						}
					}
					return {};
				});
			case "ui.batch.save":
				return await submit(business, tab, privateWindow, selected, message);
		}
	} catch {
		return { error: browser.i18n.getMessage("batchChangeFailed") };
	}
}

async function submit(business, tab, privateWindow, selected, { profileName, archive }) {
	const batch = { id: globalThis.crypto.randomUUID(), windowId: tab.windowId, privateWindow };
	const urls = await change(privateWindow, rows => {
		// A selection can have a different order from the original list.
		const available = new Map(rows.filter(row => !row.saving).map(row => [row.url, row]));
		const ready = Array.from(selected, url => available.get(url)).filter(Boolean);
		for (const row of ready) {
			row.saving = batch.id;
			delete row.status;
		}
		return ready.map(row => row.url);
	});
	if (!urls.length) {
		return {};
	}
	let result;
	try {
		result = await (archive ? business.addUrlsToArchive(urls, profileName, tab, { batch }) :
			business.saveUrls(urls, { batch }, profileName));
		return result;
	} finally {
		const skipped = new Set(result?.skippedUrls);
		await change(privateWindow, rows => {
			for (const row of rows) {
				if (row.saving == batch.id && (!result || result.error || skipped.has(row.url))) {
					delete row.saving;
					row.status = skipped.has(row.url) ? "batchSaveUrlsSkippedByRule" : "batchRetry";
				}
			}
		});
	}
}
