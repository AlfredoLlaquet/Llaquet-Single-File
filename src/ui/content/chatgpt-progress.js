// SPDX-License-Identifier: AGPL-3.0-or-later
// Llaquet Single File, 2026-12-01.
/* global browser, document */

const phaseMessages = {
	preparing: "chatCapturePreparing",
	seeking: "chatCaptureSeeking",
	waitingAtStart: "chatCaptureWaitingAtStart",
	retryingHistory: "chatCaptureCheckingHistory",
	collecting: "chatCaptureCollecting",
	checkingOrder: "chatCaptureCheckingOrder",
	waitingForMessages: "chatCaptureWaitingForMessages",
	waitingForVisuals: "chatCaptureWaitingForVisuals",
	finalizing: "chatCaptureFinalizing"
};

function getMessage(key, fallback) {
	return browser.i18n.getMessage(key) || fallback;
}

export function clearConversationSummary() {
	globalThis.singlefileBootstrap.conversationSummary?.remove();
	globalThis.singlefileBootstrap.conversationSummary = undefined;
}

// The bootstrap can show the panel before the main script and its UI helpers
// have loaded. Raise the same panel above the page mask when capture begins.
function showPanel(host) {
	if (host.showPopover) {
		try {
			if (host.matches(":popover-open")) {
				host.hidePopover();
			}
			host.setAttribute("popover", "manual");
			host.showPopover();
		} catch {
			host.removeAttribute("popover");
		}
	}
}

function createPanel(tagName, mode = "open") {
	const host = document.createElement(tagName);
	host.className = "single-file-ui-element";
	host.style.cssText = "all: initial !important; position: fixed !important; top: 0 !important; left: 0 !important; z-index: 2147483647 !important;";
	const root = host.attachShadow({ mode });
	const style = document.createElement("style");
	style.textContent = `
		:host::backdrop { background: transparent !important; backdrop-filter: none !important; }
		:host::before, :host::after { content: none !important; }
		aside { position: fixed; top: 3.25rem; right: .75rem;
			box-sizing: border-box; width: max-content; max-width: min(25rem, calc(100vw - 1.5rem));
			max-height: 80vh; overflow: auto; padding: 12px 16px; border: 1px solid GrayText; border-radius: 8px;
			z-index: 2147483647; color-scheme: light dark; color: CanvasText; background: Canvas;
			box-shadow: 0 2px 12px #0003; font: 14px/1.45 system-ui, sans-serif; text-align: start; overflow-wrap: anywhere; }
		[role=status], summary { font-weight: 600; }
		[role=alert] { font-weight: 700; border-inline-start: .25rem solid #c33; padding-inline-start: .5rem; }
		summary { cursor: pointer; }
		details { margin-block-start: .4rem; }
		ul { margin: .35rem 0; padding-inline-start: 1.4rem; }
		button { margin-block-start: .5rem; margin-inline-end: .5rem; font: inherit; }
		.progress { display: flex; flex-direction: column; }
		.progress section { overflow: auto; }
		header { flex: none; display: grid; direction: ltr; grid-template-areas: "skip pause cancel";
			justify-content: end; gap: .5rem; margin-block-end: .5rem; }
		header:has(button:first-child[hidden]) { grid-template-areas: "pause cancel"; }
		header button, header::before {
			margin: 0; padding: 2px 8px; border-width: 2px; overflow-wrap: anywhere; }
		/* Keep the wider of the translated Pause and Resume labels in the same column. */
		header::before { grid-area: pause; content: attr(data-alternate-label); visibility: hidden; border-style: solid; }
		header button:first-child { grid-area: skip; }
		header button:nth-child(2) { grid-area: pause; }
		header button:last-child { grid-area: cancel; }
	`;
	const panel = document.createElement("aside");
	panel.dir = getMessage("@@bidi_dir", "ltr");
	root.append(style, panel);
	document.documentElement.append(host);
	showPanel(host);
	return { host, panel };
}

// Keep the fallback in the failed tab. It never gives a batch permission to delete.
export function showRecoveryCopy(copy) {
	const { host, panel } = createPanel("singlefile-conversation-summary", "closed");
	globalThis.singlefileBootstrap.conversationSummary = host;
	panel.textContent = "The extension kept the collected text and available pictures in this tab. Save a simpler HTML copy before closing the tab or trying again.";
	const save = document.createElement("button");
	save.textContent = "Save recovery copy";
	save.onclick = event => {
		if (event.isTrusted) {
			const link = document.createElement("a");
			link.href = globalThis.URL.createObjectURL(copy());
			link.download = "Recovered ChatGPT conversation.html";
			link.click();
			globalThis.setTimeout(() => globalThis.URL.revokeObjectURL(link.href), 60000);
		}
	};
	panel.append(document.createElement("br"), save, makeButton("chatCaptureDismiss", clearConversationSummary));
}

