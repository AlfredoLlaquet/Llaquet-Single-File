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

/* global browser */

import { enableReferrerOnError } from "./requests.js";
export { injectScript } from "../../index.js";
export { showDebugStartupError } from "../../ui/bg/chatgpt-debug-start.js";

// Firefox builds the capture script from the files chosen for the tab.
export function configureCapture(options) {
	options.extensionScriptFiles = ["lib/single-file-extension.js"];
	if (options.passReferrerOnError) {
		enableReferrerOnError();
	}
	return options;
}

export async function isPDFDocument(tabId) {
	const results = await browser.tabs.executeScript(tabId, { code: "document.contentType" });
	return results?.[0] == "application/pdf";
}

export function prepareConversation(tabId, { optionallySelected }) {
	return browser.tabs.sendMessage(tabId, { method: "content.prepareConversation", optionallySelected }, { frameId: 0 });
}
