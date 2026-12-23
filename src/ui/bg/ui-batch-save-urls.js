/*
 * Copyright 2010-2020 Gildas Lormeau
 * contact : gildas.lormeau <at> gmail.com
 * 
 * This file is part of SingleFile.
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

/* global browser, window, document, location, localStorage */
import { projectPageId } from "../../core/content/chatgpt-project.js";
import { renderControls, listButtons, rowButtons, status, saved, available, removable } from "./batch-controls.js";

document.documentElement.dir = browser.i18n.getMessage("@@bidi_dir");

const URLLabel = document.getElementById("URLLabel");
const addUrlsLabel = document.getElementById("addUrlsLabel");
const filterButton = document.getElementById("filterButton");
const filterPanel = document.getElementById("filterPanel");
const filterInput = document.getElementById("filterInput");
const urlsTable = document.getElementById("urlsTable");

const records = new Map();
let panel;
document.getElementById("viewPending").onclick = () => window.open("pendings.html", "sf-pending");
const removeAllButton = document.getElementById("removeAllButton");
const addUrlForm = document.getElementById("addUrlForm");
const addUrlInput = document.getElementById("addUrlInput");
const addUrlButton = document.getElementById("addUrlButton");
const addUrlsButton = document.getElementById("addUrlsButton");
const addUrlsInput = document.getElementById("addUrlsInput");
const addUrlsCancelButton = document.getElementById("addUrlsCancelButton");
const addUrlsOKButton = document.getElementById("addUrlsOKButton");
const saveUrlsButton = document.getElementById("saveUrlsButton");
const addToArchiveButton = document.getElementById("addToArchiveButton");
const viewArchiveButton = document.getElementById("viewArchiveButton");
const profileSelect = document.getElementById("profileSelect");
const PROFILE_STORAGE_KEY = "batchSaveUrlsProfileName";
document.title = browser.i18n.getMessage("batchSaveUrlsTitle");
const noPendingsText = browser.i18n.getMessage("batchSaveUrlsNoURLs");
const addCurrentProject = document.getElementById("addCurrentProject");
const addCurrentTab = document.getElementById("addCurrentTab");
const addSelectedTabs = document.getElementById("addSelectedTabs");
const batchNotice = document.getElementById("batchNotice");
const linkSelection = document.getElementById("linkSelection");
const showAllUrls = document.getElementById("showAllUrls");
document.getElementById("linkSelectionLabel").textContent = browser.i18n.getMessage("batchSelection");
showAllUrls.textContent = browser.i18n.getMessage("batchShowAll");
let selectedLinks;
showAllUrls.onclick = () => {
	selectedLinks = undefined;
	linkSelection.hidden = true;
	refresh(true);
};
addCurrentTab.textContent = browser.i18n.getMessage("batchCurrent");
addSelectedTabs.textContent = browser.i18n.getMessage("batchSelected");
addUrlButton.textContent = browser.i18n.getMessage("batchSaveUrlsAddUrlButton");
addUrlsButton.textContent = browser.i18n.getMessage("batchSaveUrlsAddUrlsButton");
removeAllButton.textContent = browser.i18n.getMessage("batchSaveUrlsRemoveAllButton");
saveUrlsButton.textContent = browser.i18n.getMessage("batchSaveUrlsSavePagesButton");
addToArchiveButton.textContent = browser.i18n.getMessage("batchSaveUrlsAddToArchiveButton");
viewArchiveButton.textContent = browser.i18n.getMessage("menuViewArchive");
addUrlsCancelButton.textContent = browser.i18n.getMessage("pendingsAddUrlsCancelButton");
addUrlsOKButton.textContent = browser.i18n.getMessage("pendingsAddUrlsOKButton");
addUrlsLabel.textContent = browser.i18n.getMessage("pendingsAddUrls");
URLLabel.textContent = browser.i18n.getMessage("pendingsTitleTitle") + " / " + browser.i18n.getMessage("batchSaveUrlsURLTitle");
// Keep direct submissions working as well as Enter and the Add URL button.
// Chain successive entries so a slow tab lookup cannot reorder two addresses.
let pendingInput = Promise.resolve();
addUrlForm.onsubmit = () => {
	const input = addUrlInput.value;
	pendingInput = pendingInput.then(() => send("add", { urls: [input.trim()] })).then(result => {
		if (result && !result.error && addUrlInput.value == input) {
			addUrlInput.value = "";
		}
	});
	return false;
};
removeAllButton.onclick = () => send("remove", { urls: getDisplayedUrls().filter(url => removable(records.get(url))) });
addUrlsButton.onclick = displayAddUrlsPopup;
if (location.hash == "#side-panel") {
	document.documentElement.classList.add("side-panel");
	configureProjectButton();
	addCurrentTab.hidden = false;
	addCurrentTab.onclick = () => send("add", { source: "current" });
} else {
	addCurrentTab.remove();
	addCurrentProject.remove();
}
addSelectedTabs.onclick = () => send("add", { source: "selected" });
saveUrlsButton.onclick = () => processUrls(false);
addToArchiveButton.onclick = () => processUrls(true);
viewArchiveButton.onclick = () => window.open("archive.html", "sf-archive");
profileSelect.onchange = () => {
	try {
		localStorage.setItem(PROFILE_STORAGE_KEY, profileSelect.value);
		// eslint-disable-next-line no-unused-vars
	} catch (error) {
		// ignored
	}
	refresh(true);
};

