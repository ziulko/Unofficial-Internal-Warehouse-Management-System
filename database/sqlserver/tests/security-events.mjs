// Use only an isolated backend, SQL Server and uiwms_schema_test.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Client, sql, config, baseUrl, sqlContainer, backendContainer } from './http-client.mjs';
/**
 * Odkładam dalszy krok testu o wskazaną liczbę milisekund.
 * @param ms czas oczekiwania w milisekundach
 * @returns Promise<void> rozwiązywany po upływie ms
 */
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const marker = 'PRIVATE_CANARY_' + randomBytes(12).toString('hex');
/**
 * Ponawiam odczyt do spełnienia warunku albo przekroczenia limitu prób.
 * @param check funkcja sprawdzająca oczekiwany stan przy kolejnym odpytywaniu
 * @param label etykieta elementu
 * @returns Promise zakończenia operacji
 */
async function until(check, label) {
  for (let n = 0; n < 100; n++) {
    if (await check()) {
      return;
    }
    await pause(100);
  }
  assert.fail(label);
}
/**
 * Odczytuję zdarzenie bezpieczeństwa skorelowane z identyfikatorem żądania.
 * @param requestId identyfikator żądania używany przy kontroli ponowień
 * @returns obiekt zdarzenia odczytany z JSON albo null, jeśli nie ma rekordu
 */
function row(requestId) {
  assert.match(requestId, /^[a-f0-9-]{36}$/i);
  const text = sql(
    `SELECT event_type AS eventType,reason,http_status AS status,actor_user_id AS actorUserId,target_user_id AS targetUserId,route_template AS route,peer_ip AS peerIp FROM audit.security_events WHERE request_id='${requestId}' FOR JSON PATH,WITHOUT_ARRAY_WRAPPER`,
    { unlimited: true },
  );
  return text ? JSON.parse(text) : null;
}
/**
 * Przygotowuję zdarzenie lub obsługuję wskazanie wydarzenia.
 * @param response odpowiedź HTTP
 * @param type typ elementu
 * @returns przygotowana wartość entry
 */
