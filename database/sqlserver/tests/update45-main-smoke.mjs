// Read-only main-data verification around V33; never modifies employee or role records.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { config, Client } from './http-client.mjs';
const database = config.DATABASE_URL.match(/databaseName=([^;]+)/i)?.[1];
assert.match(database || '', /^[a-zA-Z0-9_]+$/);
/**
 * Wykonuję zapytanie SQL w wybranej bazie przez kontenerowy sqlcmd.
 * @param s przetwarzany tekst lub stan
 * @returns tekst wyniku zapytania bez zewnętrznych białych znaków
 */
const query = (s) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'sqlserver',
      'sh',
      '-c',
      'export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -h -1 -W -d ' +
        database,
    ],
    { input: 'SET NOCOUNT ON; ' + s, encoding: 'utf8' },
  ).trim();
/**
 * Odczytuję liczniki i sumy kontrolne danych używane do wykrycia niezamierzonych zmian po scenariuszu.
 * Nie przyjmuję argumentów.
 * @returns tekst JSON migawki kontrolnej zwrócony przez zapytanie SQL
 */
const snapshot = () =>
  query(
    "SELECT (SELECT COUNT_BIG(*) FROM hr.employees) AS e,(SELECT COUNT_BIG(*) FROM iam.users) AS u,(SELECT COUNT_BIG(*) FROM iam.user_roles) AS r,(SELECT COUNT_BIG(*) FROM hr.employee_departments) AS a,(SELECT CHECKSUM_AGG(BINARY_CHECKSUM(id,employee_id,department_id,position_id,valid_from,valid_to)) FROM hr.employee_departments) AS ac,(SELECT CHECKSUM_AGG(BINARY_CHECKSUM(id,access_approved,access_source,access_approved_by,access_approved_at)) FROM hr.employee_departments) AS apc,(SELECT CHECKSUM_AGG(BINARY_CHECKSUM(department_id,permission_code,is_enabled,delegate_to_heads)) FROM org.department_permission_pool) AS pc,(SELECT CHECKSUM_AGG(BINARY_CHECKSUM(user_id,security_version,password_hash)) FROM iam.credentials) AS cc,(SELECT CHECKSUM_AGG(BINARY_CHECKSUM(user_id,permission_code,department_id,effect)) FROM iam.user_permission_overrides WHERE permission_code<>'hr.create') AS oc FOR JSON PATH,WITHOUT_ARRAY_WRAPPER",
  );
const baseline = new URL('../../../artifacts/update45-baseline.json', import.meta.url);
if (process.argv[2] === 'before') {
  mkdirSync(new URL('../../../artifacts/', import.meta.url), { recursive: true });
  writeFileSync(baseline, snapshot());
  console.log('Saved counts and assignment checksum; no personal data.');
} else {
  assert.deepEqual(JSON.parse(snapshot()), JSON.parse(readFileSync(baseline, 'utf8')));

  assert.equal(
    query("SELECT COUNT(*) FROM flyway_schema_history WHERE version='33' AND success=1"),
    '1',
  );
  const original = globalThis.fetch;
  globalThis.fetch = (url, options) =>
    original(String(url).replace('localhost:18080', 'localhost:8088'), options);
  const c = new Client();
  assert.equal((await c.login()).status, 204);
  const accountFlags = (await c.request('/auth/me')).data;
  assert.equal(accountFlags.canCreateEmployees, accountFlags.canManageEmployees);
  assert.equal(
    (await c.request('/administration/account-permissions')).status,
    accountFlags.role === 'OWNER' ? 200 : 403,
  );
  const org = await c.request('/organization');
  assert.equal(org.status, 200);
  const me = (await c.request('/auth/me')).data;
  assert.equal(org.data.canManageBoard, me.role === 'OWNER');
  if (me.role === 'ADMIN') {
    assert.equal(org.data.canRequestBoardRemoval, true);
  }
  assert.ok(Array.isArray(org.data.boardRemovalRequests));
  for (const path of ['/employees', '/notifications', '/departments/mine']) {
    assert.equal((await c.request(path)).status, 200, path);
  }
  const html = await (await original('http://localhost:8088/')).text(),
    bundle = html.match(/src="([^"]+\.js)"/)[1],
    js = await (await original('http://localhost:8088' + bundle)).text();
  assert.ok(js.includes('Uprawnienia kont administratorów'));
  assert.ok(js.includes('Dodawanie pracowników'));
  assert.ok(js.includes('canCreateEmployees'));
  console.log(
    'PASS: V33 on main, existing employees/accounts/roles/assignments unchanged, approvals, department pools, credentials and existing overrides preserved, authenticated API and new UI bundle available.',
  );
}
