// SPDX-License-Identifier: AGPL-3.0-or-later
/* global browser */
import { conversationKey } from "../content/chatgpt-page.js";

import { deleteById } from "./chatgpt-request.js";

const jobs = new Map();
const enabled = async () => (await browser.storage.local.get("chatDeletion")).chatDeletion === true;

export function eligible(row) {
	return row.status == "saved" && !row.deleted && !row.deleting && !row.uncertain &&
		Number.isSafeInteger(row.copy?.verifiedMessages) && row.copy.verifiedMessages > 0 &&
		Number.isSafeInteger(row.copy.bytes) && row.copy.bytes > 0 && !!row.copy.stamp && !!row.copy.startTime && Number.isInteger(row.copy.id) &&
		conversationKey(row.url)?.startsWith("c/") && new globalThis.URL(row.url).origin == "https://chatgpt.com";
}

export function recoverDeletion(row) {
	if (row.deleting) {
		row.deletionError = row.uncertain ? "Check ChatGPT. The browser closed before deletion could be verified." :
			"Deletion stopped when the browser closed. Select this chat again to continue.";
		clear(row);
	}
}

function clear(row) {
	delete row.deleting;
	delete row.deletionPaused;
	delete row.checking;
}

async function present(row) {
	const [item] = await browser.downloads.search({ id: row.copy.id });
	if (!item || item.startTime !== row.copy.startTime || item.state != "complete" || !item.exists || item.fileSize != row.copy.bytes) {
		return false;
	}
	// A later save may have overwritten the same path.
	const files = await browser.downloads.search({ filename: item.filename, state: "complete", exists: true });
	return !files.some(file => file.filename == item.filename && Date.parse(file.startTime) > Date.parse(item.startTime));
}

export function stopDeletion() {
	for (const job of jobs.values()) {
		job.cancel = true;
		job.continue?.();
	}
}

export async function deletionCommand(message, tab, change) {
	const scope = Boolean(tab.incognito);
	if (!await enabled()) {
		return { error: "Chat deletion is disabled." };
	}
	const current = jobs.get(scope);
	if (message.action != "start") {
		if (!current || current.id != message.id) {
			return { error: "This operation has ended." };
		}
		if (message.action == "cancel") {
			current.cancel = true;
		}
		current.pause = message.action == "pause";
		current.retry = message.action == "retry";
		await change(scope, rows => {
			for (const row of rows.filter(row => row.deleting == current.id)) {
				row.deletionPaused = current.pause;
			}
		});
		if (!current.pause) {
			current.continue?.();
		}
		return {};
	}
	if (current) {
		return { error: "Another deletion is in progress." };
	}
	const job = { id: globalThis.crypto.randomUUID(), scope, tab, change };
	jobs.set(scope, job);
	try {
		const rows = await change(scope, list => {
			const copies = new Map(message.copies.map(copy => [copy.url, copy]));
			const selected = list.filter(row => copies.has(row.url));
			if (!selected.length || selected.length != copies.size || selected.some(row =>
				!eligible(row) || copies.get(row.url).stamp != row.copy.stamp || copies.get(row.url).startTime != row.copy.startTime)) {
				throw new Error("The selection changed.");
			}
			for (const row of selected) {
				delete row.deletionError;
				row.deleting = job.id;
			}
			return selected;
		});
		process(job, rows).catch(() => {}).finally(() => jobs.delete(scope));
		return {};
	} catch {
		jobs.delete(scope);
		return { error: "Check the selected conversations and their saved copies again." };
	}
}

// Authorize the final click only from the temporary tab that we opened.
// Record uncertainty first. A worker restart must never repeat that click.
export async function authorizeDeletion(message, sender) {
	const job = jobs.get(Boolean(sender.tab?.incognito));
	const row = job?.row;
	if (!row || sender.frameId !== 0 || job.tabId !== sender.tab.id || job.id != message.id ||
		job.committed || conversationKey(sender.url) != conversationKey(row.url) ||
		new globalThis.URL(sender.url).origin != "https://chatgpt.com") {
		return false;
	}
	return authorize(job, row);
}

