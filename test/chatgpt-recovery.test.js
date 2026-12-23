// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { deleteById } from "../src/core/bg/chatgpt-request.js";
import { interruptedSave } from "../src/core/bg/chatgpt-tasks.js";
import { shareImage } from "../src/core/content/chatgpt-archive.js";
import { encodeImage } from "../src/core/content/chatgpt-attachments.js";

const origin = "https://chatgpt.com";
const id = "00000000-0000-4000-8000-000000000001";
const message = { id: "last", status: "finished_successfully" };
const conversation = { conversation_id: id, current_node: "last", mapping: { last: { message, children: [] } } };
const row = { url: origin + "/g/g-p-example/c/" + id, copy: { stamp: "message/last" } };

function simulate(t, data = conversation, status = 200, disconnect = false) {
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, options) => {
		calls.push([url, options]);
		if (calls.length == 1) {
			return globalThis.Response.json({ accessToken: "synthetic", account: { id: "example" } });
		}
		if (calls.length == 2) {
			return globalThis.Response.json(data);
		}
		if (calls.length == 3 && disconnect) {
			throw new Error("The connection closed.");
		}
		return new globalThis.Response(null, { status });
	});
	return calls;
}

test("A project chat uses one deletion without either file option or a second read", async t => {
	const calls = simulate(t);
	const result = await deleteById(row, async () => calls.length == 2);
	assert.deepEqual(result, { deleted: true });
	assert.deepEqual(calls.map(([url, o]) => [url, o.method]), [
		[origin + "/api/auth/session", "GET"],
		[origin + "/backend-api/conversation/" + id, "GET"],
		[origin + "/backend-api/conversation/id/" + id, "DELETE"]
	]);
	for (const [, request] of calls) {
		assert.equal(request.redirect, "error");
		assert.equal(request.cache, "no-store");
		assert.equal(request.body, undefined);
	}
});

for (const [label, data] of Object.entries({
	"an unexpected chat": { ...conversation, conversation_id: "another" },
	"a new message": { ...conversation, mapping: { last: { message: { ...message, id: "new" } } } },
	"a reply in progress": { ...conversation, mapping: { last: { message: { ...message, status: "in_progress" } } } },
	"an older branch": { ...conversation, mapping: { last: { message, children: ["another"] } } }
})) {
	test("Never authorize deletion for " + label, async t => {
		const calls = simulate(t, data);
		const result = await deleteById(row, () => assert.fail());
		assert.ok(result.error);
		assert.equal(calls.length, 2);
	});
}
test("A canceled confirmation sends no deletion", async t => {
	const calls = simulate(t);
	assert.ok((await deleteById(row, () => false)).error);
	assert.equal(calls.length, 2);
});
test("A lost acknowledgment never requests a second deletion", async t => {
	const calls = simulate(t, conversation, 200, true);
	await assert.rejects(deleteById(row, () => true));
	assert.equal(calls.length, 3);
});
test("A successful deletion can have an empty response", async t => {
	const calls = simulate(t, conversation, 204);
	assert.deepEqual(await deleteById(row, () => true), { deleted: true });
	assert.equal(calls.length, 3);
});
test("A rejected deletion reports the server error without a second request", async t => {
	const calls = simulate(t, conversation, 403);
	const result = await deleteById(row, () => true);
	assert.equal(result.failed, true);
	assert.match(result.error, /403/);
	assert.equal(calls.length, 3);
});
test("Share links, ambiguous paths and another host cannot make direct requests", async t => {
	const calls = simulate(t);
	for (const url of [origin + "/share/" + id, origin + "/c/" + id + "%2fabc", "https://example.org/c/" + id]) {
		await deleteById({ ...row, url }, () => assert.fail());
	}
	assert.equal(calls.length, 0);
});

test("An interrupted tab waits for the download and checks its record before retrying", async () => {
	const item = { id: 33, fileSize: 315, startTime: "today", exists: true, state: "complete" };
	const search = async () => [item];
	const task = { capture: { verifiedMessages: 4 }, downloadStarted: true };
	task.transfer = Promise.resolve().then(() => { task.download = { id: 33, bytes: 315, startTime: "today" }; });
	assert.equal(await interruptedSave(task, search), "saved");
	for (const change of [{ fileSize: 314 }, { startTime: "yesterday" }, { exists: false }, { id: 34 }, { state: "in_progress" }]) {
		assert.equal(await interruptedSave(task, async () => [{ ...item, ...change }]), "unknown");
	}
	assert.equal(await interruptedSave({}, search), "retry");
	assert.equal(await interruptedSave({ retried: true }, search), "failed");
	assert.equal(await interruptedSave({ cancelled: true }, search), "finished");
	assert.equal(await interruptedSave({ downloadStarted: true }, search), "unknown");
	assert.equal(await interruptedSave({ downloadStarted: true, interrupted: true }, search), "retry");
});

test("Large images preserve all bytes and only byte-identical copies share storage", async () => {
	const pool = new Map(), win = { Blob: globalThis.Blob, FileReader: class {
		async readAsDataURL(blob) {
			assert.ok(blob.size <= 384 * 1024);
			this.result = "data:application/octet-stream;base64," + Buffer.from(await blob.arrayBuffer()).toString("base64");
			this.onload();
		}
	} };
	const data = Buffer.alloc(1000001, 237);
	const encode = () => encodeImage(new globalThis.Blob([data], { type: "image/png" }), win);
	const first = await shareImage(pool, await encode());
	assert.equal(await first.bytes.text(), "data:image/png;base64," + data.toString("base64"));
	assert.equal(await shareImage(pool, await encode()), first);
	data[data.length - 1]++;
	assert.notEqual(await shareImage(pool, await encode()), first);
});
