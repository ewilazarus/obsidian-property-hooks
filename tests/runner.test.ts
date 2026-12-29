import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { baseEnvironment, runCommand, shellInvocation } from "../src/runner.ts";

const posix = { skip: process.platform === "win32" };
const cwd = mkdtempSync(join(tmpdir(), "property-hooks-"));
// HOME points at an empty folder so the login shell does not read the developer's own profile.
const run = (command: string, { env, ...extra }: { env?: Record<string, string>; timeoutMs?: number; shell?: string } = {}) =>
	runCommand({ command, cwd, env: { HOME: cwd, ...env }, timeoutMs: 10_000, shell: "/bin/sh", ...extra }).result;

test("captures output, exit code and duration", posix, async () => {
	const r = await run("echo out; echo err >&2; exit 3");
	assert.equal(r.status, "failed");
	assert.equal(r.exitCode, 3);
	assert.equal(r.stdout, "out\n");
	assert.equal(r.stderr, "err\n");
	assert.ok(r.durationMs >= 0);
	assert.equal((await run("true")).status, "success");
});

test("hostile values arrive intact and are never executed", posix, async () => {
	const nasty = `a"; touch pwned; $(touch pwned) \`touch pwned\` '\n b.md`;
	const r = await run(`printf %s "$FILE_PATH"`, { env: { FILE_PATH: nasty } });
	assert.equal(r.stdout, nasty);
	assert.ok(!existsSync(join(cwd, "pwned")));
});

test("missing executable, permission error and missing shell are reported", posix, async () => {
	assert.equal((await run("no-such-program-xyz")).exitCode, 127);
	assert.equal((await run("/etc/hosts")).exitCode, 126);
	const r = await run("true", { shell: "/no/such/shell" });
	assert.equal(r.status, "error");
	assert.match(r.stderr, /ENOENT/);
});

test("a timeout stops the whole process tree", posix, async () => {
	const r = await run("(sleep 1; touch survived) & sleep 30", { timeoutMs: 200 });
	assert.equal(r.status, "timeout");
	assert.ok(r.durationMs < 5000);
	await new Promise((done) => setTimeout(done, 1200));
	assert.ok(!existsSync(join(cwd, "survived")));
});

test("a background process does not hold the run open", posix, async () => {
	const r = await run("sleep 5 & echo done");
	assert.equal(r.status, "success");
	assert.equal(r.stdout, "done\n");
	assert.ok(r.durationMs < 3000);
});

test("cancel stops a running command", posix, async () => {
	const handle = runCommand({ command: "sleep 30", cwd, env: {}, timeoutMs: 60_000, shell: "/bin/sh" });
	setTimeout(() => handle.cancel(), 50);
	assert.equal((await handle.result).status, "cancelled");
});

test("keeps only the end of large output", posix, async () => {
	const r = await run("yes | head -c 200000; echo END");
	assert.ok(r.stdout.length < 9000);
	assert.match(r.stdout, /END\n$/);
});

test("only allowlisted variables are inherited", () => {
	const env = baseEnvironment({ PATH: "/bin", HOME: "/h", LC_ALL: "C", AWS_SECRET_ACCESS_KEY: "s", GITHUB_TOKEN: "t" });
	assert.deepEqual(env, { PATH: "/bin", HOME: "/h", LC_ALL: "C" });
});

test("shell selection", () => {
	assert.deepEqual(shellInvocation("x", "linux", "/bin/zsh"), { file: "/bin/zsh", args: ["-l", "-c", "x"] });
	const win = shellInvocation("x", "win32", "");
	assert.equal(win.file, "powershell.exe");
	assert.equal(win.args.at(-2), "-Command");
	assert.match(win.args.at(-1)!, /^x\n/);
});
