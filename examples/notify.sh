#!/bin/sh
# Rule: status, * -> Done
# Command: ./scripts/notify.sh
# Shows a desktop notification on macOS or Linux.
set -eu
message="$FILE_BASENAME: ${OLD_VALUE:-no value} to $NEW_VALUE"
if [ "$(uname)" = Darwin ]; then
	# Passed as an argument, so the text is never parsed as AppleScript.
	osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "Task done"' -e 'end run' "$message"
else
	notify-send "Task done" "$message"
fi
