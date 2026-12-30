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

/* global browser, fetch, Blob */

import * as bookmarks from "./bookmarks.js";
import * as companion from "./companion.js";
import * as business from "./business.js";
import { capturePaused } from "./batch-urls.js";
import * as editor from "./editor.js";
import { sendMessage } from "./tabs-util.js";
import * as ui from "./../../ui/bg/index.js";
import * as proof from "./proof.js";
import { WebDAV } from "./../../lib/webdav/webdav.js";
import { GitHub } from "./../../lib/github/github.js";
import { S3 } from "./../../lib/s3/s3.js";
import { MCP } from "./../../lib/mcp/mcp.js";
import { checkTransfer } from "../common/html-transfer.js";
import { download } from "./download-util.js";
import * as yabson from "./../../lib/yabson/yabson.js";
import { RestFormApi } from "../../lib/../lib/rest-form-api/index.js";
import * as offscreen from "./offscreen.js";

const partialContents = new Map();
const tabData = new Map();
const viewerBlobURLs = new Map();
const CONFLICT_ACTION_SKIP = "skip";
const SELF_EXTRACTING_ARCHIVE_MIME_TYPE = "text/html";
const ARCHIVE_MIME_TYPE = "application/zip";
const ARCHIVE_FAILURE_COUNT_MESSAGE = " tab(s) could not be saved in the archive: ";
const ARCHIVE_FAILURE_SEPARATOR = ", ";
const CONFLICT_ACTION_UNIQUIFY = "uniquify";
const REGEXP_ESCAPE = /([{}()^$&.*?/+|[\\\\]|\]|-)/g;
const HTTP_URL_REGEXP = /^https?:\/\//i;
browser.tabs.onRemoved.addListener(tabId => {
	partialContents.delete(tabId);
	tabData.delete(tabId);
	const blobURL = viewerBlobURLs.get(tabId);
	if (blobURL) {
		viewerBlobURLs.delete(tabId);
		offscreen.revokeObjectURL(blobURL).catch(() => { });
	}
});

business.setArchiveEndCallback(downloadArchive);

export {
	onMessage,
	downloadPage,
	testSkipSave,
	saveToGitHub,
	saveWithWebDAV,
	saveToRestFormApi,
	saveToS3,
	saveWithMCP,
	saveArchive,
	encodeSharpCharacter
};

function markFailedDownload(taskId) {
	const task = business.getTaskInfo(taskId);
	if (task) {
		task.downloadFailed = true;
	}
}

async function onMessage(message, sender) {
	if (message.method.endsWith(".download")) {
		const task = business.getTaskInfo(message.taskId);
		if (message.batchChat && (!task || task.tab.id != sender.tab.id || task.cancelled || sender.frameId)) {
			return { saveError: "This conversation save is no longer active." };
		}
		const transfer = downloadTabPage(message, sender.tab);
		if (task?.conversation && task.options.batch) {
			task.transfer = transfer;
		}
		return transfer;
	}
	if (message.method.endsWith(".end")) {
		if (message.hash) {
			try {
				await proof.add(message.hash, Object.assign({ incognito: sender.tab.incognito }, message));
			} catch (error) {
				ui.onError(sender.tab.id, error.message, error.link, error.stack);
			}
		}
		business.onSaveEnd(message.taskId);
		return {};
	}
	if (message.method.endsWith(".batchCapture")) {
		const task = business.getTaskInfo(message.taskId);
		if (task?.options.batch && task.conversation && task.tab.id == sender.tab?.id && !sender.frameId) {
			task.capture = { warnings: message.warnings, verifiedMessages: message.verifiedMessages };
		}
		return {};
	}
	if (message.method.endsWith(".chatVisibility")) {
		const task = business.getTaskInfo(message.taskId);
		if (task && task.tab.id == sender.tab?.id && !sender.frameId) {
			await capturePaused(task, "waitingForVisibility", !!message.hidden);
		}
		return {};
	}
	if (message.method.endsWith(".getInfo")) {
		return business.getTasksInfo();
	}
	if (message.method.endsWith(".cancel")) {
		if (message.taskId) {
			await business.cancelTask(message.taskId);
		} else {
			business.cancel(sender.tab.id);
		}
		return {};
	}
	if (message.method.endsWith(".cancelAll")) {
		await business.cancelAllTasks();
		return {};
	}
	if (message.method.endsWith(".pause")) {
		await business.pauseTasks();
		return {};
	}
	if (message.method.endsWith(".resume")) {
		await business.resumeTasks();
		return {};
	}
	if (message.method.endsWith(".saveUrls")) {
		return business.saveUrls(message.urls, {}, message.profileName);
	}
	return {};
}

