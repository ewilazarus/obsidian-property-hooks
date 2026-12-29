import { AbstractInputSuggest, Modal, PluginSettingTab, Setting, type App } from "obsidian";
import { rawText, readProperty } from "./properties.ts";
import type { Job } from "./dispatcher.ts";
import type PropertyHooksPlugin from "./main.ts";
import { ANY, DEFAULT_TIMEOUT_SECONDS } from "./rules.ts";
import type { Rule, RunRecord, RunStatus } from "./types.ts";

const STATUS_LABELS: Record<RunStatus, string> = {
	running: "Running",
	success: "Succeeded",
	failed: "Failed",
	timeout: "Timed out",
	error: "Could not start",
	skipped: "Skipped",
	cancelled: "Cancelled",
	interrupted: "Interrupted",
};

const column = (value: string) => (value === "" ? "(no value)" : value === ANY ? "any" : value);

export class PropertyHooksSettingTab extends PluginSettingTab {
	private readonly plugin: PropertyHooksPlugin;
	private historyEl: HTMLElement | null = null;

	constructor(app: App, plugin: PropertyHooksPlugin) {
		super(app, plugin);
		this.plugin = plugin;
		plugin.history.onChange = () => this.renderHistory();
	}

	display(): void {
		const { containerEl, plugin } = this;
		containerEl.empty();
		containerEl.addClass("property-hooks-settings");

		new Setting(containerEl)
			.setName("Rules")
			.setHeading()
			.setDesc("Run a command when a note's property changes, whether you move a card in a Bases Kanban view, edit the note, undo, sync, or use another plugin. Use * for any value; leave a value blank for no value.")
			.addButton((button) => button.setButtonText("Add rule").setCta().onClick(async () => {
				const rule: Rule = { id: crypto.randomUUID(), enabled: true, property: "status", from: ANY, to: ANY, command: "" };
				plugin.settings.rules.push(rule);
				plugin.approve(rule);
				await plugin.saveSettings();
				this.display();
			}));
		if (plugin.settings.rules.length === 0) containerEl.createEl("p", { cls: "property-hooks-empty", text: "No rules yet." });
		for (const rule of plugin.settings.rules) this.renderRule(containerEl.createDiv("property-hooks-rule"), rule);

		const help = containerEl.createEl("p", { cls: "setting-item-description" });
		help.appendText("Commands start in the vault folder and receive ");
		["FILE_PATH", "FILE_NAME", "FILE_BASENAME", "OLD_VALUE", "NEW_VALUE", "PROPERTY_NAME", "VAULT_PATH"]
			.forEach((name, i) => {
				if (i) help.appendText(", ");
				help.createEl("code", { text: name });
			});
		help.appendText(process.platform === "win32"
			? " as environment variables. For example, ./start.ps1 $env:FILE_PATH"
			: " as environment variables. Quote them, as in ./start.sh \"$FILE_PATH\"");
		help.appendText(". A command that changes the property its own rule watches can set the rule off again.");

		new Setting(containerEl).setName("Execution").setHeading();
		new Setting(containerEl)
			.setName("Timeout")
			.setDesc("Seconds a command may run before it is stopped.")
			.addText((text) => {
				text.inputEl.type = "number";
				text.inputEl.min = "1";
				text.setValue(String(plugin.settings.timeoutSeconds)).onChange(async (value) => {
					const seconds = Number(value);
					plugin.settings.timeoutSeconds = seconds > 0 ? seconds : DEFAULT_TIMEOUT_SECONDS;
					await plugin.saveSettings();
				});
			});
		new Setting(containerEl)
			.setName("Notify when a command is triggered")
			.setDesc("Failures always show a notice.")
			.addToggle((toggle) => toggle.setValue(plugin.settings.notifyOnStart).onChange(async (value) => {
				plugin.settings.notifyOnStart = value;
				await plugin.saveSettings();
			}));
		new Setting(containerEl)
			.setName("Shell")
			.setDesc("Program that runs the commands. Leave blank for the default: PowerShell on Windows, your login shell elsewhere. Applies to this device only.")
			.addText((text) => text.setPlaceholder("Default").setValue(plugin.shell).onChange((value) => {
				plugin.shell = value;
			}));

		new Setting(containerEl)
			.setName("History")
			.setHeading()
			.setDesc("The 50 most recent runs on this device.")
			.addButton((button) => button.setButtonText("Clear").onClick(() => plugin.history.clear()));
		this.historyEl = containerEl.createDiv("property-hooks-history");
		this.renderHistory();
	}

