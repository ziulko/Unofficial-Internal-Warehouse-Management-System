# Starts only a disposable container. Never reuses an existing SQL Server.
param(
    [ValidatePattern('^uiwms-ci-[a-z0-9-]+$')]
    [string]$Container = 'uiwms-ci-sql',
    [string]$SqlImage = 'mcr.microsoft.com/mssql/server:2019-latest'
)
$ErrorActionPreference = 'Stop'
$runner = Join-Path $PSScriptRoot '../../database/sqlserver/Invoke-LocalDatabase.ps1'
$existing = & docker ps -a --format '{{.Names}}'
if ($LASTEXITCODE -ne 0) { throw 'Cannot access Docker.' }
if ($Container -in $existing) { throw "Container $Container already exists; leaving it unchanged." }
$previousPassword = $env:MSSQL_SA_PASSWORD
$created = $false
try {
    $env:MSSQL_SA_PASSWORD = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) + '!aA1'
    if ($env:GITHUB_ACTIONS -eq 'true') { Write-Output "::add-mask::$env:MSSQL_SA_PASSWORD" }
    & docker run -d --name $Container -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD $SqlImage
    if ($LASTEXITCODE -ne 0) { throw 'Cannot start the disposable SQL Server.' }
    $created = $true
    $sqlcmd = 'export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b'
    $ready = $false
    for ($attempt = 0;
        $attempt -lt 60;
        $attempt++) {
        & docker exec $Container sh -c "$sqlcmd -l 2 -Q 'SELECT 1'" *> $null
        if ($LASTEXITCODE -eq 0) {
            $ready = $true;
            break
        }
        Start-Sleep -Seconds 2
    }
    if (-not $ready) { throw 'SQL Server did not become ready in time.' }
    'CREATE DATABASE [uiwms_schema_test] COLLATE Latin1_General_100_CI_AS_SC;' |
        & docker exec -i $Container sh -c $sqlcmd
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create the disposable database.' }
    & $runner -Database uiwms_schema_test -Action migrate -Container $Container
    & $runner -Database uiwms_schema_test -Action validate -Container $Container
    & $runner -Database uiwms_schema_test -Action test -Container $Container
    Write-Output 'PASS: fresh migrations, Flyway validation and SQL invariant tests.'
}
finally {
    $env:MSSQL_SA_PASSWORD = $previousPassword
    if ($created) {
        & docker rm -fv $Container
        if ($LASTEXITCODE -ne 0) { Write-Warning "Could not remove disposable container $Container." }
    }
}
