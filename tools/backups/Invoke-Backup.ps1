param(
    [string]$Python = (Join-Path $PSScriptRoot '../../.local/backup-venv/Scripts/python.exe'),
    [string]$Key = (Join-Path $PSScriptRoot '../../.local/operator.backup-key'),
    [string]$Output = (Join-Path $PSScriptRoot '../../backups'),
    [ValidateRange(2, 3650)][int]$KeepCount = 14,
    [string]$SqlContainer = 'sqlserver',
    [string]$Backend = 'uiwms-backend-1',
    [string]$Database = 'uiwms',
    [string]$Config = (Join-Path $PSScriptRoot '../../.env'),
    [switch]$AllowMaintenance
)
$ErrorActionPreference = 'Stop'
# Only this operator wrapper is scheduled. It reports failure even before Python starts.
$statusDirectory = Join-Path $PSScriptRoot '../../.local/backup-status'
$null = New-Item -ItemType Directory -Force -Path $statusDirectory
$user = (& whoami).Trim()
& icacls $statusDirectory /inheritance:r /grant:r "${user}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' *> $null
if ($LASTEXITCODE -ne 0) { throw 'Cannot restrict access to backup status directory.' }
$record = [ordered]@{ started_at_utc = [DateTime]::UtcNow.ToString('o');
    status = 'running'
}
$statusPath = Join-Path $statusDirectory 'latest.json'
$record | ConvertTo-Json | Set-Content -LiteralPath $statusPath -Encoding UTF8
try {
    if (-not $AllowMaintenance) { throw 'I require -AllowMaintenance for a scheduled maintenance window.' }
    $arguments = @((Join-Path $PSScriptRoot 'backup.py'), 'cycle', '--key', $Key,
        '--output', $Output, '--keep-count', "$KeepCount", '--sql-container', $SqlContainer,
        '--backend', $Backend, '--database', $Database, '--config', $Config,
        '--actor', 'Windows scheduled operator', '--allow-maintenance')
    $result = & $Python @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Backup cycle failed. I retain previous verified copies.' }
    $record.result = ($result | Out-String | ConvertFrom-Json)
    $record.status = 'passed'
    $record.finished_at_utc = [DateTime]::UtcNow.ToString('o')
    $record | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $statusPath -Encoding UTF8
    $record | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $statusDirectory 'last-success.json') -Encoding UTF8
}
catch {
    $record.status = 'failed'
    $record.finished_at_utc = [DateTime]::UtcNow.ToString('o')
    # Do not log exception text, process environment or private paths from external tools.
    $record | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $statusPath -Encoding UTF8
    Write-Error 'Backup failed. I check .local/backup-status/latest.json and Task Scheduler. Previous verified copies remain.' -ErrorAction Continue
    exit 1
}
