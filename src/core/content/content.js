/*
 * Copyright 2010-2020 Gildas Lormeau
 * contact : gildas.lormeau <at> gmail.com
 * 
 * This file is part of SingleFile.
 * Modified for Llaquet Single File on 2026-12-01 to capture ChatGPT conversations.
 * Updated on 2026-12-21 to share capture and diagnostics with the Chrome package.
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

/* global browser, document, location, navigator, setTimeout, addEventListener, URL, setInterval, clearInterval */

import * as download from "./../common/download.js";
import { fetch, frameFetch } from "./../../lib/single-file/fetch/content/content-fetch.js";
import * as ui from "./../../ui/content/content-ui.js";
import { onError, getOpenFileBar, openFile, setLabels } from "./../../ui/common/common-content-ui.js";
import * as yabson from "./../../lib/yabson/yabson.js";
import { browserName, updatedResourcesForSave } from "./chatgpt-browser.js";
import { collectChatGPTConversation, ConversationLoadError, isChatGPTConversation } from "./chatgpt-conversation.js";
import { canCaptureConversation, conversationKey } from "./chatgpt-page.js";
import { conversationArchive, separateImages } from "./chatgpt-archive.js";
import { createConversationDebug } from "./chatgpt-debug.js";
import { conversationFrameId } from "./chatgpt-visualizations.js";
import { clearConversationSummary, showRecoveryCopy, showConversationDebugStop, startConversationProgress } from "./../../ui/content/chatgpt-progress.js";

const singlefile = globalThis.singlefile;
const bootstrap = globalThis.singlefileBootstrap;

const MOZ_EXTENSION_PROTOCOL = "moz-extension:";
const EMBEDDED_IMAGE_BUTTON_MESSAGE = browser.i18n.getMessage("topPanelEmbeddedImageButton");
const SHARE_PAGE_BUTTON_MESSAGE = browser.i18n.getMessage("topPanelSharePageButton");
const SHARE_SELECTION_BUTTON_MESSAGE = browser.i18n.getMessage("topPanelShareSelectionButton");
const ERROR_TITLE_MESSAGE = browser.i18n.getMessage("topPanelError");
const COPY_DETAILS_BUTTON_MESSAGE = browser.i18n.getMessage("topPanelCopyDetailsButton");

const SINGLE_FILE_PREFIX = "single-file-";
const FILE_PROTOCOL = "file:";
const SAVED_PAGE_URL_REGEXP = /^ url: (.*?) *$/;
const WAIT_FOR_USERSCRIPT_PROPERTY_NAME = "_singleFile_waitForUserScript";
const ON_INIT_CAPTURE_EVENT_NAME = SINGLE_FILE_PREFIX + "on-init-capture";

let processor, processing, downloadParser, openFileInfobar, scrollY, transform, overflow, lastStep;
let conversationController, conversationProgress, conversationDebug;

setLabels({
	EMBEDDED_IMAGE_BUTTON_MESSAGE,
	SHARE_PAGE_BUTTON_MESSAGE,
	SHARE_SELECTION_BUTTON_MESSAGE,
	ERROR_TITLE_MESSAGE,
	COPY_DETAILS_BUTTON_MESSAGE
});

if (!bootstrap || !bootstrap.initializedSingleFile) {
	singlefile.init({ fetch: observeArchiveFetch(fetch), frameFetch: observeArchiveFetch(frameFetch) });
	browser.runtime.onMessage.addListener(message => {
		if (message.method == "content.save" ||
			message.method == "content.capture" ||
			message.method == "content.cancelSave" ||
			message.method == "content.download" ||
			message.method == "content.getSelectedLinks" ||
			message.method == "content.error" ||
			message.method == "content.prompt" ||
			message.method == "content.beginScrollTo" ||
			message.method == "content.scrollTo" ||
			message.method == "content.endScrollTo") {
			return onMessage(message).catch(error => rejectWithStack(error));
		}
	});
	if (bootstrap) {
		bootstrap.initializedSingleFile = true;
	} else {
		globalThis.singlefileBootstrap = { initializedSingleFile: true };
		addEventListener("keydown", cancelSaveKeyListener, true);
		addEventListener("keyup", cancelSaveKeyListener, true);
	}
}

