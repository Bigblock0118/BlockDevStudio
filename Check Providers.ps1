# Read-only installation check. Does not log in, read credentials, or run AI jobs.
$ErrorActionPreference = 'Continue'
Write-Host 'BlockDevStudio provider check'
Write-Host 'This checks command discovery only; it does not verify account access.'
$commands = @('node','git','codex','claude','agy','copilot','agent','cursor-agent','grok','ollama')
foreach ($name in $commands) {
    $command = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $command) {
        Write-Host ("{0,-14} NOT FOUND" -f $name)
    } else {
        Write-Host ("{0,-14} FOUND ({1})" -f $name, $command.CommandType)
    }
}
try {
    $models = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3
    Write-Host 'Ollama local service: responding'
    $models.models | ForEach-Object { Write-Host ("  - " + $_.name) }
} catch {
    Write-Host 'Ollama local service: not responding'
}
Write-Host 'No credentials or project files were read.'
