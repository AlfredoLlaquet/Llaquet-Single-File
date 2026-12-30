/*
 * Copyright 2010-2020 Gildas Lormeau
 * contact : gildas.lormeau <at> gmail.com
 *
 * This file is part of SingleFile.
 * Modified for Llaquet Single File on December 21, 2026.
 *
 *   The code in this file is free software: you can redistribute it and/or
 *   modify it under the terms of the GNU Affero General Public License
 *   (GNU AGPL) as published by the Free Software Foundation, either version 3
 *   of the License, or (at your option) any later version.
 *
 *   The code in this file is distributed in the hope that it will be useful,
 *   but WITHOUT ANY WARRANTY; without even the implied warranty of
 *   MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero
 *   General Public License for more details.
 *
 *   As additional permission under GNU AGPL version 3 section 7, you may
 *   distribute UNMODIFIED VERSIONS OF THIS file without the copy of the GNU
 *   AGPL normally required by section 4, provided you include this license
 *   notice and a URL through which recipients can access the Corresponding
 *   Source.
 */

/* global browser */

import { configureCapture, injectScript, isPDFDocument, prepareConversation, showDebugStartupError } from "./capture-scripts.js";
import { canCaptureConversation } from "../content/chatgpt-page.js";
import { isChrome } from "../content/chatgpt-browser.js";
import { needsConversationTab, nextSave, interruptedSave } from "./chatgpt-tasks.js";
import { captureTabOptions, returnToProgress, showProgress } from "./batch-progress.js";
import { openSelectedLinks, recoverBatch, finishBatchUrl, startBatchUrl, clearBatchPauses, batchHeld } from "./batch-urls.js";
import * as config from "./config.js";
import { autoSaveIsEnabled } from "./autosave-util.js";
import * as editor from "./editor.js";
import * as archiveStore from "./archive-store.js";
import * as ui from "./../../ui/bg/index.js";

const ERROR_CONNECTION_ERROR_CHROMIUM = "Could not establish connection. Receiving end does not exist.";
const ERROR_CONNECTION_LOST_CHROMIUM = "The message port closed before a response was received.";
const ERROR_CONNECTION_LOST_GECKO = "Message manager disconnected";
const ERROR_EDITOR_PAGE_CHROMIUM = "Cannot access contents of url ";
const ERROR_CHANNEL_CLOSED_CHROMIUM = "A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received";
const INJECT_SCRIPTS_STEP = 1;
const EXECUTE_SCRIPTS_STEP = 2;
const TASK_PENDING_STATE = "pending";
const TASK_PROCESSING_STATE = "processing";
const AUTOSAVE_METHOD = "content.autosave";
const ARCHIVE_PASSWORD_ERROR = "Saving tabs in one archive is not supported with a password yet.";
const NO_TAB_GROUP_ERROR = "The tab is not in a tab group.";
const NO_GROUP_ID = -1;
const TAB_UNLOADED_STATUS = "unloaded";
const ARCHIVE_PRIVATE_TAB_ERROR = "The tabs of a private window cannot be added to the archive in progress.";
const ARCHIVE_POSITION_FACTOR = 1000;
const PAUSED_TASKS_STORAGE_KEY = "pausedTasks";
const NEW_TAB_URL_REGEXP = /^(about:(blank|newtab|home)|(chrome|edge):\/\/(newtab|new-tab-page))/;
const ARCHIVE_SAVE_OPTION_NAMES = [
	"backgroundSave",
	"confirmFilename",
	"openSavedPage",
	"saveToClipboard",
	"saveWithWebDAV",
	"saveWithMCP",
	"saveToGitHub",
	"saveWithCompanion",
	"saveToRestFormApi",
	"saveToS3",
	"sharePage",
	"addProof",
	"archiveDedupPages",
	"archiveTableOfContents",
	"archiveMarkUnarchivedLinks",
	"archivePageTransitions"
];
const ARCHIVE_PAGE_OPTIONS = {
	compressContent: true,
	backgroundSave: true,
	confirmFilename: false,
	openEditor: false,
	autoOpenEditor: false,
	openSavedPage: false,
	saveToClipboard: false,
	saveWithWebDAV: false,
	saveWithMCP: false,
	saveToGitHub: false,
	saveWithCompanion: false,
	saveToRestFormApi: false,
	saveToS3: false,
	sharePage: false,
	addProof: false,
	insertEmbeddedImage: false,
	insertEmbeddedScreenshotImage: false,
	autoClose: false,
	archiveTask: true
};

const tasks = [];
let maxParallelWorkers, processInForeground, onArchiveEnd, paused = false, endedTasksCount = 0, tasksStored = false, tasksStorePending = false;
const tasksRestored = restoreTasks().then(() => recoverBatch(tasks)).catch(() => {});
ui.init({ getTaskInfo, tasksRestored, cancelBatch, runTasks, showDebugStartupError, isSavingTab, saveTabs, saveTabGroup, saveTabsInArchive, saveTabGroupInArchive, addTabsToArchive, addTabGroupToArchive, addUrlsToArchive, saveUrls, cancelTab, openEditor, saveSelectedLinks, batchSaveUrls });

