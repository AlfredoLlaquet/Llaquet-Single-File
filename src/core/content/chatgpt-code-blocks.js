// SPDX-License-Identifier: AGPL-3.0-or-later

// Firefox can report a font that only the live page knows how to load.
// Check one family at a time against a proportional fallback. Leaving a
// proportional family in the saved list can break every column offline.
function fixedWidthFamily(state, style, hasBorders) {
	const key = [style.fontStyle, style.fontWeight, style.fontFamily, hasBorders].join("\n");
	state.codeFonts ||= new Map();
	if (!state.codeFonts.has(key)) {
		let family;
		try {
			// A quoted family name can contain a comma.
			for (const name of fontFamilies(style.fontFamily)) {
				if (name.toLowerCase() == "monospace") {
					family = "monospace";
					break;
				}
				const measure = state.codeMeasure ||= state.doc.createElement("canvas").getContext("2d");
				// An invalid font assignment leaves the previous canvas font in effect.
				measure.font = "100px sans-serif";
				measure.font = style.fontStyle + " " + style.fontWeight + " 100px " + name + ", sans-serif";
				const width = measure.measureText("i").width;
				const sample = hasBorders ? "W0 .│─┌┼" : "W0 .";
				if (width > 0 && Array.from(sample).every(letter => Math.abs(measure.measureText(letter).width - width) < 0.01)) {
					family = name + ", monospace";
					break;
				}
			}
		} catch { /* Firefox's default fixed-width font also works without a canvas. */ }
		state.codeFonts.set(key, family);
	}
	return state.codeFonts.get(key);
}

export function fontFamilies(list) {
	return (list.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?:\\.|[^,"'\\])+/g) || []).map(name => name.trim()).filter(Boolean);
}

export function codeBlockStyle(source, style, parent, state) {
	const code = source.localName == "code";
	if (parent && !code) {
		// Syntax highlighting can add several levels of spans with their own
		// declarations. All of them need the same column width and line breaks.
		return parent;
	}
	const body = source.matches("[data-code-block-source]:not([data-code-block-source='false']),.chatgpt-code-scrollport");
	const blockCode = code && (parent || style.display == "block" || source.closest("pre,[data-code-block]"));
	// Older layouts put a heading and buttons inside the pre, above the code.
	const plain = source.localName == "pre" && !source.querySelector("code,[data-code-block-source]");
	if (!body && !blockCode && !plain) {
		return;
	}
	const hasBorders = /[\u2500-\u257f]/.test(source.textContent);
	return {
		fontFamily: fixedWidthFamily(state, style, hasBorders) || parent?.fontFamily || "monospace",
		whiteSpace: ["pre", "pre-wrap", "break-spaces"].includes(style.whiteSpace) ? style.whiteSpace : parent?.whiteSpace || "pre"
	};
}
