import { test } from "node:test";
import assert from "node:assert/strict";
import { approve, isApproved, matchRules, parseSettings } from "../src/rules.ts";
import type { Rule } from "../src/types.ts";

const rule = (over: Partial<Rule> = {}): Rule => ({
	id: "r", enabled: true, property: "status", from: "Todo", to: "In Progress", command: "true", ...over,
});
const move = { property: "status", from: "Todo", to: "In Progress" };

test("matches only the exact transition", () => {
	assert.equal(matchRules([rule()], move).length, 1);
	assert.equal(matchRules([rule()], { ...move, from: "Done" }).length, 0);
	assert.equal(matchRules([rule()], { ...move, to: "Done" }).length, 0);
	assert.equal(matchRules([rule()], { ...move, property: "stage" }).length, 0);
});

test("property names ignore case, as in Obsidian; values do not", () => {
	assert.equal(matchRules([rule({ property: "Status" })], move).length, 1);
	assert.equal(matchRules([rule({ from: "todo" })], move).length, 0);
});

test("* matches anything, including no value", () => {
	assert.equal(matchRules([rule({ from: "*" })], { ...move, from: "" }).length, 1);
	assert.equal(matchRules([rule({ from: "*", to: "*" })], { ...move, to: "" }).length, 1);
});

test("an empty side matches only the no-value column", () => {
	assert.equal(matchRules([rule({ from: "" })], { ...move, from: "" }).length, 1);
	assert.equal(matchRules([rule({ from: "" })], move).length, 0);
});

test("skips disabled and incomplete rules and keeps list order", () => {
	const rules = [
		rule({ id: "a" }), rule({ id: "off", enabled: false }), rule({ id: "blank", command: "  " }),
		rule({ id: "noprop", property: "" }), rule({ id: "b", from: "*" }),
	];
	assert.deepEqual(matchRules(rules, move).map((r) => r.id), ["a", "b"]);
});

test("approval covers the exact rule content", () => {
	const original = rule();
	const approvals = approve({}, original);
	assert.ok(isApproved(approvals, original));
	assert.ok(isApproved(approvals, { ...original, enabled: false }));
	for (const change of [{ command: "evil" }, { from: "*" }, { to: "*" }, { property: "x" }, { id: "other" }])
		assert.ok(!isApproved(approvals, { ...original, ...change }), JSON.stringify(change));
	assert.ok(!isApproved({}, rule({ id: "constructor" })));
});

test("parseSettings tolerates missing and malformed data", () => {
	assert.deepEqual(parseSettings(null), { rules: [], timeoutSeconds: 60, notifyOnStart: true });
	const parsed = parseSettings({ timeoutSeconds: -4, rules: [null, { command: 5 }, { id: "x", command: "ls", property: "p", from: "a", to: "b", enabled: "yes" }] });
	assert.equal(parsed.timeoutSeconds, 60);
	assert.equal(parsed.rules.length, 1);
	assert.equal(parsed.rules[0]!.enabled, false);
});
