// SPDX-License-Identifier: AGPL-3.0-or-later
/* global document, browser */
import { eligible } from "../../core/bg/batch-deletion.js";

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

export function status(row, enabled) {
	let value;
	if (row.saving) {
		value = row.retrying ? "The tab stopped responding. Retrying in a fresh tab..." : row.active ? "Saving..." : "Pending";
	} else if (saved(row)) {
		value = row.status == "archived" ? "Added to archive" : "Saved";
	} else if (row.status) {
		value = [{ canceled: "Canceled", batchRetry: "Failed" }[row.status] || browser.i18n.getMessage(row.status), row.reason].filter(Boolean).join(" · ");
	}
	if (enabled && row.deleted) {
		return value + " · Deleted from ChatGPT";
	}
	if (enabled && row.deletionRequested) {
		return value + " · Deletion requested through ChatGPT’s menu";
	}
	if (enabled && row.deletionError) {
		return value + " · " + row.deletionError;
	}
	if (enabled && row.deleting) {
		return value + (row.checking ? " · Checking the saved copy and chat..." : " · Pending deletion");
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

export function renderControls(root, rows, send, enabled, pending = false) {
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
	}
	if (!pending && rows.length && !root.childElementCount) {
		section(root, rows.filter(saved).length + " of " + rows.length + " saved");
	}
	if (!enabled) {
		return;
	}
	const deleting = rows.filter(row => row.deleting);
	if (deleting.length) {
		const current = deleting.find(row => row.checking);
		const paused = deleting.some(row => row.deletionPaused);
		const run = action => send("deletion", { id: deleting[0].deleting, action });
		const panel = section(root, "Chat deletion" + (paused ? " paused" : "") + " · " + deleting.length +
			" remaining" + (current ? " · " + (current.title || current.url) : ""));
		button(panel, paused ? "Resume" : "Pause", () => run(paused ? "resume" : "pause"));
		button(panel, "Cancel deletion", () => run("cancel"));
	} else {
		const counts = { deleted: 0, requested: 0, failed: 0, unknown: 0, skipped: 0 };
		for (const row of rows) {
			if (row.lastDeletion) {
				counts[row.lastDeletion]++;
			}
		}
		const labels = { deleted: "deleted", requested: "requested through the menu", failed: "failed", unknown: "with unknown results", skipped: "skipped" };
		const summary = Object.keys(counts).filter(key => counts[key]).map(key => counts[key] + " " + labels[key]);
		if (summary.length) {
			section(root, ["Chat deletion results", ...summary].join(" · "));
		}
	}
}

async function confirmDeletion(rows, send) {
	const targets = rows.filter(eligible);
	if (!targets.length || document.getElementById("confirmDeletion")) {
		return;
	}
	const copies = targets.map(({ url, copy }) => ({ url, stamp: copy.stamp, startTime: copy.startTime }));
	const dialog = document.createElement("dialog");
	dialog.id = "confirmDeletion";
	dialog.setAttribute("aria-labelledby", "deletionTitle");
	const heading = document.createElement("h2");
	heading.id = "deletionTitle";
	heading.textContent = targets.length == 1 ? "Delete this chat from ChatGPT?" : "Delete " + targets.length + " chats from ChatGPT?";
	const description = document.createElement("p");
	description.textContent = "You cannot recover deleted conversations. Your downloaded files will stay on your computer. Deleting a chat may pause scheduled tasks linked to it. Each copy includes only the conversation branch you saved.";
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
		return send("deletion", { action: "start", copies });
	}
}

export function listButtons(root, rows, send, enabled) {
	root.replaceChildren();
	const remove = (where, flags) => send("remove", { urls: rows.filter(where).map(row => row.url), ...flags });
	button(root, "Remove saved", () => remove(saved, { saved: true })).disabled = !rows.some(row => saved(row) && removable(row));
	if (enabled) {
		button(root, "Delete Saved ChatGPT Chats", () => confirmDeletion(rows, send)).disabled = !rows.some(eligible);
		button(root, "Remove deleted", () => remove(row => row.deleted, { deleted: true })).disabled = !rows.some(row => row.deleted);
	}
}

export function rowButtons(root, row, send, enabled) {
	const control = action => send("control", { group: row.run.group, action, url: row.url });
	if (row.saving) {
		button(root, "Cancel", () => control("cancelOne"));
	} else if (row.status == "batchRetry" && row.run) {
		button(root, "Retry", () => control("retry"));
	}
	if (row.warnings?.length) {
		button(root, "View warnings", () => globalThis.alert(row.warnings.join("\n")));
	}
	if (enabled && eligible(row)) {
		button(root, "Delete from ChatGPT", () => confirmDeletion([row], send));
	}
}