export {
	saveTabs,
	saveTabGroup,
	saveTabsInArchive,
	saveTabGroupInArchive,
	addTabsToArchive,
	addTabGroupToArchive,
	addUrlsToArchive,
	addArchivePage,
	setArchiveEndCallback,
	captureTab,
	saveUrls,
	saveSelectedLinks,
	cancelTask,
	cancelAllTasks,
	pauseTasks,
	resumeTasks,
	getTasksInfo,
	getTaskInfo,
	setCancelCallback,
	onSaveStart,
	onSaveEnd,
	onInit,
	onTabRemoved,
	onTabReplaced,
	cancelTab as cancel
};

async function saveSelectedLinks(tab) {
	const tabOptions = configureCapture({ tabId: tab.id, tabIndex: tab.index });
	let scriptsInjected;
	try {
		scriptsInjected = await injectScript(tab.id, tabOptions);
		// eslint-disable-next-line no-unused-vars
	} catch (error) {
		// ignored
	}
	if (scriptsInjected) {
		const response = await browser.tabs.sendMessage(tab.id, { method: "content.getSelectedLinks" });
		if (response.urls && response.urls.length) {
			await openSelectedLinks(tab, response.urls);
		}
	} else {
		ui.onForbiddenDomain(tab);
	}
}

async function batchSaveUrls(windowId) {
	return browser.tabs.create({ windowId, active: true, url: "/src/ui/pages/batch-save-urls.html" });
}

async function saveUrls(urls, { batchTitles, batchPositions, ...options } = {}, profileName, archive) {
	await initMaxParallelWorkers();
	const skippedUrls = [];
	const pendingTasks = await Promise.all(urls.map(async url => {
		const tabOptions = profileName ? await config.getProfileOptions(profileName) : await config.getOptions(url);
		if (tabOptions.profileName == config.DISABLED_PROFILE_NAME) {
			skippedUrls.push(url);
		} else {
			Object.keys(options).forEach(key => tabOptions[key] = options[key]);
			if (archive) {
				if (!tabOptions.compressContent) {
					tabOptions.selfExtractingArchive = true;
					tabOptions.extractDataFromPage = true;
				}
				Object.assign(tabOptions, ARCHIVE_PAGE_OPTIONS);
			}
			if (options.batch) {
				tabOptions.batch = { ...options.batch, position: batchPositions?.get(url) };
			}
			tabOptions.autoClose = true;
			tabOptions.originalUrl = url;
			configureCapture(tabOptions);
			return {
				tab: { url, title: batchTitles?.get(url) },
				status: TASK_PENDING_STATE,
				options: tabOptions,
				method: "content.save",
				archive
			};
		}
	}));
	const addedTasks = pendingTasks.filter(Boolean);
	if (archive) {
		archive.pendingCount = addedTasks.length;
		pendingTasks.forEach((taskInfo, index) => {
			if (taskInfo) {
				taskInfo.archiveIndex = index;
			}
		});
	}
	if (options.batch && options.batch.group == options.batch.id) {
		// Failure to open a view must not lose the reserved pages.
		await showProgress(options.batch.windowId, options.batch.group).catch(() => {});
	}
	const added = addedTasks.map(addTask);
	// A retry takes the failed chat's place ahead of the waiting URLs.
	if (added.length && options.batch && options.batch.group != options.batch.id) {
		tasks.splice(-added.length);
		const first = tasks.findIndex(task => task.options.batch?.group == options.batch.group);
		tasks.splice(first == -1 ? tasks.length : first, 0, ...added);
	}
	storeTasks();
	runTasks();
	return { skippedUrls };
}

async function saveTabsInArchive(tabs, options = {}) {
	if (await testArchivePassword(tabs, options)) {
		await displayArchiveError(tabs, ARCHIVE_PASSWORD_ERROR);
	} else {
		await saveTabs(tabs, options, { pages: [], pendingCount: 0, failedTabs: [] });
	}
}

async function saveTabGroup(tab, options = {}) {
	const tabs = await getTabGroupTabs(tab);
	if (tabs) {
		await saveTabs(tabs, options);
	}
}

async function saveTabGroupInArchive(tab, options = {}) {
	const tabs = await getTabGroupTabs(tab);
	if (tabs) {
		await saveTabsInArchive(tabs, options);
	}
}

async function addTabGroupToArchive(tab, options = {}) {
	const tabs = await getTabGroupTabs(tab);
	if (tabs) {
		await addTabsToArchive(tabs, options);
	}
}

async function getTabGroupTabs(tab) {
	if (tab.groupId === undefined || tab.groupId == NO_GROUP_ID) {
		await displayArchiveError([tab], NO_TAB_GROUP_ERROR);
	} else {
		const tabs = await browser.tabs.query({ groupId: tab.groupId });
		return tabs.sort((tab1, tab2) => tab1.index - tab2.index);
	}
}

