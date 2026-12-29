import { basename, dirname } from "node:path";
import { FileSystemAdapter, Notice, Platform, Plugin, TFile } from "obsidian";
import { Dispatcher } from "./dispatcher.ts";
import { History } from "./history.ts";
import { approve, isApproved, parseSettings, type Approvals } from "./rules.ts";
import { runCommand } from "./runner.ts";
import { PropertyHooksSettingTab } from "./settings.ts";
import { PropertyWatcher } from "./watcher.ts";
import type { Rule, RunRecord, Settings } from "./types.ts";

// Kept in this device's local storage, not in the vault. See "Security" in the README.
const APPROVALS_KEY = "property-hooks-approvals";
const SHELL_KEY = "property-hooks-shell";
const HISTORY_KEY = "property-hooks-history";

export default class PropertyHooksPlugin extends Plugin {
	declare settings: Settings;
	history!: History;
	dispatcher!: Dispatcher;
	private approvals: Approvals = {};
	private settingTab!: PropertyHooksSettingTab;

	async onload(): Promise<void> {
		const { adapter } = this.app.vault;
		if (!Platform.isDesktopApp || !(adapter instanceof FileSystemAdapter)) return;

		this.settings = parseSettings(await this.loadData());
		const approvals: unknown = this.app.loadLocalStorage(APPROVALS_KEY);
		this.approvals = approvals && typeof approvals === "object" ? (approvals as Approvals) : {};
		this.history = new History(
			() => this.app.loadLocalStorage(HISTORY_KEY),
			(records) => this.app.saveLocalStorage(HISTORY_KEY, records),
		);

		this.dispatcher = new Dispatcher({
			history: this.history,
			config: () => ({
				rules: this.settings.rules,
				approvals: this.approvals,
				timeoutMs: this.settings.timeoutSeconds * 1000,
				shell: this.shell,
				vaultPath: adapter.getBasePath(),
			}),
			resolve: (file) => (this.app.vault.getAbstractFileByPath(file.path) === file ? file.path : null),
			run: runCommand,
			onStarted: (record) => {
				if (this.settings.notifyOnStart && !record.test)
					new Notice(`Property Hooks: ${basename(record.filePath, ".md")}: ${record.from || "(no value)"} → ${record.to || "(no value)"}\nRunning ${record.command}`);
			},
			onFinished: (record) => this.notifyFailure(record),
			onUnapproved: () =>
				new Notice("Property Hooks: a rule matched but is not approved on this device. Review it in settings."),
		});
		this.register(() => this.dispatcher.dispose());

		this.settingTab = new PropertyHooksSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
		this.app.workspace.onLayoutReady(() => this.watchChanges());
	}

	private watchChanges(): void {
		const { vault, metadataCache } = this.app;
		const watcher = new PropertyWatcher((change) => this.dispatcher.handleChange(change));
		for (const file of vault.getMarkdownFiles()) {
			const cache = metadataCache.getFileCache(file);
			if (cache) watcher.remember(file, cache.frontmatter);
		}
		this.registerEvent(metadataCache.on("changed", (file, _, cache) => {
			if (file.extension === "md") watcher.update(file, cache.frontmatter);
		}));
		this.registerEvent(vault.on("rename", (file, oldPath) => {
			if (!(file instanceof TFile)) return;
			const oldFolder = dirname(oldPath) === "." ? "/" : dirname(oldPath);
			// If the old folder is gone, the folder itself was renamed and its files did not move.
			if (vault.getAbstractFileByPath(oldFolder)) watcher.moved(file, oldFolder, file.parent?.path ?? "/");
		}));
	}

	private notifyFailure(record: RunRecord): void {
		if (record.test || record.status === "success" || record.status === "cancelled") return;
		const detail = record.status === "timeout" ? "timed out"
			: record.status === "failed" ? `failed (exit code ${record.exitCode ?? "none"})`
			: record.status === "skipped" ? "was skipped because the file was deleted"
			: "could not start";
		new Notice(`Property Hooks: command ${detail}\n${record.command}\nSee the history in settings.`, 10_000);
	}

	/** Called by Obsidian when sync or another program changes data.json. */
	async onExternalSettingsChange(): Promise<void> {
		this.settings = parseSettings(await this.loadData());
		this.settingTab.refresh();
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	isApproved(rule: Rule): boolean {
		return isApproved(this.approvals, rule);
	}

	approve(rule: Rule): void {
		this.approvals = approve(this.approvals, rule);
		this.app.saveLocalStorage(APPROVALS_KEY, this.approvals);
	}

	revoke(rule: Rule): void {
		const { [rule.id]: _, ...rest } = this.approvals;
		this.approvals = rest;
		this.app.saveLocalStorage(APPROVALS_KEY, rest);
	}

	get shell(): string {
		const shell: unknown = this.app.loadLocalStorage(SHELL_KEY);
		return typeof shell === "string" ? shell : "";
	}

	set shell(path: string) {
		this.app.saveLocalStorage(SHELL_KEY, path.trim() || null);
	}
}