function makeButton(labelKey, action) {
	const button = document.createElement("button");
	button.type = "button";
	button.textContent = getMessage(labelKey);
	button.onclick = action;
	return button;
}

export function startConversationProgress(signal, onCancel, { debugging = false, preparing = false, batch, onPause } = {}) {
	const { host, panel } = createPanel("singlefile-conversation-progress");
	const controls = document.createElement("header");
	const updates = document.createElement("section");
	const status = document.createElement("div");
	status.setAttribute("role", "status");
	const count = document.createElement("div");
	count.dataset.count = "";
	count.hidden = preparing;
	const visualCount = document.createElement("div");
	visualCount.dataset.visualizations = "";
	visualCount.hidden = true;
	const details = document.createElement("details");
	const heading = document.createElement("summary");
	heading.setAttribute("aria-live", "polite");
	const list = document.createElement("ul");
	details.hidden = true;
	details.open = true;
	details.append(heading, list);
	const warnings = new Set();
	let phase = preparing ? "preparing" : "seeking", attempt, limit, seconds, historyWarning, currentWait, pause, resume;
	let pausedAt, totalPaused = 0;
	const clock = () => document.defaultView.performance.now();
	const skipButton = makeButton("chatCaptureSkip", () => {
		const selected = currentWait;
		currentWait = undefined;
		displayPhase();
		selected?.skip();
	});
	const waitingFor = { image: "chatCaptureWaitingForImage", visualization: "chatCaptureWaitingForVisuals", graphic: "chatCaptureWaitingForGraphic" };

	const pauseButton = makeButton("pendingsPauseButton", () => {
		if (pause) {
			releasePause();
		} else {
			pausedAt = clock();
			pause = new Promise(resolve => { resume = resolve; });
		}
		onPause?.(!!pause);
		displayPhase();
	});
	const pauseLabel = pauseButton.textContent, resumeLabel = getMessage("pendingsResumeButton");

	function releasePause() {
		if (pause) {
			totalPaused += clock() - pausedAt;
			resume();
			pause = resume = undefined;
		}
	}

	function displayPhase() {
		skipButton.hidden = !currentWait;
		skipButton.disabled = !!pause;
		if (!pause && currentWait && waitingFor[currentWait.kind]) {
			const label = currentWait.label?.trim().slice(0, 100);
			status.textContent = getMessage(waitingFor[currentWait.kind]) + (label ? " (“" + label + "”)" : "");
		} else if (!pause && phase == "retryingHistory" && attempt) {
			const key = seconds ? (seconds == 1 ? "chatCaptureRetryInOneSecond" : "chatCaptureRetryCountdown") : "chatCaptureRetryingHistory";
			status.textContent = browser.i18n.getMessage(key, [String(attempt), String(limit), String(seconds || 0)]);
		} else {
			status.textContent = getMessage(pause ? "chatCapturePaused" : phaseMessages[phase]);
		}
		controls.dataset.alternateLabel = pause ? pauseLabel : resumeLabel;
		pauseButton.textContent = pause ? resumeLabel : pauseLabel;
	}

	function onWarning(message, key) {
		if (warnings.has(message)) {
			return;
		}
		warnings.add(message);
		const item = document.createElement("li");
		item.textContent = message;
		if (key == "history") {
			historyWarning = message;
			item.setAttribute("role", "alert");
			list.prepend(item);
			details.open = true;
		} else {
			list.append(item);
		}
		details.hidden = false;
		heading.textContent = getMessage("chatCaptureWarnings") + " (" + warnings.size + ")";
	}

	function onProgress(total) {
		count.textContent = getMessage("logPanelConversation") + " · " + total;
	}

	function onVisualProgress(captured, detected) {
		visualCount.hidden = !detected;
		visualCount.textContent = browser.i18n.getMessage("chatCaptureVisualizationCount", [String(captured), String(detected)]);
	}

	signal.addEventListener("abort", releasePause, { once: true });
	const cancelButton = makeButton("optionsCancelButton", onCancel);
	controls.append(skipButton, pauseButton, cancelButton);
	if (debugging) {
		updates.append(getMessage("chatDebugActive"));
	}
	if (batch?.position && batch.total) {
		const position = document.createElement("strong");
		position.dataset.batch = "";
		position.textContent = "Saving page " + batch.position + " of " + batch.total;
		updates.append(position);
	}
	updates.append(status, count, visualCount, details);
	panel.className = "progress";
	panel.append(controls, updates);
	displayPhase();
	onProgress(0);
	return {
		beginCapture(cancelSave) {
			cancelButton.onclick = cancelSave;
			count.hidden = false;
			phase = "seeking";
			displayPhase();
			showPanel(host);
		},
		onProgress,
		onVisualProgress,
		onWarning,
		onWait(next) {
			currentWait = next;
			displayPhase();
		},
		pausedDuration() {
			return totalPaused + (pause ? clock() - pausedAt : 0);
		},
		onPhase(nextPhase, nextAttempt, maximumAttempts, remainingSeconds) {
			if (nextPhase != phase || nextAttempt != attempt || maximumAttempts != limit || seconds != remainingSeconds) {
				seconds = remainingSeconds;
				phase = nextPhase;
				attempt = nextAttempt;
				limit = maximumAttempts;
				displayPhase();
			}
		},
		waitIfPaused() {
			return pause?.then(() => signal.throwIfAborted());
		},
		finishCollection(total, messages, visualizationCounts) {
			releasePause();
			onProgress(total);
			onVisualProgress(visualizationCounts.captured, visualizationCounts.detected);
			// A stalled message can finish loading on a later pass.
			warnings.clear();
			list.replaceChildren();
			details.hidden = true;
			for (const message of messages) {
				onWarning(message, message == historyWarning ? "history" : undefined);
			}
			currentWait = undefined;
			phase = "finalizing";
			displayPhase();
			pauseButton.hidden = true;
		},
		close(completed) {
			signal.removeEventListener("abort", releasePause);
			releasePause();
			host.remove();
			if (completed && warnings.size) {
				const summary = createPanel("singlefile-conversation-summary");
				globalThis.singlefileBootstrap.conversationSummary = summary.host;
				summary.panel.append(details, makeButton("chatCaptureDismiss", clearConversationSummary));
			}
		}
	};
}