	hide(): void {
		this.historyEl = null;
		super.hide();
	}

	/** Redraws the tab if it is open. */
	refresh(): void {
		if (this.historyEl) this.display();
	}

	private renderRule(el: HTMLElement, rule: Rule): void {
		const { app, plugin } = this;
		const update = async (change: Partial<Rule>) => {
			// Editing a rule that is not approved must not approve the parts the user did not write.
			const approved = plugin.isApproved(rule);
			Object.assign(rule, change);
			if (approved) plugin.approve(rule);
			await plugin.saveSettings();
		};

		const fields = el.createDiv("property-hooks-fields");
		const field = (label: string, value: string, placeholder: string, options: () => string[], save: (value: string) => void) => {
			const wrapper = fields.createEl("label");
			wrapper.createSpan({ text: label });
			const input = wrapper.createEl("input", { type: "text", value, placeholder });
			input.addEventListener("input", () => save(input.value));
			new TextSuggest(app, input, options);
		};
		field("Property", rule.property, "status", () => this.propertyNames(), (property) => void update({ property: property.trim() }));
		const values = () => [ANY, ...this.propertyValues(rule.property)];
		field("From", rule.from, "(no value)", values, (from) => void update({ from }));
		field("To", rule.to, "(no value)", values, (to) => void update({ to }));

		const command = el.createEl("textarea", {
			cls: "property-hooks-command",
			placeholder: "./scripts/start-task.sh \"$FILE_PATH\"",
			attr: { "aria-label": "Command", rows: 2, spellcheck: "false" },
		});
		command.value = rule.command;
		command.addEventListener("input", () => void update({ command: command.value }));

		const actions = new Setting(el);
		if (!plugin.isApproved(rule)) {
			el.addClass("mod-unapproved");
			actions
				.setDesc("This rule was added or changed outside this device's settings. It will not run until you approve it. Read the command first.")
				.addButton((button) => button.setButtonText("Approve").onClick(() => {
					plugin.approve(rule);
					this.display();
				}));
		} else {
			actions.addButton((button) => button.setButtonText("Test").onClick(() => new TestModal(app, plugin, rule).open()));
		}
		actions
			.addExtraButton((button) => button.setIcon("trash-2").setTooltip("Delete rule").onClick(async () => {
				plugin.settings.rules.remove(rule);
				plugin.revoke(rule);
				await plugin.saveSettings();
				this.display();
			}))
			.addToggle((toggle) => toggle.setTooltip("Enabled").setValue(rule.enabled)
				.onChange((enabled) => void update({ enabled })));
	}

	private propertyNames(): string[] {
		const names = new Set<string>();
		for (const file of this.app.vault.getMarkdownFiles())
			for (const name of Object.keys(this.app.metadataCache.getFileCache(file)?.frontmatter ?? {})) names.add(name);
		return [...names].sort().concat("file.folder");
	}

	private propertyValues(property: string): string[] {
		if (property === "file.folder") return this.app.vault.getAllFolders(true).map((folder) => folder.path);
		const values = new Set<string>();
		for (const file of this.app.vault.getMarkdownFiles()) {
			const raw = readProperty(this.app.metadataCache.getFileCache(file)?.frontmatter, property);
			values.add(rawText(raw));
		}
		values.delete("");
		return [...values].sort();
	}

	private renderHistory(): void {
		const el = this.historyEl;
		if (!el) return;
		el.empty();
		const { records } = this.plugin.history;
		if (records.length === 0) el.createEl("p", { cls: "property-hooks-empty", text: "No commands have run yet." });
		for (const record of records) renderRecord(el, record);
	}
}

