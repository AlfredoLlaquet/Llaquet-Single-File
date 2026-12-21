/*
 * Copyright 2010-2020 Gildas Lormeau
 * contact : gildas.lormeau <at> gmail.com
 *
 * This file is part of SingleFile.
 * Modified for Llaquetian Get Single File on December 21, 2026.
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

/* global browser, window, document */

import * as offscreen from "./offscreen.js";
import { showDebugStartupError as openReport } from "../../ui/bg/chatgpt-debug-start.js";

const captureFiles = ["lib/single-file.js", "lib/single-file-extension.js"];

export function configureCapture(options) {
	options.extensionScriptFiles = captureFiles;
	return options;
}

export function showDebugStartupError(tab, error, automaticCopy) {
	return openReport(tab, error, automaticCopy, offscreen);
}

export async function isPDFDocument(tabId) {
	const [page] = await browser.scripting.executeScript({ target: { tabId }, func: () => document.contentType });
	return page?.result == "application/pdf";
}

export async function prepareConversation(tabId, options) {
	const request = () => browser.tabs.sendMessage(tabId, {
		method: "content.prepareConversation", optionallySelected: options.optionallySelected
	}, { frameId: 0 });
	try {
		return await request();
	} catch {
		// In an older tab, give the new preparation panel a chance to appear
		// before loading the much larger capture script.
		if (await installMissingScripts(tabId, options)) {
			return request();
		}
	}
}

async function installMissingScripts(tabId, options) {
	const target = { tabId };
	const [page] = await browser.scripting.executeScript({
		target,
		func: () => Boolean(window.singlefile && window.singlefileBootstrap?.pageInfo)
	});
	if (page?.result) {
		return false;
	}
	// Tabs that were open when the reader installed or reloaded the extension
	// need the same scripts that the manifest loads on a new page.
	const files = ["lib/single-file-frames.bundle.js"];
	try {
		await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files });
	} catch (error) {
		// Chrome can deny access to an embedded page. The main page still
		// needs the frame script for a save to work.
		recordFrameError(error);
		await browser.scripting.executeScript({ target, files });
	}
	await browser.scripting.executeScript({ target, files: ["lib/single-file-bootstrap.bundle.js"] });
	try {
		await browser.scripting.executeScript({
			target: { tabId, allFrames: true },
			files: ["lib/single-file-hooks-frames.js"],
			world: "MAIN"
		});
	} catch (error) {
		recordFrameError(error);
	}
	return true;

	function recordFrameError(error) {
		if (options.conversationDebug && !options.debugFrameError) {
			options.debugFrameError = { time: new Date().toISOString(), message: error.message, stack: error.stack };
		}
	}
}

export async function injectScript(tabId, options) {
	await installMissingScripts(tabId, options);
	// The capture script itself is essential. Pass its failure to the shared
	// queue so it closes the preparation panel or opens the debug report.
	await browser.scripting.executeScript({ target: { tabId }, files: captureFiles });
	if (options.frameId) {
		await browser.scripting.executeScript({
			target: { tabId, frameIds: [options.frameId] },
			func: () => document.documentElement.dataset.requestedFrameId = true
		});
	}
	return true;
}
