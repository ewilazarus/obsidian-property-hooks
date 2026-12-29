import { basename, extname, join } from "node:path";
import type { TFile } from "obsidian";
import type { History } from "./history.ts";
import { isApproved, matchRules, type Approvals } from "./rules.ts";
import type { RunHandle, RunOptions } from "./runner.ts";
import type { Rule, RunRecord, Transition } from "./types.ts";
import type { PropertyChange } from "./watcher.ts";

/** What a command is told about a change. The path is relative to the vault. */
export interface Job extends Transition {
	path: string;
}

export interface DispatcherConfig {
	rules: Rule[];
	approvals: Approvals;
	timeoutMs: number;
	shell: string;
	vaultPath: string;
}

export interface DispatcherDeps {
	history: History;
	config: () => DispatcherConfig;
	/** Current vault path of a file, or null once it is deleted. */
	resolve: (file: TFile) => string | null;
	run: (options: RunOptions) => RunHandle;
	onStarted: (record: RunRecord) => void;
	onFinished: (record: RunRecord) => void;
	onUnapproved: (rule: Rule) => void;
}

export function contextEnv(job: Job, vaultPath: string): Record<string, string> {
	const name = basename(job.path);
	return {
		FILE_PATH: join(vaultPath, job.path),
		FILE_NAME: name,
		FILE_BASENAME: basename(name, extname(name)),
		OLD_VALUE: job.from,
		NEW_VALUE: job.to,
		PROPERTY_NAME: job.property,
		VAULT_PATH: vaultPath,
	};
}

export class Dispatcher {
	private readonly queues = new Map<TFile, Promise<void>>();
	private readonly running = new Set<RunHandle>();
	private readonly deps: DispatcherDeps;
	private disposed = false;

	constructor(deps: DispatcherDeps) {
		this.deps = deps;
	}

	handleChange(change: PropertyChange): void {
		const { rules, approvals } = this.deps.config();
		for (const rule of matchRules(rules, change)) {
			if (isApproved(approvals, rule)) this.enqueue(change, { ...rule });
			else this.deps.onUnapproved(rule);
		}
	}

	private enqueue(change: PropertyChange, rule: Rule): void {
		const previous = this.queues.get(change.file) ?? Promise.resolve();
		const next = previous.then(async () => {
			if (this.disposed) return;
			// Resolved now rather than when queued, so renames are followed.
			const path = this.deps.resolve(change.file);
			const { property, from, to } = change;
			const job: Job = { path: path ?? change.file.path, property, from, to };
			if (path === null) this.skip(job, rule);
			else await this.execute(job, rule.command, false);
		}).catch((error) => console.error("Property Hooks:", error)).finally(() => {
			if (this.queues.get(change.file) === next) this.queues.delete(change.file);
		});
		this.queues.set(change.file, next);
	}

	private record(job: Job, command: string, test: boolean): RunRecord {
		return {
			id: crypto.randomUUID(),
			timestamp: Date.now(),
			filePath: job.path,
			property: job.property,
			from: job.from,
			to: job.to,
			command,
			status: "running",
			exitCode: null,
			durationMs: 0,
			stdout: "",
			stderr: "",
			test,
		};
	}

	private skip(job: Job, rule: Rule): void {
		const record: RunRecord = {
			...this.record(job, rule.command, false),
			status: "skipped",
			stderr: "The file was deleted before the command could start.",
		};
		this.deps.history.add(record);
		this.deps.onFinished(record);
	}

	async execute(job: Job, command: string, test: boolean): Promise<RunRecord> {
		const { history, run, onStarted, onFinished } = this.deps;
		const { timeoutMs, shell, vaultPath } = this.deps.config();
		const record = this.record(job, command, test);
		history.add(record);
		onStarted(record);
		let finished: RunRecord;
		try {
			const handle = run({ command, cwd: vaultPath, env: contextEnv(job, vaultPath), timeoutMs, shell });
			this.running.add(handle);
			finished = { ...record, ...(await handle.result) };
			this.running.delete(handle);
		} catch (error) {
			// spawn throws on values it cannot pass on, such as text containing a NUL character.
			finished = { ...record, status: "error", stderr: String(error) };
		}
		history.update(finished);
		onFinished(finished);
		return finished;
	}

	/** Stops running commands and drops queued ones. */
	dispose(): void {
		this.disposed = true;
		for (const handle of this.running) handle.cancel();
	}
}