let previousState;
let urls = [];
let DEFAULT_PROFILE_NAME, DISABLED_PROFILE_NAME;
const statuses = new Map();
const titles = new Map();
const profileNames = new Map();


filterButton.onclick = () => {
	filterPanel.hidden = !filterPanel.hidden;
	if (!filterPanel.hidden) {
		filterButton.classList.add("filter-displayed");
		filterInput.focus();
	} else {
		filterButton.classList.remove("filter-displayed");
	}
	refresh(true);
};
filterButton.onkeyup = event => {
	if (event.key == "Enter") {
		filterButton.onclick();
	}
};
filterInput.oninput = () => {
	refresh();
};
filterInput.onkeyup = event => {
	if (event.key == "Escape") {
		filterPanel.hidden = true;
		filterButton.classList.remove("filter-displayed");
		filterButton.focus();
		refresh(true);
	}
};
init();

function configureProjectButton() {
	let revision = 0, project, busy = false;
	addCurrentProject.textContent = browser.i18n.getMessage("batchCurrentProject");
	addCurrentProject.hidden = false;
	async function update() {
		const current = ++revision;
		const [tab] = await browser.tabs.query({ currentWindow: true, active: true }).catch(() => []);
		if (revision == current) {
			project = projectPageId(tab?.url);
			addCurrentProject.disabled = busy || !project;
			addCurrentProject.title = project ? "" : "Open a ChatGPT project in the current tab.";
		}
	}
	browser.tabs.onActivated.addListener(update);
	browser.tabs.onUpdated.addListener((id, change, tab) => {
		if (tab.active && (change.url || change.status == "complete")) {
			update();
		}
	});
	addCurrentProject.onclick = async () => {
		if (busy || !project) {
			return;
		}
		busy = addCurrentProject.disabled = true;
		batchNotice.textContent = "Reading the project’s conversations…";
		await send("project", { project });
		busy = false;
		update();
	};
	update();
}

function displayRows(rows) {
	urls = rows.map(row => row.url);
	const listed = new Set(urls);
	for (const url of profileNames.keys()) {
		if (!listed.has(url)) {
			profileNames.delete(url);
		}
	}
	records.clear();
	statuses.clear();
	titles.clear();
	for (const row of rows) {
		if (row.title) {
			titles.set(row.url, row.title);
		}
		records.set(row.url, row);
		const label = status(row, panel);
		if (label) {
			statuses.set(row.url, label);
		}
	}
	refresh(true);
}

function getReadyUrls() {
	return getDisplayedUrls().filter(url => available(records.get(url)));
}

async function send(action, data = {}) {
	try {
		const [tab] = await browser.tabs.query({ currentWindow: true, active: true });
		const message = { method: "ui.batch." + action, tabId: tab.id, ...data };
		const result = panel && action == "save" && !data.archive ? await panel.save(message) : await browser.runtime.sendMessage(message);
		if (selectedLinks && result.addresses) {
			result.addresses.forEach(url => selectedLinks.add(url));
			refresh(true);
		}
		batchNotice.textContent = result.error || result.notice || "";
		return result;
	} catch {
		batchNotice.textContent = browser.i18n.getMessage("batchChangeFailed");
	}
}

