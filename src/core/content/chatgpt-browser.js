// SPDX-License-Identifier: AGPL-3.0-or-later
// The extension URL identifies the installed package even when the browser
// sends a different user agent string to a website.
const runtime = globalThis.browser?.runtime || globalThis.chrome?.runtime;
const extensionURL = runtime?.getURL?.("") || "";
export const isChrome = extensionURL.startsWith("chrome-extension:");
export const browserName = isChrome ? "Chrome" : extensionURL.startsWith("moz-extension:") ? "Firefox" : undefined;

// Chrome can supply edits from Developer Tools. Mark them as available
// again for each save, including automatic saves of the same tab.
export function updatedResourcesForSave(pageInfo) {
	if (isChrome) {
		const resources = pageInfo?.updatedResources || {};
		for (const resource of Object.values(resources)) {
			resource.retrieved = false;
		}
		return resources;
	}
}
