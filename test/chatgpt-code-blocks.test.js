// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { codeBlockStyle } from "../src/core/content/chatgpt-code-blocks.js";

const code = { localName: "code", matches: () => false, closest: () => null, textContent: "i  W" };
const style = { display: "block", fontStyle: "normal", fontWeight: "400", fontFamily: "sans-serif", whiteSpace: "pre" };

function archive() {
	const canvas = {
		measureText(letter) {
			// Only the first face keeps the borders and text at the same width.
			const fixed = this.font.includes("\"Column, Type\"");
			const lettersOnly = this.font.includes("Limited") && letter != "│";
			return { width: fixed || lettersOnly || letter == "i" ? 60 : 90 };
		}
	};
	return { doc: { createElement: () => ({ getContext: () => canvas }) } };
}

test("A misleading font name and a proportional fallback cannot displace the measured fixed-width face", () => {
	const fontFamily = "Misleading Mono, \"Column, Type\", sans-serif";
	const block = codeBlockStyle(code, { ...style, fontFamily }, undefined, archive());
	assert.equal(block.fontFamily, "\"Column, Type\", monospace");
});

test("A fixed-width font with mismatched box drawing characters is safe only for ordinary code", () => {
	const state = archive(), limited = { ...style, fontFamily: "Limited" };
	assert.equal(codeBlockStyle(code, limited, undefined, state).fontFamily, "Limited, monospace");
	const table = { ...code, textContent: "│ i │ W │" };
	assert.equal(codeBlockStyle(table, limited, undefined, state).fontFamily, "monospace");
});

test("Nested highlighting shares the code's font and wrapping even when a span overrides both", () => {
	const state = archive();
	const body = codeBlockStyle({ localName: "div", matches: () => true }, style, undefined, state);
	const wrapped = { ...style, fontFamily: "Limited", whiteSpace: "pre-wrap" };
	const block = codeBlockStyle(code, wrapped, body, state);
	const span = codeBlockStyle({ localName: "span" }, style, block, state);
	assert.deepEqual(span, { fontFamily: "Limited, monospace", whiteSpace: "pre-wrap" });
});

test("A missing measurement surface still leaves preformatted text readable", () => {
	const plain = { ...code, localName: "pre", querySelector: () => null };
	const state = { doc: { createElement: () => ({ getContext: () => null }) } };
	const block = codeBlockStyle(plain, { ...style, whiteSpace: "break-spaces" }, undefined, state);
	assert.deepEqual(block, { fontFamily: "monospace", whiteSpace: "break-spaces" });
});

test("An inline code fragment and a heading around a legacy code block keep their own styles", () => {
	const wrapper = { ...code, localName: "pre", querySelector: () => code };
	assert.equal(codeBlockStyle(wrapper, style), undefined);
	assert.equal(codeBlockStyle(code, { ...style, display: "inline" }), undefined);
});
