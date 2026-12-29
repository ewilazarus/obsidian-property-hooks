/** Reads a frontmatter property the way Obsidian does, ignoring the case of its name. */
export function readProperty(frontmatter: Record<string, unknown> | undefined, name: string): unknown {
	if (!frontmatter) return undefined;
	const key = Object.keys(frontmatter).find((k) => k.toLowerCase() === name.toLowerCase());
	return key === undefined ? undefined : frontmatter[key];
}

/** Text of a raw frontmatter value, in the form rules match on. */
export function rawText(raw: unknown): string {
	if (raw === null || raw === undefined) return "";
	if (Array.isArray(raw)) return raw.map(rawText).join(", ");
	return typeof raw === "object" ? JSON.stringify(raw) : String(raw);
}
