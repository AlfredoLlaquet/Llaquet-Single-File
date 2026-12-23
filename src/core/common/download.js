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

/* global browser, document, URL, Blob, MouseEvent, setTimeout, open, navigator, File, setInterval, clearInterval */

import * as yabson from "./../../lib/yabson/yabson.js";
import * as ui from "./../../ui/content/content-ui.js";
import { getSharePageBar, setLabels } from "./../../ui/common/common-content-ui.js";
import { htmlChunks } from "./html-transfer.js";
import { isChrome } from "../content/chatgpt-browser.js";

const singlefile = globalThis.singlefile;
// Chrome encodes a message as JSON. Leave room for escaped text and metadata.
const MAX_CONTENT_SIZE = (isChrome ? 8 : 16) * 1024 * 1024;
const PROOF_METHOD_OPENTIMESTAMPS = "opentimestamps";

let EMBEDDED_IMAGE_BUTTON_MESSAGE, SHARE_PAGE_BUTTON_MESSAGE, SHARE_SELECTION_BUTTON_MESSAGE, ERROR_TITLE_MESSAGE, FILENAME_PROMPT_MESSAGE = "Save as";

try {
	EMBEDDED_IMAGE_BUTTON_MESSAGE = browser.i18n.getMessage("topPanelEmbeddedImageButton");
	SHARE_PAGE_BUTTON_MESSAGE = browser.i18n.getMessage("topPanelSharePageButton");
	SHARE_SELECTION_BUTTON_MESSAGE = browser.i18n.getMessage("topPanelShareSelectionButton");
	ERROR_TITLE_MESSAGE = browser.i18n.getMessage("topPanelError");
	FILENAME_PROMPT_MESSAGE = browser.i18n.getMessage("promptFilename") || FILENAME_PROMPT_MESSAGE;
	// eslint-disable-next-line no-unused-vars
} catch (error) {
	// ignored
}

let sharePageBar;
setLabels({
	EMBEDDED_IMAGE_BUTTON_MESSAGE,
	SHARE_PAGE_BUTTON_MESSAGE,
	SHARE_SELECTION_BUTTON_MESSAGE,
	ERROR_TITLE_MESSAGE
});

export {
	downloadPage,
	downloadPageForeground
};

async function downloadPage(pageData, options, onTransferFailure) {
	const pingInterval = setInterval(() => {
		browser.runtime.sendMessage({ method: "ping" }).catch(() => { });
	}, 15000);
	try {
		await savePage(pageData, options, onTransferFailure);
	} finally {
		clearInterval(pingInterval);
	}
}

async function sendBlob(message, blob) {
	// Firefox accepts a Blob in an extension message. Chrome's worker reads
	// the temporary URL or asks the tab to send the same data in pieces.
	const blobURL = URL.createObjectURL(blob);
	try {
		const request = { ...message, blobURL };
		if (!isChrome) {
			request.blob = blob;
		}
		return await browser.runtime.sendMessage(request);
	} finally {
		URL.revokeObjectURL(blobURL);
	}
}

