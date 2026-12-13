// SPDX-License-Identifier: AGPL-3.0-or-later
// Llaquetian Get Single File, 2026-12-13.

// A turn can contain several prompts and replies. The first prompt's message
// identifier can even be identical to the enclosing turn's key.
export function describe(node) {
	const attr = name => node.getAttribute(name);
	const nested = name => attr(name) || node.querySelector("[" + name + "]")?.getAttribute(name);
	const unitKey = attr("data-content-search-unit-key") || attr("data-chatgpt-search-unit-key");
	const turnKey = node.closest("[data-turn-key]")?.getAttribute("data-turn-key");
	const turnId = attr("data-turn-id");
	const keyRole = unitKey?.split(":").pop();
	const role = attr("data-turn") || attr("data-message-role") || nested("data-message-author-role") || nested("data-conversation-role") ||
		(["user", "assistant", "tool", "system", "developer"].includes(keyRole) && keyRole) || (node.matches("[data-user-message-bubble],[data-accepted-prompt-id]") || node.querySelector("[data-user-message-bubble]") ? "user" : undefined) ||
		(node.matches("[data-response-body],[data-assistant-markdown]") || node.querySelector("[data-testid='generated-image-gallery']") ? "assistant" : "message");
	const match = /^conversation-turn-(\d+)$/.exec(attr("data-testid"));
	const ordinal = match ? Number(match[1]) : undefined;
	// A search list can repeat an identifier or mention other parts of a reply.
	// Treat only its first message as the owner of the displayed row.
	const searchId = nested("data-chatgpt-search-message-ids")?.split(/[\s,;"[\]]+/).find(Boolean);
	const messageId = [nested("data-message-id"), role == "user" && nested("data-accepted-prompt-id"), searchId,
		nested("data-chatgpt-selection-message-id"), node.matches("li[data-message-role]") && node.id].find(value => value && !value.startsWith("fallback-turn-"));
	const identity = messageId || unitKey || undefined;
	const aliases = [];
	if (messageId) {
		aliases.push(role + ":" + messageId);
	}
	if (unitKey) {
		aliases.push("unit:" + role + ":" + unitKey);
	}
	// A readable label for the report is separate from the lookup keys.
	const key = aliases[0] || (ordinal !== undefined ? "turn:" + ordinal : turnId && role + ":" + turnId);
	return { node, role, aliases, key, ordinal, identity, turnId, messageId, turnKey, unitKey, testId: match?.[0] };
}

function addToIndex(index, value, slot) {
	if (!index.has(value)) {
		index.set(value, new Set());
	}
	index.get(value).add(slot);
}

function samePosition(slot, entry) {
	return Math.abs(slot.position - entry.position) <= 2;
}

function compatible(slot, entry) {
	return (slot.role == entry.role || slot.role == "message" || entry.role == "message") &&
		(slot.ordinal === undefined || entry.ordinal === undefined || slot.ordinal == entry.ordinal) &&
		(!slot.messageId || !entry.messageId || slot.messageId == entry.messageId) &&
		(!slot.unitKeys.size || !entry.unitKey || slot.unitKeys.has(entry.unitKey) || slot.messageId && slot.messageId == entry.messageId);
}

// Resolve the whole view before updating the index. A provisional row must
// never claim a message that another row in this view can identify directly.
export function rowIdentities(debug) {
	const byIdentity = new Map(), byNumber = new Map(), byNode = new WeakMap(), byNeighbor = new Map();
	const assigned = new Set(), byPosition = new Map();
	let serial = 0;
	return entries => {
		const used = new Set(), counts = new Map();
		for (const entry of entries) {
			for (const alias of entry.aliases) {
				counts.set(alias, (counts.get(alias) || 0) + 1);
			}
		}
		const matches = new Map();
		function claim(entry, slot) {
			if (slot && !used.has(slot) && !matches.has(entry)) {
				matches.set(entry, slot);
				used.add(slot);
			}
		}
		const anchors = entries.map(entry => entry.aliases.find(alias => counts.get(alias) == 1 && !(byIdentity.get(alias)?.size > 1)));
		const neighbors = entries.map((entry, index) => {
			const result = [];
			for (const direction of [-1, 1]) {
				for (let j = index + direction; j >= 0 && j < entries.length; j += direction) {
					if (anchors[j]) {
						result.push(JSON.stringify([anchors[j], index - j, entry.role]));
						break;
					}
				}
			}
			return result;
		});
		// Reserve direct message matches across the entire view before trying
		// search units. A unit can be reassigned while a row is loading.
		for (const matchMessage of [true, false]) {
			for (const [index, entry] of entries.entries()) {
				if (matches.has(entry)) {
					continue;
				}
				const alias = matchMessage ? entry.messageId && entry.aliases[0] : entry.unitKey && entry.aliases.at(-1);
				const candidates = byIdentity.get(alias);
				if (!candidates) {
					continue;
				}
				const possible = Array.from(candidates).filter(slot => !used.has(slot) && compatible(slot, entry));
				const units = entry.unitKey && counts.get(entry.aliases.at(-1)) == 1 ?
					possible.filter(slot => slot.lastUnit == entry.unitKey) : [];
				const anchored = new Set(neighbors[index].map(name => byNeighbor.get(name)).filter(slot => possible.includes(slot)));
				const precise = units.length == 1 ? units[0] : anchored.size == 1 ? anchored.values().next().value :
					possible.find(slot => slot.position == entry.position) || possible.find(slot => samePosition(slot, entry));
				claim(entry, precise || (possible.length == 1 && counts.get(alias) == 1 && possible[0]));
			}
		}
		const numbered = new Map();
		for (const entry of entries) {
			if (entry.ordinal !== undefined) {
				addToIndex(numbered, entry.ordinal, entry);
			}
		}
		for (const [index, entry] of entries.entries()) {
			const previous = byNumber.get(entry.ordinal);
			if (previous) {
				const alternatives = Array.from(previous).filter(slot => !used.has(slot) && compatible(slot, entry));
				claim(entry, alternatives.find(slot => samePosition(slot, entry)) || (alternatives.length == 1 && alternatives[0]));
				const match = matches.get(entry);
				const changedTurn = match?.turnId && entry.turnId && match.turnId != entry.turnId;
				// Seeing two siblings together establishes that both exist. A
				// replacement at an occupied number can instead signal a new branch.
				if (changedTurn || !match && numbered.get(entry.ordinal).size == 1) {
					entry.conflict = true;
					entry.conflictingKeys = Array.from(previous, slot => slot.key);
					entry.key = match?.key || entry.conflictingKeys[0];
					continue;
				}
			}
			if (matches.has(entry)) {
				continue;
			}
			const signature = entry.node.textContent.trim().slice(0, 256);
			function fits(slot) {
				if (!slot || used.has(slot) || !compatible(slot, entry)) {
					return false;
				}
				if (slot.messageId && entry.messageId) {
					return slot.role == "message" || entry.role == "message";
				}
				return (!slot.unitKeys.size || !entry.unitKey) &&
					(!slot.turnId || !entry.turnId || slot.turnId == entry.turnId) &&
					(!slot.turnKey || !entry.turnKey || slot.turnKey == entry.turnKey) &&
					(signature.startsWith(slot.signature) || slot.signature.startsWith(signature));
			}
			const local = byNode.get(entry.node);
			let slot = fits(local) && samePosition(local, entry) ? local : neighbors[index].map(alias => byNeighbor.get(alias)).find(fits);
			// Limit the search for newly identified or anonymous rows to the
			// few pixels where Firefox previously displayed the message.
			const pixel = Math.round(entry.position);
			for (const offset of [0, -1, 1, -2, 2]) {
				if (slot) {
					break;
				}
				const nearby = byPosition.get(pixel + offset);
				if (nearby) {
					slot = Array.from(nearby).find(other => samePosition(other, entry) && fits(other));
				}
			}
			claim(entry, slot);
		}
		// A changed branch invalidates the entire view. Keep the old bindings
		// intact so that the debug report can still show both versions.
		if (entries.some(entry => entry.conflict)) {
			return entries;
		}
		for (const [index, entry] of entries.entries()) {
			let slot = matches.get(entry);
			if (!slot) {
				let key = entry.key;
				if (!key || assigned.has(key)) {
					key = "observed@" + ++serial;
				}
				assigned.add(key);
				slot = { key, role: entry.role, unitKeys: new Set() };
			} else {
				const pixel = Math.round(slot.position), nearby = byPosition.get(pixel);
				nearby.delete(slot);
				if (!nearby.size) {
					byPosition.delete(pixel);
				}
			}
			addToIndex(byPosition, Math.round(entry.position), slot);
			if (slot.role == "message") {
				slot.role = entry.role;
			} else if (entry.role == "message") {
				entry.role = slot.role;
			}
			if (!slot.signature || !entry.identity) {
				slot.signature = entry.node.textContent.trim().slice(0, 256);
			}
			slot.ordinal ??= entry.ordinal;
			slot.turnId ||= entry.turnId;
			slot.turnKey ||= entry.turnKey;
			slot.messageId ||= entry.messageId;
			if (entry.unitKey) {
				slot.unitKeys.add(entry.unitKey);
				slot.lastUnit = entry.unitKey;
			}
			slot.position = entry.position;
			entry.key = slot.key;
			byNode.set(entry.node, slot);
			if (entry.ordinal !== undefined) {
				addToIndex(byNumber, entry.ordinal, slot);
			}
			for (const alias of entry.aliases) {
				addToIndex(byIdentity, alias, slot);
			}
			for (const alias of neighbors[index]) {
				byNeighbor.set(alias, slot);
			}
			// A later copy can contain more of the message but fewer labels.
			// Keep the strongest identifier Firefox has already seen.
			entry.identity = slot.messageId || entry.identity;
			if (debug) {
				entry.resolvedIdentity = entry.identity;
			}
		}
		return entries;
	};
}

// Group just the messages that contradict each other. A reply that follows
// a cycle still has a known place after that group. Iterative walks avoid
// exhausting the JavaScript call stack on long conversations.
function connectedGroups(graph) {
	const finished = [], seen = new Set();
	for (const start of graph.values()) {
		if (seen.has(start)) {
			continue;
		}
		seen.add(start);
		const steps = [{ node: start, edges: start.after.values() }];
		while (steps.length) {
			const step = steps.at(-1), next = step.edges.next();
			if (next.done) {
				finished.push(step.node);
				steps.pop();
			} else if (!seen.has(next.value)) {
				seen.add(next.value);
				steps.push({ node: next.value, edges: next.value.after.values() });
			}
		}
	}
	const groups = [];
	for (const start of finished.reverse()) {
		if (start.group) {
			continue;
		}
		const group = { rows: [], after: new Set(), incoming: 0 };
		const stack = [start];
		start.group = group;
		while (stack.length) {
			const node = stack.pop();
			group.rows.push(node.record);
			for (const other of node.before) {
				if (!other.group) {
					other.group = group;
					stack.push(other);
				}
			}
		}
		if (group.rows.length > 1) {
			// Numbered messages keep their relative order even if some of
			// the intervening messages have only a measured position.
			group.rows.sort((a, b) => a.position - b.position || a.key.localeCompare(b.key));
			const numbered = group.rows.filter(row => row.ordinal !== undefined).sort((a, b) => a.ordinal - b.ordinal);
			let index = 0;
			group.rows = group.rows.map(row => row.ordinal === undefined ? row : numbered[index++]);
		}
		groups.push(group);
	}
	for (const node of graph.values()) {
		for (const other of node.after) {
			if (node.group != other.group && !node.group.after.has(other.group)) {
				node.group.after.add(other.group);
				other.group.incoming++;
			}
		}
	}
	return groups;
}

// Keep observed neighbors separate from the constraints supplied by numbered
// turns. Analyzing a view must not change the evidence for a later visit.
export function analyzeOrder(records) {
	const graph = new Map(), numbered = new Map();
	for (const record of records.values()) {
		const node = { record, before: new Set(), after: new Set() };
		graph.set(record.key, node);
		if (record.ordinal !== undefined) {
			addToIndex(numbered, record.ordinal, node);
		}
	}
	function link(first, second) {
		first.after.add(second);
		second.before.add(first);
	}
	for (const node of graph.values()) {
		for (const key of node.record.next) {
			link(node, graph.get(key));
		}
	}
	let previous;
	for (const number of Array.from(numbered.keys()).sort((a, b) => a - b)) {
		const current = numbered.get(number);
		for (const first of previous || []) {
			for (const second of current) {
				link(first, second);
			}
		}
		previous = current;
	}
	const groups = connectedGroups(graph);
	const ready = groups.filter(group => !group.incoming);
	const ordered = [], gaps = [], conflicts = [];
	let last;
	while (ready.length) {
		if (ready.length > 1) {
			ready.sort((a, b) => b.rows[0].position - a.rows[0].position);
		}
		const group = ready.pop();
		// In a uniquely ordered graph every consecutive pair is linked.
		if (last && !last.after.has(group)) {
			gaps.push([last.rows.at(-1).key, group.rows[0].key]);
		}
		if (group.rows.length > 1 || group.rows[0].next.has(group.rows[0].key)) {
			conflicts.push(group.rows.map(record => record.key));
		}
		for (const row of group.rows) {
			ordered.push(row);
		}
		for (const next of group.after) {
			if (!--next.incoming) {
				ready.push(next);
			}
		}
		last = group;
	}
	return { ordered, gaps, conflicts };
}

// An earlier link can be retired only after two fresh, settled views show
// both endpoints in the opposite order. Keep any later disagreement visible.
export function confirmOrder(records, visits) {
	const observations = visits.map(sequence => new Map(sequence.map((key, index) => [key, index])));
	const removed = [];
	for (const record of records.values()) {
		for (const key of record.next) {
			let reversed = 0;
			for (const positions of observations) {
				if (positions.has(record.key) && positions.has(key)) {
					if (positions.get(record.key) < positions.get(key)) {
						reversed = 0;
						break;
					}
					reversed++;
				}
			}
			if (reversed >= 2) {
				record.next.delete(key);
				removed.push([record.key, key]);
			}
		}
	}
	return removed;
}

export function missingTurns(ordinals) {
	const gaps = [];
	let expected = 1;
	for (const number of Array.from(ordinals).sort((a, b) => a - b)) {
		if (number > expected) {
			gaps.push([expected, number - 1]);
		}
		expected = number + 1;
	}
	return gaps;
}

// A disputed boundary can sit below a very long reply. Center the viewport
// on the next message and, for a large blank area, check the space above it.
export function reviewPositions(records, order, missing, view) {
	const targets = [];
	// A sparse or constantly rearranging page must not start another full sweep.
	const maximumVisits = 12;
	function add(position) {
		const target = Math.max(0, Math.min(view.max, position - view.size / 2));
		if (targets.length < maximumVisits && targets.every(other => Math.abs(other - target) > view.size / 4)) {
			targets.push(target);
		}
	}
	for (const conflict of order.conflicts) {
		for (const key of conflict) {
			const position = records.get(key).position;
			add(position);
			// Two conflicting rows can have the same last known position.
			// Read them at different scroll positions to detect repeatable reversals.
			add(position - view.size / 3);
			add(position + view.size / 3);
		}
	}
	for (const [first, second] of order.gaps) {
		const before = records.get(first), after = records.get(second);
		add(after.position);
		const end = before.position + (before.height || 0);
		if (after.position - end > view.size / 2) {
			add((end + after.position) / 2);
			add(end);
		}
	}
	for (const [first, last] of missing) {
		if (targets.length == maximumVisits) {
			break;
		}
		const after = order.ordered.find(record => record.ordinal == last + 1);
		const before = order.ordered.find(record => record.ordinal == first - 1);
		if (after || before) {
			add(((after?.position ?? view.max) + (before ? before.position + (before.height || 0) : 0)) / 2);
		}
	}
	return targets;
}
