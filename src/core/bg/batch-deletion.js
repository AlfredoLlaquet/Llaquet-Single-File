// SPDX-License-Identifier: AGPL-3.0-or-later
import { chatId, deleteById, sessionHeaders } from "./chatgpt-request.js";

// Each instance lives in the outer side panel. Its views come and go, and
// the browser can suspend the background worker while a batch is running.
export function createPanelSession(record, hasSessionAccess = true) {
	const groups = new Set();
	const results = new Map();
	let job, closed = false, enabled = false;
	let rows = new Map();
	const panel = {
		launched(group) {
			if (!closed && group) {
				groups.add(group);
				panel.changed?.();
			}
		},
		setRows(list) {
			rows = new Map(list.map(row => [row.url, row]));
		},
		setEnabled(value) {
			enabled = value && !closed;
			if (!enabled) {
				panel.cancel();
			}
			panel.changed?.();
		},
		close() {
			closed = true;
			groups.clear();
			panel.setEnabled(false);
		},
		get enabled() {
			return enabled;
		},
		get current() {
			return job;
		},
		get results() {
			return results;
		},
		owns(row) {
			return enabled && row?.status == "saved" && !row.run?.archive && groups.has(row.run?.group) && !!chatId(row.url);
		},
		targets(list) {
			const selection = new Map();
			if (job) {
				return [];
			}
			for (const row of list) {
				if (panel.owns(row)) {
					const id = chatId(row.url);
					if (!results.has(id) && !selection.has(id)) {
						selection.set(id, { id, url: row.url, title: row.title, group: row.run.group });
					}
				}
			}
			return [...selection.values()];
		},
		pause(value) {
			if (job && !job.cancelled) {
				job.paused = value;
				if (!value) {
					job.resume?.();
				}
				panel.changed?.();
			}
		},
		cancel() {
			if (job) {
				job.cancelled = true;
				job.resume?.();
				panel.changed?.();
			}
		},
		async start(confirmed) {
			if (job || !enabled) {
				return;
			}
			// A row removed and added again belongs to a different save.
			const selected = confirmed.map(target => rows.get(target.url)).filter((row, index) =>
				row && row.run?.group == confirmed[index].group);
			const queue = panel.targets(selected);
			if (!queue.length) {
				return;
			}
			job = { queue, waiting: new Set(queue.map(item => item.id)), paused: false, cancelled: false };
			try {
				await process(job);
			} finally {
				job = undefined;
				panel.changed?.();
			}
		}
	};

	async function process(operation) {
		let headers;
		while (operation.queue.length && !operation.cancelled && enabled) {
			const item = operation.queue[0];
			panel.changed?.();
			if (operation.paused) {
				await new Promise(resolve => { operation.resume = resolve; });
				continue;
			}
			if (!headers && hasSessionAccess) {
				headers = await sessionHeaders().catch(() => undefined);
			}
			if (operation.cancelled || !enabled || closed) {
				break;
			}
			if (operation.paused) {
				continue;
			}
			const row = rows.get(item.url);
			if (!panel.owns(row) || row.run.group != item.group) {
				operation.waiting.delete(item.id);
				operation.queue.shift();
				continue;
			}
			let result;
			if (headers) {
				// Dispatch here, in the live panel, with no asynchronous handoff.
				const response = deleteById(item.id, headers);
				// Closing a panel can destroy its scripts before any close event.
				// Keep the outcome unknown until the API answers.
				const receipt = record(item, { state: "unknown" });
				result = await response;
				await receipt;
				if (result.status == 401 || result.status == 403) {
					headers = undefined;
				}
			} else {
				result = { state: "failed" };
			}
			results.set(item.id, result);
			operation.waiting.delete(item.id);
			operation.queue.shift();
			panel.changed?.();
			if (result.state != "unknown") {
				await record(item, result);
			}
		}
	}
	return panel;
}

export function deletionError({ state, status }) {
	if (state == "unknown") {
		return "No reply was recorded. The deletion result is unknown.";
	}
	if (state == "failed") {
		return status ? "ChatGPT rejected the deletion (HTTP " + status + ")." :
			"The extension could not sign in to ChatGPT. No deletion request was sent.";
	}
}

// Keep historical results. An interrupted operation from an older version
// never becomes a new deletion job.
export function recoverDeletion(row) {
	delete row.copy;
	if (row.deleting || row.uncertain) {
		if (row.uncertain) {
			row.lastDeletion = "unknown";
			row.deletionError = "The deletion result is unknown.";
		}
		delete row.deleting;
		delete row.deletionPaused;
		delete row.checking;
		delete row.uncertain;
	}
}
