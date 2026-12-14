// SPDX-License-Identifier: AGPL-3.0-or-later
// Llaquetian Get Single File, 2026-12-01.
/* global URL */

import { blobDataURL, copyUserAttachments, imageURL, readImage, readImageData } from "./chatgpt-attachments.js";
import { codeBlockStyle, fontFamilies } from "./chatgpt-code-blocks.js";
import { CONTROL, controlKind, isActionArea, staticControl } from "./chatgpt-controls.js";
import { generatedImageStatus, generatedImageTile, REPLY_IMAGE_COMPONENT, REPLY_IMAGE_COVER } from "./chatgpt-generated-images.js";
import { nativeVisualization, visualizationMarker } from "./chatgpt-visualizations.js";

async function inlineBlob(url, doc, image, signal, mediaError) {
	try {
		const deadline = doc.defaultView.AbortSignal.timeout(8000);
		const response = await doc.defaultView.fetch(url, { signal: signal ? doc.defaultView.AbortSignal.any([signal, deadline]) : deadline });
		if (!response.ok) {
			throw new Error("Image is unavailable");
		}
		return await blobDataURL(await response.blob(), doc.defaultView);
	} catch (error) {
		signal?.throwIfAborted();
		await mediaError?.("Firefox could not read a temporary image URL. The extension will try its displayed pixels.", url, error);
		// In Firefox a content script can sometimes draw a same-origin image even when it cannot read its blob.
		const canvas = doc.createElement("canvas");
		canvas.width = image.naturalWidth;
		canvas.height = image.naturalHeight;
		if (canvas.width && canvas.height) {
			try {
				canvas.getContext("2d").drawImage(image, 0, 0);
				return canvas.toDataURL();
			} catch (error) {
				await mediaError?.("Firefox could not copy the displayed pixels from a temporary image.", url, error);
			}
		}
		return url;
	}
}

const MEDIA = "img[src],picture img,video,audio,math,svg,canvas";
const DISCARD = [
	"script", "style", "link", "meta", "base", "template", "noscript", "object", "embed", "iframe", "frame",
	REPLY_IMAGE_COVER, "input[type='hidden']", "dialog:not([open])", "animate", "set", "animateMotion", "animateTransform",
	"[hidden]", "[data-message-attribution]", ":is(h1,h2,h3,h4,h5,h6)[data-conversation-role]", ".sr-only:not(.katex-mathml)"
].join(",");
const DIVIDER = "hr,[role='separator']:empty,[data-d-component='divider'],[data-w-component='divider']";
const STATIC_MEDIA = "img,video,audio,canvas,math,svg[role='img'],svg[aria-label]";
const ACTION_AREA = "[data-chatgpt-actions]";
const CITATION_PILL = "[data-testid='webpage-citation-pill']";
const SVG = "http://www.w3.org/2000/svg";
const ARCHIVES = new WeakMap();

// Firefox resolves app classes, inherited variables, media/container queries and the active theme
// while the turn is still mounted. Store one rule for identical appearances across the transcript.
const TEXT = [
	"color", "font-family", "font-size", "font-weight", "font-style", "font-stretch", "font-variant",
	"font-feature-settings", "font-variation-settings", "line-height", "letter-spacing", "word-spacing",
	"direction", "text-align", "text-indent", "text-transform", "text-decoration", "text-underline-offset",
	"white-space", "overflow-wrap", "word-break", "tab-size", "vertical-align"
];
const BOX = [
	"display", "box-sizing", "background-color", "background-image", "background-clip", "border-top", "border-right", "border-bottom",
	"border-left", "border-radius", "corner-shape", "box-shadow", "padding", "margin-top", "margin-bottom", "min-width", "max-width",
	"opacity", "overflow-x", "overflow-y", "list-style-type", "list-style-position", "unicode-bidi"
];
const FLEX = ["flex-flow", "justify-content", "align-items", "align-content", "gap"];
const ITEM = ["align-self", "justify-self", "flex", "order"];
const TABLE = ["border-collapse", "border-spacing", "table-layout", "caption-side", "empty-cells"];
const VECTOR = ["fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset", "text-anchor", "dominant-baseline", "stop-color", "stop-opacity", "flood-color", "flood-opacity", "paint-order", "vector-effect"];
const SVG_PAINT = ["fill", "stroke", "filter", "clip-path", "mask-image", "marker-start", "marker-mid", "marker-end"];
const DIMENSIONS = ["width", "height", "object-fit", "object-position", "aspect-ratio"];
const MATH_LAYOUT = ["position", "inset", "width", "height", "min-height", "clip", "clip-path", "transform", "transform-origin", "border-color"];

function safeCSS(value) {
	// CSS strings can legitimately contain a less-than sign. It must not end the serialized HTML style element.
	return value.replaceAll("<", "\\3c ");
}