async function processUrls(archive) {
	await pendingInput;
	// Storage notifications can arrive after the background accepts an entry.
	// Include a URL submitted just before the reader clicked Save.
	const latest = await send("get");
	if (!latest?.rows) {
		return;
	}
	displayRows(latest.rows);
	return send("save", { urls: getReadyUrls(), archive, profileName: profileSelect.value || undefined });
}

async function init() {
	if (/^#selectedBatch-[a-f0-9-]+$/.test(location.hash)) {
		const key = location.hash.slice(1);
		const selection = (await browser.storage.session.get(key))[key];
		if (selection) {
			selectedLinks = new Set(selection);
			linkSelection.hidden = false;
			await browser.storage.session.remove(key);
		}
		window.history.replaceState(null, "", location.pathname);
	}
	const [constants, profiles] = await Promise.all([
		browser.runtime.sendMessage({ method: "config.getConstants" }),
		browser.runtime.sendMessage({ method: "config.getProfiles" })
	]);
	({ DEFAULT_PROFILE_NAME, DISABLED_PROFILE_NAME } = constants);
	addProfileOption("", browser.i18n.getMessage("batchSaveUrlsProfileAuto"));
	Object.keys(profiles)
		.sort((name, otherName) => name == DEFAULT_PROFILE_NAME ? -1 : otherName == DEFAULT_PROFILE_NAME ? 1 : name.localeCompare(otherName))
		.forEach(profileName => addProfileOption(profileName, getProfileText(profileName)));
	let storedProfileName;
	try {
		storedProfileName = localStorage.getItem(PROFILE_STORAGE_KEY);
		// eslint-disable-next-line no-unused-vars
	} catch (error) {
		// ignored
	}
	if (storedProfileName && Array.from(profileSelect.options).some(option => option.value == storedProfileName)) {
		profileSelect.value = storedProfileName;
	}
	// Register first so additions from another window cannot disappear while
	// this panel is waiting for its initial copy of the list.
	let area;
	const changes = {};
	browser.storage.onChanged.addListener((items, name) => {
		if (items.rules || items.sync) {
			profileNames.clear();
			refresh(true);
		}
		if (area && area != name) {
			return;
		}
		const change = items[name == "session" ? "privateBatchUrls" : "batchUrls"];
		if (change && (name == "local" || name == "session")) {
			if (area == name) {
				displayRows(change.newValue || []);
			} else {
				changes[name] = change.newValue || [];
			}
		}
	});
	if (window.parent != window && location.hash == "#side-panel") {
		panel = await window.parent.batchPanel;
		if (panel) {
			panel.changed = () => {
				if (!panel.enabled) {
					document.getElementById("confirmDeletion")?.close();
				}
				displayRows([...records.values()]);
			};
			const redraw = panel.changed;
			window.addEventListener("pagehide", () => {
				if (panel.changed == redraw) {
					delete panel.changed;
				}
			}, { once: true });
		}
	}
	const result = await send("get");
	if (result?.rows) {
		area = result.privateWindow ? "session" : "local";
		displayRows(changes[area] || result.rows);
		delete changes.local;
		delete changes.session;
	}
}

function addProfileOption(value, text) {
	const optionElement = document.createElement("option");
	optionElement.value = value;
	optionElement.textContent = text;
	profileSelect.appendChild(optionElement);
}

function getProfileText(profileName) {
	return profileName == DEFAULT_PROFILE_NAME ? browser.i18n.getMessage("profileDefaultSettings") : profileName == DISABLED_PROFILE_NAME ? browser.i18n.getMessage("profileDisabled") : profileName;
}

function resetTable() {
	urlsTable.innerHTML = "";
}

