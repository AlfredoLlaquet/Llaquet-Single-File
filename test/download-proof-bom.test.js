import { existsSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// The proof of a saved page is the SHA-256 hash of its file. The hash is computed on the content
// of the page before the download module adds the UTF-8 BOM (option "include the UTF-8 BOM"), and
// it was sent as it was: with both options on, the proof did not match the saved file, which is
// three bytes longer. The hash is computed again on the content the file is made of.
//
// The module is loaded with the few globals it reads when it is imported. The background is
// played by `browser.runtime.sendMessage`, which records what it receives.

const BOM = "﻿";
const CONTENT = "<!DOCTYPE html><html><body>café</body></html>";
const sentMessages = [];
const blobs = [];

globalThis.singlefile = {
	helper: {
		SELECTED_CONTENT_ATTRIBUTE_NAME: "data-single-file-selected-content",
		SELECTED_TEXT_ATTRIBUTE_NAME: "data-single-file-selected-text",
		SINGLE_FILE_UI_ELEMENT_CLASS: "single-file-ui-element",
		digest: async (algorithm, text) => sha256(text)
	}
};
globalThis.browser = {
	i18n: {
		getMessage: () => ""
	},
	runtime: {
		sendMessage(message) {
			sentMessages.push({ ...message });
			return Promise.resolve({});
		}
	}
};
globalThis.document = { documentElement: {} };
globalThis.getComputedStyle = () => [];
// Keep real Blob sizes, slices and UTF-8 bytes when the transfer retries.
URL.createObjectURL = blob => {
	blobs.push(blob);
	return "blob:test";
};
URL.revokeObjectURL = () => { };

function sha256(text) {
	return createHash("sha256").update(text, "utf8").digest("hex");
}

await test("Firefox", t => checkBuild(t, "Firefox", new URL("../", import.meta.url)));
const chrome = new URL("../.staging/chrome/", import.meta.url);
if (existsSync(chrome)) {
	await test("Chrome", t => checkBuild(t, "Chrome", chrome));
}

async function checkBuild(t, name, root) {
	globalThis.browser.runtime.getURL = () => name == "Chrome" ? "chrome-extension://test/" : "moz-extension://test/";
	const download = await import(new URL("src/core/common/download.js", root));

	async function save(options, onTransferFailure) {
		sentMessages.length = 0;
		blobs.length = 0;
		await download.downloadPage({ content: CONTENT, filename: "page.html", mimeType: "text/html", hash: sha256(CONTENT) }, { backgroundSave: true, addProof: true, ...options }, onTransferFailure);
		return { hash: sentMessages.find(message => message.method == "downloads.download").hash, content: new globalThis.TextDecoder("utf-8", { ignoreBOM: true }).decode(await blobs[0].arrayBuffer()) };
	}

	await t.test("the proof of a page saved with a BOM is the hash of the file with its BOM", async () => {
		const { hash, content } = await save({ includeBOM: true });
		assert.equal(content, BOM + CONTENT, "the test does not save the content with a BOM");
		assert.equal(hash, sha256(BOM + CONTENT));
		assert.notEqual(hash, sha256(CONTENT));
	});

	await t.test("control: without a BOM the hash is the one the page came with", async () => {
		const { hash, content } = await save({ includeBOM: false });
		assert.equal(content, CONTENT);
		assert.equal(hash, sha256(CONTENT));
	});

	await t.test("control: a page without a hash gets none", async () => {
		sentMessages.length = 0;
		await download.downloadPage({ content: CONTENT, filename: "page.html", mimeType: "text/html" }, { backgroundSave: true, includeBOM: true });
		assert.equal(sentMessages.find(message => message.method == "downloads.download").hash, undefined);
	});

	await t.test("the download keeps the proof settings and debug flag when the first transfer fails", async () => {
		let retries = 0;
		const sendMessage = globalThis.browser.runtime.sendMessage;
		globalThis.browser.runtime.sendMessage = async message => {
			await sendMessage(message);
			return { error: !!message.blobURL };
		};
		try {
			const settings = { conversationDebug: true, proofMethod: "woleet", proofCalendarUrls: ["https://calendar.test"] };
			await save(settings, () => retries++);
			assert.equal(retries, 1);
			const [first, retry, end] = sentMessages;
			assert.equal(first.blobURL, "blob:test");
			assert.equal("blob" in first, name == "Firefox");
			assert.equal(retry.content, CONTENT);
			assert.equal(retry.expectedBytes, new globalThis.TextEncoder().encode(CONTENT).length);
			assert.ok(!retry.blobURL && !retry.blob);
			assert.equal(end.method, "downloads.end");
			assert.equal(first.hash, sha256(CONTENT));
			assert.equal(retry.hash, first.hash);
			assert.equal(end.hash, null, "The background handles the proof once when it saves the file.");
			for (const message of [first, retry, end]) {
				assert.equal(message.conversationDebug, true);
				assert.equal(message.proofMethod, settings.proofMethod);
				assert.deepEqual(message.proofCalendarUrls, settings.proofCalendarUrls);
			}
		} finally {
			globalThis.browser.runtime.sendMessage = sendMessage;
		}
	});

	await t.test("a refusal already displayed by the background fails once without completing the download", async () => {
		const sendMessage = globalThis.browser.runtime.sendMessage;
		globalThis.browser.runtime.sendMessage = async message => {
			await sendMessage(message);
			return { saveError: "Destination refused the file" };
		};
		try {
			await assert.rejects(save({ conversationDebug: true }), { message: "Destination refused the file", reportedByBackground: true });
			assert.deepEqual(sentMessages.map(message => message.method), ["downloads.download"]);
		} finally {
			globalThis.browser.runtime.sendMessage = sendMessage;
		}
	});

	await t.test("a compressed retry keeps diagnostics active through the last message", async () => {
		const sendMessage = globalThis.browser.runtime.sendMessage;
		globalThis.browser.runtime.sendMessage = async message => {
			await sendMessage(message);
			return { error: !!message.blobURL };
		};
		try {
			await save({ conversationDebug: true, compressContent: true });
			assert.ok(sentMessages.some(message => message.data?.length));
			assert.equal(sentMessages.at(-1).method, "downloads.end");
			assert.ok(sentMessages.every(message => message.conversationDebug));
		} finally {
			globalThis.browser.runtime.sendMessage = sendMessage;
		}
	});
}