function addProperties(properties, style, names) {
	for (const name of names) {
		const value = style.getPropertyValue(name);
		// In particular exclude external images, masks, list markers and URL-valued SVG paints.
		// Message images and actual font resources have dedicated handling.
		if (value && !/url\s*\(/i.test(value)) {
			properties.set(name, value);
		}
	}
}

function ruleClass(state, declarations, suffix = "") {
	const key = suffix + declarations;
	let name = state.classes.get(key);
	if (!name) {
		name = "lg-" + (state.classes.size + 1);
		state.classes.set(key, name);
		state.sheet.append("." + name + suffix + "{" + safeCSS(declarations) + "}\n");
	}
	return name;
}

function cssText(properties) {
	return Array.from(properties, ([name, value]) => name + ":" + value + ";").join("");
}

function fontName(value) {
	return value.trim().replace(/^["']|["']$/g, "").toLowerCase();
}

function stylesheetResources(doc) {
	const fonts = new Map(), selectors = new Map(), visited = new Set();
	const win = doc.defaultView;
	const activeMedia = media => !media?.length || win.matchMedia(media.mediaText).matches;
	let unreadable = false;
	function read(sheet) {
		if (!sheet || visited.has(sheet) || sheet.disabled || !activeMedia(sheet.media)) {
			return;
		}
		visited.add(sheet);
		try {
			visitRules(sheet.cssRules);
		} catch { unreadable = true; }
	}
	function visitRules(rules) {
		for (const rule of rules) {
			if (rule.type == 1) { // Resolved CSSOM turns these intrinsic sizes into pixels.
				const width = rule.style.width || rule.style.inlineSize;
				if (["fit-content", "max-content", "min-content"].includes(width) && !/::|&/.test(rule.selectorText)) {
					if (!selectors.has(width)) {
						selectors.set(width, []);
					}
					selectors.get(width).push(rule.selectorText);
				}
			} else if (rule.type == 5) { // CSSRule.FONT_FACE_RULE
				const family = fontName(rule.style.getPropertyValue("font-family"));
				if (!fonts.has(family)) {
					fonts.set(family, []);
				}
				fonts.get(family).push(rule);
			} else if (rule.type == 3) { // CSSRule.IMPORT_RULE
				if (activeMedia(rule.media) && (!rule.supportsText || win.CSS.supports(rule.supportsText))) {
					read(rule.styleSheet);
				}
			} else if ((rule.type == 4 && activeMedia(rule.media)) || (rule.type == 12 && win.CSS.supports(rule.conditionText)) ||
				rule.constructor.name == "CSSLayerBlockRule") {
				// Element-specific @container and @scope rules cannot be evaluated against the whole document.
				visitRules(rule.cssRules);
			}
		}
	}
	for (const sheet of [...doc.styleSheets, ...(doc.adoptedStyleSheets || [])]) {
		read(sheet);
	}
	return { fonts, unreadable, intrinsicWidths: Array.from(selectors, ([width, list]) => [width, list.join(",")]) };
}

function includeFonts(state, families) {
	if (!state.fonts.size) {
		return;
	}
	for (const value of fontFamilies(families)) {
		const family = fontName(value), rules = state.fonts.get(family);
		if (!rules) {
			continue;
		}
		state.fonts.delete(family);
		for (const rule of rules) {
			const declarations = new Map();
			addProperties(declarations, rule.style, ["font-family", "font-style", "font-weight", "font-stretch", "unicode-range",
				"font-feature-settings", "font-variation-settings", "ascent-override", "descent-override", "line-gap-override", "size-adjust"]);
			try {
				const src = rule.style.getPropertyValue("src").replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']+))\s*\)/gi, (match, a, b, c) => {
					const url = new URL(a || b || c, rule.parentStyleSheet.href || state.doc.baseURI);
					if (!["https:", "http:"].includes(url.protocol) && !/^data:(font\/|application\/(?:font-|x-font-|vnd\.ms-fontobject|octet-stream))/i.test(url.href)) {
						throw new Error();
					}
					return "url(" + JSON.stringify(url.href) + ")";
				});
				if (src) {
					declarations.set("src", src);
					state.sheet.append("@font-face{" + safeCSS(cssText(declarations)) + "}\n");
				}
			} catch { /* An unreadable face falls back to the remaining families in the captured font stack. */ }
		}
	}
}

function transparent(value) {
	return !value || value == "transparent" || /rgba\([^)]*,\s*0(?:\.0+)?\)$/.test(value);
}

function sizeContainer(style) {
	return /(^|\s)(inline-size|size)(\s|$)/.test(style.getPropertyValue("container-type"));
}

function mainQueryRegion(surface, win) {
	for (let region = surface; region; region = region.parentElement) {
		const style = win.getComputedStyle(region);
		if (sizeContainer(style) && style.getPropertyValue("container-name").split(/\s+/).includes("main")) {
			return region;
		}
	}
}