export function showConversationDebugStop({ number, message, signal, report, sample }, automaticCopy, onCancel) {
	signal.throwIfAborted();
	const { host, panel } = createPanel("singlefile-conversation-debug", "closed");
	const title = document.createElement("strong");
	title.textContent = getMessage("chatDebugStop") + " · " + number;
	const reason = document.createElement("div");
	reason.textContent = message;
	const status = document.createElement("div");
	status.setAttribute("role", "status");
	const changes = document.createElement("div");
	const manual = document.createElement("textarea");
	manual.hidden = true;
	manual.readOnly = true;
	manual.setAttribute("aria-label", getMessage("chatDebugCopy"));
	let observationCount = 0, timer;
	return new Promise(resolve => {
		const copyButton = makeButton("chatDebugCopy", () => {
			// A picture can finish loading between the last check and this click.
			if (sample) {
				observationCount = sample();
				changes.textContent = "";
			}
			copy();
		});
		const next = makeButton("chatDebugContinue", finish);
		panel.append(title, reason, status, changes, manual, copyButton, next, makeButton("optionsCancelButton", onCancel));
		signal.addEventListener("abort", finish, { once: true });
		if (sample) {
			timer = globalThis.setInterval(() => {
				const count = sample();
				if (count > observationCount) {
					observationCount = count;
					changes.textContent = getMessage("chatDebugChanges");
				}
			}, 400);
		}
		if (automaticCopy) {
			copy();
		} else {
			status.textContent = getMessage("chatDebugManual");
		}
		async function copy() {
			copyButton.disabled = next.disabled = true;
			status.textContent = getMessage("chatDebugCopying");
			const text = report();
			try {
				await globalThis.navigator.clipboard.writeText(text);
				status.textContent = getMessage("chatDebugCopied");
			} catch {
				if (signal.aborted) {
					return;
				}
				manual.hidden = false;
				manual.value = text;
				manual.focus();
				manual.select();
				let copied;
				try { copied = document.execCommand("copy"); } catch { /* Keep the report selected. */ }
				manual.hidden = !!copied;
				status.textContent = getMessage(copied ? "chatDebugCopied" : "chatDebugSelect");
			} finally {
				copyButton.disabled = next.disabled = false;
			}
		}
		function finish() {
			globalThis.clearInterval(timer);
			signal.removeEventListener("abort", finish);
			host.remove();
			resolve();
		}
	});
}
