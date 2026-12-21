import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";

await test("Firefox", t => checkBuild(t, new URL("../", import.meta.url)));
const chrome = new URL("../.staging/chrome/", import.meta.url);
if (existsSync(chrome)) {
	await test("Chrome", t => checkBuild(t, chrome));
}

async function checkBuild(t, root) {
	await t.test("the fork never requests permission to sign in to a storage service", () => {
		const manifest = JSON.parse(readFileSync(new URL("manifest.json", root), "utf8"));
		assert.ok(!manifest.oauth2);
		for (const permission of [...manifest.permissions, ...manifest.optional_permissions]) {
			assert.doesNotMatch(permission, /^identity(?:\.|$)/i);
		}
	});

	await t.test("Google Drive and Dropbox clients, controls and authorization code stay out of the build", () => {
		// Legacy profile cleanup still needs the old key names. SingleFile's capture engine
		// also lists those names among the settings it keeps out of a saved page.
		const serviceCode = /(?:GDRIVE|DROPBOX)_CLIENT|apps\.googleusercontent\.com|accounts\.google\.com\/o\/oauth|oauth2\.googleapis\.com|googleapis\.com\/(?:upload\/|auth\/)?drive|dropbox(?:api)?\.com|Dropbox-API-Arg|launchWebAuthFlow|\.identity\.(?:getAuthToken|getRedirectURL)/i;
		const serviceOptions = /saveToGDrive|saveToDropbox|forceWebAuthFlow|dropboxAuthInfo|Google Drive|Dropbox/i;
		const directories = ["src", "_locales"];
		// The corresponding source ZIP only acquires lib/ once Rollup has run.
		if (existsSync(new URL("lib/", root))) {
			directories.push("lib");
		}
		for (const directory of directories) {
			for (const file of readdirSync(new URL(directory, root), { recursive: true })) {
				const path = directory + "/" + file;
				assert.doesNotMatch(path, /\/(?:gdrive|dropbox)(?:\/|\.|$)/i);
				if (!/\.(?:m?js|html|json|css)$/.test(file)) {
					continue;
				}
				let content = readFileSync(new URL(path, root), "utf8");
				assert.ok(!serviceCode.test(content), "Found storage service authorization or upload code in " + path);
				if (path == "src/core/bg/config.js" || path == "lib/single-file-extension-background.js") {
					content = content.replace(/delete \w+\.(?:saveToGDrive|saveToDropbox|forceWebAuthFlow)|"dropboxAuthInfo"/g, "");
				} else if (directory == "lib") {
					content = content.replace(/"saveToGDrive","saveToDropbox","saveWithCompanion","forceWebAuthFlow"/g, "");
				}
				assert.ok(!serviceOptions.test(content), "Found a removed destination in " + path);
			}
		}
	});
}
