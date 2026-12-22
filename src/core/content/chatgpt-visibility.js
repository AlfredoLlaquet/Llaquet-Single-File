// SPDX-License-Identifier: AGPL-3.0-or-later
// The supplied clock already excludes manual pauses. This prevents a second
// subtraction when the reader switches tabs during a manual pause.
export function trackVisibility(doc, signal, clock, report) {
	let hiddenAt, elapsed = 0, wake, waiting;
	function changed() {
		if (doc.hidden && !waiting) {
			hiddenAt = clock();
			waiting = new Promise(resolve => { wake = resolve; });
			report?.(true);
		} else if (!doc.hidden && waiting) {
			elapsed += clock() - hiddenAt;
			wake();
			waiting = wake = undefined;
			report?.(false);
		}
	}
	function close() {
		doc.removeEventListener("visibilitychange", changed);
		signal?.removeEventListener("abort", close);
		wake?.();
	}
	signal?.throwIfAborted();
	doc.addEventListener("visibilitychange", changed);
	signal?.addEventListener("abort", close, { once: true });
	changed();
	return {
		now: () => (waiting ? hiddenAt : clock()) - elapsed,
		wait: () => waiting,
		close
	};
}
