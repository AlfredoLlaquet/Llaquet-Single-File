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

/* global browser, window, document, setInterval, location */
import { renderControls, groups } from "./batch-controls.js";

document.documentElement.dir = browser.i18n.getMessage("@@bidi_dir");

let batches = new Map();
async function send(action, data = {}) {
	const [tab] = await browser.tabs.query({ currentWindow: true, active: true });
	const result = await browser.runtime.sendMessage({ method: "ui.batch." + action, tabId: tab.id, ...data });
	if (action != "get") {
		await refresh(true);
	}
	return result;
}
const URLLabel = document.getElementById("URLLabel");
const titleLabel = document.getElementById("titleLabel");
const resultsTable = document.getElementById("resultsTable");
const cancelAllButton = document.getElementById("cancelAllButton");
const pauseButton = document.getElementById("pauseButton");
const progressLabel = document.getElementById("progressLabel");
const addUrlsButton = document.getElementById("addUrlsButton");
const viewArchiveButton = document.getElementById("viewArchiveButton");
document.title = browser.i18n.getMessage("pendingsTitle");
cancelAllButton.textContent = browser.i18n.getMessage("pendingsCancelAllButton");
const pauseText = "Pause all saves";
const resumeText = "Resume all saves";
pauseButton.textContent = pauseText;
addUrlsButton.textContent = "View batch";
viewArchiveButton.textContent = browser.i18n.getMessage("menuViewArchive");
URLLabel.textContent = browser.i18n.getMessage("pendingsURLTitle");
titleLabel.textContent = browser.i18n.getMessage("pendingsTitleTitle");
document.getElementById("statusLabel").textContent = browser.i18n.getMessage("pendingsStatusTitle");
const statusText = {
	pending: browser.i18n.getMessage("pendingsPendingStatus"),
	processing: browser.i18n.getMessage("pendingsProcessingStatus"),
	hidden: browser.i18n.getMessage("batchHiddenChat"),
	cancelling: browser.i18n.getMessage("pendingsCancellingStatus")
};
const noPendingsText = browser.i18n.getMessage("pendingsNoPendings");
cancelAllButton.onclick = async () => {
	await browser.runtime.sendMessage({ method: "downloads.cancelAll" });
	await refresh();
};
let paused = false;
pauseButton.onclick = async () => {
	await browser.runtime.sendMessage({ method: paused ? "downloads.resume" : "downloads.pause" });
	await refresh();
};
addUrlsButton.onclick = () => window.open("batch-save-urls.html", "sf-add-urls");
viewArchiveButton.onclick = () => window.open("archive.html", "sf-archive");
if (location.href.endsWith("#side-panel")) {
	document.documentElement.classList.add("side-panel");
}
let URLDisplayed = true;
document.getElementById("URLTitleLabel").onclick = () => {
	URLDisplayed = !URLDisplayed;
	refresh(true);
};
let previousState;
setInterval(refresh, 1000);
refresh();

function resetTable() {
	resultsTable.innerHTML = "";
}

function updateTable(results) {
	if (results.length) {
		const ids = [...batches.keys()];
		results.sort((a, b) => ids.indexOf(a.group) - ids.indexOf(b.group));
		let previous;
		results.forEach((taskInfo) => {
			if (previous !== taskInfo.group || !resultsTable.childElementCount) {
				previous = taskInfo.group;
				const heading = document.createElement("h3");
				heading.textContent = previous ? "Batch " + (ids.indexOf(previous) + 1) : "Other saves";
				resultsTable.append(heading);
			}
			const row = document.createElement("div");
			const cellURL = document.createElement("span");
			const cellStatus = document.createElement("span");
			const cellCancel = document.createElement("span");
			const buttonCancel = document.createElement("button");
			row.className = "result-row";
			if (URLDisplayed) {
				cellURL.textContent = taskInfo.url;
				cellURL.dir = "ltr";
			} else {
				cellURL.textContent = taskInfo.title || taskInfo.url;
				cellURL.dir = "auto";
			}
			cellURL.className = "result-url-title";
			if (taskInfo.tabId) {
				cellURL.title = taskInfo.url;
				cellURL.tabIndex = 0;
				cellURL.setAttribute("role", "link");
				cellURL.onclick = () => selectTab(taskInfo.tabId);
				cellURL.onkeydown = event => {
					if (event.key == "Enter") {
						cellURL.click();
					}
				};
			}
			if (taskInfo.cancelled) {
				cellStatus.textContent = statusText.cancelling;
			} else {
				cellStatus.textContent = statusText[taskInfo.status];
				cellStatus.title = cellStatus.textContent;
				buttonCancel.textContent = "×";
				buttonCancel.onclick = () => cancel(taskInfo.id);
				cellCancel.appendChild(buttonCancel);
			}
			cellStatus.className = "result-status";
			row.classList.toggle("waiting-for-chat", taskInfo.status == "hidden");
			cellCancel.className = "result-cancel";
			row.appendChild(cellURL);
			row.appendChild(cellStatus);
			row.appendChild(cellCancel);
			resultsTable.appendChild(row);
		});
	}
}

async function cancel(taskId) {
	await browser.runtime.sendMessage({ method: "downloads.cancel", taskId });
	await refresh();
}

async function selectTab(tabId) {
	await browser.runtime.sendMessage({ method: "tabs.activate", tabId });
	await refresh();
}

async function refresh(force) {
	const tasksInfo = await browser.runtime.sendMessage({ method: "downloads.getInfo" });
	const { rows = [], privateWindow } = await send("get");
	const enabled = (await browser.storage.local.get("chatDeletion")).chatDeletion === true;
	const results = tasksInfo.tasks.filter(task => !task.group || task.privateWindow == privateWindow);
	const currentState = JSON.stringify([results, rows, enabled]);
	paused = tasksInfo.paused;
	pauseButton.textContent = paused ? resumeText : pauseText;
	pauseButton.disabled = !results.length;
	progressLabel.textContent = results.length ? tasksInfo.endedTasksCount + " / " + (tasksInfo.endedTasksCount + results.length) : "";
	if (previousState != currentState || force) {
		previousState = currentState;
		batches = groups(rows);
		renderControls(document.getElementById("batchControls"), rows, send, enabled, true);
		resetTable();
		if (URLDisplayed) {
			URLLabel.className = "";
			titleLabel.className = "unselected";
		} else {
			URLLabel.className = "unselected";
			titleLabel.className = "";
		}
		updateTable(results);
		if (!results.length) {
			const row = document.createElement("div");
			row.className = "result-row";
			const cell = document.createElement("span");
			cell.colSpan = 3;
			cell.className = "no-result";
			cell.textContent = noPendingsText;
			row.appendChild(cell);
			resultsTable.appendChild(row);
		}
	}
	cancelAllButton.disabled = !results.length && !rows.some(row => row.deleting || row.pause);
}
