import type { TFile } from "obsidian";
import { rawText } from "./properties.ts";
import type { Transition } from "./types.ts";

export interface PropertyChange extends Transition {
	file: TFile;
}

type Frontmatter = Record<string, unknown> | undefined;

/** Finds property changes from any source by comparing each note with its last known properties. */
export class PropertyWatcher {
	/** Property name in lower case -> its name as written and its value. */
	private readonly known = new WeakMap<TFile, Map<string, { name: string; text: string }>>();
	private readonly onChange: (change: PropertyChange) => void;

	constructor(onChange: (change: PropertyChange) => void) {
		this.onChange = onChange;
	}

	/** Records a note's current properties without reporting anything. */
	remember(file: TFile, frontmatter: Frontmatter): void {
		this.known.set(file, new Map(Object.entries(frontmatter ?? {})
			.map(([name, raw]) => [name.toLowerCase(), { name, text: rawText(raw) }])));
	}

	update(file: TFile, frontmatter: Frontmatter): void {
		const before = this.known.get(file);
		this.remember(file, frontmatter);
		const after = this.known.get(file);
		if (!before || !after) return;
		for (const key of new Set([...before.keys(), ...after.keys()])) {
			const property = (after.get(key) ?? before.get(key))!.name;
			this.report(file, property, before.get(key)?.text ?? "", after.get(key)?.text ?? "");
		}
	}

	moved(file: TFile, from: string, to: string): void {
		this.report(file, "file.folder", from, to);
	}

	private report(file: TFile, property: string, from: string, to: string): void {
		if (from !== to) this.onChange({ file, property, from, to });
	}
}
