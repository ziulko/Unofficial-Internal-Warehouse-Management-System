# Local development bootstrap. Run only after migrating the uiwms database.
# Generates separate SQL logins and writes their secrets to ignored .env.
param([string]$Container = 'sqlserver')
$ErrorActionPreference = 'Stop'
$envPath = Join-Path $PSScriptRoot '../../.env'
if (Test-Path -LiteralPath $envPath) { throw '.env already exists; leaving accounts and local configuration unchanged.' }
<#
.SYNOPSIS
Generuję losowe hasło dla inicjalizowanego konta lokalnego.
.DESCRIPTION
Korzystam z 32 losowych bajtów kryptograficznych, koduję je w Base64 i dodaję znaki wymagane przez politykę hasła SQL.
Nie przyjmuję argumentów. Samo wywołanie nie zapisuje hasła do pliku ani bazy.
.OUTPUTS
System.String. Nowe hasło do wykorzystania przez skrypt inicjalizacji.
#>
function New-LocalSecret {
    [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) + '!aA1'
}
$appPassword = New-LocalSecret
$migrationPassword = New-LocalSecret
$bootstrapPassword = New-LocalSecret
$sql = @"
SET XACT_ABORT ON;
USE [uiwms];
BEGIN TRANSACTION;
IF SUSER_ID(N'uiwms_app') IS NOT NULL OR SUSER_ID(N'uiwms_migrator') IS NOT NULL
    THROW 53000, 'A requested SQL login already exists; no credentials were changed.', 1;
CREATE LOGIN [uiwms_app] WITH PASSWORD = '$appPassword', CHECK_POLICY = ON;
CREATE LOGIN [uiwms_migrator] WITH PASSWORD = '$migrationPassword', CHECK_POLICY = ON;
CREATE USER [uiwms_app] FOR LOGIN [uiwms_app] WITH DEFAULT_SCHEMA = [dbo];
CREATE USER [uiwms_migrator] FOR LOGIN [uiwms_migrator] WITH DEFAULT_SCHEMA = [dbo];
ALTER ROLE [db_owner] ADD MEMBER [uiwms_migrator];
ALTER ROLE [uiwms_runtime] ADD MEMBER [uiwms_app];
GRANT CONNECT TO [uiwms_app];
GRANT SELECT ON OBJECT::iam.users TO [uiwms_app];
GRANT SELECT ON OBJECT::iam.credentials TO [uiwms_app];
GRANT SELECT ON SCHEMA::inventory TO [uiwms_app];
GRANT EXECUTE ON OBJECT::iam.has_permission TO [uiwms_app];
GRANT EXECUTE ON OBJECT::inventory.post_stock_movement TO [uiwms_app];
GRANT INSERT ON OBJECT::audit.events TO [uiwms_app];
COMMIT;
"@
$sql | & docker exec -i $Container sh -c 'export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -f 65001'
if ($LASTEXITCODE -ne 0) { throw 'Account provisioning failed. No local configuration was written.' }
$configuration = @"
# Local Docker Desktop development. Self-signed SQL Server certificate.
DATABASE_URL=jdbc:sqlserver://host.docker.internal:1433;databaseName=uiwms;encrypt=true;trustServerCertificate=true
DATABASE_USER=uiwms_app
DATABASE_PASSWORD=$appPassword
MIGRATION_USER=uiwms_migrator
MIGRATION_PASSWORD=$migrationPassword
APP_ADMIN_PASSWORD=$bootstrapPassword
"@
[IO.File]::WriteAllText($envPath, $configuration + "`n", [Text.UTF8Encoding]::new($false))
$sql = $null
$configuration = $null
$appPassword = $null
$migrationPassword = $null
$bootstrapPassword = $null
Write-Output 'Created separate local SQL accounts and ignored .env. Passwords were not printed.'
