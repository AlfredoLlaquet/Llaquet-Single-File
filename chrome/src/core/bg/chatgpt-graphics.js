// SPDX-License-Identifier: AGPL-3.0-or-later
/* global OffscreenCanvas, createImageBitmap, fetch, FileReader, performance, setTimeout */

// Chrome allows two visible-tab captures per second for the whole extension.
// Ordinary screenshots and conversation drawings use the same queue.
export function screenshotQueue(tabs, now = () => performance.now(), wait = delay => new Promise(resolve => setTimeout(resolve, delay))) {
	let previous = Promise.resolve(), nextStart = 0;
	const requests = new Set();
	// A tab can lose focus and regain it between the two checks below.
	// Discard those pixels even if the original tab is active again.
	tabs.onActivated.addListener(({ windowId, tabId }) => {
		for (const request of requests) {
			if (windowId == request.tab.windowId && tabId != request.tab.id) {
				request.changed = true;
			}
		}
	});
	tabs.onUpdated.addListener((tabId, change) => {
		for (const request of requests) {
			if (request.tab.id == tabId && (change.url || change.status == "loading" || change.discarded)) {
				request.changed = true;
			}
		}
	});
	return (tab, maxWait = Infinity) => {
		const request = { tab }, deadline = now() + maxWait;
		requests.add(request);
		async function stillActive() {
			const current = await tabs.get(tab.id);
			return !request.changed && current.active && !current.discarded && !current.pendingUrl &&
				current.windowId == tab.windowId && current.url == tab.url;
		}
		const result = previous.then(async () => {
			const delay = nextStart - now();
			if (delay > 0) {
				await wait(delay);
			}
			if (!tab.active || !await stillActive() || now() >= deadline) {
				return null;
			}
			nextStart = now() + 510;
			const screenshot = await tabs.captureVisibleTab(tab.windowId, { format: "png" });
			return await stillActive() ? screenshot : null;
		}).finally(() => requests.delete(request));
		previous = result.catch(() => {});
		return result;
	};
}

// The collector measures the document in CSS pixels. Chrome returns an image
// of the viewport, scaled for browser zoom and the display. Round both edges
// independently so adjacent slices of a tall drawing share the same boundary.
export function drawingBounds(rect, viewport, image) {
	const { width, height, scrollX, scrollY, scale } = viewport;
	const x = rect.x - scrollX, y = rect.y - scrollY;
	if (![width, height, x, y, rect.width, rect.height].every(Number.isSafeInteger) ||
		x < 0 || y < 0 || rect.width < 1 || rect.height < 1 || rect.width * rect.height > 24 * 1024 * 1024 ||
		x + rect.width > width || y + rect.height > height) {
		return;
	}
	const ratio = [scale, 1].find(value => value > 0 &&
		Math.abs(image.width - width * value) <= 2 && Math.abs(image.height - height * value) <= 2);
	if (!ratio) {
		return; // The window changed size or zoom while Chrome took the screenshot.
	}
	const left = Math.round(x * ratio), top = Math.round(y * ratio);
	const right = Math.min(image.width, Math.round((x + rect.width) * ratio));
	const bottom = Math.min(image.height, Math.round((y + rect.height) * ratio));
	if (right > left && bottom > top) {
		return { left, top, width: right - left, height: bottom - top };
	}
}

export async function captureDrawing(capture, tab, { rect, viewport }) {
	// The content script restores the panel after three seconds. Leave time
	// to crop the still rather than saving a panel from an expired request.
	const screenshot = await capture(tab, 2400);
	if (!screenshot) {
		return null;
	}
	const image = await createImageBitmap(await (await fetch(screenshot)).blob());
	try {
		const bounds = drawingBounds(rect, viewport, image);
		if (!bounds) {
			return null;
		}
		const canvas = new OffscreenCanvas(rect.width, rect.height);
		canvas.getContext("2d").drawImage(image, bounds.left, bounds.top, bounds.width, bounds.height, 0, 0, rect.width, rect.height);
		// Only the drawing travels back to the conversation. The rest of the
		// screenshot never leaves this worker.
		const blob = await canvas.convertToBlob({ type: "image/png" });
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result);
			reader.onerror = () => reject(reader.error);
			reader.readAsDataURL(blob);
		});
	} finally {
		image.close();
	}
}