async function addTabsToArchive(tabs, options = {}) {
	if (tabs.some(tab => tab.incognito)) {
		await displayArchiveError(tabs, ARCHIVE_PRIVATE_TAB_ERROR);
	} else if (await testArchivePassword(tabs, options)) {
		await displayArchiveError(tabs, ARCHIVE_PASSWORD_ERROR);
	} else {
		await saveTabs(tabs, options, { pages: [], pendingCount: 0, persistent: true, date: Date.now() });
	}
}

async function addUrlsToArchive(urls, profileName, tab, options = {}) {
	const urlsOptions = await Promise.all(urls.map(url => profileName ? config.getProfileOptions(profileName) : config.getOptions(url)));
	let error;
	if (tab && tab.incognito) {
		error = ARCHIVE_PRIVATE_TAB_ERROR;
	} else if (urlsOptions.some(urlOptions => urlOptions.password)) {
		error = ARCHIVE_PASSWORD_ERROR;
	}
	if (error) {
		if (tab) {
			await displayArchiveError([tab], error);
		}
		return { error };
	} else {
		return saveUrls(urls, options, profileName, { pages: [], pendingCount: 0, persistent: true, date: Date.now() });
	}
}

async function testArchivePassword(tabs, options) {
	const tabsOptions = await Promise.all(tabs.map(tab => config.getOptions(tab.url)));
	return tabsOptions.some(tabOptions => Object.assign({}, tabOptions, options).password);
}

async function displayArchiveError(tabs, message) {
	const tab = tabs.find(tab => tab.active) || tabs[0];
	try {
		await injectScript(tab.id, configureCapture({ tabId: tab.id, tabIndex: tab.index }));
		// eslint-disable-next-line no-unused-vars
	} catch (error) {
		// ignored
	}
	ui.onError(tab.id, message);
}

function addArchivePage(taskId, page) {
	const taskInfo = tasks.find(taskInfo => taskInfo.id == taskId);
	if (taskInfo && taskInfo.archive) {
		taskInfo.archivePage = page;
		if (taskInfo.archive.persistent) {
			page.persistent = true;
			page.position = taskInfo.archive.date * ARCHIVE_POSITION_FACTOR + taskInfo.archiveIndex;
		} else {
			page.saveOptions = taskInfo.archiveSaveOptions;
			taskInfo.archive.pages[taskInfo.archiveIndex] = page;
		}
		return true;
	}
}

function addArchiveFailure(archive, archiveIndex, { url, title }) {
	if (archive) {
		if (archive.persistent) {
			archiveStore.addFailure({
				position: archive.date * ARCHIVE_POSITION_FACTOR + archiveIndex,
				url,
				title,
				date: Date.now(),
				failed: true
			}).catch(() => { });
		} else if (url && !NEW_TAB_URL_REGEXP.test(url)) {
			archive.failedTabs.push({ url, title });
		}
	}
}

function isArchivePageSaved({ archivePage }) {
	return Boolean(archivePage && (archivePage.blobURL || archivePage.blob || archivePage.saved));
}

function setArchiveEndCallback(callback) {
	onArchiveEnd = callback;
}