export function newArchive(doc, first, { imageByteLimit = Infinity, linkBlockedImages = false } = {}) {
	const archive = doc.implementation.createHTMLDocument(doc.title || "ChatGPT conversation");
	archive.documentElement.lang = doc.documentElement.lang || "en";
	const base = archive.createElement("base");
	base.href = doc.baseURI;
	const charset = archive.createElement("meta");
	charset.setAttribute("charset", "utf-8");
	const viewport = archive.createElement("meta");
	viewport.name = "viewport";
	viewport.content = "width=device-width, initial-scale=1";
	const sheet = archive.createElement("style");
	archive.head.prepend(charset, base, viewport);
	archive.head.append(sheet);
	const state = { doc, sheet, classes: new Map(), attachmentData: new Map(), ...stylesheetResources(doc),
		imageByteLimit, linkBlockedImages, citationIcons: new Map(), iconQueue: { available: 4, waiting: [] }, citationCopies: new WeakMap() };
	ARCHIVES.set(archive, state);
	const win = doc.defaultView;
	const surface = first?.closest("main,[role='main']") || doc.querySelector("main,[role='main']") || doc.body;
	state.mainRegion = mainQueryRegion(surface, win);
	let background;
	for (let element = first?.parentElement || surface; element; element = element.parentElement) {
		const color = win.getComputedStyle(element).backgroundColor;
		if (!transparent(color)) {
			background = color;
			break;
		}
	}
	const style = win.getComputedStyle(surface), root = win.getComputedStyle(doc.documentElement);
	const properties = new Map();
	addProperties(properties, style, TEXT);
	properties.set("background-color", background || "Canvas");
	properties.set("margin", "0");
	properties.set("color-scheme", style.colorScheme);
	sheet.append("html{font-size:" + safeCSS(root.fontSize) + ";color-scheme:" + safeCSS(style.colorScheme) + "}\n" +
		"body{" + safeCSS(cssText(properties)) + "}\n" +
		"body>article{display:flow-root;margin:0;padding:0;border:0;min-width:0}\n" +
		"[data-chatgpt-attachments]{display:flex;flex-direction:column;align-items:flex-end;gap:.5rem;margin-block:.5rem}\n" +
		"[data-chatgpt-attachments]>div{max-width:100%;min-width:0;overflow-wrap:anywhere}\n" +
		"[data-chatgpt-attachments] img{display:block;width:auto;max-width:100%;height:auto;object-fit:contain}\n" +
		"footer[data-capture-warnings]{box-sizing:border-box;max-width:min(46rem,calc(100% - 2rem));margin:2rem auto;" +
		"padding-block-start:1rem;border-block-start:1px solid color-mix(in srgb,currentColor 32%,transparent);overflow-wrap:anywhere}\n");
	includeFonts(state, style.fontFamily);
	return archive;
}

// Count time spent waiting for another read against the same deadline. A page
// with many unavailable icons must not add another wait for every message.
async function optionalIcon(doc, url, signal, maximumBytes, queue) {
	const win = doc.defaultView, deadline = win.AbortSignal.timeout(1500);
	const attempt = signal ? win.AbortSignal.any([signal, deadline]) : deadline;
	if (queue) {
		if (queue.available) {
			queue.available--;
		} else {
			await new Promise(resolve => queue.waiting.push(resolve));
		}
	}
	let onAbort;
	try {
		if (attempt.aborted) {
			return;
		}
		// Aborting fetch also stops a response body. Decoding the image and reading
		// the bytes into a data URL are separate operations and can outlast the fetch.
		const expired = new Promise(resolve => {
			onAbort = () => resolve();
			attempt.addEventListener("abort", onAbort, { once: true });
		});
		return await Promise.race([expired, readImageData(doc, url, "", { signal: attempt, cache: "force-cache", maximumBytes })]);
	} catch { /* The conversation remains readable without the icon. */ }
	finally {
		if (onAbort) {
			attempt.removeEventListener("abort", onAbort);
		}
		if (queue?.waiting.length) {
			queue.waiting.shift()();
		} else if (queue) {
			queue.available++;
		}
	}
}

// Read the page's declared tab icons while the conversation is being collected.
// SingleFile otherwise guesses /favicon.ico for a freshly constructed document.
export async function copyTabIcon(doc, archive, signal, maximumBytes) {
	const win = doc.defaultView, candidates = new Set();
	for (const link of doc.head?.querySelectorAll("link[rel~='icon' i][href]") || []) {
		const url = imageURL(link.getAttribute("href").trim(), link.baseURI);
		if (url && (!link.media || win.matchMedia(link.media).matches)) {
			candidates.add(url);
		}
	}
	const deadline = win.AbortSignal.timeout(3500);
	const budget = signal ? win.AbortSignal.any([signal, deadline]) : deadline;
	for (const url of candidates) {
		if (budget.aborted) {
			break;
		}
		const data = await optionalIcon(doc, url, budget, maximumBytes);
		if (data && !budget.aborted) {
			const icon = archive.createElement("link");
			icon.rel = "icon";
			icon.href = data;
			archive.head.append(icon);
			return true;
		}
	}
	return false;
}

function isCitationIcon(source, url, citation, insideControl) {
	if (!(citation || insideControl) || source.closest(REPLY_IMAGE_COMPONENT) || generatedImageTile(source)) {
		return false;
	}
	// A picture with its own description can be part of the citation itself.
	if (source.alt.trim() && !source.matches("[role='presentation'],[role='none'],[aria-hidden='true']")) {
		return false;
	}
	if (citation && source.closest(CITATION_PILL)?.textContent.trim()) {
		return true;
	}
	// Some citations are ordinary buttons. Require both the small decorative
	// image's markup and the icon service's address. A reply can illustrate
	// a point with the same image, and its failure still merits a report.
	if (!source.matches("[role='presentation'] > img[draggable='false']") || !source.closest(CONTROL)?.textContent.trim()) {
		return false;
	}
	const address = new URL(url);
	return address.pathname == "/s2/favicons" && (address.searchParams.has("domain") || address.searchParams.has("domain_url"));
}

