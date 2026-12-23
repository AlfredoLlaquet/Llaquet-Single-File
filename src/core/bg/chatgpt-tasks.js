// SPDX-License-Identifier: AGPL-3.0-or-later
import { canCaptureConversation, isChatGPTConversation } from "../content/chatgpt-page.js";

// A temporary conversation can occupy the home page or a custom GPT page.
// The collector checks for actual messages after the browser displays the tab.
export function needsConversationTab(task) {
	const { options, tab, method } = task;
	return method == "content.save" && canCaptureConversation(options, tab.url) &&
		(isChatGPTConversation(tab.url) || /^\/(?:g\/[^/]+\/?)?$/.test(new globalThis.URL(tab.url).pathname));
}

// Keep the foreground preference intact. A waiting chat may occupy one slot,
// but another worker can still save a regular page further down the list.
export function nextSave(tasks, limit, held = () => false) {
	let running = 0, readingChat = false;
	for (const task of tasks) {
		if (task.status == "processing") {
			running++;
			readingChat ||= task.conversation;
		}
	}
	if (running < limit) {
		return tasks.find(task => task.status == "pending" && !held(task) && !(readingChat && task.conversation));
	}
}

// A missing response does not tell us whether the browser finished writing.
// A late reply from the old attempt must not complete the replacement.
export async function interruptedSave(task, search) {
	await task.transfer?.catch(() => {});
	if (task.cancelled || task.completed) {
		return "finished";
	}
	const download = task.download;
	if (download && task.capture?.verifiedMessages > 0 && download.bytes > 0) {
		const [item] = await search({ id: download.id }).catch(() => []);
		if (!task.downloadFailed && item?.id == download.id && item.startTime === download.startTime &&
			item.state == "complete" && item.exists && item.fileSize === download.bytes) {
			return "saved";
		}
		return "unknown";
	}
	if (task.downloadStarted && !task.interrupted) {
		return "unknown";
	}
	return task.retried ? "failed" : "retry";
}
