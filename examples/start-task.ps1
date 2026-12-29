# Rule: status, Todo -> In Progress
# Command: ./scripts/start-task.ps1
$line = "{0:yyyy-MM-dd HH:mm} started `"{1}`"" -f (Get-Date), $env:FILE_BASENAME
Add-Content -LiteralPath (Join-Path $env:VAULT_PATH "work-log.md") -Value $line
