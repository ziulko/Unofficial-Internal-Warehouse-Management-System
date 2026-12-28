# Reproducible local security lab. No production database or repository secrets.
# Requires PowerShell 7, Docker Linux containers and Node.js 24.
param(
    [ValidateRange(1024, 65535)][int]$BackendPort = 38080,
    [ValidateRange(1024, 65535)][int]$FrontendPort = 38088
)
$ErrorActionPreference = 'Stop'
if ($BackendPort -in @(1433, 8080, 8088) -or $FrontendPort -in @(1433, 8080, 8088) -or $BackendPort -eq $FrontendPort) { throw 'Use distinct isolated ports, not production ports.' }
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$runId = [Guid]::NewGuid().ToString('N')
$prefix = 'uiwms-ci-security-' + $runId.Substring(0, 8)
$sqlName = $prefix + '-sql';
$backendName = $prefix + '-backend';
$frontendName = $prefix + '-frontend'
$network = $prefix + '-net';
$volume = $prefix + '-files'
$privateDirectory = Join-Path $repo ('.local/security-lab/' + $runId)
[void][IO.Directory]::CreateDirectory($privateDirectory)
$containers = [Collections.Generic.List[string]]::new()
$networkCreated = $false;
$volumeCreated = $false;
$locationChanged = $false
$variables = @('UIWMS_TEST_SQL_CONTAINER', 'UIWMS_TEST_BACKEND_CONTAINER', 'UIWMS_TEST_BACKEND_URL', 'UIWMS_TEST_ENV_FILE', 'UIWMS_TEST_PROXY_URL', 'UIWMS_TEST_FRONTEND_CONTAINER')
$previous = @{};
foreach ($name in $variables) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
<#
.SYNOPSIS
Generuję losowe hasło wyłącznie dla jednorazowego laboratorium.
.DESCRIPTION
Nie przyjmuję argumentów. Używam 32 losowych bajtów, Base64 i przyrostka zgodnego z polityką SQL.
.OUTPUTS
System.String. Hasło wykorzystywane przez konta testowe tego uruchomienia.
#>
function New-LabSecret { [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) + '!aA1' }
<#
.SYNOPSIS
Uruchamiam kontener laboratorium i rejestruję jego identyfikator do późniejszego sprzątania.
.PARAMETER Arguments
Argumenty przekazywane bezpośrednio do docker run, zawierające nazwę, obraz i opcje kontenera testowego.
.OUTPUTS
Brak wartości. Dodaję rozpoznane identyfikatory kontenerów do listy zasobów tego laboratorium; błąd Dockera przerywa skrypt.
#>
function Start-LabContainer([string[]]$Arguments) {
    $result = & docker run @Arguments
    $exitCode = $LASTEXITCODE
    foreach ($line in $result) { if ($line -match '^[a-f0-9]{64}$') { $containers.Add($line) } }
    if ($exitCode -ne 0) { throw 'Could not start an isolated lab container.' }
}
try {
    & docker info --format '{{.ServerVersion}}'
    if ($LASTEXITCODE -ne 0) { throw 'Start Docker before running the lab.' }
    foreach ($port in @($BackendPort, $FrontendPort)) {
        $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
        try { $listener.Start() }finally { $listener.Stop() }
    }
    Push-Location $repo;
    $locationChanged = $true
    & docker build -t uiwms-security-lab-backend backend
    if ($LASTEXITCODE -ne 0) { throw 'Backend build or JUnit tests failed.' }
    & docker build -t uiwms-security-lab-frontend frontend
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
    $sa = New-LabSecret;
    $app = New-LabSecret;
    $admin = New-LabSecret
    if ($env:GITHUB_ACTIONS -eq 'true') { foreach ($secret in @($sa, $app, $admin)) { Write-Output "::add-mask::$secret" } }
    $sqlEnv = Join-Path $privateDirectory 'sql.env';
    $backendEnv = Join-Path $privateDirectory 'backend.env'
    [IO.File]::WriteAllText($sqlEnv, "ACCEPT_EULA=Y`nMSSQL_SA_PASSWORD=$sa`n")
    [IO.File]::WriteAllText($backendEnv, @"
DATABASE_URL=jdbc:sqlserver://${sqlName}:1433;databaseName=uiwms_schema_test;encrypt=true;trustServerCertificate=true
DATABASE_USER=security_lab_app
DATABASE_PASSWORD=$app
MIGRATION_USER=sa
MIGRATION_PASSWORD=$sa
APP_ADMIN_PASSWORD=$admin
APP_BOOTSTRAP_ENABLED=true
CHAT_UPLOAD_DIR=/app/uploads/chat
CHAT_CLEANUP_DELAY_MS=500
CHAT_CLEANUP_INITIAL_DELAY_MS=1000
SECURITY_EVENT_FLUSH_DELAY_MS=100
SECURITY_EVENT_RETENTION_DAYS=7
SECURITY_EVENT_RETENTION_DELAY_MS=500
SECURITY_EVENT_RETENTION_INITIAL_DELAY_MS=1000
"@)
    & docker network create $network
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create lab network.' };
    $networkCreated = $true
    & docker volume create $volume
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create lab volume.' };
    $volumeCreated = $true
    Start-LabContainer -Arguments @('-d', '--name', $sqlName, '--network', $network, '--env-file', $sqlEnv, 'mcr.microsoft.com/mssql/server:2019-latest')
    $sqlcmd = 'export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b'
    $ready = $false
    for ($n = 0;
        $n -lt 60;
        $n++) {
        & docker exec $sqlName sh -c "$sqlcmd -l 2 -Q 'SELECT 1'" *> $null
        if ($LASTEXITCODE -eq 0) {
            $ready = $true;
            break
        };
        Start-Sleep -Seconds 2
    }
    if (-not $ready) { throw 'Disposable SQL Server did not become ready.' }
    'CREATE DATABASE uiwms_schema_test COLLATE Latin1_General_100_CI_AS_SC;' | & docker exec -i $sqlName sh -c $sqlcmd
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create lab database.' }
    & (Join-Path $PSScriptRoot 'Invoke-LocalDatabase.ps1') -Database uiwms_schema_test -Action migrate -Container $sqlName
    & (Join-Path $PSScriptRoot 'Invoke-LocalDatabase.ps1') -Database uiwms_schema_test -Action test -Container $sqlName
    "CREATE LOGIN security_lab_app WITH PASSWORD='$app';`nGO`nUSE uiwms_schema_test; CREATE USER security_lab_app FOR LOGIN security_lab_app; ALTER ROLE uiwms_runtime ADD MEMBER security_lab_app;" |
        & docker exec -i $sqlName sh -c $sqlcmd
    if ($LASTEXITCODE -ne 0) { throw 'Cannot provision limited lab runtime account.' }
    Start-LabContainer -Arguments @('-d', '--name', $backendName, '--network', $network, '--network-alias', 'backend', '--env-file', $backendEnv, '-v', "${volume}:/app/uploads", '-p', "127.0.0.1:${BackendPort}:8080", 'uiwms-security-lab-backend')
    Start-LabContainer -Arguments @('-d', '--name', $frontendName, '--network', $network, '-p', "127.0.0.1:${FrontendPort}:80", 'uiwms-security-lab-frontend')
    & docker exec $frontendName nginx -t
    if ($LASTEXITCODE -ne 0) { throw 'Nginx configuration check failed.' }
    $env:UIWMS_TEST_SQL_CONTAINER = $sqlName;
    $env:UIWMS_TEST_BACKEND_CONTAINER = $backendName
    $env:UIWMS_TEST_BACKEND_URL = "http://127.0.0.1:$BackendPort";
    $env:UIWMS_TEST_ENV_FILE = $backendEnv
    $env:UIWMS_TEST_PROXY_URL = "http://127.0.0.1:$FrontendPort";
    $env:UIWMS_TEST_FRONTEND_CONTAINER = $frontendName
    & node --input-type=module -e 'for(let n=0;n<45;n++){try{const r=await fetch(process.env.UIWMS_TEST_BACKEND_URL+"/actuator/health");if(r.ok)process.exit(0);}catch{}await new Promise(r=>setTimeout(r,1000));}process.exit(1);'
    if ($LASTEXITCODE -ne 0) { throw 'Lab backend did not become healthy.' }
    & node database/sqlserver/tests/security-events.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Security event test failed.' }
    & node database/sqlserver/tests/chat-deduplication.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Chat regression failed.' }
    "USE uiwms_schema_test; IF NOT EXISTS(SELECT 1 FROM audit.security_events WHERE event_type='FILE_INTEGRITY_FAILURE') THROW 53510,'Missing integrity event',1;" |
        & docker exec -i $sqlName sh -c $sqlcmd
    if ($LASTEXITCODE -ne 0) { throw 'Missing persisted integrity signal.' }
    Write-Output 'PASS: reproducible isolated security lab, SQL, HTTP, proxy correlation and chat regression.'
}
finally {
    foreach ($id in $containers) { & docker rm -fv $id }
    if ($volumeCreated) { & docker volume rm $volume }
    if ($networkCreated) { & docker network rm $network }
    foreach ($name in $variables) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
    if ($locationChanged) { Pop-Location }
    $sa = $null;
    $app = $null;
    $admin = $null
}
