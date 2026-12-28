// Real HTTP + SQL Server regression checks. Only the isolated test backend is allowed.
// Run: node database/sqlserver/tests/auth-employees.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const base = 'http://localhost:18080/api/v1';
const config = Object.fromEntries(
  readFileSync(new URL('../../../.env', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index), line.slice(index + 1)];
    }),
);
const password = config.APP_ADMIN_PASSWORD;
assert.ok(password, 'Missing local bootstrap configuration');
const contractNumber = '__HTTP_TEST_CONTRACT';
/**
 * Wykonuję SQL przez sqlcmd w kontenerze testowym, przekazując treść na standardowe wejście.
 * @param statement polecenie SQL
 * @returns tekst standardowego wyjścia bez zewnętrznych białych znaków; błąd procesu przerywa scenariusz
 */
function sql(statement) {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'sqlserver',
      'sh',
      '-c',
      'export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -h -1 -W -d uiwms_schema_test',
    ],
    {
      input: `SET NOCOUNT ON; SET QUOTED_IDENTIFIER ON; SET ANSI_WARNINGS ON; SET ARITHABORT ON; ${statement}`,
      encoding: 'utf8',
    },
  ).trim();
}
class Client {
  cookies = new Map();
  /**
   * Wykonuję żądanie dotyczące scenariusza testowego.
   * @param path ścieżka pliku lub adres zasobu
   * @param options opcje wywołania
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  async request(path, options = {}) {
    const headers = new Headers(options.headers);
    if (this.cookies.size) {
      headers.set(
        'Cookie',
        [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      );
    }
    const response = await fetch(base + path, { ...options, headers, redirect: 'manual' });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const index = pair.indexOf('=');
      this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { status: response.status, data };
  }
  /**
   * Pobieram CSRF i wysyłam POST z formularzem lub JSON, zachowując ciasteczka klienta.
   * @param path ścieżka pliku lub adres zasobu
   * @param body treść żądania
   * @returns Promise z odpowiedzią klienta request: statusem i danymi
   */
  async post(path, body) {
    const csrf = await this.request('/auth/csrf');
    assert.equal(csrf.status, 200);
    const form = body instanceof URLSearchParams;
    return this.request(path, {
      method: 'POST',
      headers: {
        [csrf.data.headerName]: csrf.data.token,
        'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  }
  /**
   * Wysyłam login i hasło testowe jako formularz przez klienta z obsługą CSRF.
   * @param username login konta
   * @param secret wartość poufna przekazana do operacji
   * @returns Promise z odpowiedzią żądania logowania
   */
  async login(username = 'admin', secret = password) {
    return this.post('/auth/login', new URLSearchParams({ username, password: secret }));
  }
}
/**
 * Usuwam dane scenariusza uwierzytelniania i przywracam właściciela w transakcji SQL.
 * Nie przyjmuję argumentów.
 * @returns tekst standardowego wyjścia polecenia porządkowania
 */
const cleanup = () =>
  sql(`
  BEGIN TRANSACTION;
  UPDATE iam.company_owner SET user_id = (SELECT id FROM iam.users WHERE username = 'admin')
    WHERE user_id IN (SELECT id FROM iam.users WHERE username LIKE '__http_fixture_%');
  DELETE audit.events WHERE entity_type = 'employee' AND entity_id IN
    (SELECT CONVERT(nvarchar(100), employee_id) FROM hr.employment_contracts WHERE contract_number = '${contractNumber}');
  DELETE hr.compensation_rates WHERE contract_id IN (SELECT id FROM hr.employment_contracts WHERE contract_number = '${contractNumber}');
  DELETE hr.employee_departments WHERE employee_id IN (SELECT employee_id FROM hr.employment_contracts WHERE contract_number = '${contractNumber}');
  DECLARE @employee BIGINT = (SELECT employee_id FROM hr.employment_contracts WHERE contract_number = '${contractNumber}');
  DELETE hr.employment_contracts WHERE contract_number = '${contractNumber}';
  DELETE hr.employment_periods WHERE employee_id = @employee; DELETE hr.employees WHERE id = @employee;
  DELETE iam.user_permission_overrides WHERE user_id IN (SELECT id FROM iam.users WHERE username LIKE '__http_fixture_%');
  DELETE iam.user_roles WHERE user_id IN (SELECT id FROM iam.users WHERE username LIKE '__http_fixture_%');
  DELETE iam.credentials WHERE user_id IN (SELECT id FROM iam.users WHERE username LIKE '__http_fixture_%');
  DELETE iam.users WHERE username LIKE '__http_fixture_%';
  COMMIT;
`);

try {
  assert.equal(
    (await new Client().request('/auth/csrf')).status,
    200,
    'Isolated backend must be running',
  );
  cleanup();
  sql(`
    DECLARE @hash VARCHAR(255) = (SELECT c.password_hash FROM iam.credentials c JOIN iam.users u ON u.id = c.user_id WHERE u.username = 'admin');
    IF @hash IS NULL THROW 54000, 'Test admin has not been bootstrapped.', 1;
    INSERT iam.users(username, display_name) VALUES ('__http_fixture_employee', N'Test employee'), ('__http_fixture_limited', N'Test limited admin'), ('__http_fixture_owner', N'Test owner');
    INSERT iam.credentials(user_id, password_hash, must_change_password) SELECT id, @hash, 0 FROM iam.users WHERE username LIKE '__http_fixture_%';
    INSERT iam.user_roles(user_id, role_id) SELECT u.id, r.id FROM iam.users u CROSS JOIN iam.roles r
      WHERE (u.username = '__http_fixture_limited' AND r.code = 'ADMIN') OR (u.username = '__http_fixture_employee' AND r.code = 'EMPLOYEE');
    INSERT iam.user_permission_overrides(user_id, permission_code, effect, reason, assigned_by)
      SELECT u.id, p.code, 'DENY', N'HTTP regression test', a.id FROM iam.users u CROSS JOIN iam.permissions p CROSS JOIN iam.users a
      WHERE u.username = '__http_fixture_limited' AND a.username = 'admin' AND p.code IN ('compensation.read', 'compensation.manage');
  `);
  const anon = new Client();
  assert.equal((await anon.request('/employees')).status, 401);
  assert.ok(
    [401, 403].includes(
      (
        await anon.request('/auth/login', {
          method: 'POST',
          body: new URLSearchParams({ username: 'admin', password }),
        })
      ).status,
    ),
  );
  assert.equal((await anon.login('admin', 'incorrect-password')).status, 401);
  const admin = new Client();
  await admin.request('/auth/csrf');
  const oldCookie = admin.cookies.get('JSESSIONID');
  assert.equal((await admin.login()).status, 204);
  assert.notEqual(admin.cookies.get('JSESSIONID'), oldCookie, 'Session ID must rotate on login');
  const me = await admin.request('/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.canViewEmployees, true);
  assert.equal(
    (
      await admin.request('/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
    ).status,
    403,
  );
  const before = await admin.request('/employees');
  assert.equal(before.status, 200);
  const options = await admin.request('/employees/options');
  assert.equal(options.status, 200);
  options.data.departments = options.data.departments.filter((d) =>
    options.data.positions.some((p) => p.departmentId === d.id && p.name === 'Pracownik'),
  );
  const employee = {
    firstName: 'Test',
    lastName: 'Integracyjny',
    email: 'test@example.invalid',
    hiredOn: '2026-10-01',
    departmentId: options.data.departments[0].id,
    positionId: options.data
      ? options.data.positions.find(
          (item) =>
            item.departmentId === options.data.departments[0].id && item.name === 'Pracownik',
        ).id
      : options.positions.find(
          (item) => item.departmentId === options.departments[0].id && item.name === 'Pracownik',
        ).id,
    contractTypeId: options.data.contractTypes[0].id,
    contractNumber,
    validFrom: '2026-10-01',
    validTo: null,
    weeklyHours: 40,
    rateAmount: 35.5,
    rateCurrency: 'PLN',
    rateBasis: 'HOUR',
    amountBasis: 'GROSS',
  };
  assert.equal(
    (await admin.post('/employees', { ...employee, validTo: '2025-01-01' })).status,
    400,
  );
  assert.equal((await admin.post('/employees', { ...employee, firstName: ' ' })).status, 400);
  const created = await admin.post('/employees', employee);
  assert.equal(created.status, 201);
  const id = created.data.employee.id;
  assert.equal(created.data.contracts[0].rates[0].amount, 35.5);
  assert.equal((await admin.post('/employees', employee)).status, 409);
  assert.equal(
    (await admin.request('/employees')).data.total,
    before.data.total + 1,
    'Duplicate contract must roll back the entire employee',
  );
  assert.equal((await admin.request(`/employees/${id}`)).data.employee.lastName, 'Integracyjny');
  assert.equal((await admin.request('/employees/9223372036854775807')).status, 404);
  const ordinary = new Client();
  assert.equal((await ordinary.login('__http_fixture_employee')).status, 204);
  assert.equal((await ordinary.request('/employees')).status, 403);
  assert.equal((await ordinary.request(`/employees/${id}`)).status, 403);
  assert.equal((await ordinary.post('/employees', employee)).status, 403);
  const limited = new Client();
  assert.equal((await limited.login('__http_fixture_limited')).status, 204);
  const redacted = await limited.request(`/employees/${id}`);
  assert.equal(redacted.status, 200);
  assert.equal(redacted.data.compensationVisible, false);
  assert.deepEqual(redacted.data.contracts[0].rates, []);
  assert.equal(
    (await limited.post('/employees', { ...employee, contractNumber: '__FORBIDDEN_RATE' })).status,
    403,
  );
  sql(`UPDATE iam.users SET is_enabled = 0 WHERE username = '__http_fixture_limited';`);
  assert.equal(
    (await limited.request('/employees')).status,
    401,
    'Disabling user must revoke an existing session on protected HR APIs',
  );
  assert.equal((await new Client().login('__http_fixture_limited')).status, 401);
  sql(`IF EXISTS (SELECT 1 FROM iam.company_owner) UPDATE iam.company_owner SET user_id = (SELECT id FROM iam.users WHERE username = '__http_fixture_owner');
       ELSE INSERT iam.company_owner(singleton_id, user_id) SELECT 1, id FROM iam.users WHERE username = '__http_fixture_owner';`);
  const owner = new Client();
  assert.equal((await owner.login('__http_fixture_owner')).status, 204);
  assert.equal((await owner.request('/auth/me')).data.role, 'OWNER');
  assert.equal((await owner.request(`/employees/${id}`)).data.compensationVisible, true);
  assert.equal((await admin.post('/auth/logout')).status, 204);
  assert.equal((await admin.request('/employees')).status, 401);
  assert.equal(
    sql(
      `SELECT COUNT(*) FROM iam.credentials c JOIN iam.users u ON u.id = c.user_id WHERE u.username = 'admin' AND c.password_hash LIKE '$2a$12$%';`,
    ),
    '1',
    'Stored admin password must be BCrypt',
  );
  console.log(
    'PASS: database login, BCrypt, CSRF, session rotation/logout, employee creation/profile, validation, rollback, owner/admin access, role denial, salary redaction and disabled sessions.',
  );
} finally {
  cleanup();
}
