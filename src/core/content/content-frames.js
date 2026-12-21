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

/* global browser, document, innerWidth, innerHeight */

import "./../../lib/single-file/fetch/content/content-fetch.js";
import { conversationFrameId, isConversationFrame, visualizationRevealing } from "./chatgpt-visualizations.js";

let renderer, reading;
browser.runtime.onMessage.addListener(message => {
	// Chrome sends a request to all frames in the sending tab. Only the
	// addressed frame may respond. Firefox already delivers to one frame.
	if (message.framePath && !isConversationFrame(message.framePath, globalThis)) {
		return;
	}
	if (message.method == "content.readConversationRenderer") {
		renderer ??= import(browser.runtime.getURL("lib/single-file-chatgpt-renderer.js"));
		// If a sandbox refuses the import, answer immediately so the tab
		// can supply a screenshot before the drawing scrolls out of view.
		reading ??= renderer.then(module => module.readRenderer(message.waitForOpacity))
			.catch(() => ({})).finally(() => { reading = undefined; });
		return reading;
	}
	if (message.method == "content.getConversationGraphicPaint") {
		// Standalone visualizations may draw in another sandbox inside this one.
		// Each frame reports only its reveal state and any visible graphic-sized frame.
		const revealing = !!document.documentElement && visualizationRevealing(document.documentElement);
		const frames = [];
		if (!revealing && innerWidth && innerHeight) {
			for (const frame of document.querySelectorAll("iframe")) {
				const rect = frame.getBoundingClientRect();
				if (Math.min(rect.right, innerWidth) - Math.max(0, rect.left) >= innerWidth / 2 &&
					Math.min(rect.bottom, innerHeight) - Math.max(0, rect.top) >= innerHeight / 2 &&
					frame.checkVisibility({ visibilityProperty: true })) {
					const child = conversationFrameId(frame);
					if (child) {
						frames.push(child);
					}
				}
			}
		}
		return Promise.resolve({ revealing, frames });
	}
});
