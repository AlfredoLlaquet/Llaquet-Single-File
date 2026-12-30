// SPDX-License-Identifier: AGPL-3.0-or-later
// One clock per picture or drawing, even when ChatGPT replaces its elements.
// The collector supplies a clock that stops during pauses and diagnostic stops.
export const WAIT_LIMIT = 20000;
export const IMAGE_ADDRESS_WAIT_LIMIT = 3000;

export function isSvg(node) {
	if (node.localName == "svg") {
		return true;
	}
	if (node.localName == "img") {
		const source = node.currentSrc || node.getAttribute("data-src") || node.getAttribute("src") || "";
		// A raster image can link to an SVG in its query string, or vice versa.
		return /^image\/svg\+xml\b/i.test(node.getAttribute?.("data-mime-type") || node.getAttribute?.("type") || "") ||
			/^data:image\/svg\+xml(?:;|,)/i.test(source) || /^[^?#]*\.svgz?(?:[?#]|$)/i.test(source);
	}
	return false;
}

// Chrome measures a broken image's alternative text even in getComputedStyle.
// A hidden image with no source lets the page apply its size rules without
// retrying the download or changing the original image's description.
const missingSizes = new WeakMap();
const sizeAttributes = ["width", "height", "class", "style"];
function missingSvgBounds(node) {
	const parent = node.parentElement, win = node.ownerDocument.defaultView;
	const attributes = sizeAttributes.map(name => node.getAttribute(name));
	// Inserting the temporary image can make the collector revisit the message.
	// Measure again only if the picture or its available space has changed.
	const inputs = [node.currentSrc, ...attributes, parent, parent?.clientWidth, parent?.className, win.innerWidth, win.innerHeight];
	const previous = missingSizes.get(node);
	if (previous && inputs.every((value, index) => value === previous.inputs[index])) {
		return previous.bounds;
	}
	const image = node.ownerDocument.createElement("img");
	for (const [index, value] of attributes.entries()) {
		if (value != null) {
			image.setAttribute(sizeAttributes[index], value);
		}
	}
	image.alt = "";
	image.style.setProperty("visibility", "hidden", "important");
	// A picture element could otherwise supply its own source to the new image.
	const neighbor = parent?.localName == "picture" ? parent : node;
	try {
		neighbor.before(image);
		// With no specified size, the label alone cannot qualify as a drawing.
		const bounds = image.getBoundingClientRect();
		missingSizes.set(node, { inputs, bounds });
		return bounds;
	} finally {
		image.remove();
	}
}

export function visualizationSize(node) {
	let { width, height } = node.getBoundingClientRect();
	if (node.localName == "img" && node.naturalWidth === 0) {
		if (node.complete && node.currentSrc && node.alt && isSvg(node) && node.computedStyleMap?.().get("width")?.value == "auto") {
			({ width, height } = missingSvgBounds(node));
		} else {
			// Firefox still supplies the specified pixel size of a missing picture.
			const style = node.ownerDocument.defaultView.getComputedStyle(node);
			if (style.width.endsWith("px")) {
				width = parseFloat(style.width);
			}
			if (style.height.endsWith("px")) {
				height = parseFloat(style.height);
			}
		}
	}
	return Math.max(width, height) >= 96 && Math.min(width, height) >= 36;
}

export function mediaWaits(win, now, signal, onWait) {
	const items = new Map(), pending = new Set();
	let pass = 0, visible, visibleKind, visibleLabel;

	function showNext() {
		const next = pending.values().next().value;
		if (next != visible || next?.kind != visibleKind || next?.label != visibleLabel) {
			visible = next;
			visibleKind = next?.kind;
			visibleLabel = next?.label;
			onWait?.(next && { kind: next.kind, label: next.label, skip: next.skip });
		}
	}

	function item(key, kind, index) {
		const id = JSON.stringify([key, kind, index]);
		if (items.has(id)) {
			return items.get(id);
		}
		const controller = new win.AbortController();
		let started, skipped = false;
		const task = {
			kind,
			signal: controller.signal,
			remaining: (limit = WAIT_LIMIT) => started === undefined ? limit : Math.max(0, started + limit - now()),
			get skipped() { return skipped; },
			get expired() { return !skipped && task.remaining() == 0; },
			get stopped() {
				if (task.expired && !controller.signal.aborted) {
					controller.abort();
					task.done();
				}
				return controller.signal.aborted;
			},
			// Start the clock only when the request can actually run. Even a
			// stalled offscreen request must eventually release its place.
			startRead() {
				started ??= now();
				let timer;
				function check() {
					if (!task.stopped) {
						timer = win.setTimeout(check, Math.ceil(task.remaining()));
					}
				}
				check();
				const finish = () => {
					win.clearTimeout(timer);
					controller.signal.removeEventListener("abort", finish);
				};
				controller.signal.addEventListener("abort", finish, { once: true });
				return finish;
			},
			wait(label, limit = WAIT_LIMIT) {
				if (task.stopped) {
					return false;
				}
				// An empty image box gets only the first three seconds of the
				// picture's clock. A later address can use the remaining time.
				started ??= now();
				if (!task.remaining(limit)) {
					task.done();
					return false;
				}
				task.limit = limit;
				if (label) {
					task.label = label;
				}
				task.pass = pass;
				pending.add(task);
				showNext();
				return true;
			},
			done() {
				if (pending.delete(task)) {
					showNext();
				}
			},
			skip() {
				if (pending.has(task) && !task.stopped) {
					skipped = true;
					controller.abort();
					task.done();
				}
			},
			// A browser capture can outlive its frame. Stop waiting even if the
			// browser cannot cancel that operation. Ignore any late result.
			async run(promise) {
				const result = Promise.resolve(promise);
				if (!task.wait()) {
					result.catch(() => {});
					return;
				}
				let timer, stop;
				const stopped = new Promise(resolve => {
					stop = resolve;
					controller.signal.addEventListener("abort", stop, { once: true });
					function checkTime() {
						if (!task.stopped) {
							timer = win.setTimeout(checkTime, Math.ceil(task.remaining()));
						}
					}
					checkTime();
				});
				try {
					const value = await Promise.race([result, stopped]);
					if (!task.stopped) {
						return value;
					}
				} catch (error) {
					if (!task.stopped) {
						throw error;
					}
				} finally {
					controller.signal.removeEventListener("abort", stop);
					win.clearTimeout(timer);
				}
			},
			cancel: () => controller.abort()
		};
		items.set(id, task);
		return task;
	}

	function close() {
		signal?.removeEventListener("abort", close);
		for (const task of items.values()) {
			task.cancel();
		}
		items.clear();
		pending.clear();
		showNext();
	}
	signal?.addEventListener("abort", close, { once: true });
	return {
		item, close,
		nextCheckIn(delay) {
			for (const task of pending) {
				delay = Math.min(delay, task.remaining(task.limit));
			}
			return delay;
		},
		beginPass() { pass++; },
		endPass() {
			// A completed item might no longer have a corresponding live node.
			for (const task of pending) {
				if (task.pass != pass || task.stopped) {
					task.done();
				}
			}
			return pending.size > 0;
		}
	};
}

// The saved page keeps its own capture notes. These counts belong only to
// the warning panel in the original tab.
export function mediaWarnings({ icons, images, visualizations, graphics, deleted, skippedImages, skippedVisualizations, skippedGraphics }, otherWarnings) {
	function names(counts) {
		const parts = [];
		for (const [name, count] of Object.entries(counts)) {
			if (count) {
				parts.push(count + " " + name + (count == 1 ? "" : "s"));
			}
		}
		return parts.length < 2 ? parts[0] : parts.slice(0, -1).join(", ") + " and " + parts.at(-1);
	}
	const failed = names({ icon: icons, image: images, visualization: visualizations, "embedded graphic": graphics });
	const skipped = names({ image: skippedImages, visualization: skippedVisualizations, "embedded graphic": skippedGraphics });
	const messages = [];
	if (failed) {
		messages.push(failed + " failed to load.");
	}
	if (deleted && (otherWarnings || failed || skipped)) {
		messages.push("ChatGPT marked " + names({ image: deleted }) + " as deleted.");
	}
	if (skipped) {
		messages.push("You skipped " + skipped + ".");
	}
	return messages;
}