async function downloadTabPage(message, tab) {
	const tabId = tab.id;
	let contents;
	if (message.blobURL) {
		// A new save must never inherit chunks from an interrupted save in this tab.
		partialContents.delete(tabId);
		tabData.delete(tabId);
		try {
			message.url = message.blobURL;
			if (message.compressContent) {
				message.pageData = await yabson.parse(new Uint8Array(await (await fetch(message.blobURL)).arrayBuffer()));
				await downloadCompressedContent(message, tab);
			} else {
				const response = await fetch(message.blobURL);
				// For an ordinary local save the downloads API reads the original
				// Blob URL. Avoid materializing a second copy in the worker.
				if (message.batchChat && !message.openSavedPage && !message.openEditor && !message.saveToClipboard &&
					!message.saveWithWebDAV && !message.saveWithMCP && !message.saveToGitHub && !message.saveWithCompanion &&
					!message.saveToRestFormApi && !message.saveToS3 && response.ok &&
					Number(response.headers.get("content-length")) === message.expectedBytes && message.expectedBytes > 0) {
					await response.body?.cancel();
					return await downloadContent(null, message, tab);
				}
				const blob = await response.blob();
				checkTransfer(blob, message.expectedBytes);
				return await downloadContent(blob, message, tab);
			}
		} catch {
			return { error: true };
		}
	} else if (message.compressContent) {
		let parser = tabData.get(tabId);
		if (!parser) {
			parser = yabson.getParser();
			tabData.set(tabId, parser);
		}
		if (message.data) {
			await parser.next(new Uint8Array(message.data));
		} else {
			tabData.delete(tabId);
			const result = await parser.next();
			const message = result.value;
			await downloadCompressedContent(message, tab);
		}
	} else {
		if (message.truncated) {
			contents = partialContents.get(tabId);
			if (!contents) {
				contents = [];
				partialContents.set(tabId, contents);
			}
			contents.push(new Blob([message.content]));
			if (message.finished) {
				partialContents.delete(tabId);
			}
		} else {
			contents = [message.content];
		}
		if (!message.truncated || message.finished) {
			const blob = new Blob(contents, { type: message.mimeType });
			checkTransfer(blob, message.expectedBytes);
			message.url = await offscreen.getHTMLURL(blob);
			return downloadContent(blob, message, tab);
		}
	}
	return {};
}