function observeArchiveFetch(fetchResource) {
	return async (...args) => {
		const debug = conversationDebug;
		if (!debug) {
			return fetchResource(...args);
		}
		const url = String(args[0]);
		let response;
		try {
			response = await fetchResource(...args);
		} catch (error) {
			await debug.stop("archive-resource", browserName + " could not read a resource for the offline archive.",
				{ details: { url, exception: String(error), stack: error.stack } });
			throw error;
		}
		if (response.status >= 400) {
			await debug.stop("archive-resource", "A resource server returned an error while " + browserName + " was preparing the offline archive.",
				{ details: { url, httpStatus: response.status } });
		}
		return response;
	};
}

async function onMessage(message) {
	if (!location.href.startsWith(MOZ_EXTENSION_PROTOCOL)) {
		if (message.method == "content.save") {
			return savePage(message);
		}
		if (message.method == "content.capture") {
			return capturePage(message);
		}
		if (message.method == "content.cancelSave") {
			conversationController?.abort();
			if (processor) {
				processor.cancel();
				closeConversationProgress(false);
				ui.onEndPage();
				if (openFileInfobar) {
					openFileInfobar.cancel();
					openFileInfobar = null;
				}
				browser.runtime.sendMessage({ method: "ui.processCancelled" });
			}
			if (message.options.loadDeferredContent) {
				singlefile.processors.lazy.resetZoomLevel(message.options);
			}
			return {};
		}
		if (message.method == "content.getSelectedLinks") {
			return {
				urls: ui.getSelectedLinks()
			};
		}
		if (message.method == "content.download") {
			if (!downloadParser) {
				downloadParser = yabson.getParser();
			}
			const result = await downloadParser.next(message.data);
			if (result.done) {
				downloadParser = null;
				try {
					const saved = await download.downloadPageForeground(result.value, {
						foregroundSave: result.value.foregroundSave,
						sharePage: result.value.sharePage,
					});
					return { cancelled: !saved };
				} catch (error) {
					return {
						error: error && (error.message || error.toString())
					};
				} finally {
					await browser.runtime.sendMessage({ method: "downloads.end", taskId: result.value.taskId });
				}
			}
			return {};
		}
		if (message.method == "content.error") {
			const [errorMessage, ...stackLines] = String(message.error).split("\n");
			const stack = stackLines.concat(message.stack || []).join("\n");
			if (conversationDebug) {
				await conversationDebug.error(Object.assign(new Error(errorMessage), { remoteStack: stack }), browserName + " reported a save error");
				if (conversationController?.signal.aborted) {
					return {};
				}
			}
			onError(errorMessage, message.link, getErrorDetails({ message: errorMessage, stack }));
			return {};
		}
		if (message.method == "content.prompt") {
			return ui.prompt(message.message, message.value);
		}
		if (message.method == "content.beginScrollTo") {
			scrollY = globalThis.scrollY;
			transform = document.documentElement.style.getPropertyValue("transform");
			overflow = document.documentElement.style.getPropertyValue("overflow");
			globalThis.scrollTo(0, 0);
			document.documentElement.style.setProperty("transform", "translateY(0px)");
			document.documentElement.style.setProperty("overflow", "hidden");
			return {};
		}
		if (message.method == "content.scrollTo") {
			document.documentElement.style.setProperty("transform", "translateY(-" + message.y + "px)");
			await new Promise(resolve => setTimeout(resolve, 500));
			return {};
		}
		if (message.method == "content.endScrollTo") {
			globalThis.scrollTo(0, scrollY);
			document.documentElement.style.setProperty("transform", transform);
			document.documentElement.style.setProperty("overflow", overflow);
			return {};
		}
	}
}