async function savePage(pageData, options, onTransferFailure) {
	if (pageData.content instanceof Blob) {
		if (options.includeBOM) {
			pageData.content = new Blob(["\ufeff", pageData.content], { type: pageData.mimeType });
		}
		if (options.addProof) {
			pageData.hash = await singlefile.helper.digest("SHA-256", await pageData.content.arrayBuffer());
		}
	} else if (options.includeBOM && typeof pageData.content == "string") {
		pageData.content = "\ufeff" + pageData.content;
		if (pageData.hash) {
			pageData.hash = await singlefile.helper.digest("SHA-256", pageData.content);
		}
	}
	const embeddedImage = options.embeddedImage;
	const message = {
		method: "downloads.download",
		batchChat: !!(options.batch && pageData.content instanceof Blob && !options.compressContent),
		conversationDebug: options.conversationDebug,
		taskId: options.taskId,
		addProof: options.addProof,
		woleetKey: options.woleetKey,
		proofMethod: options.proofMethod,
		proofCalendarUrls: options.proofCalendarUrls,
		hash: pageData.hash,
		insertTextBody: options.insertTextBody,
		confirmFilename: options.confirmFilename,
		filenameConflictAction: options.filenameConflictAction,
		filename: pageData.filename,
		mimeType: pageData.mimeType,
		saveToClipboard: options.saveToClipboard,
		saveWithWebDAV: options.saveWithWebDAV,
		webDAVURL: options.webDAVURL,
		webDAVUser: options.webDAVUser,
		webDAVPassword: options.webDAVPassword,
		saveWithMCP: options.saveWithMCP,
		mcpServerUrl: options.mcpServerUrl,
		mcpAuthToken: options.mcpAuthToken,
		saveToGitHub: options.saveToGitHub,
		githubToken: options.githubToken,
		githubUser: options.githubUser,
		githubRepository: options.githubRepository,
		githubBranch: options.githubBranch,
		saveWithCompanion: options.saveWithCompanion,
		filenameReplacementCharacter: options.filenameReplacementCharacter,
		filenameReplacedCharacters: options.filenameReplacedCharacters,
		filenameReplacementCharacters: options.filenameReplacementCharacters,
		openEditor: options.openEditor,
		openSavedPage: options.openSavedPage,
		compressHTML: options.compressHTML,
		backgroundSave: options.backgroundSave,
		bookmarkId: options.bookmarkId,
		replaceBookmarkURL: options.replaceBookmarkURL,
		applySystemTheme: options.applySystemTheme,
		contentWidth: options.contentWidth,
		defaultEditorMode: options.defaultEditorMode,
		includeInfobar: options.includeInfobar,
		openInfobar: options.openInfobar,
		animateInfobar: options.animateInfobar,
		warnUnsavedPage: options.warnUnsavedPage,
		createRootDirectory: options.createRootDirectory,
		selfExtractingArchive: options.selfExtractingArchive,
		disableCompression: options.disableCompression,
		embeddedImage: embeddedImage ? Array.from(embeddedImage) : null,
		preventAppendedData: options.preventAppendedData,
		removeSavedDate: options.removeSavedDate,
		maxAppendedDataLength: options.maxAppendedDataLength,
		extractDataFromPage: options.extractDataFromPage,
		archiveTask: options.archiveTask,
		insertCanonicalLink: options.insertCanonicalLink,
		insertMetaNoIndex: options.insertMetaNoIndex,
		insertMetaCSP: options.insertMetaCSP,
		blockImages: options.blockImages,
		linkBlockedImages: options.linkBlockedImages,
		includeBOM: options.includeBOM,
		password: options.password,
		compressContent: options.compressContent,
		foregroundSave: options.foregroundSave,
		sharePage: options.sharePage,
		saveToRestFormApi: options.saveToRestFormApi,
		saveToRestFormApiUrl: options.saveToRestFormApiUrl,
		saveToRestFormApiFileFieldName: options.saveToRestFormApiFileFieldName,
		saveToRestFormApiUrlFieldName: options.saveToRestFormApiUrlFieldName,
		saveToRestFormApiToken: options.saveToRestFormApiToken,
		saveToS3: options.saveToS3,
		S3Domain: options.S3Domain,
		S3Region: options.S3Region,
		S3Bucket: options.S3Bucket,
		S3AccessKey: options.S3AccessKey,
		S3SecretKey: options.S3SecretKey,
		infobarPositionAbsolute: options.infobarPositionAbsolute,
		infobarPositionTop: options.infobarPositionTop,
		infobarPositionBottom: options.infobarPositionBottom,
		infobarPositionLeft: options.infobarPositionLeft,
		infobarPositionRight: options.infobarPositionRight,
		originalUrl: options.url,
		title: pageData.title
	};
	if (options.compressContent) {
		if ((!options.backgroundSave || options.saveToGitHub || options.saveWithCompanion || options.saveWithWebDAV || options.saveWithMCP || options.saveToRestFormApi || options.saveToS3) && options.confirmFilename && !options.openEditor) {
			pageData.filename = ui.prompt(FILENAME_PROMPT_MESSAGE, pageData.filename);
		}
		if (pageData.filename) {
			const blob = new Blob([await yabson.serialize(pageData)], { type: pageData.mimeType });
			message.filename = pageData.filename;
			const result = await sendBlob(message, blob);
			if (result.error) {
				await onTransferFailure?.();
				message.embeddedImage = embeddedImage;
				message.pageData = pageData;
				const serializer = yabson.getSerializer(message);
				for await (const chunk of serializer) {
					await browser.runtime.sendMessage({
						method: "downloads.download",
						conversationDebug: options.conversationDebug,
						compressContent: true,
						data: Array.from(chunk)
					});
				}
				await browser.runtime.sendMessage({
					method: "downloads.download",
					conversationDebug: options.conversationDebug,
					compressContent: true,
					mimeType: pageData.mimeType
				});
			}
			if (options.backgroundSave) {
				await browser.runtime.sendMessage({ method: "downloads.end", conversationDebug: options.conversationDebug, taskId: options.taskId });
			}
		} else {
			browser.runtime.sendMessage({ method: "downloads.cancel" });
			browser.runtime.sendMessage({ method: "ui.processCancelled" });
		}
	} else {
		const savedInBackground = (options.backgroundSave && !options.sharePage) || options.openEditor || options.saveToGitHub || options.saveWithCompanion || options.saveWithWebDAV || options.saveWithMCP || options.saveToRestFormApi || options.saveToS3;
		if (savedInBackground) {
			let filename = pageData.filename;
			if ((options.saveToGitHub || options.saveWithCompanion || options.saveWithWebDAV || options.saveWithMCP || options.saveToRestFormApi || options.saveToS3) && options.confirmFilename && !options.openEditor) {
				filename = ui.prompt(FILENAME_PROMPT_MESSAGE, pageData.filename);
			}
			if (filename) {
				message.filename = pageData.filename = filename;
				const blob = pageData.content instanceof Blob ? pageData.content : new Blob([pageData.content], { type: pageData.mimeType });
				message.expectedBytes = blob.size;
				let result = await sendBlob(message, blob);
				if (result.error) {
					await onTransferFailure?.();
					for await (const part of htmlChunks(blob, isChrome && message.batchChat ? 1024 * 1024 : MAX_CONTENT_SIZE)) {
						result = await browser.runtime.sendMessage({ ...message, ...part });
						if (result?.error) {
							throw new Error("The browser could not receive the complete HTML file.");
						}
					}
				}
				if (result?.saveError) {
					throw Object.assign(new Error(result.saveError), { reportedByBackground: true });
				}
			} else {
				browser.runtime.sendMessage({ method: "downloads.cancel" });
				browser.runtime.sendMessage({ method: "ui.processCancelled" });
			}
		} else {
			if (options.saveToClipboard) {
				saveToClipboard(pageData);
			} else {
				await downloadPageForeground(pageData, options);
			}
			if (options.openSavedPage) {
				open(URL.createObjectURL(new Blob([pageData.content], { type: pageData.mimeType })));
			}
			browser.runtime.sendMessage({ method: "ui.processEnd" });
		}
		const hash = options.openEditor || (savedInBackground && options.proofMethod == PROOF_METHOD_OPENTIMESTAMPS) ? null : pageData.hash;
		await browser.runtime.sendMessage({
			method: "downloads.end",
			conversationDebug: options.conversationDebug,
			taskId: options.taskId,
			hash,
			woleetKey: options.woleetKey,
			proofMethod: options.proofMethod,
			proofCalendarUrls: options.proofCalendarUrls,
			filename: pageData.filename,
			title: pageData.title,
			originalUrl: options.url
		});
	}
}

