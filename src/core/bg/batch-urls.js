// SPDX-License-Identifier: AGPL-3.0-or-later
/* global browser */
import { recordActivity, showProgress } from "./batch-progress.js";
import { projectPageId } from "../content/chatgpt-project.js";
import { chatId, projectPages, sessionHeaders } from "./chatgpt-request.js";
import { deletionError, recoverDeletion } from "./batch-deletion.js";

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
		const url = new globalThis.URL(typeof value == "string" ? value : value.url);
		if (["http:", "https:", "file:"].includes(url.protocol)) {
			return url.href;
		}
	} catch { /* Report skipped addresses together after the last addition. */ }
}

function tabTitle(tab, url) {
	const title = tab?.title?.trim();
	return title && title != url && title != tab.url ? title : undefined;
}

// Older versions kept only the address. Recover titles from matching open
// tabs without loading pages, and never copy a private title to the normal list.
async function fillMissingTitles(rows, privateWindow) {
	const missing = new Map(rows.filter(row => !row.title).map(row => [row.url, row]));
	if (missing.size) {
		const tabs = await browser.tabs.query({}).catch(() => []);
		for (const tab of tabs) {
			if (Boolean(tab.incognito) == privateWindow) {
				const row = missing.get(address(tab));
				const title = row && tabTitle(tab, row.url);
				if (title) {
					row.title = title;
					missing.delete(row.url);
				}
			}
		}
	}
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

export function addToBatch(values, privateWindow, project = false) {
	return change(privateWindow, rows => {
		const key = url => project ? chatId(url) || url : url;
		const existing = new Map(rows.map(row => [key(row.url), row]));
		let added = 0, duplicates = 0, skipped = 0;
		for (const value of values) {
			const url = address(value);
			if (!url) {
				skipped++;
			} else {
				let row = existing.get(key(url));
				if (row) {
					duplicates++;
				} else {
					row = { url };
					rows.push(row);
					existing.set(key(url), row);
					added++;
				}
				const title = tabTitle(value, url);
				if (title && (!project || !row.title)) {
					row.title = title;
				}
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

async function selectedTabs(tab) {
	const tabs = await browser.tabs.query({ windowId: tab.windowId, highlighted: true });
	// The full batch tab necessarily belongs to the selection. Omit it
	// before counting skipped pages in the confirmation.
	const ownPage = browser.runtime.getURL("src/ui/pages/batch-save-urls.html");
	return tabs.sort((left, right) => left.index - right.index)
		.filter(item => item.url?.split("#")[0] != ownPage && Boolean(item.incognito) == Boolean(tab.incognito));
}

export async function queueFromTab(action, tab, linkUrl) {
	let text;
	try {
		const entries = action == "add-selected-tabs-to-batch" ? await selectedTabs(tab) :
			[action == "add-link-to-batch" ? linkUrl : tab];
		text = describeAddition(await addToBatch(entries, tab.incognito));
	} catch {
		text = browser.i18n.getMessage("batchChangeFailed");
	}
	try {
		await browser.tabs.sendMessage(tab.id, { method: "content.batchNotice", text }, { frameId: 0 });
	} catch { /* A restricted page cannot display the notice. */ }
}


// A group lasts across retries. Each attempt also has its own identifier so
// a late download cannot claim a row from a new attempt.
const held = new Set();
export function batchHeld(task) {
	return held.has(task.options?.batch?.group);
}

export function recoverBatch(tasks) {
	return Promise.all([false, true].map(privateWindow => change(privateWindow, rows => {
		const active = new Map(tasks.filter(task => task.options.batch?.privateWindow == privateWindow)
			.map(task => [task.options.originalUrl, task.options.batch.id]));
		for (const row of rows) {
			recoverDeletion(row);
			if (row.saving && active.get(row.url) != row.saving) {
				delete row.saving;
				delete row.active;
				delete row.retrying;
				row.status = row.run ? "canceled" : "batchRetry";
				row.reason = "The browser interrupted this save.";
				recordActivity(row, "interrupted");
			}
			if (row.pause == "manual" && !rows.some(item => item.run?.group == row.run?.group && item.saving)) {
				delete row.pause;
			}
			if (row.pause && row.run) {
				held.add(row.run.group);
			}
		}
	})));
}

export function capturePaused(task, property, value) {
	const wasPaused = !!(task.waitingForVisibility || task.pausedCapture);
	task[property] = value;
	const paused = !!(task.waitingForVisibility || task.pausedCapture);
	const { batch, originalUrl } = task.options;
	if (batch && paused != wasPaused) {
		return change(batch.privateWindow, rows => {
			const row = rows.find(item => item.url == originalUrl && item.saving == batch.id);
			if (row) {
				recordActivity(row, paused ? "capturePaused" : "captureResumed");
			}
		});
	}
}

export function startBatchUrl({ batch, originalUrl }, retrying) {
	return change(batch.privateWindow, rows => {
		const row = rows.find(item => item.url == originalUrl && item.saving == batch.id);
		if (row) {
			recordActivity(row, retrying ? "retrying" : "saving");
			row.active = true;
			row.retrying = !!retrying;
		}
	});
}

export function finishBatchUrl({ batch, originalUrl }, success, tab, reason, result = {}) {
	// Block scheduling synchronously, before the next task can start.
	if (result.stop) {
		held.add(batch.group);
	}
	return change(batch.privateWindow, rows => {
		const row = rows.find(item => item.url == originalUrl && item.saving == batch.id);
		if (!row) {
			return;
		}
		delete row.saving;
		delete row.active;
		delete row.retrying;
		row.title ||= tabTitle(tab, originalUrl);
		if (!row.title) {
			delete row.title;
		}
		delete row.copy;
		if (success) {
			row.status = batch.archive ? "archived" : "saved";
			row.warnings = result.capture?.warnings || [];
		} else {
			row.status = result.cancelled ? "canceled" : "batchRetry";
			if (reason) {
				row.reason = reason;
			}
		}
		recordActivity(row, row.status, reason);
		for (const warning of row.warnings || []) {
			recordActivity(row, "warning", warning);
		}
		if (result.stop) {
			recordActivity(row, "paused");
			for (const item of rows) {
				if (item.run?.group == batch.group) {
					delete item.pause;
				}
			}
			row.pause = "error";
		}
		if (!rows.some(item => item.run?.group == batch.group && item.saving)) {
			for (const item of rows) {
				if (item.run?.group == batch.group && item.pause == "manual") {
					delete item.pause;
				}
			}
			if (!rows.some(item => item.run?.group == batch.group && item.pause)) {
				held.delete(batch.group);
			}
		}
	});
}

function saved(row) {
	return ["saved", "archived"].includes(row.status);
}

async function control(message, tab, business) {
	const { group, action, url } = message;
	const privateWindow = Boolean(tab.incognito);
	const plan = await change(privateWindow, rows => {
		const members = rows.filter(row => group && row.run?.group == group).sort((a, b) => a.order - b.order);
		if (!members.length) {
			return;
		}
		const error = members.find(row => row.pause == "error");
		const paused = members.some(row => row.pause);
		const pending = members.filter(row => row.saving);
		if (action == "pause" && pending.length && !paused) {
			held.add(group);
			pending[0].pause = "manual";
			recordActivity(pending[0], "paused");
		} else if (action == "cancelOne") {
			return { cancel: pending.filter(row => row.url == url) };
		} else if (action == "cancel") {
			held.add(group);
			for (const row of members) {
				delete row.pause;
			}
			recordActivity(members[0], "cancel");
			return { cancel: pending, release: true };
		} else if (["resume", "retry", "retryFailed"].includes(action)) {
			const retry = action != "resume";
			const targets = members.filter(row => retry ? row.status == "batchRetry" && (!url || row.url == url) :
				row.status == "canceled" && !pending.length && !error);
			if (retry && !targets.length) {
				return;
			}
			if (error && retry && !targets.includes(error)) {
				return { error: "Resume the paused batch or retry the chat that stopped it first." };
			}
			// A suspended Chrome worker may have released the remaining URLs.
			// A retry must still run ahead of those interrupted entries.
			if (error && !pending.length) {
				targets.push(...members.filter(row => row.status == "canceled" && row.reason));
			}
			return { targets, run: members[0].run, release: paused, errorUrl: error?.url };
		}
	});
	if (!plan || plan.error) {
		return plan || {};
	}
	if (plan.cancel) {
		business.cancelBatch(group, plan.cancel.map(row => row.url));
	} else if (plan.targets.length) {
		const result = await submit(business, tab, privateWindow, new Set(plan.targets.map(row => row.url)), plan.run);
		if (result?.error) {
			return result;
		}
	}
	if (plan.release) {
		await change(privateWindow, rows => {
			const first = rows.find(row => row.run?.group == group);
			if (first && !plan.cancel) {
				recordActivity(first, "resumed");
			}
			for (const row of rows) {
				if (row.run?.group == group && (row.pause == "manual" || row.url == plan.errorUrl)) {
					delete row.pause;
				}
			}
			if (!rows.some(row => row.run?.group == group && row.pause)) {
				held.delete(group);
			}
		});
		business.runTasks();
	}
	return {};
}

export async function onBatchMessage(message, sender, business) {
	// A receipt updates history only. No background message can delete a chat.
	const fromPanel = sender.url == browser.runtime.getURL("src/ui/pages/panel.html");
	if (fromPanel && message.method == "ui.batch.recordDeletion") {
		const { group, url, result } = message;
		return change(message.privateWindow, rows => {
			const row = rows.find(item => item.url == url && group && item.run?.group == group);
			if (row?.status == "saved" && ["deleted", "failed", "unknown"].includes(result.state)) {
				row.lastDeletion = result.state;
				row.deleted = result.state == "deleted";
				row.deletionError = deletionError(result);
			}
			return {};
		});
	}
	const progress = sender.url?.split("#")[0] == browser.runtime.getURL("src/ui/pages/batch-progress.html");
	if (progress && (!sender.tab || !["ui.batch.get", "ui.batch.control"].includes(message.method) ||
		message.group != sender.url.split("#")[1])) {
		return;
	}
	const allowed = ["batch-save-urls", "pendings", "batch-progress"].map(name => browser.runtime.getURL("src/ui/pages/" + name + ".html"));
	if (!(fromPanel && message.method == "ui.batch.save") && !allowed.includes(sender.url?.split("#")[0])) {
		return;
	}
	try {
		const tab = progress ? sender.tab : await browser.tabs.get(message.tabId);
		const privateWindow = Boolean(tab.incognito);
		const selected = new Set(message.urls);
		switch (message.method) {
			case "ui.batch.project":
				if (tab.active && message.project && projectPageId(tab.url) === message.project) {
					const result = await addProject(tab, message.project);
					await projectNotice(tab, result.error || result.notice);
					return result;
				}
				return { error: "Open a ChatGPT project in the current tab." };
			case "ui.batch.progress": {
				const found = await change(privateWindow, rows => rows.some(row => row.run?.group == message.group));
				if (found && message.group) {
					await showProgress(tab.windowId, message.group);
				}
				return {};
			}
			case "ui.batch.control":
				return await control(message, tab, business);
			case "ui.batch.get":
				return await change(privateWindow, async rows => {
					if (progress) {
						return { rows: rows.filter(row => row.run?.group == message.group), privateWindow };
					}
					await fillMissingTitles(rows, privateWindow);
					return { rows, privateWindow };
				});
			case "ui.batch.add": {
				const entries = message.source == "current" ? [tab] : message.source == "selected" ? await selectedTabs(tab) : message.urls;
				return { notice: describeAddition(await addToBatch(entries, privateWindow)), addresses: listedAddresses(entries) };
			}
			case "ui.batch.remove":
				return await change(privateWindow, rows => {
					for (let index = rows.length - 1; index >= 0; index--) {
						const row = rows[index];
						if (!row.saving && !row.pause && !row.deleting && selected.has(row.url) &&
							(!message.saved || saved(row)) && (!message.deleted || row.deleted)) {
							rows.splice(index, 1);
						}
					}
					return {};
				});
			case "ui.batch.save":
				return await submit(business, tab, privateWindow, selected, { profileName: message.profileName, archive: message.archive });
		}
	} catch {
		return { error: browser.i18n.getMessage("batchChangeFailed") };
	}
}

export function clearBatchPauses() {
	held.clear();
	return Promise.all([false, true].map(privateWindow => change(privateWindow, rows => {
		for (const row of rows) {
			delete row.pause;
		}
	})));
}

async function submit(business, tab, privateWindow, selected, { profileName, archive, group, started = Date.now(), total }) {
	const id = globalThis.crypto.randomUUID();
	const run = { group: group || id, archive: !!archive, profileName, started, total };
	const batch = { ...run, id, windowId: tab.windowId, privateWindow };
	const ready = await change(privateWindow, rows => {
		const available = new Map(rows.filter(row => !row.saving && !saved(row) &&
			(group ? row.run?.group == group : !row.pause)).map(row => [row.url, row]));
		const selection = Array.from(selected, url => available.get(url)).filter(Boolean);
		run.total ||= selection.length;
		for (const [index, row] of selection.entries()) {
			row.saving = id;
			row.run = run;
			if (!group) {
				row.order = index;
				delete row.events;
			}
			if (group) {
				recordActivity(row, "queued");
			}
			delete row.warnings;
			delete row.status;
			delete row.reason;
		}
		return selection;
	});
	const urls = ready.map(row => row.url);
	if (!urls.length) {
		return {};
	}
	let result;
	try {
		// Retries reuse the original page numbers and progress view.
		batch.total = run.total;
		const options = { batch, batchPositions: new Map(ready.map(row => [row.url, row.order + 1])), batchTitles: new Map(ready.map(row => [row.url, row.title])) };
		result = await (archive ? business.addUrlsToArchive(urls, profileName, tab, options) :
			business.saveUrls(urls, options, profileName));
		return result && !archive && !group ? { ...result, group: run.group, privateWindow } : result;
	} finally {
		const skipped = new Set(result?.skippedUrls);
		await change(privateWindow, rows => {
			for (const row of rows) {
				if (row.saving == id && (!result || result.error || skipped.has(row.url))) {
					delete row.saving;
					row.status = skipped.has(row.url) ? "batchSaveUrlsSkippedByRule" : "batchRetry";
					row.reason = result?.error;
					recordActivity(row, row.status, row.reason);
				}
			}
		});
	}
}

const readingProjects = new Set();

function projectNotice(tab, text) {
	return browser.tabs.sendMessage(tab.id, { method: "content.batchNotice", text }, { frameId: 0 }).catch(() => {});
}

export async function addProject(tab, project) {
	const key = Boolean(tab.incognito) + ":" + project;
	if (!project || !tab.url?.startsWith("https://chatgpt.com/")) {
		return { error: "Choose a project in ChatGPT’s sidebar." };
	}
	if (readingProjects.has(key)) {
		return { notice: "The extension is already reading this project." };
	}
	if (tab.incognito && !(browser.extension || globalThis.chrome?.extension)?.inIncognitoContext) {
		return { error: "The extension cannot use your private ChatGPT session in this window." };
	}
	readingProjects.add(key);
	let added = 0, duplicates = 0, skipped = 0, pages = 0;
	try {
		await projectNotice(tab, "Reading the project’s conversations…");
		const headers = await sessionHeaders();
		if (!headers) {
			return { error: "Sign in to ChatGPT and add the project again." };
		}
		for await (const items of projectPages(project, headers)) {
			const entries = [];
			for (const item of items) {
				if (typeof item?.id != "string" || !/^[a-zA-Z0-9_-]+$/.test(item.id)) {
					skipped++;
					continue;
				}
				entries.push({ url: "https://chatgpt.com/c/" + item.id, title: typeof item.title == "string" ? item.title : "" });
			}
			// Commit one page at a time. Never hold the list lock during a request.
			const result = await addToBatch(entries, tab.incognito, true);
			added += result.added;
			duplicates += result.duplicates;
			pages++;
			await projectNotice(tab, "Reading the project’s conversations… Added " + added + " so far.");
		}
		if (!added && !duplicates && !skipped) {
			return { notice: "ChatGPT returned no conversations for this project." };
		}
		return { notice: projectReport() + (skipped ? " Skipped " + skipped + " entries without a usable conversation ID." : "") };
	} catch {
		return { error: (pages ? projectReport() + " " : "") + "The extension could not finish reading the project. Add it again to collect the remaining conversations." };
	} finally {
		readingProjects.delete(key);
	}

	function projectReport() {
		return (added == 1 ? "Added 1 conversation to the batch." : "Added " + added + " conversations to the batch.") +
			(duplicates ? " " + duplicates + (duplicates == 1 ? " entry was already in the batch." : " entries were already in the batch.") : "");
	}
}