async function savePage(message) {
	const preparation = bootstrap?.preparingConversation;
	if (message.preparationId) {
		// A cancelled save or a different conversation must never claim a newer panel.
		if (preparation?.id != message.preparationId) {
			if (!preparation && !processing) {
				browser.runtime.sendMessage({ method: "ui.processCancelled" });
			}
			return { taskEnded: true };
		}
		if (!preparation.sameConversation() || processing || bootstrap.pageInfo.processing) {
			preparation.dismiss();
			return { taskEnded: true };
		}
	} else if (preparation) {
		return { taskEnded: true };
	}
	const pingInterval = setInterval(() => {
		browser.runtime.sendMessage({ method: "ping" }).then(() => { });
	}, 15000);
	const options = message.options;
	const checkpoint = {};
	let selectionFound, batchFailure, taskEnded = true;
	if (options.selected || options.optionallySelected) {
		selectionFound = await ui.markSelection(options.optionallySelected);
	}
	if (!processing && (!bootstrap || !bootstrap.pageInfo.processing)) {
		options.updatedResources = updatedResourcesForSave(bootstrap?.pageInfo);
		options.visitDate = bootstrap ? bootstrap.pageInfo.visitDate : new Date();
		if (options.optionallySelected && selectionFound) {
			options.selected = true;
		}
		if (!options.selected || selectionFound) {
			if (bootstrap) {
				bootstrap.pageInfo.processing = true;
			}
			processing = true;
			if (preparation) {
				const { controller, progress } = preparation.claim();
				conversationController = controller;
				conversationProgress = progress;
			}
			if (options.conversationDebug) {
				processor = undefined;
				conversationController = new globalThis.AbortController();
				conversationDebug = createConversationDebug({ doc: document, version: browser.runtime.getManifest().version,
					signal: conversationController.signal, showStop: stop => showConversationDebugStop(stop, options.debugAutomaticCopy, () => {
						conversationController.abort();
						processor?.cancel();
						cancelSave();
					}) });
			}
			try {
				if (conversationDebug && options.debugFrameError) {
					await conversationDebug.stop("starting-frames", browserName + " could not start the capture script in every frame.", { details: options.debugFrameError });
				}
				const pageData = await processPage(options, checkpoint);
				if (pageData) {
					const savedPageURL = getSavedPageURL();
					if (savedPageURL) {
						pageData.url = savedPageURL;
					}
					if (conversationDebug) {
						conversationDebug.phase = "Saving the completed HTML file";
					}
					reportBatchStage(options, "downloading");
					await download.downloadPage(pageData, options, conversationDebug && (() => conversationDebug.stop("download-transfer",
						browserName + " could not transfer the archive in one piece. The extension will retry in smaller pieces.", { details: { filename: pageData.filename } })));
					taskEnded = false;
				}
			} catch (error) {
				if (!conversationController?.signal.aborted && !processor?.cancelled) {
					// The background already sent content.error and waited for Continue in debug mode.
					if (!error.reportedByBackground) {
						await conversationDebug?.error(error, "Saving the conversation");
					}
					if (!conversationController?.signal.aborted) {
						console.error(error); // eslint-disable-line no-console
						const errorMessage = error && (error.message || error.toString());
						if (options.batch && (checkpoint.output || error instanceof ConversationLoadError)) {
							batchFailure = errorMessage;
						}
						if (!error.reportedByBackground) {
							const errorDetails = getErrorDetails(error);
							browser.runtime.sendMessage({ method: "ui.processError", error: errorMessage, details: errorDetails });
							onError(errorMessage, undefined, errorDetails);
						}
						if (checkpoint.output?.recovery && !options.silent) {
							showRecoveryCopy(checkpoint.output.recovery);
						}
					}
				}
			} finally {
				ui.onEndPage();
				closeConversationProgress(!taskEnded && !processor?.cancelled);
				conversationController = conversationDebug = processor = undefined;
				delete checkpoint.output;
				delete options.content;
			}
		} else {
			browser.runtime.sendMessage({ method: "ui.processCancelled" });
		}
		processing = false;
		if (bootstrap) {
			bootstrap.pageInfo.processing = false;
		}
	}
	clearInterval(pingInterval);
	return batchFailure ? { taskEnded, batchFailure } : { taskEnded };
}

