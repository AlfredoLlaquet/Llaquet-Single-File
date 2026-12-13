// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { describe, rowIdentities, analyzeOrder, confirmOrder, missingTurns, reviewPositions } from "../src/core/content/chatgpt-order.js";
import { createConversationDebug } from "../src/core/content/chatgpt-debug.js";

// Model only the attributes the collector reads. Each call creates a fresh
// element, as ChatGPT does when it displays a message again after scrolling.
function row(position, attributes = {}, turnKey, text = "Please repeat.", child) {
	const parent = { hasAttribute: name => name == "data-turn-key", getAttribute: () => turnKey };
	const node = {
		textContent: text,
		getAttribute: name => attributes[name] ?? null,
		hasAttribute: name => name in attributes,
		matches: selector => selector == "li[data-message-role]" && "data-message-role" in attributes,
		closest: selector => selector == "[data-turn-key]" && turnKey ? parent : null,
		querySelector: selector => child?.hasAttribute(selector.slice(1, -1)) ? child : null
	};
	return { ...describe(node), position };
}

function timelineRow(position, message, turn, index, role = "user") {
	return row(position, {
		"data-chatgpt-search-message-ids": role == "assistant" ? message + " " + message : message,
		"data-chatgpt-search-unit-key": turn + ":" + index + ":" + role
	}, turn);
}

function keys(entries) {
	assert.ok(entries.every(entry => entry.key && !entry.conflict));
	const result = entries.map(entry => entry.key);
	assert.equal(new Set(result).size, entries.length, "Each displayed message needs its own key");
	return result;
}

function observe(records, entries) {
	const sequence = keys(entries);
	for (const [index, entry] of entries.entries()) {
		const { key, position, ordinal } = entry;
		if (!records.has(key)) {
			records.set(key, { key, ordinal, position, next: new Set() });
		}
		const record = records.get(key);
		record.position = position;
		if (index + 1 < entries.length) {
			record.next.add(sequence[index + 1]);
		}
	}
}

function verifyOrder(records, expected) {
	const { ordered, gaps, conflicts } = analyzeOrder(records);
	assert.equal(gaps.length, 0);
	assert.equal(conflicts.length, 0);
	assert.deepEqual(ordered.map(record => record.key), expected);
}

test("A shared turn key cannot merge a second prompt into the first, even across separate views", () => {
	const identify = rowIdentities();
	const prompt = () => timelineRow(0, "question", "question", 0);
	const reply = () => timelineRow(100, "answer", "question", 1, "assistant");
	const followUp = () => timelineRow(200, "follow-up", "question", 2);
	const [first, middle] = keys(identify([prompt(), reply()]));
	const [overlap, last] = keys(identify([reply(), followUp()]));
	assert.equal(overlap, middle);
	assert.notEqual(first, last);
	assert.deepEqual(keys(identify([prompt(), reply(), followUp()])), [first, middle, last]);
});

test("A debug report preserves both prompts as they appeared when the collector saw their shared turn", async () => {
	let report;
	const debug = createConversationDebug({
		doc: {
			defaultView: { navigator: { userAgent: "Test browser" } },
			documentElement: { outerHTML: "<html></html>" },
			querySelectorAll: () => []
		},
		version: "test",
		signal: new globalThis.AbortController().signal,
		showStop: stop => { report = stop.report(); }
	});
	const identify = rowIdentities(debug);
	const placeholders = identify([10, 100].map(position => row(position, { "data-turn": "user" }, undefined, "")));
	for (const entry of placeholders) {
		entry.node.outerHTML = "<div></div>";
	}
	debug.recordWindow(placeholders, 0);
	const entries = identify([timelineRow(10, "first", "first", 0), timelineRow(100, "second", "first", 1)]);
	const original = keys(entries);
	assert.deepEqual(original, keys(placeholders));
	entries[0].node.outerHTML = "<div>Original question</div>";
	entries[1].node.outerHTML = "<div>Follow-up question</div>";
	debug.recordWindow(entries, 0);
	for (const entry of entries) {
		entry.node.outerHTML = "<div>Updated text</div>";
		debug.remember(entry);
	}
	await debug.stop("order", "Order unavailable", { related: original });
	const { identityEvidence, observedWindows } = JSON.parse(report.split("\n\n")[1]);
	const messages = observedWindows.at(-1).messages;
	for (const [index, id] of ["first", "second"].entries()) {
		const message = messages[index];
		assert.equal(message.key, original[index]);
		assert.equal(message.messageId, id);
		assert.equal(message.turnKey, "first");
		assert.equal(message.unitKey, "first:" + index + ":user");
		const snapshot = identityEvidence.find(item => item.key == message.key);
		assert.equal(snapshot.position, entries[index].position);
		assert.ok(snapshot.fromPage.some(item => item.attribute == "data-chatgpt-search-message-ids" && item.value == id));
		assert.equal(snapshot.html, index ? "<div>Follow-up question</div>" : "<div>Original question</div>");
	}
});

