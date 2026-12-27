// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";

// Record the options passed to each browser without making a network request.
const requests = [], replies = [];
let handleMessage;
globalThis.browser = {
	runtime: { onMessage: { addListener(listener) { handleMessage = listener; } } },
	tabs: { async sendMessage(id, message) { replies.push([id, message.status]); } }
};

async function request(tab, anonymous = false) {
	await handleMessage({ method: "singlefile.fetch", url: "https://example.org/picture.png", anonymous }, { tab });
	assert.deepEqual(replies.shift(), [tab.id, 200]);
	assert.equal(requests.length, 1);
	return requests.shift();
}

test("Firefox keeps private and container requests separate from the ordinary cookie store", async () => {
	globalThis.XMLHttpRequest = class {
		static DONE = 4;
		constructor(options) {
			this.anonymous = options.mozAnon;
		}
		open() {}
		getAllResponseHeaders() { return "Content-Type: image/png"; }
		send() {
			requests.push([this.anonymous, Boolean(this.withCredentials)]);
			this.status = 200;
			this.response = new ArrayBuffer(1);
			this.readyState = 4;
			this.onreadystatechange();
		}
	};
	await import("../src/lib/single-file/fetch/bg/fetch.js");
	const tab = { id: 1, cookieStoreId: "firefox-default" };
	assert.deepEqual(await request(tab), [false, true]);
	assert.deepEqual(await request(tab, true), [true, false]);
	assert.deepEqual(await request({ ...tab, incognito: true }), [true, false]);
	assert.deepEqual(await request({ ...tab, cookieStoreId: "firefox-container-1" }), [true, false]);
});

test("Chrome omits cookies in private tabs and for anonymous requests", async t => {
	t.mock.method(globalThis, "fetch", async (url, options) => {
		requests.push(options.credentials);
		return new globalThis.Response("Test image");
	});
	await import("../chrome/src/lib/single-file/fetch/bg/fetch.js");
	assert.equal(await request({ id: 2 }), undefined);
	assert.equal(await request({ id: 2 }, true), "omit");
	assert.equal(await request({ id: 2, incognito: true }), "omit");
});