function getSavedPageURL() {
	if (location.protocol == FILE_PROTOCOL) {
		const helper = singlefile.helper;
		const firstChild = document.documentElement.firstChild;
		if (firstChild && firstChild.nodeType == firstChild.COMMENT_NODE &&
			(firstChild.textContent.includes(helper.COMMENT_HEADER) || firstChild.textContent.includes(helper.COMMENT_HEADER_LEGACY))) {
			const urlData = firstChild.textContent.split("\n")[2];
			const urlMatch = urlData && urlData.match(SAVED_PAGE_URL_REGEXP);
			return urlMatch && urlMatch[1];
		}
	}
}

function cancelSave() {
	browser.runtime.sendMessage({ method: "downloads.cancel" });
}

function getErrorDetails(error) {
	const details = ["SingleFile " + browser.runtime.getManifest().version, navigator.userAgent, location.href];
	if (lastStep !== undefined) {
		details.push(lastStep < 3 ? "Step " + (lastStep + 1) + " / 3" : "Steps completed");
	}
	if (error) {
		const errorMessage = error.message || error.toString();
		let errorText = (error.name ? error.name + ": " : "") + errorMessage;
		if (error.stack) {
			errorText = error.stack.includes(errorMessage) ? error.stack : errorText + "\n" + error.stack;
		}
		if (error.remoteStack) {
			errorText += "\n" + error.remoteStack;
		}
		details.push(errorText);
	}
	return details.join("\n");
}

async function sendMessage(message) {
	try {
		return await browser.runtime.sendMessage(message);
	} catch (error) {
		const [errorMessage, ...stackLines] = String(error && (error.message || error.toString())).split("\n");
		const wrappedError = new Error(errorMessage + " (" + message.method + ")");
		wrappedError.remoteStack = stackLines.join("\n");
		throw wrappedError;
	}
}

function rejectWithStack(error) {
	const message = (error && (error.message || error.toString())) || "Unexpected error";
	const wrappedError = new Error(error && error.stack ? message + "\n" + error.stack : message);
	wrappedError.__singleFileError = true;
	return Promise.reject(wrappedError);
}

function cancelSaveKeyListener(event) {
	if (event.key == "Escape" && globalThis.singlefileBootstrap.cancelSave) {
		event.preventDefault();
		event.stopPropagation();
		if (event.type == "keyup") {
			globalThis.singlefileBootstrap.cancelSave();
		}
	}
}

async function capturePage(message) {
	const pingInterval = setInterval(() => {
		browser.runtime.sendMessage({ method: "ping" }).then(() => { });
	}, 15000);
	const options = message.options;
	let selectionFound;
	if (options.selected || options.optionallySelected) {
		selectionFound = await ui.markSelection(options.optionallySelected);
	}
	if (processing || bootstrap && bootstrap.pageInfo.processing) {
		clearInterval(pingInterval);
		throw new Error("SingleFile is already processing this page");
	}
	options.updatedResources = updatedResourcesForSave(bootstrap?.pageInfo);
	options.visitDate = bootstrap ? bootstrap.pageInfo.visitDate : new Date();
	if (options.optionallySelected && selectionFound) {
		options.selected = true;
	}
	if (options.selected && !selectionFound) {
		clearInterval(pingInterval);
		throw new Error("No selected content found");
	}
	if (bootstrap) {
		bootstrap.pageInfo.processing = true;
	}
	processing = true;
	let page;
	try {
		page = await processPage(options);
		return page;
	} finally {
		ui.onEndPage();
		closeConversationProgress(Boolean(page) && !processor?.cancelled);
		processing = false;
		if (bootstrap) {
			bootstrap.pageInfo.processing = false;
		}
		clearInterval(pingInterval);
	}
}

async function processPage(options, checkpoint) {
	try {
		clearConversationSummary();
		return await getPage(options, checkpoint);
	} finally {
		if (options.selected || options.optionallySelected) {
			ui.unmarkSelection();
		}
	}
}