async function downloadPageForeground(pageData, options) {
	if (Array.isArray(pageData.content)) {
		pageData.content = new Uint8Array(pageData.content);
	}
	if (options.sharePage && navigator.share) {
		await sharePage(pageData, options);
	} else {
		let filename = pageData.filename;
		if (options.confirmFilename) {
			filename = ui.prompt(FILENAME_PROMPT_MESSAGE, pageData.filename);
			if (filename) {
				pageData.filename = filename;
			} else {
				browser.runtime.sendMessage({ method: "downloads.cancel" });
				browser.runtime.sendMessage({ method: "ui.processCancelled" });
			}
		}
		if (filename) {
			const link = document.createElement("a");
			link.download = pageData.filename;
			link.href = URL.createObjectURL(new Blob([pageData.content], { type: pageData.mimeType }));
			link.dispatchEvent(new MouseEvent("click"));
			return new Promise(resolve => setTimeout(() => { URL.revokeObjectURL(link.href); resolve(); }, 1000));
		}
	}
}

async function sharePage(pageData, options) {
	sharePageBar = getSharePageBar();
	const cancelled = isChrome && navigator.userActivation?.isActive ? false : await sharePageBar.display(options.selected);
	if (!cancelled) {
		const data = { files: [new File([pageData.content], pageData.filename, { type: pageData.mimeType })] };
		try {
			await navigator.share(data);
			sharePageBar.hide();
		} catch (error) {
			sharePageBar.hide();
			if (error.name !== "AbortError") {
				throw error;
			}
		}
	}
}

function saveToClipboard(pageData) {
	const command = "copy";
	document.addEventListener(command, listener);
	document.execCommand(command);
	document.removeEventListener(command, listener);

	function listener(event) {
		event.clipboardData.setData(pageData.mimeType, pageData.content);
		event.clipboardData.setData("text/plain", pageData.content);
		event.preventDefault();
	}
}