test("Revisiting 217 messages in overlapping groups preserves every occurrence exactly once", () => {
	// Twelve turns have 19 additional prompts in total. The first prompt's
	// identifier doubles as the parent turn key. All prompts have the same text.
	const messages = [], promptCounts = [6, 3, 3, 3, 2, 2, 2, 2, 2, 2, 2, 2];
	for (let turn = 0; turn < 100; turn++) {
		const parent = "prompt-" + turn;
		const count = promptCounts[turn] ?? 1;
		messages.push([parent, parent, 0]);
		if (turn != 50 && turn != 75) {
			messages.push(["answer-" + turn, parent, 1, "assistant"]);
		}
		for (let index = 1; index < count; index++) {
			messages.push([parent + "-" + index, parent, index + 1]);
		}
	}
	assert.equal(messages.length, 217);
	const identify = rowIdentities(), records = new Map(), expected = [];
	function visit(start, length, shift = 0) {
		const entries = identify(messages.slice(start, start + length).map((parameters, offset) =>
			timelineRow((start + offset) * 100 + shift, ...parameters)));
		observe(records, entries);
		for (const [offset, entry] of entries.entries()) {
			const index = start + offset;
			expected[index] ??= entry.key;
			assert.equal(entry.key, expected[index], "A second visit must recognize message " + (index + 1));
		}
	}
	visit(216, 1, 192);
	for (let start = 0; start < messages.length; start += 4) {
		visit(start, 5);
	}
	visit(0, 3);
	assert.equal(records.size, 217);
	verifyOrder(records, expected);
});

test("Individual message identifiers survive a replacement turn wrapper and a change of position", () => {
	for (const attribute of ["data-message-id", "data-accepted-prompt-id", "data-chatgpt-selection-message-id", "data-chatgpt-search-message-ids"]) {
		const identify = rowIdentities();
		function pair(turn, offset) {
			return ["first", "second"].map((id, index) => {
				const child = row(0, { [attribute]: id });
				return row(offset + index * 100, { "data-turn": "user", "data-turn-id": turn }, turn, undefined, child.node);
			});
		}
		const first = identify(pair("first-group", 10));
		assert.deepEqual(first.map(entry => entry.identity), ["first", "second"]);
		assert.deepEqual(keys(identify(pair("second-group", 500))), keys(first));
	}
});

test("A provisional prompt cannot claim a message that still appears lower in the same view", () => {
	const identify = rowIdentities();
	const [previous] = keys(identify([timelineRow(100, "existing", "turn", 0)]));
	const provisional = row(0, { "data-chatgpt-search-unit-key": "turn:0:user" }, "turn");
	const existing = () => timelineRow(100, "existing", "turn", 1);
	const [newPrompt, oldPrompt] = keys(identify([provisional, existing()]));
	assert.equal(oldPrompt, previous);
	assert.deepEqual(keys(identify([timelineRow(0, "new", "turn", 0), existing()])), [newPrompt, previous]);
});

test("An identified prompt stays recognizable after ChatGPT changes its unit key and hides the message identifier", () => {
	const identify = rowIdentities();
	const original = keys(identify([timelineRow(0, "existing", "turn", 0)]));
	assert.deepEqual(keys(identify([timelineRow(100, "existing", "turn", 1)])), original);
	const provisional = row(100, { "data-chatgpt-search-unit-key": "turn:1:user" }, "turn");
	assert.deepEqual(keys(identify([provisional])), original);
	assert.equal(provisional.identity, "existing");
});

test("Two simultaneous copies of an identifier remain separate on later visits, including a partial view", () => {
	const identify = rowIdentities();
	const prompt = position => row(position, { "data-turn": "user", "data-message-id": "reused" });
	const original = keys(identify([prompt(10), prompt(100)]));
	assert.deepEqual(keys(identify([prompt(100)])), [original[1]]);
	assert.deepEqual(keys(identify([prompt(10), prompt(100)])), original);
});

test("Repeated identifiers remain distinct when two rows briefly occupy the same position", () => {
	for (const offset of [0, 1]) {
		const identify = rowIdentities();
		const pair = () => [0, offset].map(position => row(position, { "data-turn": "user", "data-message-id": "shared" }));
		const original = keys(identify(pair()));
		assert.deepEqual(keys(identify(pair())), original);
	}
});

