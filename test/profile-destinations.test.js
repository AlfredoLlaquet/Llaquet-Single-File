import { existsSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { URL } from "node:url";

function storage(data) {
	return {
		async get(keys) {
			return globalThis.structuredClone(keys ? Object.fromEntries(keys.filter(key => key in data).map(key => [key, data[key]])) : data);
		},
		async set(values) {
			Object.assign(data, globalThis.structuredClone(values));
		},
		async remove(keys) {
			for (const key of keys) {
				delete data[key];
			}
		}
	};
}

function oldSettings() {
	return {
		authInfo: { expired: true },
		dropboxAuthInfo: { expired: true },
		profile___Default_Settings__: { saveToGDrive: true, forceWebAuthFlow: true, filenameTemplate: "my-page.html" },
		profile_pictures: { saveToDropbox: true, compressContent: true },
		profile_server: { saveToDropbox: false, saveWithWebDAV: true, webDAVURL: "https://example.org/" }
	};
}

const chrome = new URL("../.staging/chrome/", import.meta.url);
await test("Firefox", t => checkBuild(t, new URL("../", import.meta.url)));
if (existsSync(chrome)) {
	await test("Chrome", t => checkBuild(t, chrome));
}

async function checkBuild(t, root) {
	const local = oldSettings();
	const synchronized = oldSettings();
	globalThis.browser = {
		storage: { local: storage(local), sync: storage(synchronized) },
		tabs: { query: async () => [] }
	};
	const config = await import(new URL("src/core/bg/config.js", root));

	function checkProfiles(profiles) {
		for (const profile of Object.values(profiles)) {
			for (const key of ["saveToGDrive", "saveToDropbox", "forceWebAuthFlow"]) {
				assert.ok(!(key in profile), "Obsolete setting remains in profile: " + key);
			}
		}
		assert.equal(profiles[config.DEFAULT_PROFILE_NAME].filenameTemplate, "my-page.html");
		assert.equal(profiles.pictures.compressContent, true);
		assert.equal(profiles.server.saveWithWebDAV, true);
		assert.equal(profiles.server.webDAVURL, "https://example.org/");
	}

	await t.test("upgrading a local profile removes obsolete sign-ins and preserves the other destinations", async () => {
		checkProfiles(await config.getProfiles());
		assert.ok(!("authInfo" in local || "dropboxAuthInfo" in local));
		assert.ok("authInfo" in synchronized, "Disabled synchronization must leave remote preferences alone");
	});

	await t.test("importing old profiles and updating one cannot restore a retired destination", async () => {
		const settings = await config.onMessage({ method: "config.get" });
		settings.profiles.pictures.saveToDropbox = true;
		settings.profiles.server.saveToGDrive = true;
		await config.onMessage({ method: "config.importConfig", config: settings });
		checkProfiles(await config.getProfiles());
		await config.onMessage({ method: "config.updateProfile", profileName: "pictures", profile: { saveToGDrive: true } });
		checkProfiles(await config.getProfiles());
	});

	await t.test("enabling synchronization cleans old sign-ins and profiles from the synchronized settings", async () => {
		synchronized.rules = [];
		await config.onMessage({ method: "config.enableSync" });
		checkProfiles(await config.getProfiles());
		assert.ok(!("authInfo" in synchronized || "dropboxAuthInfo" in synchronized));
	});

	if (root === chrome) {
		await t.test("waking the Chrome worker leaves unchanged profiles in synchronized storage alone", async () => {
			const writes = [];
			globalThis.browser.storage.sync.set = async values => writes.push(...Object.keys(values));
			const restarted = await import(new URL("src/core/bg/config.js?restart", root));
			checkProfiles(await restarted.getProfiles());
			assert.deepEqual(writes, []);
		});
	}
}
