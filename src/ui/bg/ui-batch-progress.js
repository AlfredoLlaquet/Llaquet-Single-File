// SPDX-License-Identifier: AGPL-3.0-or-later
/* global browser, document, location, navigator */
import { batchReport, duration, estimate } from "./batch-report.js";
import { rowButtons, saved, status } from "./batch-controls.js";

const get = id => document.getElementById(id);
const group = location.hash.slice(1);
const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const stages = {
	opening: "Opening the page", seeking: "Looking for the beginning of the conversation", collecting: "Collecting messages",
	waitingForMessages: "Waiting for messages", waitingForVisuals: "Waiting for graphics", checkingOrder: "Checking message order",
	waitingAtStart: "Checking for older messages", retryingHistory: "Loading earlier messages", finalizing: "Preparing the HTML file",
	downloading: "Saving the file", reading: "Reading the page", paused: "Capture paused"
};
let rows = [], report, privateWindow, refreshing, reload, hiddenChat, message, previous, timer;
const nodes = new Map();

function notice(text) {
	get("notice").hidden = !text;
	get("notice").textContent = text || "";
}
async function send(action, data = {}) {
	try {
		const result = await browser.runtime.sendMessage({ method: "ui.batch." + action, group, ...data });
		if (!result || result.error) {
			throw new Error(result?.error || "The batch list is unavailable.");
		}
		notice();
		return result;
	} catch (error) {
		notice(error.message);
	}
}

function showRows() {
	const filter = get("filter").value;
	let count = 0;
	for (const row of rows) {
		const visible = filter == "all" || (filter == "saving" && row.saving) || (filter == "saved" && saved(row)) ||
			(filter == "warnings" && row.warnings?.length) || (filter == "failed" && row.status == "batchRetry") ||
			(filter == "canceled" && row.status == "canceled") || (filter == "skipped" && row.status == "batchSaveUrlsSkippedByRule");
		nodes.get(row.url).hidden = !visible;
		if (visible) {
			count++;
		}
	}
	get("empty").hidden = !!count;
}

function updateList() {
	const kept = new Set(rows.map(row => row.url));
	for (const [url, node] of nodes) {
		if (!kept.has(url)) {
			node.remove();
			nodes.delete(url);
		}
	}
	for (const row of rows) {
		let node = nodes.get(row.url);
		if (!node) {
			node = document.createElement("li");
			nodes.set(row.url, node);
			get("pages").append(node);
		}
		const label = status(row);
		const signature = JSON.stringify([row.title, label, row.warnings]);
		if (node.signature == signature) {
			continue;
		}
		node.signature = signature;
		const number = document.createElement("span"), description = document.createElement("div");
		number.textContent = row.order + 1;
		const title = document.createElement("strong");
		title.textContent = row.title || row.url;
		description.append(title);
		if (row.title) {
			const url = document.createElement("span");
			url.className = "url";
			url.dir = "ltr";
			url.title = url.textContent = row.url;
			description.append(url);
		}
		const actions = document.createElement("div"), state = document.createElement("b");
		actions.className = "actions";
		state.dataset.state = row.active ? "active" : row.warnings?.length ? "warning" : row.status || "pending";
		state.textContent = row.reason ? label.split(" · ")[0] : label;
		actions.append(state);
		rowButtons(actions, row, send);
		node.replaceChildren(number, description, actions);
		if (row.reason) {
			const reason = document.createElement("p");
			reason.textContent = row.reason;
			node.append(reason);
		}
	}
	showRows();
}

function updateLog() {
	const log = get("log"), top = log.scrollTop;
	log.value = report.entries.map(event => time.format(event.at) + "  " + event.line).join("\n");
	log.scrollTop = get("scroll").checked ? log.scrollHeight : top;
}