test("A layout change cannot swap two copies of a message identifier with distinct unit keys", () => {
	const identify = rowIdentities();
	const pair = offset => [0, 1].map(index => timelineRow(offset + 100 * index, "shared", "turn", index));
	const original = keys(identify(pair(0)));
	assert.deepEqual(keys(identify(pair(100))), original);
	assert.deepEqual(keys(identify(pair(0))), original);
});

test("Known messages on both sides identify repeated prompts when all four rows move together", () => {
	const identify = rowIdentities();
	const group = offset => ["before", "shared", "shared", "after"].map((id, index) =>
		row(offset + 100 * index, { "data-turn": "user", "data-message-id": id }));
	const original = keys(identify(group(0)));
	assert.deepEqual(keys(identify(group(50))), original);
	assert.deepEqual(keys(identify(group(150))), original);
});

test("Identical prompts without individual identifiers stay distinct when their common turn reappears", () => {
	const identify = rowIdentities();
	const prompt = position => row(position, { "data-turn": "user", "data-turn-id": "shared" }, "shared");
	const original = keys(identify([prompt(10), prompt(100)]));
	assert.deepEqual(keys(identify([prompt(10), prompt(100)])), original);
});

test("A message can gain and lose an identifier while its text finishes loading", () => {
	const identify = rowIdentities();
	const anonymous = text => row(100, { "data-turn": "user" }, undefined, text);
	const anchor = () => timelineRow(0, "answer", "parent", 1, "assistant");
	const first = keys(identify([anchor(), anonymous("Please")]));
	const ready = row(100, { "data-turn": "user", "data-message-id": "ready" });
	assert.deepEqual(keys(identify([anchor(), ready])), first);
	assert.deepEqual(keys(identify([anchor(), anonymous("Please repeat.")])), first);
});

test("A missing speaker label can appear without creating a duplicate or merging two known speakers", () => {
	const identify = rowIdentities();
	const unlabeled = row(100, { "data-chatgpt-search-message-ids": "same" });
	assert.equal(unlabeled.role, "message");
	const [original] = keys(identify([unlabeled]));
	const prompt = () => row(100, { "data-turn": "user", "data-chatgpt-search-message-ids": "same" });
	const reply = () => row(200, { "data-turn": "assistant", "data-chatgpt-search-message-ids": "same" });
	assert.deepEqual(keys(identify([prompt()])), [original]);
	const pair = keys(identify([prompt(), reply()]));
	assert.equal(pair[0], original);
	assert.notEqual(pair[0], pair[1]);
	assert.deepEqual(keys(identify([reply()])), [pair[1]]);
});

test("Recycling an anonymous element at a different location cannot erase the earlier prompt", () => {
	const identify = rowIdentities();
	const prompt = row(100, { "data-turn": "user" });
	const [first] = keys(identify([prompt]));
	const [second] = keys(identify([{ ...describe(prompt.node), position: 500 }]));
	assert.notEqual(first, second);
});

test("Simultaneous messages can share a turn number", () => {
	const identify = rowIdentities();
	const prompt = (position, id) => row(position, {
		"data-testid": "conversation-turn-1", "data-turn": "user", "data-turn-id": "shared", "data-message-id": id
	});
	const original = keys(identify([prompt(0, "first"), prompt(100, "second")]));
	assert.deepEqual(keys(identify([prompt(100, "second")])), [original[1]]);
});

test("A changed numbered message or turn signals a branch change before replacing the original", () => {
	function numbered(message, turn) {
		return row(0, { "data-testid": "conversation-turn-1", "data-turn": "user", "data-turn-id": turn, "data-message-id": message });
	}
	for (const replacement of [numbered("new", "original"), numbered("original", "new")]) {
		const identify = rowIdentities(true);
		const [original] = keys(identify([numbered("original", "original")]));
		const [changed] = identify([replacement]);
		assert.equal(changed.conflict, true);
		assert.ok(changed.conflictingKeys.includes(original));
	}
});

function sequence(...names) {
	return names.map(name => ({ key: name, position: name.charCodeAt(0) * 10 }));
}

test("Disconnected groups use displayed positions until another visit connects the groups", () => {
	const records = new Map();
	observe(records, sequence("C", "D"));
	observe(records, sequence("A", "B"));
	const { ordered, gaps, conflicts } = analyzeOrder(records);
	assert.ok(gaps.length);
	assert.equal(conflicts.length, 0);
	assert.deepEqual(ordered.map(record => record.key), ["A", "B", "C", "D"]);
	observe(records, sequence("B", "C"));
	verifyOrder(records, ["A", "B", "C", "D"]);
});