async function saveTabs(tabs, options = {}, archive) {
	await initMaxParallelWorkers();
	const pendingTasks = await Promise.all(tabs.map(async (tab, indexTab) => {
		let tabId = tab.id;
		const tabOptions = await config.getOptions(tab.url);
		if (tabOptions.profileName != config.DISABLED_PROFILE_NAME) {
			Object.keys(options).forEach(key => tabOptions[key] = options[key]);
			if (tabOptions.buttonClicked && tabOptions.buttonSaveSelection) {
				tabOptions.optionallySelected = true;
			}
			let archiveSaveOptions;
			if (archive) {
				archiveSaveOptions = {};
				ARCHIVE_SAVE_OPTION_NAMES.forEach(name => archiveSaveOptions[name] = tabOptions[name]);
				if (!tabOptions.compressContent) {
					tabOptions.selfExtractingArchive = true;
					tabOptions.extractDataFromPage = true;
				}
				Object.assign(tabOptions, ARCHIVE_PAGE_OPTIONS);
			}
			tabOptions.tabId = tabId;
			tabOptions.tabIndex = tab.index;
			configureCapture(tabOptions);
			const tabData = {
				id: tab.id,
				index: tab.index,
				url: tab.url,
				title: tab.title
			};
			if (options.autoSave) {
				if (await autoSaveIsEnabled(tab)) {
					const taskInfo = addTask({
						status: TASK_PROCESSING_STATE,
						tab: tabData,
						options: tabOptions,
						method: AUTOSAVE_METHOD
					});
					runTask(taskInfo);
				}
			} else {
				let preparation;
				if (tab.active && !tab.discarded && !archive && !tabOptions.silent && !tabOptions.conversationDebug &&
					canCaptureConversation(tabOptions, tab.url)) {
					// The capture script can still show the panel if preparation fails.
					preparation = await prepareConversation(tabId, tabOptions).catch(() => undefined);
					if (preparation?.busy) {
						return;
					}
				}
				ui.onStart(tabId, INJECT_SCRIPTS_STEP);
				if (tab.status == TAB_UNLOADED_STATUS) {
					await loadTabAndWaitUntilComplete(async () => {
						await browser.tabs.reload(tabId);
						return tab;
					});
				}
				let scriptsInjected = await injectTabScripts(tabId, tabOptions, archive);
				if (!scriptsInjected && tab.discarded) {
					const duplicatedTab = await loadTabAndWaitUntilComplete(() => browser.tabs.duplicate(tabId, { active: false }));
					if (duplicatedTab) {
						ui.onCancelled(tab);
						tabId = tabData.id = tabOptions.tabId = duplicatedTab.id;
						tabOptions.autoClose = true;
						ui.onStart(tabId, INJECT_SCRIPTS_STEP);
						scriptsInjected = await injectTabScripts(tabId, tabOptions, archive);
						if (!scriptsInjected) {
							browser.tabs.remove(tabId).catch(() => {
								// ignored
							});
						}
					}
				}
				if (editor.isEditor(tab) ? !archive : scriptsInjected) {
					ui.onStart(tabId, EXECUTE_SCRIPTS_STEP);
					return {
						status: TASK_PENDING_STATE,
						tab: tabData,
						options: tabOptions,
						method: "content.save",
						preparationId: preparation?.id,
						archive,
						archiveSaveOptions
					};
				} else {
					dismissPreparation(tabId, preparation?.id);
					if (options.conversationDebug) {
						throw new Error("The extension could not start the capture script in the conversation tab.");
					}
					ui.onForbiddenDomain(tab);
					addArchiveFailure(archive, indexTab, tab);
				}
			}
		} else {
			if (options.conversationDebug) {
				throw new Error("The current extension profile disables capture for this address.");
			}
			ui.onForbiddenDomain(tab);
			addArchiveFailure(archive, indexTab, tab);
		}
	}));
	const addedTasks = pendingTasks.filter(Boolean);
	if (archive) {
		archive.pendingCount = addedTasks.length;
		pendingTasks.forEach((taskInfo, index) => {
			if (taskInfo) {
				taskInfo.archiveIndex = index;
			}
		});
	}
	addedTasks.forEach(addTask);
	runTasks();
}

function dismissPreparation(tabId, id) {
	if (id) {
		browser.tabs.sendMessage(tabId, { method: "content.dismissPreparation", id }, { frameId: 0 }).catch(() => { });
	}
}

async function captureTab(tab, options = {}) {
	const tabId = tab.id;
	const tabOptions = await config.getOptions(tab.url);
	if (tabOptions.profileName == config.DISABLED_PROFILE_NAME) {
		throw new Error("SingleFile is disabled for this URL");
	}
	Object.assign(tabOptions, options, {
		silent: true,
		logsEnabled: false,
		progressBarEnabled: false,
		confirmFilename: false,
		confirmInfobarContent: false,
		openEditor: false,
		autoOpenEditor: false,
		openSavedPage: false,
		backgroundSave: false,
		saveToClipboard: false,
		saveWithWebDAV: false,
		saveWithMCP: false,
		saveToGitHub: false,
		saveWithCompanion: false,
		saveToRestFormApi: false,
		saveToS3: false,
		sharePage: false,
		tabId,
		tabIndex: tab.index
	});
	configureCapture(tabOptions);
	await initMaxParallelWorkers();
	let scriptsInjected;
	try {
		scriptsInjected = await injectScript(tabId, tabOptions);
		// eslint-disable-next-line no-unused-vars
	} catch (error) {
		// ignored
	}
	if (scriptsInjected || editor.isEditor(tab)) {
		return new Promise((resolve, reject) => {
			const taskInfo = addTask({
				status: TASK_PENDING_STATE,
				tab: {
					id: tab.id,
					index: tab.index,
					url: tab.url,
					title: tab.title
				},
				options: tabOptions,
				method: "content.capture",
				resolve,
				reject
			});
			taskInfo.cancel = () => reject(new Error("SingleFile capture was cancelled"));
			runTasks();
		});
	}
	throw new Error("Cannot access the tab contents");
}