function renderRecord(parent: HTMLElement, record: RunRecord): void {
	const details = parent.createEl("details", "property-hooks-record");
	const summary = details.createEl("summary");
	summary.createSpan({ cls: `property-hooks-status mod-${record.status}`, text: STATUS_LABELS[record.status] });
	summary.createSpan({ text: `${record.filePath}: ${column(record.from)} → ${column(record.to)}` });
	if (record.test) summary.createSpan({ cls: "property-hooks-muted", text: "test" });
	summary.createSpan({ cls: "property-hooks-muted", text: new Date(record.timestamp).toLocaleString() });
	renderResult(details, record);
}

function renderResult(el: HTMLElement, record: RunRecord): void {
	el.createEl("pre", { text: record.command });
	const facts = [`Property: ${record.property}`];
	if (record.exitCode !== null) facts.push(`Exit code: ${record.exitCode}`);
	if (record.status !== "running") facts.push(`Duration: ${(record.durationMs / 1000).toFixed(2)} s`);
	el.createEl("p", { cls: "property-hooks-muted", text: facts.join(" · ") });
	for (const stream of ["stdout", "stderr"] as const) {
		if (!record[stream]) continue;
		el.createEl("div", { cls: "property-hooks-muted", text: stream });
		el.createEl("pre", { text: record[stream] });
	}
}

class TextSuggest extends AbstractInputSuggest<string> {
	private readonly input: HTMLInputElement;
	private readonly options: () => string[];

	constructor(app: App, input: HTMLInputElement, options: () => string[]) {
		super(app, input);
		this.input = input;
		this.options = options;
	}

	protected getSuggestions(query: string): string[] {
		const needle = query.toLowerCase();
		return this.options().filter((option) => option.toLowerCase().includes(needle));
	}

	renderSuggestion(value: string, el: HTMLElement): void {
		el.setText(value);
	}

	selectSuggestion(value: string): void {
		this.setValue(value);
		this.input.dispatchEvent(new Event("input"));
		this.close();
	}
}

class TestModal extends Modal {
	private readonly plugin: PropertyHooksPlugin;
	private readonly rule: Rule;

	constructor(app: App, plugin: PropertyHooksPlugin, rule: Rule) {
		super(app);
		this.plugin = plugin;
		this.rule = rule;
	}

	onOpen(): void {
		const { app, plugin, rule, contentEl } = this;
		this.setTitle("Test command");
		const active = app.workspace.getActiveFile();
		const file = active?.extension === "md" ? active : app.vault.getMarkdownFiles()[0];
		const job: Job = {
			path: file?.path ?? "Sample note.md",
			property: rule.property,
			from: rule.from === ANY ? "Old value" : rule.from,
			to: rule.to === ANY ? "New value" : rule.to,
		};
		contentEl.createEl("p", { text: "This really runs the command, with the values below. The note itself is not changed." });
		contentEl.createEl("pre", { text: rule.command || "(empty command)" });
		new Setting(contentEl).setName("File").addText((text) => text.setValue(job.path).onChange((v) => { job.path = v; }));
		new Setting(contentEl).setName("Old value").addText((text) => text.setValue(job.from).onChange((v) => { job.from = v; }));
		new Setting(contentEl).setName("New value").addText((text) => text.setValue(job.to).onChange((v) => { job.to = v; }));
		const buttons = new Setting(contentEl);
		const output = contentEl.createDiv();
		buttons.addButton((button) => button.setButtonText("Run").setCta().setDisabled(!rule.command.trim()).onClick(async () => {
			button.setDisabled(true);
			output.setText("Running…");
			const record = await plugin.dispatcher.execute({ ...job }, rule.command, true);
			button.setDisabled(false);
			output.empty();
			output.createEl("p", { cls: `property-hooks-status mod-${record.status}`, text: STATUS_LABELS[record.status] });
			renderResult(output, record);
		}));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
