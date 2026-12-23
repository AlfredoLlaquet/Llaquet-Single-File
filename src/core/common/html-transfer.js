// SPDX-License-Identifier: AGPL-3.0-or-later
/* global TextDecoder */

// Each message crosses Chrome's JSON boundary independently. Decode across
// byte boundaries so a supplementary character or a leading BOM survives.
export async function* htmlChunks(blob, limit) {
	const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
	for (let start = 0; start < blob.size; start += limit) {
		const end = Math.min(start + limit, blob.size);
		const bytes = await blob.slice(start, end).arrayBuffer();
		const finished = end == blob.size;
		yield { content: decoder.decode(bytes, { stream: !finished }), finished, truncated: blob.size > limit };
	}
}

export function checkTransfer(blob, expectedBytes) {
	if (expectedBytes != null && (!expectedBytes || expectedBytes != blob.size)) {
		throw new Error("The browser received an incomplete HTML file. The extension could not save it.");
	}
}
