export interface Rule {
	id: string;
	enabled: boolean;
	/** Property name as written in frontmatter, or `file.folder`. */
	property: string;
	/** Exact value, `*` for any value, or empty for "no value". */
	from: string;
	to: string;
	command: string;
}

export interface Settings {
	rules: Rule[];
	timeoutSeconds: number;
	/** Show a notice when a command is triggered. */
	notifyOnStart: boolean;
}

/** A property change, reduced to what rules match on. */
export interface Transition {
	property: string;
	from: string;
	to: string;
}

export type RunStatus =
	| "running"
	| "success"
	| "failed"
	| "timeout"
	| "error"
	| "skipped"
	| "cancelled"
	| "interrupted";

export interface RunRecord extends Transition {
	id: string;
	timestamp: number;
	filePath: string;
	command: string;
	status: RunStatus;
	exitCode: number | null;
	durationMs: number;
	stdout: string;
	stderr: string;
	/** Started from the settings tab instead of by a change. */
	test: boolean;
}
