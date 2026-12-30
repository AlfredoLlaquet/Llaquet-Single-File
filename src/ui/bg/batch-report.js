// SPDX-License-Identifier: AGPL-3.0-or-later
// Derive both the live display and the final report from the same saved rows.
const actions = {
	capturePaused: "Capture paused", captureResumed: "Capture resumed",
	saving: "Started", retrying: "Retrying in a fresh tab", queued: "Queued again",
	saved: "Saved", archived: "Added to the archive", canceled: "Canceled", interrupted: "Interrupted",
	batchRetry: "Failed", batchSaveUrlsSkippedByRule: "Skipped by a profile rule", warning: "Warning"
};
const changes = { paused: "Batch paused", resumed: "Batch resumed", cancel: "Batch canceled" };

export function batchReport(rows) {
	const entries = [], active = [], intervals = [], started = rows[0].run.started;
	const totals = { saved: 0, warnings: 0, remaining: 0, failed: 0, skipped: 0, canceled: 0, recovered: 0 };
	let paused, finished = started;
	for (const row of rows) {
		if (row.saving) {
			totals.remaining++;
			if (row.active) {
				active.push(row);
			}
		} else if (row.status == "batchRetry") {
			totals.failed++;
		} else if (row.status == "canceled") {
			totals.canceled++;
		} else if (row.status == "batchSaveUrlsSkippedByRule") {
			totals.skipped++;
		} else if (row.status == "saved" || row.status == "archived") {
			totals.saved++;
			if (row.events?.some(([, action]) => ["retrying", "batchRetry", "interrupted"].includes(action))) {
				totals.recovered++;
			}
			if (row.warnings?.length) {
				totals.warnings++;
			}
		}
		if (row.pause) {
			paused = row;
		}
		let began;
		for (const [at, action, detail] of row.events || []) {
			if (["saving", "retrying", "captureResumed"].includes(action)) {
				began ??= at;
			} else if (began != null && !changes[action] && action != "warning") {
				intervals.push([began, at]);
				began = undefined;
			}
			const title = row.title || row.url;
			const line = changes[action] || (actions[action] + " · " + (row.order + 1) + " · " + title);
			entries.push({ at, line: detail ? line + " — " + detail : line });
			finished = Math.max(finished || at, at);
		}
		if (began != null && row.saving) {
			intervals.push([began, Infinity]);
		}
	}
	// Count overlapping saves once. Idle time between pages and time spent
	// waiting for a hidden or manually paused conversation do not count.
	let work = 0, through = 0, running;
	for (const [from, to] of intervals.sort((a, b) => a[0] - b[0])) {
		if (to == Infinity) {
			running = Math.max(from, through);
			break;
		}
		work += Math.max(0, to - Math.max(from, through));
		through = Math.max(through, to);
	}
	entries.sort((a, b) => a.at - b.at);
	const complete = !totals.remaining && !paused;
	if (started) {
		entries.unshift({ at: started, line: "Batch started" });
	}
	if (complete && finished) {
		entries.push({ at: finished, line: totals.canceled ? "Stopped with unfinished pages" : "Batch finished" });
	}
	return { totals, active, work, running, paused, complete, entries, started, finished, processed: totals.saved + totals.failed + totals.skipped };
}

export function duration(ms) {
	const seconds = Math.max(0, Math.round(ms / 1000));
	const two = value => String(value).padStart(2, "0");
	return [Math.floor(seconds / 3600), two(Math.floor(seconds / 60) % 60), two(seconds % 60)].join(":");
}

export function estimate(report, elapsed, waiting) {
	const { totals, processed, complete, paused } = report;
	if (complete || paused || waiting || !totals.remaining) {
		return "";
	}
	const samples = processed - totals.skipped;
	if (samples < 2 || elapsed < 1000) {
		return "Estimating time remaining…";
	}
	return "About " + duration(elapsed / samples * totals.remaining) + " remaining";
}