async function downloadContent(blob, message, tab) {
	const tabId = tab.id;
	try {
		let skipped;
		const prompt = filename => promptFilename(tabId, filename);
		let response;
		if (message.openEditor) {
			ui.onEdit(tabId);
			await editor.open({ tabIndex: tab.index + 1, filename: message.filename, content: await blob.text(), url: message.originalUrl });
		} else if (message.saveToClipboard) {
			await offscreen.saveToClipboard(await blob.text(), message.mimeType);
		} else if (message.saveWithWebDAV) {
			response = await saveWithWebDAV(message.taskId, encodeSharpCharacter(message.filename), blob, message.webDAVURL, message.webDAVUser, message.webDAVPassword, { filenameConflictAction: message.filenameConflictAction, prompt });
		} else if (message.saveWithMCP) {
			response = await saveWithMCP(message.taskId, encodeSharpCharacter(message.filename), blob, message.mcpServerUrl, message.mcpAuthToken, { filenameConflictAction: message.filenameConflictAction, prompt });
		} else if (message.saveToGitHub) {
			response = await saveToGitHub(message.taskId, encodeSharpCharacter(message.filename), blob, message.githubToken, message.githubUser, message.githubRepository, message.githubBranch, {
				filenameConflictAction: message.filenameConflictAction,
				prompt
			});
			await response.pushPromise;
		} else if (message.saveWithCompanion) {
			await companion.save({
				filename: message.filename,
				content: await blob.text(),
				title: message.title,
				url: message.originalUrl,
				filenameConflictAction: message.filenameConflictAction
			});
		} else if (message.saveToRestFormApi) {
			response = await saveToRestFormApi(
				message.taskId,
				message.filename,
				blob,
				message.originalUrl,
				message.saveToRestFormApiToken,
				message.saveToRestFormApiUrl,
				message.saveToRestFormApiFileFieldName,
				message.saveToRestFormApiUrlFieldName
			);
		} else if (message.saveToS3) {
			response = await saveToS3(message.taskId, encodeSharpCharacter(message.filename), blob, message.S3Domain, message.S3Region, message.S3Bucket, message.S3AccessKey, message.S3SecretKey, {
				filenameConflictAction: message.filenameConflictAction,
				prompt
			});
		} else {
			const testSkip = await testSkipSave(message.filename, message);
			skipped = testSkip.skipped;
			if (skipped && business.getTaskInfo(message.taskId)?.options.batch) {
				markFailedDownload(message.taskId);
			}
			if (!skipped) {
				message.filenameConflictAction = testSkip.filenameConflictAction;
				response = await downloadPage(message, {
					confirmFilename: message.confirmFilename,
					incognito: tab.incognito,
					filenameConflictAction: message.filenameConflictAction,
					filenameReplacementCharacter: message.filenameReplacementCharacter,
					filenameReplacedCharacters: message.filenameReplacedCharacters,
					filenameReplacementCharacters: message.filenameReplacementCharacters,
					bookmarkId: message.bookmarkId,
					replaceBookmarkURL: message.replaceBookmarkURL,
					includeInfobar: message.includeInfobar,
					openInfobar: message.openInfobar,
					animateInfobar: message.animateInfobar,
					infobarPositionAbsolute: message.infobarPositionAbsolute,
					infobarPositionTop: message.infobarPositionTop,
					infobarPositionBottom: message.infobarPositionBottom,
					infobarPositionLeft: message.infobarPositionLeft,
					infobarPositionRight: message.infobarPositionRight
				});
				if (!response || response.cancelled) {
					throw new Error("upload_cancelled");
				}
			}
		}
		if (message.bookmarkId && message.replaceBookmarkURL && response && HTTP_URL_REGEXP.test(response.url)) {
			await bookmarks.update(message.bookmarkId, { url: response.url });
		}
		ui.onEnd(tabId);
		if (message.openSavedPage && !message.openEditor && !skipped) {
			const uploadedPageURL = getUploadedPageURL(message, response);
			if (uploadedPageURL) {
				await openTab(tab, uploadedPageURL);
			} else {
				const viewerBlobURL = await offscreen.getHTMLURL(blob);
				await openViewerTab(tab, viewerBlobURL);
			}
		}
		if (message.hash && !message.openEditor && !skipped) {
			await proof.add(message.hash, Object.assign({ incognito: tab.incognito }, message), response);
		}
	} catch (error) {
		markFailedDownload(message.taskId);
		if (!error.message || error.message != "upload_cancelled") {
			console.error(error); // eslint-disable-line no-console
			ui.onError(tabId, error.message, error.link, error.stack);
			return { saveError: error.message || "The browser could not save the file." };
		}
	} finally {
		// The sender revokes its own temporary URL. Only the fallback URL
		// belongs to the offscreen document.
		if (message.url && !message.blobURL) {
			try {
				await offscreen.revokeObjectURL(message.url);
				// eslint-disable-next-line no-unused-vars
			} catch (error) {
				// ignored
			}
		}
	}
	return {};
}