function queueCitationIcon(source, target, url, { state, signal }) {
	const { doc, citationIcons, iconQueue, citationCopies, imageByteLimit } = state;
	const embedded = url.startsWith("data:image/");
	if (embedded && imageByteLimit == Infinity && source.complete && source.naturalWidth && source.currentSrc == url) {
		return; // Firefox has already decoded these bytes. There is no size limit to check.
	}
	// Start at most four downloads at once while the collector continues scrolling.
	// Each address gets one attempt per save, even across repeated citations.
	if (!citationIcons.has(url)) {
		citationIcons.set(url, optionalIcon(doc, url, signal, imageByteLimit, embedded ? undefined : iconQueue));
	}
	citationCopies.set(target, citationIcons.get(url));
}

// Only change the copies that made it into the final transcript. SingleFile
// will still fetch an ordinary picture at the same address independently.
export async function finishCitationIcons(archive) {
	const { citationIcons, citationCopies } = ARCHIVES.get(archive);
	if (!citationIcons.size) {
		return;
	}
	for (const image of archive.querySelectorAll("img")) {
		const read = citationCopies.get(image);
		if (read) {
			const data = await read;
			if (data) {
				image.src = data;
			} else {
				image.remove();
			}
		}
	}
}

function getStyle(source, context) {
	let value = context.styles.get(source);
	if (!value) {
		value = context.win.getComputedStyle(source);
		context.styles.set(source, value);
	}
	return value;
}

function inlineMargins(properties, style, source) {
	const left = style.marginLeft, right = style.marginRight;
	// Resolved CSSOM exposes auto block margins as used pixels. A centered constrained column
	// must be able to shrink and center again when its archived file is reopened at another width.
	const centered = style.maxWidth != "none" && left == right && (parseFloat(left) > 0 ||
		(source.parentElement && Math.abs(source.getBoundingClientRect().width - source.parentElement.clientWidth) < 1));
	properties.set("margin-left", centered ? "auto" : left);
	properties.set("margin-right", centered ? "auto" : right);
	// ChatGPT adds a real margin between components in a row with automatic spacing.
	if (!centered && style.maxWidth != "none" && (parseFloat(left) > 0) != (parseFloat(right) > 0) &&
		!source.parentElement?.matches("[data-d-auto-spacing],[data-w-auto-spacing]")) {
		properties.set(parseFloat(left) > 0 ? "margin-left" : "margin-right", "auto");
	}
}

function layoutParent(source, context) {
	let parent = source.parentElement;
	while (parent && getStyle(parent, context).display == "contents") {
		parent = parent.parentElement;
	}
	return parent;
}

function contentWidth(parent, context) {
	if (!parent) {
		return 0;
	}
	const css = getStyle(parent, context);
	return parent.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
}

function preserveTableRegion(table, context) {
	// This site layout can query the wide app shell or an intervening reading-lane container.
	// Its scrolling region and table minimum have to follow that same relationship offline.
	if (!context.state.mainRegion || !((table.getAttribute("class") || "").includes("--thread-content-width") ||
		table.style?.minWidth.includes("--thread-content-width"))) {
		return;
	}
	const wrapper = table.parentElement, scroll = wrapper?.parentElement, lane = scroll?.parentElement;
	if (!lane || !context.turn.contains(lane) || !getStyle(wrapper, context).flexDirection.startsWith("column") ||
		!["auto", "scroll"].includes(getStyle(scroll, context).overflowX)) {
		return;
	}
	let region = wrapper;
	while (region && !sizeContainer(getStyle(region, context))) {
		region = region.parentElement;
	}
	const { state, tableStyles } = context;
	const main = region == state.mainRegion;
	if (!main && (!region || Math.abs(contentWidth(region, context) - contentWidth(lane, context)) > 1)) {
		return;
	}
	if (main && !state.tableRegion) {
		// Register a length to inherit the actual available page width, with Firefox's scrollbar
		// already subtracted. Inside the lane, 100cqi can then independently follow its text width.
		state.sheet.append("@property --lg-table-surface{syntax:\"<length>\";inherits:true;initial-value:0px}\n" +
			"body{container-type:inline-size}body>article{--lg-table-surface:min(100cqi," + contentWidth(region, context) + "px)}\n");
		state.tableRegion = true;
	}
	const surface = main ? "var(--lg-table-surface)" : "100cqi";
	const gutters = 2 * parseFloat(getStyle(wrapper, context).getPropertyValue("margin-inline-end"));
	const minimum = "max(0px,min(100cqi,calc(" + surface + " - " + gutters + "px)))";
	const bleed = "max(0px,calc((" + surface + " - " + minimum + ")/2))";
	tableStyles.set(lane, { "container-type": "inline-size" });
	tableStyles.set(scroll, { "margin-inline": "calc(0px - " + bleed + ")" });
	tableStyles.set(wrapper, { "margin-inline-start": bleed, width: "fit-content" });
	tableStyles.set(table, { "min-width": minimum, width: "fit-content" });
}

