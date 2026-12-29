import { test } from "node:test";
import assert from "node:assert/strict";
import { Dispatcher, contextEnv, type Job } from "../src/dispatcher.ts";
import { History } from "../src/history.ts";
import { approve } from "../src/rules.ts";
import type { RunRecord, Rule } from "../src/types.ts";
import type { RunOptions, RunResult } from "../src/runner.ts";

const ok: RunResult = { status: "success", exitCode: 0, stdout: "", stderr: "", durationMs: 1 };
const rule = (id: string, over: Partial<Rule> = {}): Rule =>
	({ id, enabled: true, property: "status", from: "*", to: "Done", command: `cmd-${id}`, ...over });
const move = (file: any, to = "Done"): any => ({ file, property: "status", from: "Todo", to });

function setup(rules: Rule[], approved = rules) {
	let stored: unknown = null;
	const history = new History(() => stored, (v) => { stored = JSON.parse(JSON.stringify(v)); });
	const started: { options: RunOptions; finish: (r?: RunResult) => void; cancelled: boolean }[] = [];
	const finished: RunRecord[] = [];
	const announced: string[] = [];
	const unapproved: string[] = [];
	const gone = new Set<unknown>();
	const d = new Dispatcher({
		history,
		config: () => ({
			rules, approvals: approved.reduce(approve, {}), timeoutMs: 1000, shell: "", vaultPath: "/vault",
		}),
		resolve: (f) => (gone.has(f) ? null : f.path),
		run: (options) => {
			let finish!: (r?: RunResult) => void;
			const result = new Promise<RunResult>((r) => { finish = (v = ok) => r(v); });
			const item = { options, finish, cancelled: false };
			started.push(item);
			return { result, cancel: () => { item.cancelled = true; finish({ ...ok, status: "cancelled" }); } };
		},
		onStarted: (r) => announced.push(r.command),
		onFinished: (r) => finished.push(r),
		onUnapproved: (r) => unapproved.push(r.id),
	});
	return { d, history, started, announced, finished, unapproved, gone };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test("runs every matching rule once, in order, even after a failure", async () => {
	const s = setup([rule("a"), rule("b"), rule("no", { to: "Todo" })]);
	s.d.handleChange(move({ path: "x.md" }));
	await tick();
	assert.deepEqual(s.started.map((x) => x.options.command), ["cmd-a"]);
	assert.deepEqual(s.announced, ["cmd-a"]);
	s.started[0]!.finish({ ...ok, status: "failed", exitCode: 1 });
	await tick();
	assert.deepEqual(s.started.map((x) => x.options.command), ["cmd-a", "cmd-b"]);
	s.started[1]!.finish();
	await tick();
	assert.deepEqual(s.finished.map((r) => r.status), ["failed", "success"]);
});

test("different files run in parallel; the same file queues", async () => {
	const s = setup([rule("a")]);
	const x = { path: "x.md" }, y = { path: "y.md" };
	s.d.handleChange(move(x)); s.d.handleChange(move(y)); s.d.handleChange(move(x));
	await tick();
	assert.equal(s.started.length, 2);
	s.started[0]!.finish();
	await tick();
	assert.equal(s.started.length, 3);
});

test("unapproved rules never run", async () => {
	const s = setup([rule("a")], []);
	s.d.handleChange(move({ path: "x.md" }));
	await tick();
	assert.equal(s.started.length, 0);
	assert.deepEqual(s.unapproved, ["a"]);
});

test("a queued run follows renames and skips deleted files", async () => {
	const s = setup([rule("a")]);
	const x = { path: "x.md" };
	s.d.handleChange(move(x)); s.d.handleChange(move(x)); s.d.handleChange(move(x));
	await tick();
	x.path = "sub/renamed.md";
	s.started[0]!.finish();
	await tick();
	assert.equal(s.started[1]!.options.env.FILE_PATH, "/vault/sub/renamed.md");
	s.gone.add(x);
	s.started[1]!.finish();
	await tick();
	assert.equal(s.started.length, 2);
	assert.equal(s.finished.at(-1)!.status, "skipped");
});

test("dispose cancels running work and drops queued work", async () => {
	const s = setup([rule("a"), rule("b")]);
	s.d.handleChange(move({ path: "x.md" }));
	await tick();
	s.d.dispose();
	await tick();
	assert.ok(s.started[0]!.cancelled);
	assert.equal(s.started.length, 1);
});

test("a command that cannot be started is recorded and does not block the next", async () => {
	const s = setup([rule("a"), rule("b")]);
	const deps = (s.d as any).deps;
	const run = deps.run;
	deps.run = () => { deps.run = run; throw new TypeError("bad value"); };
	s.d.handleChange(move({ path: "x.md" }));
	await tick();
	assert.equal(s.finished[0]!.status, "error");
	assert.equal(s.started[0]!.options.command, "cmd-b");
});

test("context variables", () => {
	const job: Job = { path: "notes/My note.v2.md", property: "status", from: "Todo", to: "Done" };
	assert.deepEqual(contextEnv(job, "/vault"), {
		FILE_PATH: "/vault/notes/My note.v2.md", FILE_NAME: "My note.v2.md", FILE_BASENAME: "My note.v2",
		OLD_VALUE: "Todo", NEW_VALUE: "Done", PROPERTY_NAME: "status", VAULT_PATH: "/vault",
	});
});

test("history is capped, clearable, and marks runs cut off by a restart", () => {
	let stored: unknown = null;
	const open = () => new History(() => stored, (v) => { stored = JSON.parse(JSON.stringify(v)); });
	const h = open();
	const rec = (id: string): RunRecord => ({ ...move({}), id, timestamp: 1, filePath: "x", command: "c", status: "running", exitCode: null, durationMs: 0, stdout: "", stderr: "", test: false });
	for (let i = 0; i < 60; i++) h.add(rec(String(i)));
	assert.equal(h.records.length, 50);
	assert.equal(h.records[0]!.id, "59");
	h.update({ ...rec("59"), status: "success" });
	const reopened = open();
	assert.equal(reopened.records[0]!.status, "success");
	assert.equal(reopened.records[1]!.status, "interrupted");
	reopened.clear();
	assert.equal(open().records.length, 0);
});
