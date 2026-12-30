// SPDX-License-Identifier: AGPL-3.0-or-later
/* global document, browser */
import { deletionError } from "../../core/bg/batch-deletion.js";
import { chatId } from "../../core/bg/chatgpt-request.js";

export function button(parent, text, action) {
	const element = document.createElement("button");
	element.type = "button";
	element.textContent = text;
	element.onclick = async () => {
		element.disabled = true;
		try {
			const result = await action();
			if (result?.error) {
				globalThis.alert(result.error);
			}
		} finally {
			element.disabled = false;
		}
	};
	parent.append(element);
	return element;
}

export const saved = row => ["saved", "archived"].includes(row.status);
export const removable = row => !row.saving && !row.pause && !row.deleting;
export const available = row => removable(row) && !saved(row);

export function status(row, panel) {
	let value;
	if (row.saving) {
		value = row.retrying ? "The tab stopped responding. Retrying in a fresh tab..." : row.active ? "Saving..." : "Pending";
	} else if (saved(row)) {
		value = row.status == "archived" ? "Added to archive" : "Saved";
	} else if (row.status) {
		value = [{ canceled: "Canceled", batchRetry: "Failed" }[row.status] || browser.i18n.getMessage(row.status), row.reason].filter(Boolean).join(" · ");
	}
	const id = panel?.owns(row) && chatId(row.url);
	if (id && panel.current?.waiting.has(id)) {
		return value + (panel.current.queue[0]?.id == id ? " · Deleting..." : " · Pending deletion");
	}
	const result = id && panel.results.get(id);
	if (result || row.lastDeletion) {
		const error = result ? deletionError(result) : row.deletionError;
		if (error) {
			return value + " · " + error;
		}
		if (result?.state == "deleted" || row.deleted) {
			return value + " · Deleted from ChatGPT";
		}
	}
	return value;
}

function section(root, text, problem) {
	const part = document.createElement("section");
	const info = document.createElement("div");
	info.textContent = text;
	part.append(info);
	if (problem) {
		const note = document.createElement("strong");
		note.textContent = problem;
		part.append(note);
	}
	root.append(part);
	return part;
}

export function groups(rows) {
	const result = new Map();
	for (const row of rows) {
		if (row.run) {
			const group = row.run.group;
			if (!result.has(group)) {
				result.set(group, []);
			}
			result.get(group).push(row);
		}
	}
	return result;
}

export function renderControls(root, rows, send, session, pending = false) {
	root.replaceChildren();
	const batches = groups(rows);
	let index = 0;
	for (const [group, members] of batches) {
		index++;
		const count = state => members.filter(row => row.status == state).length;
		const error = members.find(row => row.pause == "error");
		const paused = members.some(row => row.pause);
		const remaining = members.filter(row => row.saving);
		const failed = count("batchRetry");
		const canceled = count("canceled");
		const active = remaining.filter(row => row.active);
		if (!remaining.length && !paused && !failed && !canceled) {
			continue;
		}
		const run = (action, url) => send("control", { group, action, url });
		const parts = [batches.size > 1 ? "Batch " + index : "Batch", members.filter(saved).length + " of " + members.length + " saved"];
		const warnings = members.filter(row => row.warnings?.length).length;
		if (warnings) {
			parts.push(warnings + " with warnings");
		}
		if (failed) {
			parts.push(failed + " failed");
		}
		if (canceled) {
			parts.push(canceled + " canceled");
		}
		if (count("batchSaveUrlsSkippedByRule")) {
			parts.push(count("batchSaveUrlsSkippedByRule") + " skipped");
		}
		if (remaining.length) {
			parts.push(remaining.length + " remaining");
		}
		if (paused) {
			parts.unshift("Paused");
		}
		const panel = section(root, parts.join(" · "), error && (error.title || error.url) + " — " + (error.reason || "This chat could not be saved."));
		if (active.length) {
			const line = document.createElement("div");
			line.className = "current-save";
			line.textContent = "Saving " + active.map(row => row.title || row.url).join(", ");
			line.title = line.textContent;
			panel.append(line);
		}
		if (error) {
			button(panel, "Retry", () => run("retry", error.url));
		}
		if (remaining.length || paused) {
			button(panel, paused ? "Resume" : "Pause", () => run(paused ? "resume" : "pause"));
			button(panel, "Cancel batch", () => run("cancel"));
		} else {
			if (canceled) {
				button(panel, "Resume", () => run("resume"));
			}
			if (failed) {
				button(panel, "Retry failed", () => run("retryFailed"));
			}
		}
		button(panel, "View batch progress", () => send("progress", { group }));
	}
	if (!pending && rows.length && !root.childElementCount) {
		const panel = section(root, rows.filter(saved).length + " of " + rows.length + " saved");
		const last = rows.reduce((latest, row) => (row.run?.started || 0) > (latest?.started || 0) ? row.run : latest, undefined);
		if (last) {
			button(panel, "View batch progress", () => send("progress", { group: last.group }));
		}
	}
	if (!session?.enabled) {
		return;
	}
	const job = session.current;
	if (job?.queue.length) {
		const current = job.queue[0];
		const state = job.cancelled ? "Stopping deletion" : job.paused ? "Chat deletion paused" : "Chat deletion";
		const panel = section(root, state + " · " + job.queue.length + " remaining · " + (current.title || current.url));
		if (!job.cancelled) {
			button(panel, job.paused ? "Resume" : "Pause", () => session.pause(!job.paused));
			button(panel, "Cancel deletion", () => session.cancel());
		}
	}
	if (session.results.size) {
		const counts = { deleted: 0, failed: 0, unknown: 0 };
		for (const { state } of session.results.values()) {
			counts[state]++;
		}
		const labels = { deleted: "deleted", failed: "failed", unknown: "with unknown results" };
		const summary = Object.keys(counts).filter(key => counts[key]).map(key => counts[key] + " " + labels[key]);
		section(root, ["Chat deletion in this panel", ...summary].join(" · "));
	}
}

