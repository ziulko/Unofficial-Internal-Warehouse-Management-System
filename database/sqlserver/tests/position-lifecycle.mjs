import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Client, sql } from './http-client.mjs';
/**
 * Sprzątam zasoby należące do wykonywanej operacji lub testu.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function cleanup() {
  sql(`BEGIN TRANSACTION;
 DECLARE @e TABLE(id BIGINT);INSERT @e SELECT employee_id FROM hr.employment_contracts WHERE contract_number LIKE '__life_contract_%';
 DECLARE @u TABLE(id BIGINT);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__life_%';
 DELETE hr.employee_changes WHERE employee_id IN(SELECT id FROM @e) OR actor_user_id IN(SELECT id FROM @u);
 DELETE audit.events WHERE actor_user_id IN(SELECT id FROM @u) OR(entity_type='employee' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @e));
 DELETE iam.user_permission_overrides WHERE user_id IN(SELECT id FROM @u);DELETE iam.user_roles WHERE user_id IN(SELECT id FROM @u);DELETE iam.credentials WHERE user_id IN(SELECT id FROM @u);DELETE iam.users WHERE id IN(SELECT id FROM @u);
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e));DELETE hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employee_departments WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employment_periods WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employees WHERE id IN(SELECT id FROM @e);
 DELETE org.position_permissions WHERE position_id IN(SELECT id FROM org.positions WHERE name LIKE '__life_%');DELETE org.positions WHERE name LIKE '__life_%';
 DELETE org.department_permission_pool WHERE permission_code='custom.life.run';DELETE org.delegable_permissions WHERE code='custom.life.run';DELETE iam.permission_catalog WHERE permission_code='custom.life.run';DELETE iam.permissions WHERE code='custom.life.run';DELETE iam.modules WHERE code='custom.life';COMMIT;`);
}
try {
  cleanup();
  const admin = new Client();
  assert.equal((await admin.login()).status, 204);
  const opts = (await admin.request('/employees/options')).data;
  const [a, b] = [
    opts.departments.find((d) => d.name === 'Księgowość'),
    opts.departments.find((d) => d.name === 'Magazyn'),
  ];
  /**
   * Tworzę pracownika scenariusza z przekazanymi danymi i sprawdzam powodzenie żądania.
   * @param name nazwa elementu
   * @param positionId identyfikator stanowiska
   * @param dept identyfikator lub dane działu
   * @param account dane konta użytkownika
   * @returns Promise z danymi utworzonego pracownika oraz ewentualnie utworzonego konta
   */
  async function employee(name, positionId = null, dept = a.id, account = true) {
    const r = await admin.post('/employees', {
      firstName: 'Test',
      lastName: name,
      hiredOn: '2026-10-01',
      departmentId: dept,
      positionId,
      contractTypeId: opts.contractTypes[0].id,
      contractNumber: '__life_contract_' + name,
      validFrom: '2026-10-01',
      account: account ? { username: '__life_' + name, role: 'EMPLOYEE' } : null,
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data;
  }
  /**
   * Wysyłam dane logowania i obsługuję otrzymany stan sesji.
   * @param name nazwa elementu
   * @param p dane przetwarzanego wpisu
   * @returns przygotowana wartość c
   */
  async function login(name, p) {
    const c = new Client(),
      pwd = randomBytes(24).toString('base64url');
    assert.equal((await c.login('__life_' + name, p.createdAccount.oneTimePassword)).status, 204);
    assert.equal(
      (
        await c.post('/account/password', {
          currentPassword: p.createdAccount.oneTimePassword,
          newPassword: pwd,
        })
      ).status,
      204,
    );
    assert.equal((await c.login('__life_' + name, pwd)).status, 204);
    return c;
  }
  const hp = await employee('Head'),
    orphan = await employee('Orphan'),
    future = await employee('Future'),
    leaver = await employee('Leaver'),
    foreign = await employee('Foreign', null, b.id);
  const head = await login('Head', hp),
    foreignClient = await login('Foreign', foreign);
  sql(`INSERT iam.user_roles(user_id,role_id,department_id) SELECT ${hp.createdAccount.userId},id,${a.id} FROM iam.roles WHERE code='DEPARTMENT_HEAD';
 INSERT iam.modules(code,name,is_implemented) VALUES('custom.life',N'Lifecycle test module',1);INSERT iam.permissions(code,description) VALUES('custom.life.run',N'Test future operation');INSERT iam.permission_catalog(permission_code,module_code,label,is_delegable,is_implemented) VALUES('custom.life.run','custom.life',N'Test future operation',1,1);INSERT org.delegable_permissions(code,label) VALUES('custom.life.run',N'Test future operation');INSERT org.department_permission_pool(department_id,permission_code,is_enabled,delegate_to_heads) VALUES(${a.id},'custom.life.run',1,1);
 UPDATE hr.employment_periods SET valid_to='2026-10-02' WHERE employee_id=${leaver.employee.id};`);
  /**
   * Pobieram dane testowego działu jako jego szef.
   * Nie przyjmuję argumentów.
   * @returns Promise z odpowiedzią endpointu działu
   */
  const detail = () => head.request('/departments/' + a.id);
  let d = (await detail()).data;
  assert.ok(
    d.warnings.some((w) => w.permission === 'custom.life.run'),
    'Future module monitored without changing application code',
  );
  let created = await head.post('/departments/' + a.id + '/positions', {
    name: '__life_operator',
    active: true,
    allowedPermissions: ['custom.life.run', 'orders.create'],
  });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  let job = created.data.positions.find((p) => p.name === '__life_operator');
  assert.ok(!created.data.warnings.some((w) => w.permission === 'custom.life.run'));
  const worker = await employee('Worker', job.id),
    workerClient = await login('Worker', worker);
  const scheduled = await admin.post('/employees/' + future.employee.id + '/department', {
    departmentId: a.id,
    positionId: job.id,
    effectiveFrom: '2030-01-01',
    expectedVersion: future.employee.version,
  });
  assert.equal(scheduled.status, 200);
  /**
   * Pobieram wpływ zmiany testowego stanowiska jako szef działu.
   * Nie przyjmuję argumentów.
   * @returns Promise z odpowiedzią zawierającą dane wpływu i token potwierdzenia
   */
  const impact = () => head.request('/departments/' + a.id + '/positions/' + job.id + '/impact');
  let i = (await impact()).data;
  assert.ok(i.employees.some((e) => e.employeeId === worker.employee.id && !e.scheduled));
  assert.ok(i.employees.some((e) => e.employeeId === future.employee.id && e.scheduled));
  assert.equal(
    (await workerClient.request('/departments/' + a.id + '/positions/' + job.id + '/impact'))
      .status,
    403,
  );
  assert.equal(
    (await foreignClient.request('/departments/' + a.id + '/positions/' + job.id + '/impact'))
      .status,
    403,
  );
  /**
   * Wysyłam stan aktywności stanowiska z wersją rekordu, tokenem wpływu i dotychczasowymi prawami.
   * @param active informacja o aktywności
   * @param accepts dopuszczalne typy plików
   * @param token token wymagany przez wywoływany mechanizm
   * @param version wersja rekordu lub formatu
   * @returns Promise z odpowiedzią zapisu stanowiska
   */
  const save = (active, accepts, token, version = job.version) =>
    head.post('/departments/' + a.id + '/positions/' + job.id, {
      name: job.name,
      active,
      acceptsNewAssignments: accepts,
      expectedVersion: version,
      impactToken: token,
      allowedPermissions: job.allowedPermissions,
    });
  assert.equal(
    (await save(true, false, null)).status,
    409,
    'Lifecycle change requires impact acknowledgement',
  );
  const late = await employee('Late', job.id);
  assert.equal(
    (await save(true, false, i.token)).status,
    409,
    'New assignment invalidates previous acknowledgement',
  );
  i = (await impact()).data;
  let changed = await save(true, false, i.token);
  assert.equal(changed.status, 200, JSON.stringify(changed.data));
  job = changed.data.positions.find((p) => p.id === job.id);
  assert.equal(job.active, true);
  assert.equal(job.acceptsNewAssignments, false);
  assert.equal(job.currentEmployees, 2);
  /**
   * Odczytuję efektywne prawo custom.life.run pracownika w testowym dziale.
   * Nie przyjmuję argumentów.
   * @returns tekst 1 lub 0 zwrócony przez SQL po przeliczeniu wyniku iam.has_permission
   */
  const permission = () =>
    sql(
      `SELECT CONVERT(int,iam.has_permission(${worker.createdAccount.userId},'custom.life.run',${a.id}))`,
    );
  assert.equal(permission(), '1', 'Retired position keeps operational grants');
  assert.ok(
    !(await admin.request('/employees/options')).data.positions.some((p) => p.id === job.id),
  );
  assert.equal(
    (
      await admin.post('/employees', {
        firstName: 'Test',
        lastName: 'Blocked',
        hiredOn: '2026-10-01',
        departmentId: a.id,
        positionId: job.id,
        contractTypeId: opts.contractTypes[0].id,
        contractNumber: '__life_contract_Blocked',
        validFrom: '2026-10-01',
      })
    ).status,
    400,
  );
  const direct = sql(
    `BEGIN TRY UPDATE hr.employee_departments SET position_id=${job.id} WHERE employee_id=${orphan.employee.id};SELECT 'unexpected';END TRY BEGIN CATCH SELECT ERROR_NUMBER();END CATCH;`,
  );
  assert.ok(direct.includes('51020'), 'SQL rejects bypassing retired position resolver');
  assert.ok(
    (
      await admin.request('/employees/' + worker.employee.id)
    ).data.employee.positionWarnings.includes('RETIRED_POSITION'),
  );
  i = (await impact()).data;
  changed = await save(false, false, i.token);
  assert.equal(changed.status, 200, JSON.stringify(changed.data));
  job = changed.data.positions.find((p) => p.id === job.id);
  assert.equal(permission(), '0', 'Deactivation removes operational grants');
  assert.equal(
    sql(
      `SELECT CONVERT(int,iam.has_permission(${worker.createdAccount.userId},'orders.read',${a.id}))`,
    ),
    '0',
    'DENY remains on inactive position',
  );
  assert.ok(changed.data.warnings.some((w) => w.permission === 'custom.life.run'));
  const page = (
    await admin.request('/employees?attentionOnly=true&q=' + encodeURIComponent('Test Worker'))
  ).data;
  assert.equal(page.items.length, 1);
  assert.ok(page.items[0].positionWarnings.includes('INACTIVE_POSITION'));
  assert.ok(page.attention.total >= 4);
  assert.ok(page.configurationWarnings.some((w) => w.permission === 'custom.life.run'));
  assert.ok(
    (
      await admin.request('/employees/' + orphan.employee.id)
    ).data.employee.positionWarnings.includes('NO_POSITION'),
  );
  assert.deepEqual(
    (await admin.request('/employees/' + leaver.employee.id)).data.employee.positionWarnings,
    [],
    'Former employees are not reported as missing a current position',
  );
  assert.equal(
    (
      await head.post('/departments/' + a.id + '/positions/' + job.id + '/delete', {
        expectedVersion: job.version,
      })
    ).status,
    409,
  );
  i = (await impact()).data;
  changed = await save(true, true, i.token);
  assert.equal(changed.status, 200);
  job = changed.data.positions.find((p) => p.id === job.id);
  assert.equal(permission(), '1');
  assert.deepEqual(
    (await admin.request('/employees/' + worker.employee.id)).data.employee.positionWarnings,
    [],
  );
  // A concurrent new assignment must either be included in a renewed acknowledgement or be rejected.
  i = (await impact()).data;
  const raceBody = {
    firstName: 'Test',
    lastName: 'Race',
    hiredOn: '2026-10-01',
    departmentId: a.id,
    positionId: job.id,
    contractTypeId: opts.contractTypes[0].id,
    contractNumber: '__life_contract_Race',
    validFrom: '2026-10-01',
  };
  const [newEmployee, statusChange] = await Promise.all([
    admin.post('/employees', raceBody),
    save(false, false, i.token),
  ]);
  assert.ok(
    (newEmployee.status === 201 && statusChange.status === 409) ||
      ([400, 409].includes(newEmployee.status) && statusChange.status === 200),
    JSON.stringify({ assignment: newEmployee.status, lifecycle: statusChange.status }),
  );
  console.log(
    'PASS: retirement versus deactivation, retained DENY/history, stale impact confirmation, scheduled assignments, assignment/deactivation race, no new retired assignments, missing/inactive/retired employee flags and global counts, historical exclusion, scoped diagnostics and future module coverage.',
  );
} finally {
  cleanup();
}
