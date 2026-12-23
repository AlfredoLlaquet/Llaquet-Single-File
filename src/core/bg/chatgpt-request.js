// SPDX-License-Identifier: AGPL-3.0-or-later
import { conversationKey } from "../content/chatgpt-page.js";

const origin = "https://chatgpt.com";

// Regular and project addresses can point to the same conversation.
export function chatId(url) {
	const key = conversationKey(url);
	if (key?.startsWith("c/") && new globalThis.URL(url).origin == origin && /^c\/[a-zA-Z0-9_-]+$/.test(key)) {
		return key.slice(2);
	}
}

function request(path, method, headers) {
	return globalThis.fetch(origin + path, {
		method, headers, credentials: "include", cache: "no-store", redirect: "error",
		signal: globalThis.AbortSignal.timeout(20000)
	});
}

// Keep the credentials in memory for this operation only.
export async function sessionHeaders() {
	const response = await request("/api/auth/session", "GET");
	if (response.ok) {
		const { accessToken, account } = await response.json();
		if (typeof accessToken == "string" && accessToken) {
			const headers = { Authorization: "Bearer " + accessToken };
			if (account?.id) {
				headers["ChatGPT-Account-ID"] = account.id;
			}
			return headers;
		}
	}
}

// The API deletes the conversation alone when both file options are omitted.
export async function deleteById(id, headers) {
	try {
		const response = await request("/backend-api/conversation/id/" + id, "DELETE", headers);
		return response.ok ? { state: "deleted" } : { state: "failed", status: response.status };
	} catch {
		return { state: "unknown" };
	}
}

// A cursor is an opaque string. It can contain characters such as +, / and =.
export async function* projectPages(project, headers) {
	const seen = new Set();
	let cursor = "0";
	do {
		if (seen.has(cursor)) {
			throw new Error("ChatGPT repeated a page of conversations.");
		}
		seen.add(cursor);
		const path = "/backend-api/gizmos/" + encodeURIComponent(project) + "/conversations?cursor=" + encodeURIComponent(cursor);
		const response = await request(path, "GET", headers);
		if (!response.ok) {
			throw new Error("ChatGPT returned HTTP " + response.status + ".");
		}
		const page = await response.json();
		if (!Array.isArray(page?.items)) {
			throw new Error("ChatGPT did not return a list of conversations.");
		}
		yield page.items;
		cursor = page.cursor;
		if (cursor != null && typeof cursor != "string" && !Number.isSafeInteger(cursor)) {
			throw new Error("ChatGPT did not return a usable cursor.");
		}
		cursor = cursor == null ? "" : String(cursor);
	} while (cursor);
}