test("Overlapping observations can still leave two messages in an uncertain order", () => {
	const records = new Map();
	observe(records, sequence("A", "C", "D"));
	observe(records, sequence("A", "B", "D"));
	const { gaps, conflicts } = analyzeOrder(records);
	assert.ok(gaps.length);
	assert.equal(conflicts.length, 0);
	observe(records, sequence("B", "C"));
	verifyOrder(records, ["A", "B", "C", "D"]);
});

test("Contradictory observations are distinguished from gaps and preserve the undisputed prefix and suffix", () => {
	const records = new Map();
	observe(records, sequence("A", "B", "C", "D"));
	observe(records, sequence("C", "B"));
	// A stale position for the last message must not put it before the disputed pair.
	records.get("D").position = 0;
	const { ordered, gaps, conflicts } = analyzeOrder(records);
	assert.ok(conflicts.length);
	assert.equal(gaps.length, 0);
	assert.deepEqual(ordered.map(record => record.key), ["A", "B", "C", "D"]);
	assert.ok(records.get("C").next.has("B"), "The contradictory observation must survive the analysis");
});

test("Numbered messages connect separate observations without rewriting what was seen", () => {
	const records = new Map();
	observe(records, [{ key: "last", ordinal: 2, position: 50 }]);
	observe(records, [{ key: "first", ordinal: 1, position: 100 }]);
	verifyOrder(records, ["first", "last"]);
	assert.equal(records.get("first").next.size, 0);
});

test("Only two consistent return visits that show both messages can settle a contradiction", () => {
	const records = new Map();
	observe(records, sequence("A", "B", "C", "D"));
	observe(records, sequence("C", "B"));
	const boundaries = reviewPositions(records, analyzeOrder(records), [], { size: 100, max: 1000 });
	assert.ok(boundaries.some(top => top <= records.get("B").position && top + 100 >= records.get("C").position));
	const confirmation = ["A", "B", "C"];
	assert.deepEqual(confirmOrder(records, [confirmation, ["C", "D"]]), []);
	assert.deepEqual(confirmOrder(records, [confirmation, ["B", "C"], ["C", "B"]]), []);
	assert.ok(analyzeOrder(records).conflicts.length);
	assert.deepEqual(confirmOrder(records, [confirmation, ["B", "C", "D"]]), [["C", "B"]]);
	verifyOrder(records, ["A", "B", "C", "D"]);
});

test("The collector checks the missing numbered turn below a long reply and stops after finding it", () => {
	const records = new Map();
	observe(records, [{ key: "first", ordinal: 1, position: 0 }, { key: "third", ordinal: 3, position: 2300 }]);
	records.get("first").height = 2000;
	const view = { size: 400, max: 2000 };
	const missing = missingTurns(new Set([3, 1]));
	assert.deepEqual(missing, [[2, 2]]);
	const targets = reviewPositions(records, analyzeOrder(records), missing, view);
	assert.ok(targets.some(top => top >= 0 && top <= view.max && top + view.size > 2000));
	observe(records, [{ key: "second", ordinal: 2, position: 2100 }]);
	verifyOrder(records, ["first", "second", "third"]);
	assert.deepEqual(reviewPositions(records, analyzeOrder(records), missingTurns(new Set([3, 1, 2])), view), []);
});

test("A conflict with an unnumbered message preserves the order of the numbered turns", () => {
	for (const sequence of [["first", "second", "unknown"], ["unknown", "second", "first"], ["second", "first", "unknown"]]) {
		const records = new Map();
		const cycle = {
			first: { key: "first", ordinal: 1, position: 300, next: new Set() },
			second: { key: "second", ordinal: 2, position: 100, next: new Set(["unknown"]) },
			unknown: { key: "unknown", position: 200, next: new Set(["first"]) }
		};
		for (const key of sequence) {
			records.set(key, cycle[key]);
		}
		const { ordered, conflicts } = analyzeOrder(records);
		assert.equal(conflicts.length, 1);
		assert.deepEqual(ordered.map(row => row.key), ["first", "unknown", "second"]);
	}
});

test("Opposite readings with coincident positions require more than one place to recheck", () => {
	const records = new Map();
	observe(records, sequence("A", "B"));
	observe(records, sequence("B", "A"));
	records.get("A").position = records.get("B").position;
	const positions = reviewPositions(records, analyzeOrder(records), [], { size: 360, max: 900 });
	assert.ok(new Set(positions).size >= 2);
});
