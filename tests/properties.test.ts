import { test } from "node:test";
import assert from "node:assert/strict";
import { rawText, readProperty } from "../src/properties.ts";

test("rawText", () => {
	for (const empty of [undefined, null, "", []]) assert.equal(rawText(empty), "");
	assert.equal(rawText(3), "3");
	assert.equal(rawText(false), "false");
	assert.equal(rawText(["a", "b"]), "a, b");
	assert.equal(rawText({ a: 1 }), '{"a":1}');
});

test("readProperty ignores case", () => {
	assert.equal(readProperty({ Status: "x" }, "status"), "x");
	assert.equal(readProperty(undefined, "status"), undefined);
});
