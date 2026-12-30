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

import * as button from "./ui-button.js";
import * as menus from "./ui-menus.js";
import * as command from "./ui-commands.js";
import { sendMessage } from "./../../core/bg/tabs-util.js";

import { projectMenuEnabled } from "../../core/common/project-menu.js";
import { capturePaused, onBatchMessage } from "../../core/bg/batch-urls.js";

let business;
const downloadReports = new Map();

export {
	waitForDebugDownload,
	onMessage,
	refreshTab,
	refreshMenus,
	onForbiddenDomain,
	onStart,
	onError,
	onEdit,
	onEnd,
	onCancelled,
	onTabCreated,
	onTabActivated,
	onInit,
	init
};

function init(businessApi) {
	business = businessApi;
	menus.init(businessApi);
	button.init(businessApi);
	command.init(businessApi);
}

function onMessage(message, sender) {
	if (message.method == "ui.batchStage" || message.method == "ui.capturePause") {
		const task = business.getTaskInfo(message.taskId);
		if (task?.options.batch && task.tab.id == sender.tab?.id && !sender.frameId) {
			if (message.method == "ui.capturePause") {
				return Promise.resolve(capturePaused(task, "pausedCapture", !!message.paused)).then(() => ({}));
			}
			if (typeof message.stage == "string") {
				task.stage = message.stage;
			}
		}
		return Promise.resolve({});
	}
	if (message.method.startsWith("ui.batch.")) {
		return business.tasksRestored.then(() => onBatchMessage(message, sender, business));
	}
	if ((projectMenuEnabled && message.method == "ui.projectMenu") || message.method.endsWith(".refreshMenu")) {
		return menus.onMessage(message, sender);
	} else {
		return button.onMessage(message, sender);
	}
}

async function refreshTab(tab) {
	return Promise.all([menus.refreshTab(tab), button.refreshTab(tab)]);
}

function refreshMenus() {
	return menus.refreshMenus();
}

function onForbiddenDomain(tab) {
	button.onForbiddenDomain(tab);
}

function onStart(tabId, step, autoSave) {
	button.onStart(tabId, step, autoSave);
}

async function waitForDebugDownload(tabId, download) {
	const reports = [];
	downloadReports.set(tabId, reports);
	try {
		return await download();
	} finally {
		downloadReports.delete(tabId);
		await Promise.all(reports);
	}
}

function onError(tabId, message, link, stack) {
	button.onError(tabId);
	if (message) {
		const displayed = sendMessage(tabId, { method: "content.error", error: message.toString(), link, stack }).catch(() => {});
		downloadReports.get(tabId)?.push(displayed);
		return displayed;
	}
}

function onEdit(tabId) {
	button.onEdit(tabId);
}

function onEnd(tabId, autoSave) {
	button.onEnd(tabId, autoSave);
}

function onCancelled(tabId) {
	button.onCancelled(tabId);
}

function onTabCreated(tab) {
	menus.onTabCreated(tab);
}

function onTabActivated(tab) {
	menus.onTabActivated(tab);
}

function onInit(tab) {
	menus.onInit(tab);
}