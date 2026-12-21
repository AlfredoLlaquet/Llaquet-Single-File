// SPDX-License-Identifier: AGPL-3.0-or-later
/* global document, location, history, navigator, fetch, URL */
import { browserName } from "../../core/content/chatgpt-browser.js";

const tabs = (globalThis.browser || globalThis.chrome).tabs;
const status = document.getElementById("status"), text = document.querySelector("textarea"), copy = document.getElementById("copy");
document.getElementById("close").onclick = async () => tabs.remove((await tabs.getCurrent()).id);
copy.onclick = async () => {
	try {
		await navigator.clipboard.writeText(text.value);
		status.textContent = "Report copied. You can paste it now.";
	} catch {
		text.select();
		status.textContent = browserName + " could not copy the report. The text is selected for you to copy.";
	}
};
try {
	const source = decodeURIComponent(location.hash.slice(1));
	if (!source.startsWith("blob:" + location.origin + "/")) {
		throw new Error("Missing report");
	}
	history.replaceState(null, "", location.pathname);
	let data;
	try {
		data = await (await fetch(source)).json();
	} finally {
		URL.revokeObjectURL(source);
	}
	text.value = data.report;
	copy.disabled = false;
	status.textContent = "Use Copy report to copy the details.";
	if (data.automaticCopy) {
		await copy.onclick();
	}
} catch {
	status.textContent = "This report is no longer available. Start a new debug capture from the conversation.";
}
