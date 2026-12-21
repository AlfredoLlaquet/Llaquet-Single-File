// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { drawingKind, isSvgIcon, isVisualizationSvg, svgHasDrawing } from "../src/core/content/chatgpt-visualizations.js";

function drawing(width, height, currentSrc = "", reference = false) {
	return {
		localName: currentSrc ? "img" : "svg",
		currentSrc,
		closest: selector => reference && selector.includes("favicon") ? {} : null,
		getBoundingClientRect: () => ({ width, height }),
		getClientRects: () => [{}],
		checkVisibility: () => true
	};
}

test("A visualization needs 96 CSS pixels on one side and 36 on the other, in either orientation", () => {
	for (const [width, height] of [[96, 36], [36, 96], [280, 76], [400, 600]]) {
		const svg = drawing(width, height);
		assert.equal(isVisualizationSvg(svg), true);
		assert.equal(isSvgIcon(svg), false);
	}
	for (const [width, height] of [[95.9, 36], [36, 95.9], [96, 35.9], [35.9, 96], [64, 64], [800, 12]]) {
		const svg = drawing(width, height);
		assert.equal(isVisualizationSvg(svg), false);
		assert.equal(isSvgIcon(svg), true);
	}
});

test("An SVG can be a file or a data URL. A raster image stays an image at every size", () => {
	for (const address of ["https://example.org/MAP.SVG?theme=light#water", "data:image/svg+xml;charset=utf-8,%3Csvg%3E"]) {
		assert.equal(isVisualizationSvg(drawing(100, 300, address)), true);
		assert.equal(isSvgIcon(drawing(20, 20, address)), true);
	}
	for (const address of ["map.jpg", "map.png?alt=map.svg", "tile.webp", "data:image/png;base64,AAAA"]) {
		assert.equal(isVisualizationSvg(drawing(1200, 960, address)), false);
		assert.equal(isSvgIcon(drawing(12, 12, address)), false);
	}
});

test("An unavailable SVG keeps its intended size even when Firefox measures the alternative text", () => {
	const node = drawing(143, 23, "missing.svg");
	node.naturalWidth = 0;
	const style = { width: "120px", height: "48px" };
	node.ownerDocument = { defaultView: { getComputedStyle: () => style } };
	assert.equal(isVisualizationSvg(node), true);
	assert.equal(isSvgIcon(node), false);
	style.width = "20px";
	assert.equal(isSvgIcon(node), true);
	node.naturalWidth = 120;
	node.getBoundingClientRect = () => ({ width: 120, height: 48 });
	assert.equal(isVisualizationSvg(node), true);
});

test("Chrome measures a missing SVG once per layout, even when it reports the size of the alternative text", () => {
	const node = drawing(86.546875, 22, "missing-tides.svg");
	const attributes = { width: "120", height: "48", class: "tides", src: node.currentSrc };
	const measured = { width: 120, height: 48 };
	const view = { innerWidth: 1280, innerHeight: 760 };
	let inserted = 0, removed = 0;
	node.alt = "Tide chart";
	node.complete = true;
	node.naturalWidth = 0;
	node.getAttribute = name => attributes[name] ?? null;
	node.computedStyleMap = () => new Map([["width", { value: "auto" }]]);
	node.ownerDocument = {
		defaultView: view,
		createElement(name) {
			assert.equal(name, "img");
			return {
				style: { setProperty: (...args) => assert.deepEqual(args, ["visibility", "hidden", "important"]) },
				setAttribute(name, value) { this[name] = value; },
				getBoundingClientRect: () => ({ ...measured }),
				remove() { removed++; }
			};
		}
	};
	node.before = image => {
		inserted++;
		assert.equal(image.src, undefined);
		assert.equal(image.alt, "");
		assert.equal(image.width, attributes.width);
		assert.equal(image.height, attributes.height);
		assert.equal(image.class, attributes.class);
	};
	assert.equal(isVisualizationSvg(node), true);
	assert.equal(isSvgIcon(node), false);
	assert.equal(inserted, 1);
	attributes.class = "small";
	measured.width = measured.height = 20;
	assert.equal(isSvgIcon(node), true);
	view.innerWidth = 640;
	measured.width = 36;
	measured.height = 96;
	assert.equal(isVisualizationSvg(node), true);
	attributes.width = "35";
	measured.width = 35;
	assert.equal(isSvgIcon(node), true);
	node.currentSrc = "unscaled.svg";
	measured.width = measured.height = 0;
	assert.equal(isSvgIcon(node), true);
	assert.equal(inserted, 5);
	assert.equal(removed, inserted);
	assert.equal(node.alt, "Tide chart");
});

test("Judge a frame by its displayed contents, even if a citation contains a very large icon", () => {
	const shapes = [];
	const frame = { querySelectorAll: () => shapes };
	assert.equal(drawingKind(frame), undefined);
	shapes.push(drawing(440, 300, "", true), drawing(240, 100, "logo.png", true), drawing(48, 48));
	assert.equal(drawingKind(frame), "icon");
	shapes.push(drawing(200, 200, "tree.jpg"));
	assert.equal(drawingKind(frame), "image");
	shapes.push({ ...drawing(200, 200), checkVisibility: () => false });
	assert.equal(drawingKind(frame), "image");
	shapes.push(drawing(36, 96));
	assert.equal(drawingKind(frame), "visualization");
});

test("A definition or title alone cannot make an empty SVG ready", () => {
	const parts = [];
	const svg = { querySelectorAll: () => parts };
	assert.equal(svgHasDrawing(svg), false);
	parts.push({ closest: selector => selector.includes("defs") ? {} : null });
	assert.equal(svgHasDrawing(svg), false);
	parts.push({ closest: () => null });
	assert.equal(svgHasDrawing(svg), true);
});