async function confirmDeletion(rows, session) {
	const targets = session.targets(rows);
	if (!targets.length || document.getElementById("confirmDeletion")) {
		return;
	}
	const dialog = document.createElement("dialog");
	dialog.id = "confirmDeletion";
	dialog.setAttribute("aria-labelledby", "deletionTitle");
	const heading = document.createElement("h2");
	heading.id = "deletionTitle";
	heading.textContent = targets.length == 1 ? "Delete this chat from ChatGPT?" : "Delete " + targets.length + " chats from ChatGPT?";
	const description = document.createElement("p");
	description.textContent = "Deletion is permanent and includes every branch and any messages added after the save. The extension sends the request immediately without checking the chat or your copy. Downloaded files stay on your computer. Linked tasks may pause.";
	const list = document.createElement("ol");
	for (const target of targets) {
		const item = document.createElement("li");
		const address = document.createElement("div");
		address.dir = "ltr";
		address.textContent = target.url;
		item.textContent = target.title || "ChatGPT conversation";
		item.append(address);
		list.append(item);
	}
	dialog.append(heading, description, list);
	button(dialog, "Cancel", () => dialog.close()).autofocus = true;
	const confirm = button(dialog, targets.length == 1 ? "Delete chat" : "Delete " + targets.length + " chats", () => dialog.close("delete"));
	confirm.id = "confirmChatDeletion";
	document.body.append(dialog);
	const closed = new Promise(resolve => dialog.addEventListener("close", resolve, { once: true }));
	dialog.showModal();
	await closed;
	dialog.remove();
	if (dialog.returnValue == "delete") {
		return session.start(targets);
	}
}

export function listButtons(root, rows, send, session) {
	root.replaceChildren();
	const remove = (where, flags) => send("remove", { urls: rows.filter(where).map(row => row.url), ...flags });
	button(root, "Remove saved", () => remove(saved, { saved: true })).disabled = !rows.some(row => saved(row) && removable(row));
	if (session?.targets(rows).length) {
		button(root, "Delete Saved ChatGPT Chats", () => confirmDeletion(rows, session));
	}
	const deleted = row => session?.owns(row) && row.deleted;
	if (rows.some(deleted)) {
		button(root, "Remove deleted", () => remove(deleted, { deleted: true }));
	}
}

export function rowButtons(root, row, send, session) {
	const control = action => send("control", { group: row.run.group, action, url: row.url });
	if (row.saving) {
		button(root, "Cancel", () => control("cancelOne"));
	} else if (row.status == "batchRetry" && row.run) {
		button(root, "Retry", () => control("retry"));
	}
	if (row.warnings?.length) {
		button(root, "View warnings", () => globalThis.alert(row.warnings.join("\n")));
	}
	if (session?.targets([row]).length) {
		button(root, "Delete from ChatGPT", () => confirmDeletion([row], session));
	}
}
