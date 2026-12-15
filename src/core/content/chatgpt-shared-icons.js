// SPDX-License-Identifier: AGPL-3.0-or-later
// Save the paths of repeated icons once. Each occurrence keeps its own
// SVG element, including its dimensions, colors and accessibility attributes.
const SVG = "http://www.w3.org/2000/svg";
const drawings = new WeakSet();

// Only the live page knows the displayed size and the difference between
// an icon, a visualization and part of a formula. Remember that decision.
export function rememberIconDrawing(target) {
	drawings.add(target);
}

function simpleDrawing(icon) {
	if (!icon.childElementCount || icon.textContent.trim()) {
		return false;
	}
	for (const shape of icon.querySelectorAll("*")) {
		if (shape.namespaceURI != SVG || !shape.matches("g,path,circle,ellipse,line,polygon,polyline,rect")) {
			return false;
		}
		// In particular, keep any names, links, gradients, masks and identifiers
		// on the original drawing. Other parts of the page may depend on them.
		for (const { name, value } of shape.attributes) {
			if (!/^(class|transform|d|points|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|width|height|opacity|fill|fill-rule|fill-opacity|clip-rule|stroke|stroke-width|stroke-opacity|stroke-linecap|stroke-linejoin)$/.test(name) ||
				/url\s*\(/i.test(value)) {
				return false;
			}
		}
	}
	return true;
}

export function shareRepeatedIcons(archive) {
	// Wait for the collector to choose the final copy of each message. An
	// earlier copy could disappear along with the definition other icons use.
	const copies = new Map();
	for (const icon of archive.querySelectorAll("svg")) {
		if (drawings.has(icon) && simpleDrawing(icon)) {
			// The generated classes include the resolved appearance of each shape.
			const drawing = icon.innerHTML;
			if (!copies.has(drawing)) {
				copies.set(drawing, []);
			}
			copies.get(drawing).push(icon);
		}
	}
	let index = 0;
	for (const [drawing, icons] of copies) {
		if (icons.length < 2) {
			continue;
		}
		const definitions = archive.createElementNS(SVG, "defs");
		const group = archive.createElementNS(SVG, "g");
		do {
			group.id = "chatgpt-drawing-" + ++index;
		} while (archive.getElementById(group.id));
		definitions.append(group);
		const reference = archive.createElementNS(SVG, "use");
		reference.setAttribute("href", "#" + group.id);
		// Two short paths can take less space than a definition and two references.
		if (drawing.length * (icons.length - 1) <= definitions.outerHTML.length + reference.outerHTML.length * icons.length) {
			continue;
		}
		const [first] = icons;
		while (first.firstChild) {
			group.append(first.firstChild);
		}
		first.append(definitions, reference);
		for (const icon of icons.slice(1)) {
			icon.replaceChildren(reference.cloneNode(false));
		}
	}
}
