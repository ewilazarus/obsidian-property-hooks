# Manual test

Use a throwaway vault.

## Setup
1. Create `notes/a.md` to `notes/d.md`, each with `status: Todo` in the frontmatter.
2. Create `Board.base`:
   ```yaml
   filters: file.inFolder("notes")
   views:
     - type: kanban
       name: Status
       groupBy: { property: note.status, direction: ASC }
       groupOrder: [Todo, In Progress, Done]
       order: [file.name]
   ```
3. Create `Embed.md` containing `![[Board.base]]`, and `Inline.md` with the same YAML in a `base` code block.
4. Add a rule: `status`, `*` to `*`: `echo "$FILE_PATH $OLD_VALUE $NEW_VALUE" >> runs.log`

## Checks

| Do this | Expect in `runs.log` |
|---|---|
| Drag `a` from Todo to In Progress | One line with the right path and values, and a notice |
| Drop `a` in its own column | Nothing |
| Drag `b`, then `c`, quickly | One line each |
| Drag `b` twice, quickly | Two lines, in order |
| Drag in `Embed.md` and in `Inline.md` | One line each |
| Press Cmd/Ctrl+Z on the board | One line, with the values reversed |
| Edit `status` in the note | One line |
| Edit only the note's text | Nothing |
| Edit the command in `data.json` with a text editor, then drag | Nothing, and a notice asking for approval |
| Set the command to `sleep 30` and the timeout to 1 | A "timed out" notice and history entry |