async function downloadCompressedContent(message, tab) {
	const tabId = tab.id;
	const pageData = message.pageData;
	const archivePage = { tab, message, url: pageData.url || tab.url, title: pageData.title };
	if (business.addArchivePage(message.taskId, archivePage)) {
		try {
			const options = {
				url: archivePage.url,
				tabId,
				disableCompression: message.disableCompression,
				removeSavedDate: message.removeSavedDate
			};
			if (archivePage.persistent) {
				options.archivePage = {
					position: archivePage.position,
					url: archivePage.url,
					title: archivePage.title,
					filename: message.filename,
					date: Date.now()
				};
			}
			({ url: archivePage.blobURL } = await offscreen.compressPage(pageData, options));
			archivePage.saved = archivePage.persistent;
			message.pageData = null;
			ui.onEnd(tabId);
		} catch (error) {
			console.error(error); // eslint-disable-line no-console
			ui.onError(tabId, error.message, error.link, error.stack);
		}
	} else if (!message.archiveTask) {
		await saveCompressedContent(message, tab, pageData.mimeType, () => offscreen.compressPage(pageData, {
			addProof: message.addProof && !message.openEditor,
			insertTextBody: message.insertTextBody,
			url: pageData.url || tab.url,
			createRootDirectory: message.createRootDirectory,
			tabId,
			selfExtractingArchive: message.selfExtractingArchive,
			disableCompression: message.disableCompression,
			extractDataFromPage: message.extractDataFromPage,
			preventAppendedData: message.preventAppendedData,
			removeSavedDate: message.removeSavedDate,
			maxAppendedDataLength: message.maxAppendedDataLength,
			insertCanonicalLink: message.insertCanonicalLink,
			insertMetaNoIndex: message.insertMetaNoIndex,
			insertMetaCSP: message.insertMetaCSP,
			blockImages: message.blockImages,
			linkBlockedImages: message.linkBlockedImages,
			includeBOM: message.includeBOM,
			password: message.password,
			embeddedImage: message.embeddedImage
		}));
	}
}

async function downloadArchive(archive) {
	const pages = archive.pages.filter(page => page && page.blobURL);
	if (pages.length) {
		const { tab, message, saveOptions } = pages[0];
		await saveArchive(pages, Object.assign({}, message, saveOptions), tab);
		if (archive.failedTabs.length) {
			const displayedTab = await getArchiveErrorTab(pages.map(page => page.tab));
			ui.onError(displayedTab.id, archive.failedTabs.length + ARCHIVE_FAILURE_COUNT_MESSAGE + archive.failedTabs.map(failedTab => failedTab.url).join(ARCHIVE_FAILURE_SEPARATOR));
		}
	}
}

async function getArchiveErrorTab(savedTabs) {
	let displayedTab;
	try {
		const activeTab = (await browser.tabs.query({ active: true, windowId: savedTabs[0].windowId }))[0];
		displayedTab = activeTab && savedTabs.find(tab => tab.id == activeTab.id);
		if (!displayedTab) {
			displayedTab = savedTabs[0];
			await browser.tabs.update(displayedTab.id, { active: true });
		}
		// eslint-disable-next-line no-unused-vars
	} catch (error) {
		// ignored
	}
	return displayedTab || savedTabs[0];
}

async function saveArchive(pages, message, tab) {
	const mimeType = message.selfExtractingArchive ? SELF_EXTRACTING_ARCHIVE_MIME_TYPE : ARCHIVE_MIME_TYPE;
	const archiveMessage = Object.assign({}, message, { url: null, mimeType });
	await saveCompressedContent(archiveMessage, tab, mimeType, () => offscreen.createPagesArchive(pages.map(page => ({
		id: page.id,
		url: page.url,
		title: page.title,
		blobURL: page.blobURL
	})), {
		addProof: archiveMessage.addProof,
		selfExtractingArchive: message.selfExtractingArchive,
		extractDataFromPage: message.extractDataFromPage,
		preventAppendedData: message.preventAppendedData,
		removeSavedDate: message.removeSavedDate,
		maxAppendedDataLength: message.maxAppendedDataLength,
		insertCanonicalLink: message.insertCanonicalLink,
		insertMetaNoIndex: message.insertMetaNoIndex,
		insertMetaCSP: message.insertMetaCSP,
		blockImages: message.blockImages,
		linkBlockedImages: message.linkBlockedImages,
		includeBOM: message.includeBOM,
		insertSingleFileComment: true,
		dedupPages: message.archiveDedupPages,
		markUnarchivedLinks: message.archiveMarkUnarchivedLinks,
		pageTransitions: message.archivePageTransitions,
		createRootDirectory: message.createRootDirectory,
		tocPage: message.archiveTableOfContents
	}));
}

