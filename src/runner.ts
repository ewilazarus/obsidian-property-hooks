import { spawn } from "node:child_process";
import { userInfo } from "node:os";
import type { Readable } from "node:stream";

const OUTPUT_LIMIT = 8 * 1024;
/** How long to wait for remaining output once the shell itself has exited. */
const DRAIN_MS = 250;
const KILL_GRACE_MS = 2000;

const INHERITED = new Set([
	"PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "TMPDIR", "TZ",
	"XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR",
	"DISPLAY", "WAYLAND_DISPLAY", "DBUS_SESSION_BUS_ADDRESS",
	"SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "USERNAME", "USERPROFILE",
	"HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)",
	"PSMODULEPATH",
]);

export interface RunOptions {
	command: string;
	cwd: string;
	env: Record<string, string>;
	timeoutMs: number;
	/** Shell program; empty means the platform default. */
	shell: string;
}

export interface RunResult {
	status: "success" | "failed" | "timeout" | "error" | "cancelled";
	exitCode: number | null;
	stdout: string;
	stderr: string;
	durationMs: number;
}

export interface RunHandle {
	result: Promise<RunResult>;
	cancel(): void;
}

/** The variables a command may inherit. Tokens and other secrets stay behind. */
export function baseEnvironment(source: NodeJS.ProcessEnv): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(source)) {
		const name = key.toUpperCase();
		if (value !== undefined && (INHERITED.has(name) || name.startsWith("LC_"))) env[key] = value;
	}
	return env;
}

function loginShell(): string {
	try {
		return userInfo().shell || "/bin/sh";
	} catch {
		return "/bin/sh";
	}
}

export function shellInvocation(
	command: string,
	platform: NodeJS.Platform,
	shell: string,
): { file: string; args: string[] } {
	if (platform === "win32") {
		// Not cmd.exe: it expands %FILE_PATH% before parsing, so a file name could inject commands.
		// PowerShell exits 0 or 1 by default; the suffix passes on a program's own exit code.
		const suffix = "\n$ok = $?; if ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }; if (-not $ok) { exit 1 }";
		return {
			file: shell || "powershell.exe",
			args: ["-NoProfile", "-NonInteractive", "-Command", command + suffix],
		};
	}
	// A login shell, because apps started from the desktop do not get the user's PATH.
	return { file: shell || loginShell(), args: ["-l", "-c", command] };
}

function collectTail(stream: Readable): () => string {
	let tail = Buffer.alloc(0);
	stream.on("data", (chunk: Buffer) => {
		tail = Buffer.concat([tail, chunk]);
		if (tail.length > OUTPUT_LIMIT) tail = tail.subarray(-OUTPUT_LIMIT);
	});
	stream.on("error", () => {});
	return () => tail.toString("utf8");
}

export function runCommand(options: RunOptions): RunHandle {
	const started = performance.now();
	const windows = process.platform === "win32";
	const { file, args } = shellInvocation(options.command, process.platform, options.shell);
	const child = spawn(file, args, {
		cwd: options.cwd,
		env: { ...baseEnvironment(process.env), ...options.env },
		stdio: ["ignore", "pipe", "pipe"],
		// Own process group, so a timeout can stop everything the command started.
		detached: !windows,
		windowsHide: true,
	});
	const stdout = collectTail(child.stdout);
	const stderr = collectTail(child.stderr);
	let stopped: "timeout" | "cancelled" | null = null;

	const signal = (name: "SIGTERM" | "SIGKILL") => {
		if (child.pid === undefined) return;
		if (windows) {
			spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" })
				.on("error", () => child.kill());
			return;
		}
		try {
			process.kill(-child.pid, name);
		} catch {
			// The group has already exited.
		}
	};
	const stop = (reason: "timeout" | "cancelled") => {
		if (stopped || child.exitCode !== null || child.signalCode !== null) return;
		stopped = reason;
		signal("SIGTERM");
		if (!windows) setTimeout(() => signal("SIGKILL"), KILL_GRACE_MS);
	};

	const result = new Promise<RunResult>((resolve) => {
		const timer = setTimeout(() => stop("timeout"), options.timeoutMs);
		let settled = false;
		const settle = (status: RunResult["status"], exitCode: number | null, error = "") => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			child.stdout.destroy();
			child.stderr.destroy();
			resolve({
				status,
				exitCode,
				stdout: stdout(),
				stderr: stderr() + error,
				durationMs: Math.round(performance.now() - started),
			});
		};
		const finish = (code: number | null) => settle(stopped ?? (code === 0 ? "success" : "failed"), code);
		child.on("error", (error) => settle("error", null, error.message));
		child.on("close", finish);
		// "close" waits for background processes that hold the output open; do not wait for those.
		child.on("exit", (code) => setTimeout(() => finish(code), DRAIN_MS));
	});
	return { result, cancel: () => stop("cancelled") };
}
