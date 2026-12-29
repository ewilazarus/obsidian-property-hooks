#!/bin/sh
# Rule: status, Todo -> In Progress
# Command: ./scripts/start-task.sh
# Appends a line to a log beside the vault's notes.
set -eu
printf '%s started "%s"\n' "$(date '+%Y-%m-%d %H:%M')" "$FILE_BASENAME" >> "$VAULT_PATH/work-log.md"