function authoredSize(source, style, dimension, logicalDimension, component) {
	const inline = source.style?.[dimension] || source.style?.[logicalDimension];
	// On shared pages ChatGPT sets a custom property on each sized component.
	// Keep a percentage as a percentage so the bars still compare correctly after resizing.
	const variable = "--x-" + dimension;
	if (component && source.style?.getPropertyValue(variable) && (!inline || inline == "var(" + variable + ")")) {
		const value = style.getPropertyValue(variable).trim();
		if (source.ownerDocument.defaultView.CSS.supports(dimension, value)) {
			return value;
		}
	}
	return inline && (/var\(/i.test(inline) ? style.getPropertyValue(dimension) : inline);
}

function appearance(source, target, context, math, citation, control, insideControl, code) {
	const style = getStyle(source, context), properties = new Map();
	addProperties(properties, style, TEXT);
	addProperties(properties, style, BOX);
	if (code) {
		properties.set("font-family", code.fontFamily);
		properties.set("white-space", code.whiteSpace);
	}
	if (properties.get("white-space") == "pre" && style.overflowX != "scroll" &&
		(source.localName == "pre" || code && source.matches("[data-code-block-source],.chatgpt-code-scrollport"))) {
		properties.set("overflow-x", "auto");
	}
	// A preassembled conversation skips SingleFile's live styling pass. Its
	// compressor checks the immediate parent of each text node for this mark.
	if (/^(pre|break-spaces)/.test(properties.get("white-space"))) {
		target.setAttribute("data-single-file-preserved-space-element", "");
	}
	// HTML parsers discard one newline immediately after a pre start tag.
	// Keep it out of that position when SingleFile parses the conversation.
	if (target.localName == "pre" && target.firstChild?.nodeType == 3 && target.firstChild.data.startsWith("\n")) {
		target.prepend(context.archive.createComment(""));
	}
	if (source != context.turn) {
		addProperties(properties, style, ["min-height"]);
	}
	inlineMargins(properties, style, source);
	if (/flex|grid/.test(style.display)) {
		addProperties(properties, style, FLEX);
		if (style.display.includes("grid")) {
			addProperties(properties, style, ["grid-auto-flow", "grid-template-columns", "grid-template-rows", "justify-items"]);
			// Firefox reports even the implicit column of a shared conversation's message in pixels.
			// Let that column fill the reading area and its rows grow with the text in the offline window.
			if (source.matches("li[data-message-role]") && /^\d+(?:\.\d+)?px$/.test(style.gridTemplateColumns) &&
				Math.abs(parseFloat(style.gridTemplateColumns) - contentWidth(source, context)) <= 1) {
				properties.set("grid-template-columns", "minmax(0,1fr)");
				properties.delete("grid-template-rows");
			}
		}
	}
	const parent = layoutParent(source, context);
	if (parent && /flex|grid/.test(getStyle(parent, context).display)) {
		addProperties(properties, style, ITEM);
		// In an end-aligned column, a former width:100% becomes shrink-to-fit if omitted.
		// Its child's percentage cap then applies to the prompt's intrinsic width a second time.
		const available = contentWidth(parent, context);
		if (available > 0 && Math.abs(source.getBoundingClientRect().width - available) <= 1) {
			const edges = style.boxSizing == "border-box" ? 0 :
				parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
			properties.set("width", edges ? "calc(100% - " + edges + "px)" : "100%");
		}
	}
	if (style.display.includes("table")) {
		addProperties(properties, style, TABLE);
		// Keep truly full-width tables fluid. Freezing resolved cell widths would defeat Firefox's table layout.
		if (source.localName == "table" && Math.abs(source.getBoundingClientRect().width - contentWidth(parent, context)) <= 2) {
			properties.set("width", "100%");
		}
	}
	if (source.namespaceURI == SVG) {
		addProperties(properties, style, VECTOR);
		for (const name of SVG_PAINT) {
			// A drawing can reference its own gradients, masks and markers by fragment.
			const ref = /^url\(["']?#([\w:.-]+)["']?\)$/.exec(style.getPropertyValue(name));
			if (ref) {
				properties.set(name, "url(#" + ref[1] + ")");
			}
		}
	}
	if (source.matches("img,video,canvas,svg")) {
		addProperties(properties, style, DIMENSIONS);
		if (source.localName == "img" && source.parentElement?.matches(REPLY_IMAGE_COMPONENT)) {
			// Only this image layer fades in as ChatGPT scrolls. Its PNG already contains the artist's colors and transparency.
			properties.set("opacity", "1");
		}
		if (source.matches("img,video,canvas") && parseFloat(style.width) > 0 && parseFloat(style.height) > 0) {
			// Preserve the observed shape even when a percentage maximum shrinks the offline illustration.
			properties.set("aspect-ratio", parseFloat(style.width) + " / " + parseFloat(style.height));
			properties.set("height", "auto");
		}
	} else {
		const component = source.matches("[data-d-component],[data-w-component]");
		const width = authoredSize(source, style, "width", "inlineSize", component);
		if (width) {
			properties.set("width", width);
		} else {
			// ChatGPT's scrollable tables use fit-content boxes. Replacing their widths with 100% expands the cells.
			const intrinsic = context.state.intrinsicWidths.filter(([, selector]) => source.matches(selector));
			if (intrinsic.length == 1) {
				properties.set("width", intrinsic[0][0]);
			} else if (!intrinsic.length && context.state.unreadable && source.classList.contains("w-fit")) {
				properties.set("width", "fit-content");
			}
		}
		// Empty chart bars and painted horizontal rules need their height to draw a background.
		// Keep message shells free to grow as the conversation wraps in a different window.
		const paintedBox = source.matches("div:empty,span:empty,hr") && !transparent(style.backgroundColor);
		if (source != context.turn && (component || paintedBox)) {
			const height = authoredSize(source, style, "height", "blockSize", component);
			if (height || paintedBox && parseFloat(style.height) > 0) {
				properties.set("height", height || style.height);
			}
		}
	}
	if (math) {
		addProperties(properties, style, MATH_LAYOUT);
	}
	// The message can be taller than a collapsed live preview. Leave its block size in
	// normal document flow, including turn shells that the virtualizer clips or translates.
	if (!math && !citation && (style.overflowY == "clip" || style.overflowY == "hidden")) {
		properties.set("overflow-y", "visible");
	}
	if (citation) {
		// ChatGPT clips a taller favicon box into its compact inline link. Losing the fixed
		// link height changes the baseline and adds nearly a whole line to a cited paragraph.
		addProperties(properties, style, ["height", "min-height", "max-height", "overflow-x", "overflow-y", "text-overflow",
			"margin-left", "margin-right", "translate", "transform", "transform-origin"]);
		if (style.position == "relative" || style.position == "absolute") {
			addProperties(properties, style, ["position", "inset"]);
		}
	}
	if (insideControl) {
		addProperties(properties, style, ["text-overflow", "max-height", "overflow-x", "overflow-y", "translate", "transform", "transform-origin", "accent-color"]);
		if (style.position == "relative" || style.position == "absolute") {
			addProperties(properties, style, ["position", "inset"]);
		}
		if (control == "control") {
			addProperties(properties, style, ["height", "margin-left", "margin-right"]);
			if (!properties.has("width") && style.width != "auto") {
				properties.set("width", style.width);
			}
			if (source.matches("button,input,textarea,select") && style.display == "inline") {
				properties.set("display", "inline-block");
			}
		}
	}
	if (style.display == "list-item" && source.matches("[data-message-role]")) {
		properties.set("display", "block"); // The transcript list itself supplies no message numbering.
	}
	for (const [name, value] of Object.entries(context.tableStyles.get(source) || {})) {
		properties.set(name, value);
	}
	target.classList.add(ruleClass(context.state, cssText(properties)));
	includeFonts(context.state, code?.fontFamily || style.fontFamily);
	if (style.display == "list-item") {
		const marker = context.win.getComputedStyle(source, "::marker"), props = new Map();
		addProperties(props, marker, ["color", "font-family", "font-size", "font-weight", "font-style", "font-variant-numeric"]);
		target.classList.add(ruleClass(context.state, cssText(props), "::marker"));
	}
	for (const pseudo of ["::before", "::after"]) {
		const generated = context.win.getComputedStyle(source, pseudo);
		// CSS counters and quotes (e.g. on q) carry their own semantics; retain visible textual decorations.
		if (generated.content && !["none", "normal", "\"\"", "''"].includes(generated.content) && !/url\(|attr\(/i.test(generated.content)) {
			const props = new Map([["content", generated.content]]);
			addProperties(props, generated, [...TEXT, ...BOX]);
			target.classList.add(ruleClass(context.state, cssText(props), pseudo));
		}
	}
}

function allowedURL(value, base, resource) {
	try {
		const url = new URL(value, base);
		if (["https:", "http:"].includes(url.protocol) || (!resource && ["mailto:", "tel:", "ftp:"].includes(url.protocol)) ||
			(resource && (url.protocol == "blob:" || /^data:(?:image|video|audio)\//i.test(url.href)))) {
			return url.href;
		}
	} catch { /* Discard an invalid URL. */ }
}

function cleanAttributes(source, target, insideControl) {
	for (const attr of Array.from(target.attributes)) {
		const name = attr.name.toLowerCase();
		// All visual style comes from the resolved rules. Never copy page-authored CSS, event
		// handlers, iframe sources, form submissions, download tracking or editable state.
		if (name == "style" || name == "class" || name.startsWith("on") || name == "accesskey" ||
			insideControl && (["target", "download", "for", "command", "commandfor", "popovertargetaction", "aria-controls", "aria-expanded", "aria-pressed"].includes(name) ||
				source.matches("a,area") && ["href", "xlink:href"].includes(name)) ||
			["autofocus", "autoplay", "contenteditable", "form", "action", "formaction", "srcdoc", "srcset", "ping", "tabindex", "nonce", "is", "popovertarget", "aria-busy", "xml:base"].includes(name) ||
			(name.startsWith("data-") && !/^(data-testid|data-message-id|data-message-author-role|data-user-message-bubble|data-assistant-markdown|data-response-body)$/.test(name))) {
			target.removeAttributeNode(attr);
		} else if (["href", "xlink:href", "src", "poster", "background"].includes(name)) {
			const resource = !source.matches("a,area");
			const value = attr.value.trim();
			const url = value.startsWith("#") ? value : allowedURL(value, source.baseURI, resource);
			if (url) {
				attr.value = url;
			} else {
				target.removeAttributeNode(attr);
			}
		}
	}
}

function copyNode(source, context, insideMath = false, insideCitation = false, insideControl = false, parentCode) {
	const { archive, state, images, blobs, signal } = context;
	if (source.nodeType == 3) {
		return archive.createTextNode(source.data);
	}
	if (source.nodeType != 1 || context.omitted.has(source)) {
		return;
	}
	if (context.visualMarks.has(source)) {
		const index = context.visualMarks.get(source);
		const marker = visualizationMarker(archive, index);
		if (context.projections.has(source)) {
			context.projectedMarkers.set(source, marker);
		}
		// Retain readable HTML, vector graphics and canvas snapshots as fallback content.
		// Only native graphics whose content is already usable can stand in for the full still.
		const native = nativeVisualization(source);
		if (native || source.matches("canvas") || !source.querySelector("iframe") && source.querySelector("canvas")) {
			context.visualMarks.delete(source);
			const fallback = copyNode(source, context, insideMath, insideCitation, insideControl, parentCode);
			context.visualMarks.set(source, index);
			if (fallback) {
				marker.append(fallback);
				if (native) {
					marker.setAttribute("data-native-visualization", "");
				}
			}
		}
		return marker;
	}
	const label = generatedImageStatus(source);
	if (label && !source.closest("[hidden],[inert],[role='toolbar'],[data-message-content-controls]")) {
		const note = archive.createElement("span");
		note.textContent = label;
		context.statusLength += label.length;
		context.removedImages++;
		return note;
	}
	if (source.matches(DISCARD)) {
		return;
	}
	const control = controlKind(source);
	insideControl ||= !!control;
	const math = insideMath || source.matches("math,.katex,.katex-display");
	const citation = insideCitation || source.matches(CITATION_PILL);
	// ChatGPT marks visible decorative dividers as hidden from screen readers.
	if (source.getAttribute("aria-hidden") == "true" && !insideControl && !math && !source.matches(DIVIDER) &&
		!source.matches(STATIC_MEDIA) && !source.querySelector(STATIC_MEDIA + "," + CONTROL) && !context.visualParents.has(source)) {
		return;
	}
	if (source.matches("picture > source")) {
		return; // The selected img below is frozen before the virtualizer can revoke its URL.
	}
	if (source.localName == "table") {
		preserveTableRegion(source, context);
	}
	const style = getStyle(source, context);
	const definition = source.namespaceURI == SVG && source.closest("defs,symbol");
	if (!definition && (style.display == "none" || style.visibility != "visible")) {
		return;
	}
	const target = control ? staticControl(source, archive, control == "group") :
		source.localName == "article" ? archive.createElement("div") : archive.importNode(source, false);
	if (!control) {
		cleanAttributes(source, target, insideControl);
	}
	if (source.matches("video[controls],audio[controls]")) {
		target.inert = true;
	}
	if (isActionArea(source)) {
		target.setAttribute("data-chatgpt-actions", "");
	}
	if (control) {
		target.setAttribute("data-chatgpt-control", "");
	}
	const code = !math && !citation && !insideControl && source.namespaceURI != SVG && codeBlockStyle(source, style, parentCode, state);
	if (!source.matches("input,textarea,select")) {
		for (const child of source.childNodes) {
			if (source.localName == "details" && !source.open && child != source.querySelector("summary")) {
				continue;
			}
			const copy = copyNode(child, context, math, citation, insideControl, code);
			if (copy) {
				target.append(copy);
			}
		}
	}
	if (control && source.hasAttribute("data-prompt-link-label") && !target.textContent.trim()) {
		target.append(source.getAttribute("data-prompt-link-label"));
	}
	if (source.matches(REPLY_IMAGE_COMPONENT) && !target.querySelector("img[src]") && !target.textContent.trim()) {
		const label = source.querySelector(":scope > img")?.alt;
		target.textContent = label ? label + " (picture unavailable)" : "Picture unavailable";
		context.missingReplyPictures++;
		// A later copy with the actual picture must be able to replace this temporary label.
		context.statusLength += target.textContent.length;
	}
	if (source.localName == "canvas") {
		try {
			const image = archive.createElement("img");
			image.alt = source.getAttribute("aria-label") || "Canvas";
			image.src = source.toDataURL();
			appearance(source, image, context, math, citation);
			return image;
		} catch (error) {
			if (context.mediaError) {
				images.push(context.mediaError("Firefox could not copy a canvas drawing.", source.outerHTML, error));
			}
		}
	}
	if (source.localName == "img") {
		const src = source.currentSrc || source.getAttribute("data-src") || source.getAttribute("src");
		const url = src && allowedURL(src, source.baseURI, true);
		if (url) {
			target.setAttribute("src", url);
			target.removeAttribute("loading");
			if (isCitationIcon(source, url, citation, insideControl)) {
				if (state.linkBlockedImages) {
					// The reader chose to load remote pictures when opening the saved page.
					// Leave working addresses for SingleFile without fetching the images here.
					if (!/^https?:/.test(url) || (source.complete && !source.naturalWidth)) {
						return;
					}
				} else if (state.imageByteLimit > 0) {
					queueCitationIcon(source, target, url, context);
				} else {
					return;
				}
			} else if (url.startsWith("blob:")) {
				if (!blobs.has(url)) {
					blobs.set(url, inlineBlob(url, state.doc, source, signal, context.mediaError));
				}
				images.push(blobs.get(url).then(data => target.setAttribute("src", data)));
			} else if (generatedImageTile(source) && !url.startsWith("data:")) {
				images.push(readImage(url, source.alt, context).then(data => {
					if (data) {
						target.setAttribute("src", data);
					}
				}));
			}
		}
	}
	appearance(source, target, context, math, citation, control, insideControl, code);
	return target;
}

// Recreate inline geometry inherited from the column around a turn without cloning other turns,
// the sidebar, screen-sized scrolling containers or virtualizer spacers. Shared column padding
// is horizontal only; the captured turn supplies its own vertical rhythm.
function wrapColumn(source, child, context) {
	let gap;
	for (let parent = source.parentElement; parent && parent != context.state.doc.body; parent = parent.parentElement) {
		const style = getStyle(parent, context);
		const properties = new Map();
		if (style.maxWidth != "none" || parseFloat(style.paddingLeft) || parseFloat(style.paddingRight)) {
			addProperties(properties, style, ["box-sizing", "max-width", "padding-left", "padding-right"]);
			inlineMargins(properties, style, parent);
			const wrapper = context.archive.createElement("div");
			wrapper.className = ruleClass(context.state, cssText(properties));
			wrapper.append(child);
			child = wrapper;
		}
		if (!gap && (style.display.includes("grid") || (style.display.includes("flex") && style.flexDirection.startsWith("column"))) && parseFloat(style.rowGap)) {
			gap = style.rowGap;
		}
		if (parent.matches("main,[role='main']")) {
			break;
		}
	}
	return { child, gap };
}

// A retained frame may paint outside a translucent wrapper around its anchor.
// Split the cloned wrapper around the still so the real image occupies the gap
// between the original paragraphs, even in readers without CSS anchors.
function positionProjectedStills(context) {
	for (const [source, marker] of context.projectedMarkers) {
		const surface = context.projections.get(source);
		let boundary, copy = marker.parentElement;
		for (let parent = source.parentElement; copy && parent && context.turn.contains(parent) && !parent.contains(surface); parent = parent.parentElement) {
			if (getStyle(parent, context).opacity != "1") {
				boundary = copy;
			}
			copy = copy.parentElement;
		}
		if (!boundary?.parentElement) {
			continue;
		}
		const outside = boundary.parentElement;
		while (marker.parentElement != outside) {
			const wrapper = marker.parentElement;
			const after = wrapper.cloneNode(false);
			while (marker.nextSibling) {
				after.append(marker.nextSibling);
			}
			wrapper.after(marker);
			if (after.hasChildNodes()) {
				if (wrapper.hasChildNodes()) {
					after.removeAttribute("id");
				}
				marker.after(after);
			}
			if (!wrapper.hasChildNodes()) {
				wrapper.remove();
			}
		}
	}
}

// Do not let a Copy button or its icon conceal a genuinely empty message.
// A reference inside the prompt, however, can be the entire message.
function messageText(node) {
	if (node.nodeType == 3 || !node.querySelector(ACTION_AREA)) {
		return node.textContent;
	}
	return Array.from(node.childNodes, child => child.nodeType == 1 && child.matches(ACTION_AREA) ? "" : messageText(child)).join("");
}

export async function snapshot(entry, archive, blobs, signal, previous, visualMarks, projections = new Map(), mediaError, adjacent) {
	const state = ARCHIVES.get(archive);
	const context = { archive, state, blobs, signal, turn: entry.node, win: state.doc.defaultView, styles: new WeakMap(), tableStyles: new WeakMap(),
		mediaError, images: [], omitted: new Set(), missingReplyPictures: 0, missingAttachments: 0, pendingAttachments: 0, removedImages: 0, statusLength: 0, visualMarks, visualParents: new Set(),
		projections, projectedMarkers: new Map() };
	for (const node of visualMarks.keys()) {
		for (let parent = node.parentElement; parent && parent != entry.node; parent = parent.parentElement) {
			context.visualParents.add(parent);
		}
	}
	// Copy styles, nodes and canvas bytes synchronously from one mounted version of the message.
	const uploads = entry.role == "user" && copyUserAttachments(entry.node, context, previous);
	const copy = copyNode(entry.node, context);
	const textLength = Math.max(0, (copy ? messageText(copy).trim().length : 0) - context.statusLength);
	const mediaCount = copy ? Array.from(copy.querySelectorAll(MEDIA + ",input[inert]")).filter(media => !media.closest(ACTION_AREA)).length : 0;
	if (!uploads && (!copy || !textLength && !context.removedImages && !visualMarks.size && !copy.matches(MEDIA) && !mediaCount)) {
		return;
	}
	const article = archive.createElement("article");
	article.setAttribute("data-message-author-role", entry.role);
	article.setAttribute("aria-label", { user: "You", assistant: "ChatGPT" }[entry.role] || entry.role);
	if (entry.testId) {
		article.setAttribute("data-testid", entry.testId);
	}
	if (entry.identity) {
		article.setAttribute("data-message-id", entry.identity);
	}
	function appendControls(blocks) {
		for (const block of blocks || []) {
			const controls = copyNode(block, context, false, false, true);
			if (controls) {
				article.append(wrapColumn(block, controls, context).child);
			}
		}
	}
	appendControls(adjacent?.before);
	if (uploads) {
		const prompt = entry.node.querySelector("[data-user-message-bubble],[data-message-author-role='user']") || entry.node;
		article.append(wrapColumn(prompt, uploads.group, context).child);
	}
	const { child, gap } = wrapColumn(entry.node, copy || archive.createElement("div"), context);
	if (gap) {
		article.classList.add(ruleClass(state, "padding-top:" + gap + ";", ":not(:first-child)"));
	}
	article.append(child);
	appendControls(adjacent?.after);
	positionProjectedStills(context);
	await Promise.all(context.images);
	return { article, textLength, mediaCount: mediaCount + (uploads ? uploads.group.querySelectorAll(MEDIA).length : 0), missingReplyPictures: context.missingReplyPictures, removedImages: context.removedImages, attachments: uploads, missingAttachments: context.missingAttachments, pendingAttachments: context.pendingAttachments };
}
