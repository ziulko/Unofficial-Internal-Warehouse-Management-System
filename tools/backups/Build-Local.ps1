param([switch]$Start)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$previousRevision = $env:UIWMS_BUILD_REVISION
$previousDirty = $env:UIWMS_BUILD_DIRTY
Push-Location $repo
try {
    $revision = (& git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $revision -notmatch '^[a-f0-9]{40}$') { throw 'Cannot determine local Git revision.' }
    $changes = & git status --porcelain --untracked-files=normal
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect local changes.' }
    $env:UIWMS_BUILD_REVISION = $revision
    $env:UIWMS_BUILD_DIRTY = if ($changes) { 'true' }else { 'false' }
    & docker compose build --quiet backend frontend backup-agent
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    if ($Start) {
        & docker compose up -d backend frontend backup-agent
        if ($LASTEXITCODE -ne 0) { throw 'Startup failed.' }
    }
}
finally {
    $env:UIWMS_BUILD_REVISION = $previousRevision
    $env:UIWMS_BUILD_DIRTY = $previousDirty
    Pop-Location
}
