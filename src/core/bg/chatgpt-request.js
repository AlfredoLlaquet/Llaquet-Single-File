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

// Keep the credentials in the panel for this operation only.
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
