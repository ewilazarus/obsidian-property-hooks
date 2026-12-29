import type { RunRecord } from "./types.ts";

const MAX_RECORDS = 50;

/** Recent runs, newest first. */
export class History {
	records: RunRecord[];
	onChange: () => void = () => {};
	private readonly save: (records: RunRecord[]) => void;

	constructor(load: () => unknown, save: (records: RunRecord[]) => void) {
		this.save = save;
		const stored = load();
		// Nothing can still be running when the plugin loads.
		this.records = (Array.isArray(stored) ? (stored as RunRecord[]) : [])
			.map((r) => (r.status === "running" ? { ...r, status: "interrupted" as const } : r));
	}

	add(record: RunRecord): void {
		this.commit([record, ...this.records].slice(0, MAX_RECORDS));
	}

	update(record: RunRecord): void {
		this.commit(this.records.map((r) => (r.id === record.id ? record : r)));
	}

	clear(): void {
		this.commit([]);
	}

	private commit(records: RunRecord[]): void {
		this.records = records;
		this.save(records);
		this.onChange();
	}
}