async function event(response, type) {
  assert.ok(response.requestId);
  await until(() => row(response.requestId), 'Expected persisted event ' + type);
  const entry = row(response.requestId);
  assert.equal(entry.eventType, type, JSON.stringify(entry));
  return entry;
}
const users = [];
/**
 * Sprzątam zasoby należące do wykonywanej operacji lub testu.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function cleanup() {
  sql(
    `IF OBJECT_ID('audit.tr_security_test_failure','TR') IS NOT NULL DROP TRIGGER audit.tr_security_test_failure;IF OBJECT_ID('hr.tr_security_business_failure','TR') IS NOT NULL DROP TRIGGER hr.tr_security_business_failure;`,
  );
  if (!users.length) {
    return;
  }
  const ids = users.map((u) => u.id).join(','),
    employees = users.map((u) => u.employee).join(',');
  sql(`BEGIN TRANSACTION;
 DELETE hr.employee_changes WHERE employee_id IN(${employees}) OR actor_user_id IN(${ids});DELETE audit.events WHERE actor_user_id IN(${ids}) OR(entity_type='employee' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM hr.employees WHERE id IN(${employees})));
 DELETE iam.user_permission_overrides WHERE user_id IN(${ids});DELETE iam.user_roles WHERE user_id IN(${ids});DELETE iam.credentials WHERE user_id IN(${ids});DELETE iam.users WHERE id IN(${ids});
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(${employees}));DELETE hr.employment_contracts WHERE employee_id IN(${employees});DELETE hr.employee_departments WHERE employee_id IN(${employees});DELETE hr.employment_periods WHERE employee_id IN(${employees});DELETE hr.employees WHERE id IN(${employees});COMMIT;`);
}
try {
  const root = new Client(),
    login = await root.login();
  assert.equal(login.status, 204);
  const rootId = (await root.request('/auth/me')).data.id;
  assert.equal((await event(login, 'AUTH_LOGIN_SUCCEEDED')).actorUserId, rootId);
  const failed = await new Client().login('admin', marker);
  assert.equal(failed.status, 401);
  const known = await event(failed, 'AUTH_LOGIN_FAILED');
  assert.equal(known.targetUserId, rootId);
  assert.ok(known.actorUserId == null);
  const unknown = await new Client().login(marker + '\r\nFAKE_LOG', marker);
  assert.equal(unknown.status, 401);
  assert.ok((await event(unknown, 'AUTH_LOGIN_FAILED')).targetUserId == null);
  const anon = await new Client().request('/employees');
  assert.equal(anon.status, 401);
  await event(anon, 'AUTH_REQUIRED');
  const csrf = await root.request('/employees', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: marker }),
  });
  assert.equal(csrf.status, 403);
  await event(csrf, 'CSRF_REJECTED');
  const invalid = await root.post('/employees', { firstName: '123', lastName: marker });
  assert.equal(invalid.status, 400);
  await event(invalid, 'INPUT_REJECTED');
  const token = (await root.request('/auth/csrf')).data;
  const malformed = await root.request('/employees', {
    method: 'POST',
    headers: { [token.headerName]: token.token, 'Content-Type': 'application/json' },
    body: '{"firstName":"' + marker + '"',
  });
  assert.equal(malformed.status, 400);
  await event(malformed, 'INPUT_REJECTED');

  console.log(
    'PASS: login success/failure, known/unknown target IDs, anonymous denial, CSRF and validation events.',
  );

  const options = (await root.request('/employees/options')).data;
  for (const role of ['EMPLOYEE', 'ADMIN']) {
    const name = '__sec_' + role + '_' + randomBytes(4).toString('hex');
    const payload = {
      firstName: 'Security',
      lastName: role === 'ADMIN' ? 'Restricted' : 'Worker',
      departmentId: options.departments.find((d) => d.name === 'Magazyn').id,
      hiredOn: '2026-10-01',
      contractTypeId: options.contractTypes[0].id,
      contractNumber: name,
      validFrom: '2026-10-01',
      account: { username: name, role },
    };
    const response = await root.post('/employees', payload);
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const user = {
      id: response.data.createdAccount.userId,
      employee: response.data.employee.id,
      c: new Client(),
      payload,
    };
    users.push(user);
    assert.equal(
      (await user.c.login(name, response.data.createdAccount.oneTimePassword)).status,
      204,
    );
    const pending = await user.c.request('/employees');
    assert.equal(pending.status, 403);
    await event(pending, 'PASSWORD_CHANGE_REQUIRED');
    const password = randomBytes(24).toString('base64url');
    assert.equal(
      (
        await user.c.post('/account/password', {
          currentPassword: response.data.createdAccount.oneTimePassword,
          newPassword: password,
        })
      ).status,
      204,
    );
    if (role === 'ADMIN') {
      sql(
        `INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) VALUES(${user.id},'credentials.reset','DENY',N'Isolated security test',${rootId});`,
      );
    }
    assert.equal((await user.c.login(name, password)).status, 204);
    const denied = await user.c.request('/admin/security-events');
    assert.equal(denied.status, 403);
    assert.equal((await event(denied, 'ACCESS_DENIED')).actorUserId, user.id);
  }
  const access = await root.request('/admin/security-events?limit=2');
  assert.equal(access.status, 200);
  assert.ok(access.data.items.length <= 2);
  await event(access, 'SECURITY_EVENTS_VIEWED');
  const badPage = await root.request('/admin/security-events?limit=101');
  assert.equal(badPage.status, 400);
  await event(badPage, 'INPUT_REJECTED');
  const duplicate = await root.post('/employees', users[0].payload);
  assert.equal(duplicate.status, 409);
  await event(duplicate, 'OPERATION_CONFLICT');
  const stale = users[0];
  sql(`UPDATE iam.credentials SET security_version=security_version+1 WHERE user_id=${stale.id}`);
  const revoked = await stale.c.request('/auth/me');
  assert.equal(revoked.status, 401);
  await event(revoked, 'SESSION_INVALID');
  console.log(
    'PASS: initial-password and revoked-session events, full-administrator access, restricted-admin denial and business conflicts.',
  );

  sql(
    `EXEC(N'CREATE TRIGGER hr.tr_security_business_failure ON hr.employees AFTER INSERT AS BEGIN THROW 53901,''PRIVATE_SQL_FAILURE'',1;END;');`,
  );
  try {
    const payload = {
      ...users[0].payload,
      firstName: 'Telemetry',
      account: undefined,
      contractNumber: '__sec_rollback_' + randomBytes(4).toString('hex'),
    };
    const rolled = await root.post('/employees', payload);
    assert.equal(rolled.status, 500);
    await event(rolled, 'OPERATION_ERROR');
    assert.equal(Number(sql("SELECT COUNT(*) FROM hr.employees WHERE first_name='Telemetry'")), 0);
  } finally {
    sql('DROP TRIGGER hr.tr_security_business_failure;');
  }
  sql(
    `EXEC(N'CREATE TRIGGER audit.tr_security_test_failure ON audit.security_events AFTER INSERT AS BEGIN THROW 53902,''PRIVATE_LOG_FAILURE'',1;END;');`,
  );
  let delayed;
  try {
    delayed = await new Client().login('admin', marker);
    assert.equal(delayed.status, 401);
    await until(async () => {
      const r = await root.request('/admin/security-events/status');
      return r.status === 200 && r.data.persistenceFailures > 0;
    }, 'Expected failure counter while audit insert is unavailable');
  } finally {
    sql('DROP TRIGGER audit.tr_security_test_failure;');
  }
  await event(delayed, 'AUTH_LOGIN_FAILED');
  console.log(
    'PASS: event survives business rollback; failed audit inserts do not change HTTP outcome and the queue recovers.',
  );

  const runtime = config.DATABASE_USER;
  assert.match(runtime, /^[a-zA-Z0-9_]+$/);
  sql(`DENY SELECT ON OBJECT::iam.users TO [${runtime}]`);
  try {
    const outage = await new Client().login('admin', marker);
    assert.equal(outage.status, 503);
    await event(outage, 'AUTH_SERVICE_ERROR');
  } finally {
    sql(`REVOKE SELECT ON OBJECT::iam.users TO [${runtime}]`);
  }
  console.log('PASS: authentication backend failure is distinguished from invalid credentials.');

  sql(
    `EXECUTE AS USER='${runtime}';DECLARE @denied bit=0;BEGIN TRY DELETE audit.security_events WHERE 1=0;END TRY BEGIN CATCH IF ERROR_NUMBER()=229 SET @denied=1;ELSE THROW;END CATCH;REVERT;IF @denied=0 THROW 53903,'Runtime must not delete security events directly',1;`,
  );
  sql(
    `EXECUTE AS USER='${runtime}';DECLARE @denied bit=0;BEGIN TRY UPDATE audit.security_events SET severity='INFO' WHERE 1=0;END TRY BEGIN CATCH IF ERROR_NUMBER()=229 SET @denied=1;ELSE THROW;END CATCH;REVERT;IF @denied=0 THROW 53904,'Runtime must not update security events',1;`,
  );
  const retained = await new Client().login('admin', marker);
  await event(retained, 'AUTH_LOGIN_FAILED');
  sql(
    `UPDATE audit.security_events SET occurred_at=DATEADD(day,-8,SYSUTCDATETIME()) WHERE request_id='${retained.requestId}'`,
  );
  await until(
    () => row(retained.requestId) === null,
    'Expected configured seven-day retention in isolated test backend',
  );
  console.log(
    'PASS: direct update/delete denied for runtime account; restricted retention procedure removes only old records.',
  );

  const proxy = process.env.UIWMS_TEST_PROXY_URL;
  if (!proxy) {
    throw new Error('Provide isolated UIWMS_TEST_PROXY_URL to verify reverse-proxy logs');
  }
  const url = new URL(proxy);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.ok(!['8088', '80', ''].includes(url.port));
  const response = await fetch(proxy + '/api/v1/unknown/' + marker + '?token=' + marker, {
    headers: {
      Cookie: [...root.cookies].map(([k, v]) => k + '=' + v).join('; '),
      'X-Request-ID': marker,
      'X-Forwarded-For': '198.51.100.77',
      'User-Agent': marker,
    },
  });
  assert.equal(response.status, 404);
  const requestId = response.headers.get('X-Request-ID');
  assert.notEqual(requestId, marker);
  const unavailable = await event({ requestId }, 'RESOURCE_UNAVAILABLE');
  assert.equal(unavailable.route, '/api/v1/{unmatched}');
  assert.notEqual(unavailable.peerIp, '198.51.100.77');
  const backendLogs = execFileSync('docker', ['logs', backendContainer], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const events = backendLogs
    .split(/\r?\n/)
    .filter((line) => line.startsWith('{') && line.includes('uiwms.security.v1'))
    .map((line) => JSON.parse(line));
  assert.ok(events.some((e) => e.requestId === requestId));
  const frontend = process.env.UIWMS_TEST_FRONTEND_CONTAINER;
  if (!frontend) {
    throw new Error('Provide isolated UIWMS_TEST_FRONTEND_CONTAINER');
  }
  const accessLogs = execFileSync('docker', ['logs', frontend], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split(/\r?\n/)
    .filter((line) => line.startsWith('{') && line.includes('uiwms.proxy.v1'))
    .map((line) => JSON.parse(line));
  assert.ok(accessLogs.some((e) => e.requestId === requestId && e.status === 404));
  const persisted = sql('SELECT * FROM audit.security_events FOR JSON PATH', {
    unlimited: true,
  }).replace(/\r?\n/g, '');
  for (const secret of [
    marker,
    config.APP_ADMIN_PASSWORD,
    config.DATABASE_PASSWORD,
    config.MIGRATION_PASSWORD,
  ]) {
    if (secret && secret.length > 10) {
      assert.ok(!JSON.stringify(events).includes(secret));
      assert.ok(!persisted.includes(secret));
      assert.ok(!JSON.stringify(accessLogs).includes(secret));
    }
  }
  assert.ok(!JSON.stringify(events).includes('PRIVATE_SQL_FAILURE'));
  assert.ok(!JSON.stringify(events).includes('PRIVATE_LOG_FAILURE'));
  const logout = await root.post('/auth/logout', {});
  assert.equal(logout.status, 204);
  await event(logout, 'AUTH_LOGOUT');
  console.log(
    'PASS: JSON stdout/SQL/proxy correlation, server-generated IDs, ignored spoofed headers and absence of password/token/body/query canaries.',
  );
} finally {
  cleanup();
}