function addTask(info) {
	if (!tasks.length) {
		endedTasksCount = 0;
	}
	const taskInfo = {
		// A delayed download from an earlier Chrome worker must never end a new save.
		id: globalThis.crypto.randomUUID(),
		status: info.status,
		conversation: needsConversationTab(info),
		tab: info.tab,
		options: info.options,
		preparationId: info.preparationId,
		method: info.method,
		resolve: info.resolve,
		reject: info.reject,
		archive: info.archive,
		archiveIndex: info.archiveIndex,
		archiveSaveOptions: info.archiveSaveOptions,
		done: function (runNextTasks = true) {
			const index = tasks.findIndex(taskInfo => taskInfo.id == this.id);
			if (index > -1) {
				tasks.splice(index, 1);
				if (this.options.batch) {
					const saved = this.archive ? isArchivePageSaved(this) : this.completed && !this.downloadFailed;
					const stop = this.conversation && !saved && !this.cancelled;
					const reason = this.failureReason || (stop ? (this.downloadFailed ? "The browser could not save the conversation file." : "The extension could not finish saving this conversation.") : undefined);
					finishBatchUrl(this.options, saved && !this.cancelled, this.tab, reason, {
						stop, cancelled: this.cancelled, capture: this.capture
					})
						.catch(() => ui.onError(this.tab.id, browser.i18n.getMessage("batchChangeFailed")));
					// Leave failed conversations open for inspection. All attempts finish
					// here. Never close the original tab used to collect an address.
					if (this.ownsBatchTab && !stop) {
						closeTemporaryTab(this);
					}
				}
				if (!this.cancelled) {
					endedTasksCount++;
				}
				if (!tasks.length) {
					paused = false;
				}
				storeTasks();
				if (this.archive) {
					this.archive.pendingCount--;
					if (!this.cancelled && !isArchivePageSaved(this)) {
						addArchiveFailure(this.archive, this.archiveIndex, this.tab);
					}
					if (!this.archive.pendingCount && !this.archive.persistent && onArchiveEnd) {
						onArchiveEnd(this.archive);
					}
				}
				if (runNextTasks) {
					runTasks();
				}
			}
		}
	};
	tasks.push(taskInfo);
	return taskInfo;
}

function openEditor(tab) {
	browser.tabs.sendMessage(tab.id, { method: "content.openEditor" });
}

async function initMaxParallelWorkers() {
	await tasksRestored;
	const configData = await config.get();
	processInForeground = configData.processInForeground;
	maxParallelWorkers = processInForeground ? 1 : configData.maxParallelWorkers;
}

let closingChats = 0;
async function closeTemporaryTab(task) {
	const wait = task.conversation;
	if (wait) {
		closingChats++;
	}
	const id = task.tab.id;
	task.ownsBatchTab = false;
	delete task.tab.id;
	await returnToProgress(id, task.options.batch).catch(() => {});
	await browser.tabs.remove(id).catch(() => {});
	if (wait) {
		if (isChrome) {
			await new Promise(resolve => globalThis.setTimeout(resolve, 3000));
		}
		closingChats--;
		runTasks();
	}
}

function waiting(task) {
	return (closingChats && task.conversation && task.options.batch) || batchHeld(task);
}

async function lostTab(task) {
	if (!isChrome || !task.ownsBatchTab || !task.conversation || task.archive || task.cancelled ||
		!task.options.backgroundSave || task.options.compressContent || task.options.sharePage ||
		task.options.openEditor || task.options.saveToClipboard || ARCHIVE_SAVE_OPTION_NAMES.some(name =>
		name.startsWith("save") && task.options[name])) {
		return false;
	}
	const action = await interruptedSave(task, query => browser.downloads.search(query));
	if (action == "finished" || task.cancelled || !tasks.includes(task)) {
		return true;
	}
	if (action == "saved") {
		task.completed = true;
		task.done();
	} else if (action == "retry") {
		closeTemporaryTab(task);
		task.id = globalThis.crypto.randomUUID();
		task.retried = true;
		task.status = TASK_PENDING_STATE;
		for (const field of ["capture", "transfer", "downloadStarted", "downloadFailed", "interrupted", "waitingForVisibility", "pausedCapture", "saving", "cancel"]) {
			delete task[field];
		}
		startBatchUrl(task.options, true).catch(() => {});
		runTasks();
	} else {
		task.failureReason = action == "unknown" ?
			"The tab stopped responding. Check your downloads before retrying. The extension could not verify the file." :
			"The tab stopped responding again after the extension opened a fresh tab. The batch is paused.";
		task.done();
	}
	return true;
}

function runTasks() {
	if (!paused) {
		let next;
		while ((next = nextSave(tasks, maxParallelWorkers, waiting))) {
			runTask(next);
		}
	}
}

async function pauseTasks() {
	await tasksRestored;
	if (tasks.length) {
		paused = true;
		storeTasks();
	}
}

async function resumeTasks() {
	await initMaxParallelWorkers();
	paused = false;
	storeTasks();
	runTasks();
}

function storeTasks() {
	if ((paused || tasksStored) && !tasksStorePending) {
		tasksStorePending = true;
		Promise.resolve().then(async () => {
			tasksStorePending = false;
			try {
				await writeTasks();
				// eslint-disable-next-line no-unused-vars
			} catch (error) {
				// ignored
			}
		});
	}
}