async function getPage(options, checkpoint) {
	const frames = singlefile.processors.frameTree;
	const captureConversation = canCaptureConversation(options, location.href) && isChatGPTConversation(location.href, document);
	const requestedChat = options.batch && canCaptureConversation(options, options.originalUrl) && conversationKey(options.originalUrl);
	if (requestedChat && (!captureConversation || conversationKey(location.href) != requestedChat)) {
		throw new ConversationLoadError("ChatGPT did not open the requested conversation. Check that you can read the chat in this browser.");
	}
	if (options.conversationDebug && !captureConversation) {
		throw new Error("Open a ChatGPT conversation before starting a debug capture.");
	}
	if (!captureConversation) {
		closeConversationProgress(false);
		singlefile.helper.initDoc(document);
	}
	ui.onStartPage(options, cancelSave, !captureConversation);
	conversationProgress?.beginCapture(cancelSave);
	lastStep = undefined;
	const manifest = browser.runtime.getManifest();
	options.applicationName = manifest.name;
	options.applicationVersion = manifest.version;
	processor = new singlefile.SingleFile(options);
	let index = 0, maxIndex = 0, initializing;
	options.onprogress = async event => {
		const { options } = event.detail;
		if (!processor.cancelled) {
			if (event.type == event.RESOURCES_INITIALIZING) {
				if (!initializing && !captureConversation && options.insertEmbeddedScreenshotImage && options.compressContent) {
					initializing = true;
					ui.setVisible(false);
					const screenshotBlobURI = await sendMessage({
						method: "tabs.getScreenshot",
						width: document.documentElement.scrollWidth,
						height: document.documentElement.scrollHeight,
						innerHeight: globalThis.innerHeight
					});
					ui.setVisible(true);
					ui.onInsertingEmbeddedImage(options);
					options.embeddedImage = new Uint8Array(await (await fetch(screenshotBlobURI)).arrayBuffer());
					URL.revokeObjectURL(screenshotBlobURI);
					ui.onInsertEmbeddedImage(options);
				}
			}
			if (event.type == event.RESOURCES_INITIALIZED) {
				maxIndex = event.detail.max;
				if (options.loadDeferredContent && !captureConversation) {
					singlefile.processors.lazy.resetZoomLevel(options);
				}
			}
			if (event.type == event.RESOURCES_INITIALIZED || event.type == event.RESOURCE_LOADED) {
				if (event.type == event.RESOURCE_LOADED) {
					index++;
				}
				if (!options.silent) {
					await sendMessage({ method: "ui.processProgress", index, maxIndex });
				}
				ui.onLoadResource(index, maxIndex, options);
			} else if (!event.detail.frame) {
				if (event.type == event.PAGE_LOADING) {
					ui.onPageLoading();
				} else if (event.type == event.PAGE_LOADED) {
					ui.onLoadPage();
				} else if (event.type == event.STAGE_STARTED) {
					if (event.detail.step < 3) {
						lastStep = event.detail.step;
						ui.onStartStage(event.detail.step, options);
					}
				} else if (event.type == event.STAGE_ENDED) {
					if (event.detail.step < 3) {
						lastStep = event.detail.step + 1;
						ui.onEndStage(event.detail.step, options);
					}
				}
			}
		}
	};
	const waitForUserScript = globalThis[WAIT_FOR_USERSCRIPT_PROPERTY_NAME];
	if (options.userScriptEnabled && waitForUserScript) {
		await waitForUserScript(ON_INIT_CAPTURE_EVENT_NAME, options);
	}
	if (options.insertEmbeddedImage && options.compressContent) {
		ui.onInsertingEmbeddedImage(options);
		openFileInfobar = getOpenFileBar();
		const cancelled = await openFileInfobar.display();
		if (!cancelled) {
			options.embeddedImage = await openFile({ accept: "image/*" });
			openFileInfobar.hide();
		}
		ui.onInsertEmbeddedImage(options);
	}
	let output, collected;
	if (captureConversation) {
		if (!processor.cancelled) {
			const separate = !!checkpoint && separateImages(options);
			output = conversationArchive(separate);
			if (checkpoint) {
				checkpoint.output = output;
			}
			collected = await prepareChatGPTConversation(options, output, separate);
		}
	} else {
		await prepareLivePage(options, frames);
	}
	if (options.delayBeforeProcessing) {
		await new Promise(resolve => setTimeout(resolve, options.delayBeforeProcessing * 1000));
	}
	options.win = globalThis;
	const framesSessionId = options.frames?.sessionId;
	try {
		if (!processor.cancelled) {
			if (conversationDebug) {
				conversationDebug.phase = "Preparing the HTML file";
			}
			await processor.run();
		}
	} finally {
		if (framesSessionId) {
			frames.cleanup(framesSessionId);
		}
	}
	let page;
	if (!processor.cancelled) {
		if (options.confirmInfobarContent) {
			options.infobarContent = await ui.promptInfobarContent(options.infobarContent) || "";
		}
		page = await processor.getPageData();
		if (output) {
			const verifiedMessages = output.verify(page);
			if (options.batch) {
				await sendMessage({ method: "downloads.batchCapture", taskId: options.taskId, ...collected, verifiedMessages });
			}
		}
		ui.onEndPage();
		if (options.displayStats) {
			console.log("SingleFile stats"); // eslint-disable-line no-console
			console.table(page.stats); // eslint-disable-line no-console
		}
	}
	if (options.delayAfterProcessing) {
		await new Promise(resolve => setTimeout(resolve, options.delayAfterProcessing * 1000));
	}
	return page;
}

