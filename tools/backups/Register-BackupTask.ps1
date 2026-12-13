param(
    [string]$TaskName = 'UIWMS verified daily backup',
    [ValidatePattern('^([01][0-9]|2[0-3]):[0-5][0-9]$')][string]$At = '02:00',
    [string]$Key = (Join-Path $PSScriptRoot '../../.local/operator.backup-key'),
    [string]$Output = (Join-Path $PSScriptRoot '../../backups'),
    [ValidateRange(2, 3650)][int]$KeepCount = 14,
    [switch]$AllowMaintenance
)
$ErrorActionPreference = 'Stop'
if (-not $AllowMaintenance) { throw 'I require -AllowMaintenance to authorize the daily backend pause.' }
if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { throw 'Task exists. I leave it unchanged.' }
$python = (Resolve-Path (Join-Path $PSScriptRoot '../../.local/backup-venv/Scripts/python.exe')).Path
$keyPath = (Resolve-Path -LiteralPath $Key).Path
$outputPath = [IO.Path]::GetFullPath($Output)
$runner = Join-Path $PSScriptRoot 'Invoke-Backup.ps1'
foreach ($value in @($python, $keyPath, $outputPath, $runner)) {
    if ($value.Contains('"')) { throw 'Unsupported quote in path.' }
}
$arguments = '-NoProfile -NonInteractive -File "{0}" -Python "{1}" -Key "{2}" -Output "{3}" -KeepCount {4} -AllowMaintenance' -f $runner, $python, $keyPath, $outputPath, $KeepCount
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument $arguments
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
# No catch-up: a missed 02:00 run must not pause the application in working hours.
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Encrypted SQL and uploads snapshot, isolated restore test, verified-copy retention. Requires a logged-in operator and running Docker.'