async function writeTasks() {
	if (browser.storage.session) {
		if (paused) {
			const options = [];
			const optionsIndexes = new Map();
			const storedTasks = tasks.filter(isStorableTask).map(taskInfo => {
				const taskOptions = JSON.stringify(Object.assign({}, taskInfo.options, { originalUrl: undefined }));
				let optionsIndex = optionsIndexes.get(taskOptions);
				if (optionsIndex === undefined) {
					optionsIndex = options.push(taskOptions) - 1;
					optionsIndexes.set(taskOptions, optionsIndex);
				}
				return {
					url: taskInfo.tab.url,
					title: taskInfo.tab.title,
					optionsIndex,
					archiveDate: taskInfo.archive && taskInfo.archive.date,
					archiveIndex: taskInfo.archiveIndex
				};
			});
			tasksStored = true;
			await browser.storage.session.set({ [PAUSED_TASKS_STORAGE_KEY]: { tasks: storedTasks, options, endedTasksCount } });
		} else {
			tasksStored = false;
			await browser.storage.session.remove(PAUSED_TASKS_STORAGE_KEY);
		}
	}
}

function isStorableTask(taskInfo) {
	return taskInfo.status == TASK_PENDING_STATE && !taskInfo.tab.id && !taskInfo.resolve && (!taskInfo.archive || taskInfo.archive.persistent);
}

async function restoreTasks() {
	if (browser.storage.session) {
		try {
			const storedData = (await browser.storage.session.get(PAUSED_TASKS_STORAGE_KEY))[PAUSED_TASKS_STORAGE_KEY];
			if (storedData) {
				const archives = new Map();
				storedData.tasks.forEach(({ url, title, optionsIndex, archiveDate, archiveIndex }) => {
					const options = JSON.parse(storedData.options[optionsIndex]);
					let archive;
					options.originalUrl = url;
					if (archiveDate) {
						archive = archives.get(archiveDate);
						if (!archive) {
							archive = { pages: [], pendingCount: 0, persistent: true, date: archiveDate };
							archives.set(archiveDate, archive);
						}
						archive.pendingCount++;
					}
					addTask({ status: TASK_PENDING_STATE, tab: { url, title }, options, method: "content.save", archive, archiveIndex });
				});
				paused = Boolean(tasks.length);
				endedTasksCount = storedData.endedTasksCount;
				tasksStored = true;
			}
			// eslint-disable-next-line no-unused-vars
		} catch (error) {
			// ignored
		}
	}
}

async function runTask(taskInfo) {
	const taskId = taskInfo.id;
	taskInfo.status = TASK_PROCESSING_STATE;
	if (taskInfo.options.batch) {
		taskInfo.stage = "opening";
		startBatchUrl(taskInfo.options, taskInfo.retried).catch(() => {});
	}
	if (!taskInfo.tab.id) {
		let scriptsInjected;
		try {
			const tab = await createTabAndWaitUntilComplete(taskInfo);
			if (taskInfo.cancelled) {
				return;
			}
			taskInfo.options.tabId = taskInfo.tab.id;
			taskInfo.tab.index = taskInfo.options.tabIndex = tab.index;
			if (taskInfo.options.batch && tab.url == taskInfo.tab.url) {
				taskInfo.tab.title ||= tab.title;
			}
			ui.onStart(taskInfo.tab.id, INJECT_SCRIPTS_STEP);
			try {
				scriptsInjected = await injectScript(taskInfo.tab.id, taskInfo.options);
				// eslint-disable-next-line no-unused-vars
			} catch (error) {
				// ignored
			}
		} catch {
			// The browser may have closed the destination window while the page was queued.
		}
		if (scriptsInjected && !taskInfo.cancelled) {
			ui.onStart(taskInfo.tab.id, EXECUTE_SCRIPTS_STEP);
		} else {
			taskInfo.done();
			return;
		}
	}
	taskInfo.options.taskId = taskId;
	taskInfo.stage = "reading";
	try {
		// Respect a switch away from a chat we already opened in the foreground.
		if (!taskInfo.ownsBatchTab && (taskInfo.conversation || processInForeground && !taskInfo.options.silent)) {
			await browser.tabs.update(taskInfo.tab.id, { active: true });
		}
		if (taskInfo.cancelled) {
			return;
		}
		const response = await browser.tabs.sendMessage(taskInfo.tab.id, {
			method: taskInfo.method, options: taskInfo.options, preparationId: taskInfo.preparationId
		});
		if (!response && await lostTab(taskInfo)) {
			return;
		}
		if (taskInfo.options.batch) {
			taskInfo.failureReason = response?.batchFailure;
		}
		// tasks saving a page are removed when the download ends, tasks returning the page
		// data to the caller are done as soon as the content script replies
		if (taskInfo.resolve && !taskInfo.cancelled) {
			taskInfo.resolve(response);
			taskInfo.done();
		} else if (taskInfo.method == AUTOSAVE_METHOD && (!response || response.pageAutoSaved)) {
			endAutoSaveTask(taskInfo);
		} else if (taskInfo.archive || response?.taskEnded || ((taskInfo.preparationId || taskInfo.conversation || taskInfo.options.batch) && !response)) {
			if (!response) {
				dismissPreparation(taskInfo.tab.id, taskInfo.preparationId);
			}
			taskInfo.done();
		}
	} catch (error) {
		dismissPreparation(taskInfo.tab.id, taskInfo.preparationId);
		if ((isIgnoredError(error) || /message (port|channel) closed|frame was removed/i.test(error?.message)) && await lostTab(taskInfo)) {
			return;
		}
		// the caller is waiting for a result, it must always be settled
		if (taskInfo.reject) {
			if (!taskInfo.cancelled) {
				taskInfo.reject(error);
			}
			taskInfo.done();
		} else if (taskInfo.options.conversationDebug) {
			try {
				if (!taskInfo.cancelled) {
					await showDebugStartupError(taskInfo.tab, error, taskInfo.options.debugAutomaticCopy);
				}
			} finally {
				taskInfo.done();
			}
		} else if (error && (!error.message || !isIgnoredError(error))) {
			console.log(error.message ? error.message : error); // eslint-disable-line no-console
			ui.onError(taskInfo.tab.id, error.message, error.link, error.stack);
			taskInfo.done();
		} else if (taskInfo.method == AUTOSAVE_METHOD) {
			endAutoSaveTask(taskInfo);
		} else if (taskInfo.archive || taskInfo.preparationId || taskInfo.conversation || taskInfo.options.batch) {
			taskInfo.done();
		}
	}
}