function reportBatchStage(options, stage) {
	if (options.batch) {
		browser.runtime.sendMessage({ method: "ui.batchStage", taskId: options.taskId, stage }).catch(() => {});
	}
}

async function prepareChatGPTConversation(options, output, separate) {
	conversationController ||= new globalThis.AbortController();
	const { signal } = conversationController;
	try {
		if (!conversationProgress && !options.silent) {
			conversationProgress = startConversationProgress(signal, cancelSave, {
				debugging: !!conversationDebug, batch: options.batch,
				onPause(paused) {
					if (options.batch) {
						browser.runtime.sendMessage({ method: "ui.capturePause", taskId: options.taskId, paused }).catch(() => {});
					}
				}
			});
		}
		ui.onCollectConversation(0, options);
		const imageByteLimit = options.blockImages ? 0 : options.maxResourceSizeEnabled ? options.maxResourceSize * 1024 * 1024 : Infinity;
		const { content, url, turnCount, warnings, visualizationCounts, hasTabIcon } = await collectChatGPTConversation({
			doc: document, signal, debug: conversationDebug, batchUrl: options.batch && options.originalUrl,
			onVisibilityPause(hidden) {
				browser.runtime.sendMessage({ method: "downloads.chatVisibility", taskId: options.taskId, hidden }).catch(() => {});
			},
			output, citationIcons: { separate, imageByteLimit, linkBlockedImages: options.blockImages && options.linkBlockedImages },
			tabIconByteLimit: options.saveFavicon ? imageByteLimit : 0,
			async captureSurface(node, waitForOpacity) {
				if (node.localName == "iframe") {
					return sendMessage({ method: "tabs.readConversationRenderer", waitForOpacity, frameId: conversationFrameId(node) });
				}
				const { renderGraphic } = await import(browser.runtime.getURL("lib/single-file-chatgpt-renderer.js"));
				const box = node.getBoundingClientRect();
				return renderGraphic(node, Math.round(box.width), Math.round(box.height), waitForOpacity);
			},
			captureRegion: (rect, frame) => sendMessage({
				method: "tabs.getConversationGraphic", rect, frameId: frame && conversationFrameId(frame),
				viewport: {
					width: globalThis.innerWidth, height: globalThis.innerHeight, scale: globalThis.devicePixelRatio,
					scrollX: Math.round(globalThis.scrollX), scrollY: Math.round(globalThis.scrollY)
				}
			}),
			onProgress(count) {
				ui.onCollectConversation(count, options);
				conversationProgress?.onProgress(count);
			},
			onPhase(stage, ...details) {
				reportBatchStage(options, stage);
				conversationProgress?.onPhase(stage, ...details);
			},
			onWait: conversationProgress?.onWait,
			pausedDuration: conversationProgress?.pausedDuration,
			onWarning: conversationProgress?.onWarning,
			onVisualProgress: conversationProgress?.onVisualProgress,
			waitIfPaused: conversationProgress?.waitIfPaused
		});
		options.content = content;
		options.url = url;
		// With no usable icon, only this conversation save should skip the default site-icon request.
		options.saveFavicon = hasTabIcon;
		options.worklets = [];
		ui.onCollectConversation(turnCount, options, true);
		conversationProgress?.finishCollection(turnCount, warnings, visualizationCounts);
		return { warnings };
	} finally {
		if (!conversationDebug) {
			conversationController = undefined;
		}
	}
}