async function authorize(job, row) {
	if (!await present(row)) {
		return false;
	}
	return job.change(job.scope, async rows => {
		const item = rows.find(item => item.url == row.url && item.deleting == job.id);
		if (!item || item.uncertain || item.copy.stamp != row.copy.stamp || item.copy.id != row.copy.id ||
			item.copy.startTime != row.copy.startTime || item.copy.bytes != row.copy.bytes || !await enabled() || job.cancel || job.pause || job.committed) {
			return false;
		}
		item.uncertain = job.committed = true;
		return true;
	});
}

async function inspect(job, row) {
	if (!await present(row)) {
		return { error: "The browser cannot verify the saved file. Check your downloads." };
	}
	// Only the temporary tab reliably uses the private window's cookie store.
	if (!job.scope && !job.tab.cookieStoreId?.startsWith("firefox-container-")) {
		const result = await deleteById(row, () => authorize(job, row));
		if (result || job.committed) {
			return result;
		}
	}
	if (job.cancel || job.pause || !await enabled()) {
		return;
	}
	const tab = await browser.tabs.create({ windowId: job.tab.windowId, active: true, url: row.url });
	job.tabId = tab.id;
	job.row = row;
	job.committed = false;
	try {
		for (let attempt = 0; attempt < 120 && !job.cancel; attempt++) {
			const current = await browser.tabs.get(tab.id);
			if (current.status == "complete" && !current.pendingUrl) {
				if (conversationKey(current.url) != conversationKey(row.url)) {
					break;
				}
				return await browser.tabs.sendMessage(tab.id, {
					method: "content.deleteSavedChat", stamp: row.copy.stamp, key: conversationKey(row.url), id: job.id
				}, { frameId: 0 });
			}
			await new Promise(resolve => globalThis.setTimeout(resolve, 250));
		}
		return { error: "ChatGPT did not open the requested chat." };
	} finally {
		job.row = undefined;
		const current = await browser.tabs.get(tab.id).catch(() => null);
		if (current && (current.url == row.url || current.url == "https://chatgpt.com/")) {
			await browser.tabs.remove(tab.id).catch(() => {});
		}
	}
}

async function process(job, rows) {
	const update = (row, edit) => job.change(job.scope, items => {
		const item = items.find(item => item.url == row.url && item.deleting == job.id);
		if (item) {
			edit(item);
		}
	});
	const wait = async () => {
		if (job.pause && !job.cancel) {
			await new Promise(resolve => { job.continue = resolve; });
			delete job.continue;
		}
	};
	const watcher = (changes, area) => {
		if (area == "local" && changes.chatDeletion && changes.chatDeletion.newValue !== true) {
			job.cancel = true;
			job.continue?.();
		}
	};
	browser.storage.onChanged.addListener(watcher);
	try {
		for (const row of rows) {
			do {
				await wait();
				if (job.cancel || !await enabled()) {
					return;
				}
				job.retry = job.committed = false;
				await update(row, item => {
					item.checking = true;
					delete item.deletionError;
				});
				const result = await inspect(job, row).catch(() => null);
				if (result?.deleted && job.committed) {
					await update(row, item => {
						clear(item);
						delete item.uncertain;
						item.deleted = true;
					});
					break;
				}
				if (job.pause && !job.committed) {
					job.retry = true;
					continue;
				}
				if (job.cancel && !job.committed) {
					return;
				}
				const error = job.committed ? "Deletion could not be verified. Check ChatGPT before doing anything else." :
					result?.error || "The extension could not verify the conversation.";
				job.pause = !result?.changed;
				await update(row, item => {
					item.deletionError = error;
					item.deletionPaused = job.pause;
				});
				await wait();
				if (job.committed || !job.retry) {
					await update(row, clear);
					break;
				}
			} while (job.retry);
		}
	} finally {
		browser.storage.onChanged.removeListener(watcher);
		await job.change(job.scope, list => list.filter(row => row.deleting == job.id).forEach(clear));
	}
}