function isIgnoredError(error) {
	return error.message == ERROR_CONNECTION_LOST_CHROMIUM ||
		error.message == ERROR_CONNECTION_ERROR_CHROMIUM ||
		error.message == ERROR_CONNECTION_LOST_GECKO ||
		error.message == ERROR_CHANNEL_CLOSED_CHROMIUM ||
		error.message.startsWith(ERROR_EDITOR_PAGE_CHROMIUM + JSON.stringify(editor.EDITOR_URL));
}

function isSavingTab(tab) {
	return Boolean(tasks.find(taskInfo => taskInfo.tab.id == tab.id));
}

function onInit(tab) {
	cancelTab(tab.id, false);
	endAutoSaveTasks(tab.id);
}

function onTabRemoved(tabId) {
	for (const task of tasks) {
		if (task.tab.id == tabId) {
			task.ownsBatchTab = false;
		}
	}
	cancelTab(tabId);
	endAutoSaveTasks(tabId);
}

function endAutoSaveTasks(tabId) {
	Array.from(tasks).filter(taskInfo => taskInfo.tab.id == tabId && taskInfo.method == AUTOSAVE_METHOD).forEach(endAutoSaveTask);
}

function endAutoSaveTask(taskInfo) {
	if (!taskInfo.saving) {
		taskInfo.done();
	}
}

function onSaveStart(taskId) {
	const taskInfo = tasks.find(taskInfo => taskInfo.id == taskId);
	if (taskInfo) {
		taskInfo.saving = true;
	}
}

function onTabReplaced(addedTabId, removedTabId) {
	tasks.forEach(taskInfo => {
		if (taskInfo.tab.id == removedTabId) {
			taskInfo.tab.id = addedTabId;
		}
	});
}

function onSaveEnd(taskId) {
	const taskInfo = tasks.find(taskInfo => taskInfo.id == taskId);
	if (taskInfo) {
		taskInfo.completed = true;
		if (taskInfo.options.autoClose && !taskInfo.options.batch && !taskInfo.cancelled) {
			browser.tabs.remove(taskInfo.tab.id).catch(() => {});
		}
		taskInfo.done();
	}
}

async function injectTabScripts(tabId, tabOptions, archive) {
	try {
		if (!archive || !(await isPDFDocument(tabId))) {
			return await injectScript(tabId, tabOptions);
		}
	} catch (error) {
		if (tabOptions.conversationDebug) {
			throw error;
		}
	}
}

async function loadTabAndWaitUntilComplete(loadTab) {
	const completeTabIds = new Set();
	let loadedTabId, resolveTabLoad;
	const tabLoad = new Promise(resolve => resolveTabLoad = resolve);
	browser.tabs.onUpdated.addListener(onTabUpdated);
	browser.tabs.onRemoved.addListener(onTabRemoved);
	try {
		const tab = await loadTab();
		loadedTabId = tab.id;
		if (completeTabIds.has(tab.id) || await tabLoad) {
			return tab;
		}
		// eslint-disable-next-line no-unused-vars
	} catch (error) {
		// ignored
	} finally {
		browser.tabs.onUpdated.removeListener(onTabUpdated);
		browser.tabs.onRemoved.removeListener(onTabRemoved);
	}

	function onTabUpdated(updatedTabId, changeInfo) {
		if (changeInfo.status == "complete") {
			completeTabIds.add(updatedTabId);
			if (updatedTabId == loadedTabId) {
				resolveTabLoad(true);
			}
		}
	}

	function onTabRemoved(removedTabId) {
		if (removedTabId == loadedTabId) {
			resolveTabLoad(false);
		}
	}
}