function closeConversationProgress(completed) {
	conversationProgress?.close(completed);
	conversationProgress = undefined;
}

async function prepareLivePage(options, frames) {
	const preInitializationPromises = [];
	const cancelProcessor = processor.cancel.bind(processor);
	if (!options.saveRawPage && !processor.cancelled) {
		let lazyLoadPromise;
		if (options.loadDeferredContent) {
			lazyLoadPromise = singlefile.processors.lazy.process(options);
			ui.onLoadingDeferResources(options);
			lazyLoadPromise.then(() => {
				if (!processor.cancelled) {
					ui.onLoadDeferResources(options);
				}
			});
			if (options.loadDeferredContentBeforeFrames) {
				await lazyLoadPromise;
			}
		}
		if (!options.removeFrames && frames && globalThis.frames) {
			let frameTreePromise;
			if (options.loadDeferredContent) {
				frameTreePromise = new Promise(resolve => globalThis.setTimeout(() => resolve(frames.getAsync(options)), options.loadDeferredContentBeforeFrames || !options.loadDeferredContent ? 0 : options.loadDeferredContentMaxIdleTime));
			} else {
				frameTreePromise = frames.getAsync(options);
			}
			ui.onLoadingFrames(options);
			frameTreePromise.then(() => {
				if (!processor.cancelled) {
					ui.onLoadFrames(options);
				}
			});
			if (options.loadDeferredContentBeforeFrames) {
				options.frames = await new Promise(resolve => {
					processor.cancel = function () {
						cancelProcessor();
						resolve([]);
					};
					frameTreePromise.then(resolve);
				});
			} else {
				preInitializationPromises.push(frameTreePromise);
			}
		}
		if (options.loadDeferredContent && !options.loadDeferredContentBeforeFrames) {
			preInitializationPromises.push(lazyLoadPromise);
		}
	}
	if (!options.loadDeferredContentBeforeFrames && !processor.cancelled) {
		[options.frames] = await new Promise(resolve => {
			const preInitializationAllPromises = Promise.all(preInitializationPromises);
			processor.cancel = function () {
				cancelProcessor();
				resolve([[]]);
			};
			preInitializationAllPromises.then(() => resolve(preInitializationAllPromises));
		});
	}
	const selectedFrame = options.frames && options.frames.find(frameData => frameData.requestedFrame);
	if (selectedFrame) {
		options.content = selectedFrame.content;
		options.url = selectedFrame.baseURI;
		options.canvases = selectedFrame.canvases;
		options.fonts = selectedFrame.fonts;
		options.stylesheets = selectedFrame.stylesheets;
		options.images = selectedFrame.images;
		options.posters = selectedFrame.posters;
		options.videos = selectedFrame.videos;
		options.usedFonts = selectedFrame.usedFonts;
		options.usedFontsCharacters = selectedFrame.usedFontsCharacters;
		options.shadowRoots = selectedFrame.shadowRoots;
		options.adoptedStyleSheets = selectedFrame.adoptedStyleSheets;
		options.worklets = selectedFrame.worklets;
	} else {
		options.doc = document;
	}
}
