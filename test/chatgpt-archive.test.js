// SPDX-License-Identifier: AGPL-3.0-or-later
/* global Blob, TextDecoder */
import test from "node:test";
import assert from "node:assert/strict";
import { archiveParts, checkMessages, conversationArchive, storeImage } from "../src/core/content/chatgpt-archive.js";
import { checkTransfer, htmlChunks } from "../src/core/common/html-transfer.js";

test("Reject a metadata-only save, missing, reordered or emptied messages and a lost picture-only reply", () => {
	const prompt = { role: "user", id: "1", text: "Prompt" };
	const reply = { role: "assistant", id: "2", text: "", media: true };
	const expected = [prompt, reply];
	checkMessages(expected, expected);
	for (const result of [[], [prompt], [reply, prompt], [prompt, prompt], [{ ...prompt, text: "" }, reply], [prompt, { ...reply, media: false }]]) {
		assert.throws(() => checkMessages(expected, result), /not saved/);
	}
	assert.throws(() => checkMessages([], []));
});

test("Assemble a single HTML file longer than the 64-bit V8 string limit without reading it as a string", async () => {
	const { add, assemble } = archiveParts();
	const data = "data:image/png;base64," + "A".repeat(1024 * 1024);
	const { bytes } = storeImage(data);
	const body = Array.from({ length: 513 }, () => "<img src=" + add(bytes, true) + ">").join("");
	const end = "<p>Final message</p>";
	const file = assemble(body + end, "text/html");
	assert.equal(file.size, (data.length + 10) * 513 + end.length);
	assert.equal(await file.slice(0, 40).text(), "<img src=" + data.slice(0, 31));
	assert.equal(await file.slice(-end.length).text(), end);
	assert.throws(() => assemble(body.slice(body.indexOf(">"))), /not saved/);
	assert.throws(() => assemble(body + body), /not saved/);
});

test("A failed conversion preserves a recovery copy without executable page markup", async () => {
	const capture = conversationArchive(true);
	const image = { getAttribute: () => null };
	const data = "data:image/png;base64," + "A".repeat(66000);
	capture.assign(image, storeImage(data));
	const article = { textContent: "<script>unsafe()</script>", getAttribute: () => "reply",
		querySelectorAll: () => [image], querySelector: () => image };
	const doc = { documentElement: { outerHTML: "" }, createTreeWalker: () => ({ nextNode: () => null }) };
	assert.throws(() => capture.prepare(doc, [article]), /not saved/);
	assert.throws(() => capture.verify({ content: "" }), /not saved/);
	const recovered = await capture.recovery().text();
	assert.ok(recovered.includes(data) && recovered.includes("&lt;script&gt;") && !recovered.includes("<script>"));
});

test("Keep every byte when a transfer divides a multibyte character, including a leading BOM", async () => {
	const input = new Blob(["\ufeffEspaña𐀀"]);
	const pieces = [];
	for await (const part of htmlChunks(input, 2)) {
		pieces.push(part.content);
	}
	const output = new Blob(pieces);
	checkTransfer(output, input.size);
	assert.deepEqual(await output.bytes(), await input.bytes());
	assert.throws(() => checkTransfer(output, input.size + 1), /incomplete/);
	assert.equal(new TextDecoder().decode(await output.bytes()), "España𐀀");
});