function render(tasks, stopped) {
	const { totals, processed, active, paused, complete, started, finished } = report;
	const problems = totals.failed || totals.warnings || totals.skipped || totals.canceled;
	const error = paused?.pause == "error" && paused;
	hiddenChat = tasks.find(task => task.conversation && task.status == "hidden" && task.tabId);
	const waiting = hiddenChat || stopped;
	const state = complete ? (totals.canceled ? "Stopped" : problems ? "Finished with notes" : "Complete") :
		error ? "Needs attention" : stopped || paused ? "Paused" : hiddenChat ? "Waiting for you" : "In progress";
	get("state").textContent = state;
	get("state").toggleAttribute("data-warning", !!(error || waiting || (complete && problems)));
	get("started").textContent = started ? "Started " + new Date(started).toLocaleString() : "";
	get("fraction").textContent = processed + " of " + rows.length + " pages processed";
	get("progress").max = rows.length;
	get("progress").value = processed;
	const percent = processed == rows.length ? 100 : Math.floor(100 * processed / rows.length);
	get("percent").textContent = percent + "%";
	document.title = percent + "% · " + state + " · Batch progress";
	const archive = rows[0].run.archive;
	get("savedLabel").textContent = archive ? "Archived" : "Saved";
	for (const field of ["saved", "warnings", "failed", "remaining"]) {
		get(field).textContent = totals[field];
		get(field).toggleAttribute("data-warning", totals[field] > 0);
	}
	const elapsed = started ? (complete ? finished : Date.now()) - started : 0;
	get("elapsed").textContent = started ? "Elapsed " + duration(elapsed) : "";
	const working = report.work + (report.running != null ? Math.max(0, Date.now() - report.running) : 0);
	get("work").textContent = started ? "Active " + duration(working) : "";
	const samples = processed - totals.skipped;
	get("rate").textContent = working && samples ? (samples * 60000 / working).toFixed(2) + " pages/min · " +
		duration(working / samples) + " per page" : "";
	get("estimate").textContent = started ? estimate(report, working, waiting || tasks.some(task => task.stage == "paused")) : "";
	get("other").textContent = [totals.recovered && totals.recovered + " saved after retry", totals.skipped && totals.skipped + " skipped", totals.canceled && totals.canceled + " canceled"].filter(Boolean).join(" · ");
	const current = active.map(row => {
		const task = tasks.find(item => item.url == row.url);
		return (stages[task?.stage] || (task?.tabId ? "Saving" : "Opening")) + " · " + (row.title || task?.title || row.url);
	}).join(" • ");
	let headline = current || "Preparing the next page";
	let detail = "Closing this tab leaves the batch running. Reopen it from Batch save URLs.";
	if (complete) {
		headline = totals.canceled ? "Some pages were canceled." : totals.failed ? "Some pages could not be saved." :
			totals.skipped ? "Profile rules skipped some pages." : archive ? "All pages were added to the archive." : "All pages were saved.";
		detail = [totals.failed && "Retry individual pages or all failed pages.", totals.canceled && "Resume to save canceled pages.",
			totals.warnings && "Open View warnings beside a page to see what was left out."].filter(Boolean).join(" ") ||
			(totals.skipped ? "Review the skipped pages and their profile rules." : "You can close this tab.");
	} else if (error) {
		headline = "Could not save " + (error.title || error.url);
		detail = (error.reason || "") + " Retry this page or resume to leave it marked as failed.";
	} else if (hiddenChat) {
		headline = hiddenChat.title || hiddenChat.url;
		detail = "ChatGPT needs the conversation tab to be visible. Return to it to continue collecting messages.";
	} else if (paused || stopped) {
		headline = current || "No new pages will start.";
		detail = stopped ? "All saves are paused. Resume them in Pending saves." : "Active saves can finish. Resume to start the remaining pages.";
	}
	get("current").textContent = headline;
	get("detail").textContent = detail;
	get("return").hidden = !hiddenChat;
	get("retry").hidden = !error;
	get("retryFailed").hidden = !complete || !totals.failed;
	get("pause").hidden = !!paused || stopped || !totals.remaining;
	get("resume").hidden = stopped || !(paused || (complete && totals.canceled));
	get("cancel").hidden = !totals.remaining && !paused;
}

async function refresh(readRows = false) {
	reload ||= readRows;
	if (refreshing) {
		return;
	}
	refreshing = true;
	try {
		if (reload || !report) {
			reload = false;
			const result = await send("get");
			if (!result) {
				return;
			}
			privateWindow = result.privateWindow;
			rows = result.rows.sort((a, b) => a.order - b.order);
			get("report").hidden = !rows.length;
			updateList();
			if (!rows.length) {
				document.title = "Batch progress";
				get("state").textContent = "Removed";
				get("state").removeAttribute("data-warning");
				get("started").textContent = "";
				get("current").textContent = "";
				get("detail").textContent = "";
				hiddenChat = previous = undefined;
				get("log").value = "";
				notice("The pages in this batch are no longer in the batch list.");
				report = undefined;
				return;
			}
			report = batchReport(rows);
			previous = undefined;
			updateLog();
		}
		const info = report.complete ? { tasks: [], paused: false } : await browser.runtime.sendMessage({ method: "downloads.getInfo" });
		const tasks = info.tasks.filter(item => item.group == group && item.privateWindow == privateWindow);
		const key = JSON.stringify([tasks, info.paused, Math.floor(Date.now() / 1000)]);
		if (previous != key) {
			render(tasks, info.paused);
			previous = key;
		}
	} catch (error) {
		notice(error.message);
	} finally {
		refreshing = false;
		globalThis.clearTimeout(timer);
		if (reload || (report && !report.complete)) {
			timer = globalThis.setTimeout(refresh, reload ? 0 : 800);
		}
	}
}

for (const action of ["cancel", "pause", "resume", "retry", "retryFailed"]) {
	const button = get(action);
	button.onclick = async () => {
		button.disabled = true;
		await send("control", { action, url: action == "retry" ? report.paused.url : undefined });
		button.disabled = false;
		refresh(true);
	};
}
get("return").onclick = async () => {
	if (hiddenChat) {
		await browser.runtime.sendMessage({ method: "tabs.activate", tabId: hiddenChat.tabId });
	}
};
get("copy").onclick = async () => {
	try {
		await navigator.clipboard.writeText(get("log").value);
		get("copied").textContent = "Log copied";
	} catch {
		get("log").select();
		get("copied").textContent = "Press Ctrl+C to copy";
	}
	globalThis.clearTimeout(message);
	message = globalThis.setTimeout(() => get("copied").textContent = "", 3500);
};
get("scroll").onchange = () => {
	if (get("scroll").checked) {
		get("log").scrollTop = get("log").scrollHeight;
	}
};
get("filter").onchange = showRows;
browser.storage.onChanged.addListener(changes => {
	if (changes[privateWindow ? "privateBatchUrls" : "batchUrls"] || privateWindow == null) {
		refresh(true);
	}
});
document.addEventListener("visibilitychange", () => !document.hidden && refresh(true));
globalThis.addEventListener("hashchange", () => location.reload());
refresh(true);
