// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createPanelSession } from "../src/core/bg/batch-deletion.js";
import { interruptedSave } from "../src/core/bg/chatgpt-tasks.js";
import { shareImage } from "../src/core/content/chatgpt-archive.js";
import { encodeImage } from "../src/core/content/chatgpt-attachments.js";

const origin = "https://chatgpt.com";
const chats = [1, 2, 3, 4].map(number => {
	const id = "00000000-0000-4000-8000-00000000000" + number;
	return { title: "Same title", url: origin + (number == 1 ? "/g/g-p-example" : "") + "/c/" + id,
		status: "saved", run: { group: "original" } };
});

function openPanel() {
	const history = new Map();
	const panel = createPanelSession(async (item, result) => history.set(item.id.at(-1), result));
	panel.setEnabled(true);
	panel.launched("original");
	panel.setRows(chats);
	return { panel, history };
}

function simulate(t, reply, signIn = () => globalThis.Response.json({ accessToken: "synthetic", account: { id: "example" } })) {
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, options) => {
		calls.push([url, options]);
		if (url == origin + "/api/auth/session") {
			return signIn();
		}
		return reply(url.at(-1));
	});
	return calls;
}

test("Only successful saves from the same open panel qualify. The list alone grants no permission.", () => {
	const { panel } = openPanel();
	const first = chats[0];
	const rows = [first, { ...first, url: first.url.replace("/g/g-p-example", "") }, { ...chats[1], warnings: ["One icon"] },
		{ ...chats[2], run: { group: "other" } }, { ...chats[2], run: undefined }, { ...chats[2], run: { group: "original", archive: true } },
		...["archived", "batchRetry", "canceled", undefined].map(status => ({ ...chats[2], status })),
		...["https://example.org/c/1", origin + "/share/test", origin + "/c/1%2F2", origin + "/c/1/more"].map(url => ({ ...chats[2], url }))];
	assert.deepEqual(panel.targets(rows).map(item => item.url), [first.url, chats[1].url]);
	panel.setEnabled(false);
	assert.deepEqual(panel.targets(rows), []);
	panel.setEnabled(true);
	assert.equal(panel.targets(rows).length, 2);
	panel.close();
	panel.setEnabled(true);
	assert.deepEqual(panel.targets(rows), []);
	const reopened = createPanelSession();
	reopened.setRows(rows);
	reopened.setEnabled(true);
	assert.deepEqual(reopened.targets(rows), []);
});

test("One deletion per chat. Errors, timeouts and an empty successful response do not interrupt the queue.", async t => {
	const { panel, history } = openPanel();
	const calls = simulate(t, number => {
		if (number == 3) {
			throw new Error("The connection closed.");
		}
		return new globalThis.Response(null, { status: number == 2 ? 429 : number == 4 ? 204 : 200 });
	});
	const items = panel.targets(chats);
	await Promise.all([panel.start(items), panel.start(items)]);
	await panel.start(items);
	assert.deepEqual([...history], [["1", { state: "deleted" }], ["2", { state: "failed", status: 429 }],
		["3", { state: "unknown" }], ["4", { state: "deleted" }]]);
	assert.deepEqual(calls.map(([url, o]) => [url, o.method]), [
		[origin + "/api/auth/session", "GET"],
		...items.map(item => [origin + "/backend-api/conversation/id/" + item.id, "DELETE"])
	]);
	for (const [, request] of calls.slice(1)) {
		assert.equal(request.headers.Authorization, "Bearer synthetic");
		assert.equal(request.headers["ChatGPT-Account-ID"], "example");
		assert.equal(request.redirect, "error");
		assert.equal(request.body, undefined);
	}
});

test("An unavailable session fails only the current chat. The next request can sign in again.", async t => {
	const { panel, history } = openPanel();
	let attempts = 0;
	const calls = simulate(t, number => new globalThis.Response(null, { status: number == 2 ? 401 : 200 }),
		() => ++attempts == 1 ? new globalThis.Response(null, { status: 503 }) : globalThis.Response.json({ accessToken: "test" }));
	await panel.start(panel.targets(chats));
	assert.deepEqual([...history.values()].map(result => result.state), ["failed", "failed", "deleted", "deleted"]);
	assert.deepEqual(calls.filter(([, options]) => options.method == "DELETE").map(([url]) => url.at(-1)), ["2", "3", "4"]);
	assert.equal(attempts, 3);
});

test("A private panel without private cookies cannot use the ordinary profile", async t => {
	const results = [];
	const calls = simulate(t, () => assert.fail());
	const panel = createPanelSession((item, result) => results.push(result.state), false);
	panel.launched("original");
	panel.setRows(chats);
	panel.setEnabled(true);
	await panel.start(panel.targets(chats));
	assert.equal(calls.length, 0);
	assert.deepEqual(results, ["failed", "failed", "failed", "failed"]);
});

test("Closing while signing in sends no deletion, even after the session arrives", async t => {
	const { panel, history } = openPanel();
	const pending = Promise.withResolvers();
	const calls = simulate(t, () => assert.fail(), () => pending.promise);
	const done = panel.start(panel.targets(chats));
	panel.close();
	pending.resolve(globalThis.Response.json({ accessToken: "test" }));
	await done;
	assert.equal(calls.length, 1);
	assert.equal(history.size, 0);
});

for (const action of ["close", "cancel", "disable"]) {
	test("A request in progress can finish after " + action + " without starting the next one", async t => {
		const { panel, history } = openPanel();
		const pending = Promise.withResolvers(), sent = Promise.withResolvers();
		const calls = simulate(t, () => { sent.resolve(); return pending.promise; });
		const done = panel.start(panel.targets(chats));
		await sent.promise;
		assert.deepEqual([...history], [["1", { state: "unknown" }]]);
		if (action == "disable") {
			panel.setEnabled(false);
		} else {
			panel[action]();
		}
		pending.resolve(new globalThis.Response(null, { status: 204 }));
		await done;
		assert.equal(calls.length, 2);
		assert.deepEqual([...history], [["1", { state: "deleted" }]]);
	});
}

test("Pause and Resume affect pending requests. Replacing a listed chat invalidates an old selection.", async t => {
	const { panel, history } = openPanel();
	const first = Promise.withResolvers();
	simulate(t, number => {
		if (number == 1) {
			panel.pause(true);
			first.resolve();
		}
		return new globalThis.Response(null, { status: 204 });
	});
	const done = panel.start(panel.targets(chats));
	await first.promise;
	await new Promise(resolve => globalThis.setTimeout(resolve, 0));
	assert.equal(history.size, 1);
	panel.setRows([chats[0], { ...chats[1], run: { group: "new" } }, chats[2]]);
	panel.pause(false);
	await done;
	assert.deepEqual([...history.keys()], ["1", "3"]);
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
