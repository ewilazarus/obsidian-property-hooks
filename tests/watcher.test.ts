import { test } from "node:test";
import assert from "node:assert/strict";
import { PropertyWatcher } from "../src/watcher.ts";

const file: any = { path: "a.md" };
function setup() {
	const seen: string[] = [];
	const w = new PropertyWatcher((m) => seen.push(`${m.property}:${m.from}>${m.to}`));
	return { w, seen };
}

test("reports changed, added and removed properties", () => {
	const { w, seen } = setup();
	w.remember(file, { status: "Todo", old: 1 });
	w.update(file, { status: "Done", new: true });
	assert.deepEqual(seen.sort(), ["new:>true", "old:1>", "status:Todo>Done"]);
});

test("the first sight of a file is a baseline, not a change", () => {
	const { w, seen } = setup();
	w.update(file, { status: "Todo" });
	assert.deepEqual(seen, []);
	w.update(file, { status: "Done" });
	assert.deepEqual(seen, ["status:Todo>Done"]);
});

test("body edits, reordering and renaming the case of a key are not changes", () => {
	const { w, seen } = setup();
	w.remember(file, { a: 1, tags: ["x", "y"] });
	w.update(file, { tags: ["x", "y"], A: 1 });
	assert.deepEqual(seen, []);
});

test("lists are joined; adding the first property to a plain note counts", () => {
	const { w, seen } = setup();
	w.remember(file, undefined);
	w.update(file, { tags: ["x", "y"] });
	assert.deepEqual(seen, ["tags:>x, y"]);
});

test("moving a file reports file.folder", () => {
	const { w, seen } = setup();
	w.moved(file, "Inbox", "Archive");
	w.moved(file, "Archive", "Archive");
	assert.deepEqual(seen, ["file.folder:Inbox>Archive"]);
});
