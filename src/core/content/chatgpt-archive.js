// SPDX-License-Identifier: AGPL-3.0-or-later
/* global Blob, DOMParser */

// SingleFile still processes the layout, fonts, links and metadata. Keep bulky
// image bytes out of both HTML strings and out of its second document tree.
const IMAGE = /^data:image\/[a-z0-9.+-]+(?:;charset=[a-z0-9_-]+)?;base64,[a-z0-9+/=]+$/i;
const MINIMUM = 64 * 1024;
const failure = "The finished HTML does not contain the messages and pictures the extension collected. The conversation was not saved.";

export function separateImages(options) {
	// The editor, clipboard and compressed archives take different input formats.
	return !options.compressContent && !options.saveToClipboard && !options.openEditor && !options.saveWithCompanion &&
		!options.saveToGitHub && !options.saveWithMCP && !options.blockImages;
}

export function storeImage(data) {
	if (typeof data == "string" && data.length >= MINIMUM && IMAGE.test(data)) {
		return { bytes: new Blob([data]), svg: /^data:image\/svg\+xml/i.test(data) };
	}
	return data;
}

// Keep one copy in memory even when the preview and thumbnail have different
// addresses. Never equate two pictures merely because they have the same size.
export async function shareImage(pool, image) {
	if (!image?.bytes) {
		return image;
	}
	const { bytes } = image;
	const matches = pool.get(bytes.size) || [];
	pool.set(bytes.size, matches);
	// Register first so simultaneous completions also find their predecessors.
	const reference = new WeakRef(image);
	const index = matches.push(reference) - 1;
	for (const earlier of matches.slice(0, index)) {
		const candidate = earlier.deref();
		if (candidate && await identical(candidate.bytes, bytes)) {
			matches.splice(matches.indexOf(reference), 1);
			return candidate;
		}
	}
	return image;
}

async function identical(left, right) {
	const block = 256 * 1024;
	for (let start = 0; start < left.size; start += block) {
		const a = new Uint8Array(await left.slice(start, start + block).arrayBuffer());
		const b = new Uint8Array(await right.slice(start, start + block).arrayBuffer());
		for (let i = 0; i < a.length; i++) {
			if (a[i] != b[i]) {
				return false;
			}
		}
	}
	return true;
}

function escapeText(text) {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function message(article) {
	return {
		id: article.getAttribute("data-message-id"), turn: article.getAttribute("data-testid"),
		role: article.getAttribute("data-message-author-role"),
		text: article.textContent.replace(/\s/g, ""),
		media: !!article.querySelector("img,svg,video,audio,math,input,canvas")
	};
}

export function checkMessages(expected, actual) {
	if (!expected.length || expected.length != actual.length || expected.some((item, index) => {
		const copy = actual[index];
		return item.role != copy.role || item.id != copy.id || item.turn != copy.turn ||
			item.text != copy.text || (!item.text && item.media && !copy.media);
	})) {
		throw new Error(failure);
	}
}

// Use a different unguessable prefix on every save. Each reference must occur
// exactly once. Never replace a string supplied by the page with raw HTML.
export function archiveParts() {
	const prefix = "LSF" + globalThis.crypto.randomUUID().replaceAll("-", "");
	const pattern = new RegExp("(data:image/png;base64,)?" + prefix + "[0-9]{9}", "g");
	const parts = new Map();
	function add(bytes, image) {
		const key = (image ? "data:image/png;base64," : "") + prefix + String(parts.size).padStart(9, "0");
		parts.set(key, bytes);
		return key;
	}
	function assemble(content, type) {
		if (!parts.size) {
			return content;
		}
		const pieces = [], seen = new Set();
		let position = 0;
		for (const match of content.matchAll(pattern)) {
			const key = match[0];
			if (!parts.has(key) || seen.has(key)) {
				throw new Error(failure);
			}
			seen.add(key);
			pieces.push(content.slice(position, match.index), parts.get(key));
			position = match.index + key.length;
		}
		if (seen.size != parts.size) {
			throw new Error(failure);
		}
		pieces.push(content.slice(position));
		return new Blob(pieces, { type });
	}
	return { add, assemble, parts };
}

export function conversationArchive(separate) {
	const { add, assemble, parts } = archiveParts();
	const images = new WeakMap(), expected = [], recovery = [];
	function assign(target, data) {
		if (data?.bytes) {
			images.set(target, data);
		} else {
			target.src = data;
		}
	}
	function prepare(doc, articles) {
		for (const article of articles) {
			const pictures = [];
			for (const image of article.querySelectorAll("img")) {
				const src = image.getAttribute("src");
				const stored = images.get(image) || (separate && storeImage(src));
				if (stored?.bytes) {
					image.src = add(stored.bytes, true);
					pictures.push(stored.bytes);
				} else if (src && IMAGE.test(src)) {
					pictures.push(src);
				}
			}
			// A recovery copy contains only escaped text and embedded pictures.
			// It cannot run page scripts or contact the original site.
			recovery.push({ text: article.textContent, role: article.getAttribute("aria-label"), pictures });
			if (separate) {
				const walker = doc.createTreeWalker(article, 4);
				for (let node = walker.nextNode(); node; node = walker.nextNode()) {
					if (node.length >= MINIMUM && !node.parentElement.closest("svg,style,script,textarea,math")) {
						node.data = add(new Blob([escapeText(node.data)]), false);
					}
				}
			}
			expected.push(message(article));
		}
		const html = doc.documentElement.outerHTML;
		if (!html || !expected.length) {
			throw new Error(failure);
		}
		return "<!DOCTYPE html>\n" + html;
	}
	function verify(page) {
		if (!page?.content || typeof page.content != "string") {
			throw new Error(failure);
		}
		const saved = new DOMParser().parseFromString(page.content, "text/html");
		const articles = Array.from(saved.querySelectorAll("body > article[data-message-author-role]"));
		checkMessages(expected, articles.map(message));
		if (parts.size) {
			// Only the original image locations may receive the saved bytes.
			const sources = new Set(articles.flatMap(article => Array.from(article.querySelectorAll("img"), image => image.getAttribute("src"))));
			for (const key of parts.keys()) {
				if (key.startsWith("data:") && !sources.has(key)) {
					throw new Error(failure);
				}
			}
		}
		page.content = assemble(page.content, page.mimeType);
		parts.clear();
		return expected.length;
	}
	function recoveryCopy() {
		const pieces = ["<!doctype html><meta charset=\"utf-8\"><title>Recovered conversation</title><style>body{max-width:52rem;margin:auto;padding:1rem}article{white-space:pre-wrap;overflow-wrap:anywhere}img{display:block;max-width:100%}</style><h1>Recovered conversation</h1><p>This copy contains the text and available pictures collected before the save failed. Check the original for missing material.</p>"];
		for (const { role, text, pictures } of recovery) {
			pieces.push("<h2>", escapeText(role || "Message"), "</h2><article>", escapeText(text));
			for (const picture of pictures) {
				pieces.push("<img src=\"", picture, "\">");
			}
			pieces.push("</article>");
		}
		return new Blob(pieces, { type: "text/html" });
	}
	return { assign, prepare, verify, get recovery() { return recovery.length && recoveryCopy; } };
}