async function saveCompressedContent(message, tab, mimeType, compress) {
	const tabId = tab.id;
	let blobURI, viewerOpened;
	try {
		const prompt = filename => promptFilename(tabId, filename);
		let skipped, response, downloadCancelled;
		let hash;
		({ url: blobURI, hash } = await compress());
		if (message.openEditor) {
			ui.onEdit(tabId);
			const content = Array.from(new Uint8Array(await (await fetch(blobURI)).arrayBuffer()));
			await editor.open({
				tabIndex: tab.index + 1,
				filename: message.filename,
				content,
				compressContent: message.compressContent,
				selfExtractingArchive: message.selfExtractingArchive,
				disableCompression: message.disableCompression,
				extractDataFromPage: message.extractDataFromPage,
				insertTextBody: message.insertTextBody,
				insertMetaCSP: message.insertMetaCSP,
				embeddedImage: message.embeddedImage,
				url: message.originalUrl
			});
		} else if (message.foregroundSave || message.sharePage) {
			const blob = await (await fetch(blobURI)).blob();
			response = await downloadPageForeground(message.taskId, message.filename, blob, mimeType, tabId, {
				foregroundSave: message.foregroundSave,
				sharePage: message.sharePage
			});
			if (response && response.error) {
				throw new Error(response.error);
			}
			downloadCancelled = Boolean(response && response.cancelled);
		} else if (message.saveWithWebDAV) {
			const blob = await (await fetch(blobURI)).blob();
			response = await saveWithWebDAV(message.taskId, encodeSharpCharacter(message.filename), blob, message.webDAVURL, message.webDAVUser, message.webDAVPassword, { filenameConflictAction: message.filenameConflictAction, prompt });
		} else if (message.saveWithMCP) {
			const blob = await (await fetch(blobURI)).blob();
			response = await saveWithMCP(message.taskId, encodeSharpCharacter(message.filename), blob, message.mcpServerUrl, message.mcpAuthToken, { filenameConflictAction: message.filenameConflictAction, prompt });
		} else if (message.saveToGitHub) {
			const blob = await (await fetch(blobURI)).blob();
			response = await saveToGitHub(message.taskId, encodeSharpCharacter(message.filename), blob, message.githubToken, message.githubUser, message.githubRepository, message.githubBranch, {
				filenameConflictAction: message.filenameConflictAction,
				prompt
			});
			await response.pushPromise;
		} else if (message.saveToRestFormApi) {
			const blob = await (await fetch(blobURI)).blob();
			response = await saveToRestFormApi(
				message.taskId,
				message.filename,
				blob,
				message.originalUrl,
				message.saveToRestFormApiToken,
				message.saveToRestFormApiUrl,
				message.saveToRestFormApiFileFieldName,
				message.saveToRestFormApiUrlFieldName
			);
		} else if (message.saveToS3) {
			const blob = await (await fetch(blobURI)).blob();
			response = await saveToS3(message.taskId, encodeSharpCharacter(message.filename), blob, message.S3Domain, message.S3Region, message.S3Bucket, message.S3AccessKey, message.S3SecretKey, {
				filenameConflictAction: message.filenameConflictAction,
				prompt
			});
		} else {
			if (message.backgroundSave) {
				const testSkip = await testSkipSave(message.filename, message);
				skipped = testSkip.skipped;
				if (skipped && business.getTaskInfo(message.taskId)?.options.batch) {
					markFailedDownload(message.taskId);
				}
				if (!skipped) {
					message.filenameConflictAction = testSkip.filenameConflictAction;
					message.url = blobURI;
					response = await downloadPage(message, {
						confirmFilename: message.confirmFilename,
						incognito: tab.incognito,
						filenameConflictAction: message.filenameConflictAction,
						filenameReplacementCharacter: message.filenameReplacementCharacter,
						filenameReplacedCharacters: message.filenameReplacedCharacters,
						filenameReplacementCharacters: message.filenameReplacementCharacters,
						bookmarkId: message.bookmarkId,
						replaceBookmarkURL: message.replaceBookmarkURL,
						includeInfobar: message.includeInfobar,
						openInfobar: message.openInfobar,
						animateInfobar: message.animateInfobar,
						infobarPositionAbsolute: message.infobarPositionAbsolute,
						infobarPositionTop: message.infobarPositionTop,
						infobarPositionBottom: message.infobarPositionBottom,
						infobarPositionLeft: message.infobarPositionLeft,
						infobarPositionRight: message.infobarPositionRight
					});
					downloadCancelled = Boolean(response && response.cancelled);
					if (downloadCancelled) {
						markFailedDownload(message.taskId);
					}
				}
			} else {
				const blob = await (await fetch(blobURI)).blob();
				await downloadPageForeground(message.taskId, message.filename, blob, message.mimeType, tabId);
			}
		}
		if (message.bookmarkId && message.replaceBookmarkURL && response && HTTP_URL_REGEXP.test(response.url)) {
			await bookmarks.update(message.bookmarkId, { url: response.url });
		}
		ui.onEnd(tabId);
		if (message.openSavedPage && !message.openEditor && !skipped && !downloadCancelled) {
			const uploadedPageURL = getUploadedPageURL(message, response);
			if (uploadedPageURL) {
				await openTab(tab, uploadedPageURL);
			} else {
				await openViewerTab(tab, blobURI, { compressed: true });
				viewerOpened = true;
			}
		}
		if (hash && !skipped && !downloadCancelled) {
			await proof.add(hash, Object.assign({ incognito: tab.incognito }, message), response);
		}
	} catch (error) {
		markFailedDownload(message.taskId);
		if (!error.message || error.message != "upload_cancelled") {
			console.error(error); // eslint-disable-line no-console
			ui.onError(tabId, error.message, error.link, error.stack);
		}
	} finally {
		if (!viewerOpened && blobURI) {
			try {
				await offscreen.revokeObjectURL(blobURI);
				// eslint-disable-next-line no-unused-vars
			} catch (error) {
				// ignored
			}
		}
	}
}

