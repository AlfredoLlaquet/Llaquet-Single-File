// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import { existsSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";

const chrome = new URL("../.staging/chrome/", import.meta.url);
if (existsSync(chrome)) {
	await test("Chrome transfers reports and saved pages through its offscreen document", { timeout: 10000 }, async t => {
		let receive;
		const messages = [];
		// Chrome's extension messages pass through JSON. Route them through
		// the packaged message handler, including asynchronous errors.
		globalThis.chrome = {
			runtime: {
				getURL: path => "chrome-extension://test/" + path,
				getContexts: async () => [{}],
				onMessage: { addListener: listener => receive = listener },
				sendMessage(message, answer) {
					messages.push({ method: message.method, finished: message.finished });
					receive(JSON.parse(JSON.stringify(message)), {}, answer);
				}
			}
		};
		await import(new URL("lib/single-file-extension-offscreen-document.js", chrome));
		const offscreen = await import(new URL("src/core/bg/offscreen.js", chrome));
		await t.test("the split halves of a Unicode character survive a large text transfer", async () => {
			const report = "a".repeat(8 * 1024 * 1024 - 1) + "\u{1D11E}é";
			const url = await offscreen.getBlobURL(report, "text/plain");
			const blob = resolveObjectURL(url);
			assert.deepEqual(messages.map(message => message.finished), [false, true]);
			assert.equal(blob.type, "text/plain");
			assert.equal(await blob.text(), report);
			await offscreen.revokeObjectURL(url);
			assert.equal(resolveObjectURL(url), undefined);
		});
		await t.test("Chrome assembles a split HTML download without joining the text", async () => {
			const content = new globalThis.Blob(["a".repeat(8 * 1024 * 1024 - 1), "𐀀é"], { type: "text/html" });
			const url = await offscreen.getHTMLURL(content);
			const file = resolveObjectURL(url);
			assert.equal(file.size, content.size);
			assert.equal(await file.slice(-6).text(), "𐀀é");
			assert.equal(file.type, "text/html");
			await offscreen.revokeObjectURL(url);
		});
		await t.test("binary data and empty text both produce usable URLs", async () => {
			const bytes = [0, 1, 127, 128, 255];
			const url = await offscreen.getBlobURL(bytes, "application/octet-stream");
			assert.deepEqual(Array.from(await resolveObjectURL(url).bytes()), bytes);
			await offscreen.revokeObjectURL(url);
			const empty = await offscreen.getBlobURL("", "text/plain");
			assert.equal(resolveObjectURL(empty).size, 0);
			await offscreen.revokeObjectURL(empty);
		});
		await t.test("a failed request reaches the worker as an error", async () => {
			const create = URL.createObjectURL;
			URL.createObjectURL = () => { throw new Error("Cannot create the test URL"); };
			try {
				await assert.rejects(offscreen.getBlobURL("text"), /Cannot create the test URL/);
			} finally {
				URL.createObjectURL = create;
			}
		});
	});
}