function updateTable(urls) {
	if (urls.length) {
		urls.forEach(url => {
			const row = document.createElement("div");
			const cellURL = document.createElement("span");
			const cellProfile = document.createElement("span");
			const cellCancel = document.createElement("span");
			const buttonCancel = document.createElement("button");
			row.className = "urls-row";
			const title = titles.get(url);
			cellURL.textContent = title || url;
			cellURL.title = url;
			cellURL.dir = title ? "auto" : "ltr";
			cellURL.className = title ? "result-url-title has-title" : "result-url-title";
			cellProfile.className = "result-profile";
			displayProfile(url, cellProfile);
			buttonCancel.textContent = "×";
			const item = records.get(url);
			buttonCancel.disabled = !removable(item);
			buttonCancel.setAttribute("aria-label", browser.i18n.getMessage("batchRemove", title || url));
			buttonCancel.onclick = () => send("remove", { urls: [url] });
			cellCancel.appendChild(buttonCancel);
			cellCancel.className = "result-cancel";
			row.appendChild(cellURL);
			if (statuses.has(url)) {
				const cellStatus = document.createElement("span");
				cellStatus.className = "result-status";
				cellStatus.textContent = cellStatus.title = statuses.get(url);
				cellStatus.classList.toggle("saving", !!item.active);
				cellStatus.classList.toggle("saved", saved(item));
				cellStatus.classList.toggle("failed", item.status == "batchRetry");
				row.appendChild(cellStatus);
			}
			row.appendChild(cellProfile);
			const actions = document.createElement("span");
			actions.className = "batch-actions";
			rowButtons(actions, item, send, panel);
			if (actions.childElementCount) {
				row.append(actions);
			}
			row.appendChild(cellCancel);
			urlsTable.appendChild(row);
		});
	}
}

async function displayProfile(url, cellProfile) {
	// A completion in another window updates the list. Reuse outstanding
	// profile lookups for addresses that are still present.
	if (!profileSelect.value && !profileNames.has(url)) {
		profileNames.set(url, browser.runtime.sendMessage({ method: "config.getProfileName", url }));
	}
	const profileName = profileSelect.value || await profileNames.get(url);
	cellProfile.textContent = getProfileText(profileName);
	cellProfile.title = cellProfile.textContent;
	cellProfile.classList.toggle("disabled", profileName == DISABLED_PROFILE_NAME);
}

async function displayAddUrlsPopup() {
	document.getElementById("formAddUrls").style.setProperty("display", "flex");
	document.querySelector("#formAddUrls .popup-content").style.setProperty("align-self", "center");
	addUrlsInput.value = "";
	addUrlsInput.focus();
	document.body.style.setProperty("overflow-y", "hidden");
	const newUrls = await new Promise(resolve => {
		addUrlsOKButton.onclick = event => hideAndResolve(event, addUrlsInput.value);
		addUrlsCancelButton.onclick = event => hideAndResolve(event);
		window.onkeyup = event => {
			if (event.key == "Escape") {
				hideAndResolve(event);
			}
		};

		function hideAndResolve(event, value = "") {
			event.preventDefault();
			window.onkeyup = null;
			document.getElementById("formAddUrls").style.setProperty("display", "none");
			document.body.style.setProperty("overflow-y", "");
			resolve(value.split("\n").map(url => url.trim()).filter(url => url));
		}
	});
	if (newUrls.length) {
		await send("add", { urls: newUrls });
	}
}

async function refresh(force) {
	const displayedUrls = getDisplayedUrls();
	const currentState = JSON.stringify(displayedUrls);
	if (previousState != currentState || force) {
		previousState = currentState;
		renderControls(document.getElementById("batchControls"), [...records.values()], send, panel);
		listButtons(document.getElementById("listActions"), displayedUrls.map(url => records.get(url)), send, panel);
		resetTable();
		updateTable(displayedUrls);
		if (!displayedUrls.length) {
			const row = document.createElement("div");
			row.className = "urls-row";
			const cell = document.createElement("span");
			cell.className = "no-result";
			if (filterPanel.hidden) {
				cell.textContent = noPendingsText;
			}
			row.appendChild(cell);
			urlsTable.appendChild(row);
		}
	}
	saveUrlsButton.disabled = addToArchiveButton.disabled = !getReadyUrls().length;
	removeAllButton.disabled = !displayedUrls.some(url => removable(records.get(url)));
}

function getDisplayedUrls() {
	let displayedUrls = urls;
	if (selectedLinks) {
		const listed = new Set(urls);
		displayedUrls = Array.from(selectedLinks).filter(url => listed.has(url));
	}
	if (!filterPanel.hidden) {
		const query = filterInput.value.toLocaleLowerCase();
		displayedUrls = displayedUrls.filter(url => url.toLocaleLowerCase().includes(query) || titles.get(url)?.toLocaleLowerCase().includes(query));
	}
	return displayedUrls;
}
