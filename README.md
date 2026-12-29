# Property Hooks

An Obsidian desktop plugin that runs shell commands when a note's property changes. Its main use is the
built-in Bases Kanban view: dragging a card to another column changes a property, which runs your command.

It works wherever the change is made: Kanban tabs, embeds (`![[Board.base]]`), `base` code blocks, pop-out
windows, or the note itself.

## Install

Needs Obsidian 1.14 or later, on desktop.

1. Download `main.js`, `manifest.json` and `styles.css` from the
   [latest release](https://github.com/ewilazarus/obsidian-property-hooks/releases/latest).
2. Put them in `<vault>/.obsidian/plugins/property-hooks/`.
3. Reload Obsidian, then turn on **Property Hooks** in Settings → Community plugins.

Nothing runs until you add a rule.

## Rules

Add rules in Settings → Property Hooks.

| Field | Meaning |
|---|---|
| Property | The property to watch, such as the one your board is grouped by. Use `file.folder` for notes moving between folders |
| From, To | The exact value, `*` for any value, or blank for no value |
| Command | What to run |

Every change counts: card moves, hand edits, undo and redo, sync, and other plugins. If a synced vault is open
on two computers with the same approved rule, both run the command. Creating a note does not count, and
neither do changes made while Obsidian is closed. When you type a value in source mode, a half-typed value may be
saved and count as a change, so prefer an exact **To** value over `*`.

**Avoid loops:** if a command changes the property its own rule watches, it can set itself off again.

### What the command receives

Commands start in the vault folder, with these environment variables:

| Variable | Value |
|---|---|
| `FILE_PATH` | Absolute path of the note |
| `FILE_NAME`, `FILE_BASENAME` | File name with and without its extension |
| `OLD_VALUE`, `NEW_VALUE` | Values before and after; empty means no value |
| `PROPERTY_NAME` | The property that changed |
| `VAULT_PATH` | Absolute path of the vault |

Always quote them: `./scripts/start.sh "$FILE_PATH"`. In PowerShell: `./start.ps1 $env:FILE_PATH`.

macOS and Linux use your login shell, so `PATH` set in `.zprofile` or `.zshenv` works, but `.zshrc` is
not read. Windows uses PowerShell. You can choose another shell in settings; on macOS and Linux it must
accept `-l -c`.

See [`examples/`](examples) for scripts and a sample `data.json`.

## Security

Property Hooks runs programs with your full user permissions. Only add commands you understand.

- **Rules need approval on each device.** They are stored inside the vault, so sync or a shared vault
  could change them. A rule added or changed outside this device's settings does not run until you approve it.
  Approvals and the shell setting are kept outside the vault.
- **Scripts are not covered by approval.** If a rule runs a script stored in the vault, anyone who can edit
  the vault can change that script. For shared vaults, keep scripts elsewhere.
- **Values are never inserted into the command.** They are passed only as environment variables. Your own
  script must still quote them and must not `eval` them.
- **The environment is filtered.** Only basics such as `PATH`, `HOME` and locale are passed on. Your shell's
  startup files still run and may set more.
- **History is stored unencrypted on this device,** including command output. Avoid printing secrets.

## Behaviour in edge cases

| Case | What happens |
|---|---|
| Card dropped in its own column | Nothing |
| Several rules match | All run, in list order, even if one fails |
| Several cards moved quickly | Each runs separately; different notes run in parallel, the same note in order |
| No value or null | An empty string; match it with a blank From or To |
| List properties | One value, joined with `, `, such as `x, y` |
| Undo or redo | Counts as a change |
| Note renamed while waiting | The new path is used. A command already running keeps the old path |
| Note deleted while waiting | Skipped and recorded |
| Folder renamed | Does not count as moving the notes inside it |
| Timeout | The command and everything it started are stopped |
| Command leaves a background process | The run ends when the command itself exits |
| Obsidian quits during a run | The command may continue; history shows "Interrupted"; it is never retried |
| Plugin turned off during a run | Running commands are stopped and waiting ones dropped |

## Compatibility

Property Hooks compares each note's properties before and after Obsidian's public "metadata changed" event. It does
not touch the Kanban view, so it works with any view or plugin that saves to properties. The trade-off is that
it cannot tell a dragged card from a hand edit, or which board the change came from.

Checked on Obsidian 1.16.2 on macOS. Linux and Windows are untested.

## Development

```sh
nix develop      # or use Node 24
npm ci
npm test         # unit tests, using Node's built-in runner
npm run build    # type check and bundle
```

[`docs/manual-test.md`](docs/manual-test.md) describes the checks to run in Obsidian.

## License

[MIT](LICENSE)
