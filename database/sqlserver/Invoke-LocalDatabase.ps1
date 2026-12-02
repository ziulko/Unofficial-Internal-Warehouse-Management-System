param(
    [ValidateSet('uiwms', 'uiwms_schema_test')]
    [string]$Database = 'uiwms_schema_test',
    [ValidateSet('migrate', 'validate', 'info', 'test')]
    [string]$Action = 'info',
    [string]$Container = 'sqlserver',
    [string]$FlywayImage = 'redgate/flyway:13.12.0'
)

# Local development only: uses the existing SQL Server container's SA secret.
# No passwords are printed or written to the repository.
$ErrorActionPreference = 'Stop'
$migrationPath = (Resolve-Path (Join-Path $PSScriptRoot '../../backend/src/main/resources/db/sqlserver')).Path

if ($Action -eq 'test') {
    if ($Database -ne 'uiwms_schema_test') { throw 'Tests require the disposable uiwms_schema_test database.' }
    $sqlcmd = 'export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -f 65001 -d uiwms_schema_test'
    foreach ($file in @('invariants.sql', 'insufficient_stock.sql')) {
        Get-Content -LiteralPath (Join-Path $PSScriptRoot "tests/$file") -Raw |
            & docker exec -i $Container sh -c $sqlcmd
        if ($LASTEXITCODE -ne 0) { throw "SQL test failed: $file" }
    }
    return
}

$previousPassword = $env:FLYWAY_PASSWORD
try {
    $password = & docker exec $Container printenv MSSQL_SA_PASSWORD
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($password)) {
        throw 'Cannot read the local container authentication setting.'
    }
    $env:FLYWAY_PASSWORD = $password
    & docker run --rm --network "container:$Container" `
        --mount "type=bind,source=$migrationPath,target=/flyway/sql,readonly" `
        -e FLYWAY_PASSWORD $FlywayImage `
        "-url=jdbc:sqlserver://localhost:1433;databaseName=$Database;encrypt=true;trustServerCertificate=true" `
        -user=sa -locations=filesystem:/flyway/sql -connectRetries=10 $Action
    if ($LASTEXITCODE -ne 0) { throw "Flyway $Action failed for $Database." }
} finally {
    $env:FLYWAY_PASSWORD = $previousPassword
    $password = $null
}
