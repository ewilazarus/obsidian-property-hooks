import type { Rule, Settings, Transition } from "./types.ts";

export const ANY = "*";
export const DEFAULT_TIMEOUT_SECONDS = 60;

/** Rule id -> fingerprint of the content approved on this device. */
export type Approvals = Record<string, string>;

const matchesValue = (pattern: string, value: string) => pattern === ANY || pattern === value;

export function matchRules(rules: Rule[], change: Transition): Rule[] {
	return rules.filter((rule) =>
		rule.enabled
		&& rule.command.trim() !== ""
		&& rule.property.trim() !== ""
		// Obsidian treats property names as case-insensitive.
		&& rule.property.trim().toLowerCase() === change.property.toLowerCase()
		&& matchesValue(rule.from, change.from)
		&& matchesValue(rule.to, change.to));
}

const fingerprint = (rule: Rule) => JSON.stringify([rule.property, rule.from, rule.to, rule.command]);

export function isApproved(approvals: Approvals, rule: Rule): boolean {
	return Object.hasOwn(approvals, rule.id) && approvals[rule.id] === fingerprint(rule);
}

export function approve(approvals: Approvals, rule: Rule): Approvals {
	return { ...approvals, [rule.id]: fingerprint(rule) };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Reads `data.json`, which sync or a person may have altered. */
export function parseSettings(data: unknown): Settings {
	const source = isObject(data) ? data : {};
	const seconds = source.timeoutSeconds;
	const rules: Rule[] = [];
	for (const raw of Array.isArray(source.rules) ? source.rules : []) {
		if (!isObject(raw) || !text(raw.id)) continue;
		rules.push({
			id: text(raw.id),
			enabled: raw.enabled === true,
			property: text(raw.property),
			from: text(raw.from),
			to: text(raw.to),
			command: text(raw.command),
		});
	}
	return {
		rules,
		timeoutSeconds: typeof seconds === "number" && seconds > 0 ? seconds : DEFAULT_TIMEOUT_SECONDS,
		notifyOnStart: source.notifyOnStart !== false,
	};
}