function getUploadedPageURL(message, response) {
	if (message.saveToRestFormApi && response && HTTP_URL_REGEXP.test(response.url)) {
		return response.url;
	}
}

async function openViewerTab(tab, blobURL, { compressed } = {}) {
	const viewerTab = await openTab(tab, "/src/ui/pages/viewer.html?" + (compressed ? "compressed&" : "") + "blobURI=" + blobURL);
	viewerBlobURLs.set(viewerTab.id, blobURL);
}

function openTab(tab, url) {
	const createTabProperties = { active: true, url, windowId: tab.windowId };
	if (tab.index != null) {
		createTabProperties.index = tab.index + 1;
	}
	return browser.tabs.create(createTabProperties);
}

function encodeSharpCharacter(path) {
	return path.replace(/#/g, "%23");
}

function getRegExp(string) {
	return string.replace(REGEXP_ESCAPE, "\\$1");
}

async function saveToGitHub(taskId, filename, content, githubToken, githubUser, githubRepository, githubBranch, { filenameConflictAction, prompt }) {
	try {
		const taskInfo = business.getTaskInfo(taskId);
		if (!taskInfo || !taskInfo.cancelled) {
			const client = new GitHub(githubToken, githubUser, githubRepository, githubBranch);
			business.setCancelCallback(taskId, () => client.abort());
			return await client.upload(filename, content, { filenameConflictAction, prompt });
		}
	} catch (error) {
		throw new Error(error.message + " (GitHub)", { cause: error });
	}
}

async function saveToS3(taskId, filename, blob, domain, region, bucket, accessKey, secretKey, { filenameConflictAction, prompt }) {
	try {
		const taskInfo = business.getTaskInfo(taskId);
		if (!taskInfo || !taskInfo.cancelled) {
			const client = new S3(region, bucket, accessKey, secretKey, domain);
			business.setCancelCallback(taskId, () => client.abort());
			return await client.upload(filename, blob, { filenameConflictAction, prompt });
		}
	} catch (error) {
		throw new Error(error.message + " (S3)", { cause: error });
	}
}

async function saveWithWebDAV(taskId, filename, content, url, username, password, { filenameConflictAction, prompt }) {
	try {
		const taskInfo = business.getTaskInfo(taskId);
		if (!taskInfo || !taskInfo.cancelled) {
			const client = new WebDAV(url, username, password);
			business.setCancelCallback(taskId, () => client.abort());
			return await client.upload(filename, content, { filenameConflictAction, prompt });
		}
	} catch (error) {
		throw new Error(error.message + " (WebDAV)", { cause: error });
	}
}

async function saveWithMCP(taskId, filename, content, serverUrl, authToken, { filenameConflictAction, prompt }) {
	try {
		const taskInfo = business.getTaskInfo(taskId);
		if (!taskInfo || !taskInfo.cancelled) {
			const client = new MCP(serverUrl, authToken);
			business.setCancelCallback(taskId, () => client.abort());
			return await client.upload(filename, content, { filenameConflictAction, prompt });
		}
	} catch (error) {
		throw new Error(error.message + " (MCP)", { cause: error });
	}
}

async function testSkipSave(filename, options) {
	let skipped, filenameConflictAction = options.filenameConflictAction;
	if (filenameConflictAction == CONFLICT_ACTION_SKIP) {
		const downloadItems = await browser.downloads.search({
			filenameRegex: "(\\\\|/)" + getRegExp(filename) + "$",
			exists: true
		});
		if (downloadItems.length) {
			skipped = true;
		} else {
			filenameConflictAction = CONFLICT_ACTION_UNIQUIFY;
		}
	}
	return { skipped, filenameConflictAction };
}

function promptFilename(tabId, filename) {
	return sendMessage(tabId, { method: "content.prompt", message: browser.i18n.getMessage("promptFilenameConflict"), value: filename });
}

async function downloadPage(pageData, options) {
	const downloadInfo = {
		url: pageData.url,
		saveAs: options.confirmFilename,
		filename: pageData.filename,
		conflictAction: options.filenameConflictAction
	};
	if (options.incognito) {
		downloadInfo.incognito = true;
	}
	const active = business.getTaskInfo(pageData.taskId);
	if (pageData.batchChat && (!active || active.cancelled)) {
		throw new Error("This conversation save is no longer active.");
	}
	if (active?.conversation && active.options.batch) {
		active.downloadStarted = true;
	}
	const downloadData = await download(downloadInfo, options).catch(error => {
		if (active && error.message == "interrupted") {
			active.interrupted = true;
		}
		throw error;
	});
	if (downloadData.filename) {
		if (pageData.expectedBytes && downloadData.fileSize >= 0 && downloadData.fileSize != pageData.expectedBytes) {
			throw new Error("The downloaded file size does not match the complete HTML file. Check the download before trying again.");
		}
		const task = business.getTaskInfo(pageData.taskId);
		if (task?.options.batch && downloadData.startTime) {
			task.download = { id: downloadData.downloadId, startTime: downloadData.startTime, bytes: pageData.expectedBytes };
		}
		let url = downloadData.filename;
		if (!url.startsWith("file:")) {
			if (url.startsWith("/")) {
				url = url.substring(1);
			}
			url = "file:///" + encodeSharpCharacter(url);
		}
		return { url, downloadedFilename: downloadData.filename, requestedFilename: downloadData.requestedFilename };
	}
	if (downloadData.cancelled) {
		await business.cancelTask(pageData.taskId);
		return { cancelled: true };
	}
}

async function saveToRestFormApi(taskId, filename, content, url, token, restApiUrl, fileFieldName, urlFieldName) {
	try {
		const taskInfo = business.getTaskInfo(taskId);
		if (!taskInfo || !taskInfo.cancelled) {
			const client = new RestFormApi(token, restApiUrl, fileFieldName, urlFieldName);
			business.setCancelCallback(taskId, () => client.abort());
			return await client.upload(filename, content, url);
		}
	} catch (error) {
		throw new Error(error.message + " (RestFormApi)", { cause: error });
	}
}

async function downloadPageForeground(taskId, filename, content, mimeType, tabId, { foregroundSave, sharePage } = {}) {
	const serializer = yabson.getSerializer({
		filename,
		taskId,
		foregroundSave,
		sharePage,
		content: await content.arrayBuffer(),
		mimeType
	});
	for await (const data of serializer) {
		await sendMessage(tabId, {
			method: "content.download",
			data: Array.from(data)
		});
	}
	return sendMessage(tabId, { method: "content.download" });
}