async function createTabAndWaitUntilComplete(task) {
	const properties = { url: task.tab.url, active: false };
	if (task.options.batch) {
		const foreground = task.conversation || (processInForeground && !task.options.silent);
		Object.assign(properties, await captureTabOptions(task.options.batch, foreground));
		if (task.cancelled) {
			return false;
		}
	}
	let tab;
	try {
		tab = await browser.tabs.create(properties);
	} catch (error) {
		// The reader can close the progress tab between the query and creation.
		if (!properties.openerTabId) {
			throw error;
		}
		delete properties.openerTabId;
		properties.active = task.conversation || (processInForeground && !task.options.silent);
		tab = await browser.tabs.create(properties);
	}
	if (task.cancelled) {
		return browser.tabs.remove(tab.id).catch(() => {});
	}
	task.tab.id = tab.id;
	task.ownsBatchTab = Boolean(task.options.batch);
	return new Promise((resolve, reject) => {
		const timer = globalThis.setTimeout(failed, 120000);
		task.cancel = failed;
		browser.tabs.onUpdated.addListener(onTabUpdated);
		browser.tabs.onRemoved.addListener(onTabRemoved);
		// The page can finish loading before the browser returns its tab ID.
		browser.tabs.get(tab.id).then(current => onTabUpdated(tab.id, current), failed);
		function onTabUpdated(tabId, changeInfo, current = changeInfo) {
			if (tabId == task.tab.id && changeInfo.status == "complete" && !current.pendingUrl) {
				cleanup();
				resolve(current);
			}
		}
		function onTabRemoved(tabId) {
			if (tabId == task.tab.id) {
				task.ownsBatchTab = false;
				failed();
			}
		}
		function failed() {
			cleanup();
			reject();
		}
		function cleanup() {
			globalThis.clearTimeout(timer);
			browser.tabs.onUpdated.removeListener(onTabUpdated);
			browser.tabs.onRemoved.removeListener(onTabRemoved);
			delete task.cancel;
		}
	});
}

function setCancelCallback(taskId, cancelCallback) {
	const taskInfo = tasks.find(taskInfo => taskInfo.id == taskId);
	if (taskInfo) {
		taskInfo.cancel = cancelCallback;
	}
}

function cancelTab(tabId, stopProcessing = true) {
	Array.from(tasks).filter(taskInfo =>
		taskInfo.tab.id == tabId &&
		!taskInfo.options.autoSave &&
		(stopProcessing || taskInfo.status != TASK_PROCESSING_STATE)
	).forEach(task => cancel(task));
}

async function cancelTask(taskId) {
	await tasksRestored;
	const taskInfo = tasks.find(taskInfo => taskInfo.id == taskId);
	if (taskInfo) {
		cancel(taskInfo);
	}
}

function cancelBatch(group, urls) {
	const selected = new Set(urls);
	for (const task of [...tasks]) {
		if (task.options.batch?.group == group && selected.has(task.options.originalUrl)) {
			cancel(task, false);
		}
	}
	runTasks();
}

async function cancelAllTasks() {
	await tasksRestored;
	Array.from(tasks).forEach(taskInfo => cancel(taskInfo, false));
	await clearBatchPauses();
}

async function getTasksInfo() {
	await tasksRestored;
	return { tasks: tasks.map(mapTaskInfo), paused, endedTasksCount };
}

function getTaskInfo(taskId) {
	return tasks.find(taskInfo => taskInfo.id == taskId);
}

function cancel(taskInfo, runNextTasks) {
	const tabId = taskInfo.tab.id;
	taskInfo.cancelled = true;
	if (tabId) {
		dismissPreparation(tabId, taskInfo.preparationId);
		browser.tabs.sendMessage(tabId, {
			method: "content.cancelSave",
			options: {
				loadDeferredContent: taskInfo.options.loadDeferredContent,
				loadDeferredContentKeepZoomLevel: taskInfo.options.loadDeferredContentKeepZoomLevel
			}
		}).catch(() => {
			// ignored
		});
		if (taskInfo.method == AUTOSAVE_METHOD) {
			ui.onEnd(tabId, true);
		}
		if (!taskInfo.options.silent) {
			ui.onCancelled(taskInfo.tab);
		}
	}
	if (taskInfo.cancel) {
		taskInfo.cancel();
	}
	taskInfo.done(runNextTasks);
}

function mapTaskInfo(taskInfo) {
	return { id: taskInfo.id, group: taskInfo.options.batch?.group, privateWindow: taskInfo.options.batch?.privateWindow, tabId: taskInfo.tab.id, index: taskInfo.tab.index, url: taskInfo.tab.url, title: taskInfo.tab.title, conversation: taskInfo.conversation, stage: taskInfo.pausedCapture ? "paused" : taskInfo.stage, cancelled: taskInfo.cancelled, status: taskInfo.waitingForVisibility ? "hidden" : taskInfo.status };
}
