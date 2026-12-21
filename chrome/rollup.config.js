// SPDX-License-Identifier: AGPL-3.0-or-later
// Run from the assembled Chrome source directory. Compile the same collector,
// editor and SingleFile engine as Firefox, with the Chrome entry points.
import terser from "@rollup/plugin-terser";
import resolve from "@rollup/plugin-node-resolve";
import shared from "../rollup.config.js";

const bundles = shared.filter(bundle => !bundle.input.includes("src/lib/web-stream/index.js"));
const core = bundles.find(bundle => bundle.input.includes("src/index.js"));
core.output[0].format = "iife";
bundles.push({
	input: ["src/core/bg/offscreen-document.js"],
	output: [{
		file: "lib/single-file-extension-offscreen-document.js",
		format: "iife",
		plugins: [terser()]
	}],
	plugins: [resolve()]
});
export default bundles;
