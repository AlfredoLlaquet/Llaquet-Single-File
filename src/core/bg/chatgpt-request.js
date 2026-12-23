// SPDX-License-Identifier: AGPL-3.0-or-later
import { conversationKey } from "../content/chatgpt-page.js";

const origin = "https://chatgpt.com";
const changed = { changed: true, error: "The conversation has changed since it was saved." };

// Read only from ChatGPT. Never put session information in extension storage,
// diagnostics, URLs or messages to the tab. A redirect cannot carry it elsewhere.
async function request(path, headers, method = "GET") {
	return globalThis.fetch(origin + path, {
		method, headers, credentials: "include", cache: "no-store", redirect: "error",
		signal: globalThis.AbortSignal.timeout(20000)
	});
}

async function checkChat(response, id, stamp) {
	if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
		return;
	}
	const data = await response.json();
	if ((data.conversation_id ?? data.id) !== id || (data.id && data.id !== id)) {
		return { error: "ChatGPT returned a different or unidentified conversation. Nothing was deleted." };
	}
	const node = data.mapping?.[data.current_node];
	if (!node?.message?.id || !data.current_node) {
		return;
	}
	if (stamp !== "message/" + node.message.id || node.message.id !== data.current_node ||
		node.children?.length || node.message.status !== "finished_successfully") {
		return changed;
	}
	return { ready: true };
}

// An undefined result permits the browser interface only BEFORE authorization.
// The website uses DELETE with no query parameters when both kinds of files stay.
export async function deleteById(row, authorize) {
	const url = new globalThis.URL(row.url);
	const id = conversationKey(row.url)?.slice(2);
	if (url.origin !== origin || !conversationKey(row.url)?.startsWith("c/") ||
		!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) || !row.copy.stamp.startsWith("message/")) {
		return;
	}
	const path = "/backend-api/conversation/" + id;
	let headers;
	try {
		const session = await request("/api/auth/session");
		if (!session.ok) {
			return;
		}
		const { accessToken, account } = await session.json();
		if (typeof accessToken != "string" || !accessToken) {
			return;
		}
		headers = { Authorization: "Bearer " + accessToken };
		if (account?.id) {
			headers["ChatGPT-Account-ID"] = account.id;
		}
		const check = await checkChat(await request(path, headers), id, row.copy.stamp);
		if (!check?.ready) {
			return check;
		}
	} catch {
		return;
	}
	if (!await authorize()) {
		return { error: "The extension could not confirm the saved copy and permission to delete this chat." };
	}
	// A lost reply can mean success. Never send a second request to delete.
	const result = await request("/backend-api/conversation/id/" + id, headers, "DELETE");
	if (result.ok) {
		const after = await request(path, headers);
		if (after.status == 404 && after.headers.get("content-type")?.includes("application/json")) {
			return { deleted: true };
		}
	}
	return { error: "ChatGPT did not confirm that the conversation was removed." };
}
