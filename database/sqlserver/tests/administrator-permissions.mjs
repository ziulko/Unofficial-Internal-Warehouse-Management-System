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
 DECLARE @e TABLE(id bigint);INSERT @e SELECT employee_id FROM hr.employment_contracts WHERE contract_number LIKE '__cap_contract_%';DECLARE @u TABLE(id bigint);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__cap_%';DECLARE @g TABLE(id bigint);INSERT @g SELECT id FROM org.work_groups WHERE name LIKE '__cap_%';
 DELETE org.department_supervision WHERE board_user_id IN(SELECT id FROM @u);DELETE org.work_group_members WHERE group_id IN(SELECT id FROM @g);DELETE org.work_groups WHERE id IN(SELECT id FROM @g);
 DELETE hr.employee_changes WHERE employee_id IN(SELECT id FROM @e) OR actor_user_id IN(SELECT id FROM @u);DELETE audit.events WHERE actor_user_id IN(SELECT id FROM @u) OR(entity_type='employee' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @e)) OR(entity_type='work_group' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @g));
 DECLARE @n TABLE(id bigint);INSERT @n SELECT id FROM workspace.notifications WHERE created_by IN(SELECT id FROM @u) OR id IN(SELECT notification_id FROM workspace.notification_recipients WHERE user_id IN(SELECT id FROM @u));
 DELETE workspace.notification_recipients WHERE notification_id IN(SELECT id FROM @n);DELETE workspace.notifications WHERE id IN(SELECT id FROM @n);
 DELETE org.board_removal_requests WHERE target_user_id IN(SELECT id FROM @u) OR requested_by IN(SELECT id FROM @u) OR decided_by IN(SELECT id FROM @u);
 UPDATE hr.employee_departments SET access_approved_by=NULL WHERE access_approved_by IN(SELECT id FROM @u);
 DELETE iam.user_permission_overrides WHERE user_id IN(SELECT id FROM @u);DELETE iam.user_roles WHERE user_id IN(SELECT id FROM @u);DELETE iam.credentials WHERE user_id IN(SELECT id FROM @u);DELETE iam.users WHERE id IN(SELECT id FROM @u);
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e));DELETE hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employee_departments WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employment_periods WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employees WHERE id IN(SELECT id FROM @e);COMMIT;`);
}

const owner = new Client();
let password;
try {
  cleanup();
  assert.equal((await owner.login()).status, 204);
  const opts = (await owner.request('/employees/options')).data,
    dept = opts.departments.find((d) => d.name === 'Magazyn').id;
  /**
   * Tworzę pracownika scenariusza z przekazanymi danymi i sprawdzam powodzenie żądania.
   * @param name nazwa elementu
   * @param role rola objęta zmianą lub sprawdzeniem
   * @param client klient testowego API
   * @returns Promise z danymi utworzonego pracownika oraz ewentualnie utworzonego konta
   */
  async function employee(name, role = 'EMPLOYEE', client = owner) {
    const r = await client.post('/employees', {
      firstName: 'Test',
      lastName: name,
      hiredOn: '2026-10-01',
      departmentId: dept,
      contractTypeId: opts.contractTypes[0].id,
      contractNumber: '__cap_contract_' + name,
      validFrom: '2026-10-01',
      weeklyHours: 40,
      account: { username: '__cap_' + name, role },
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data;
  }
  /**
   * Przygotowuję stan interfejsu po pierwszym odczycie sesji.
   * @param p dane przetwarzanego wpisu
   * @returns lista przygotowanych wartości
   */
  async function initialLogin(p) {
    const c = new Client(),
      secret = randomBytes(24).toString('base64url');
    assert.equal(
      (await c.login(p.createdAccount.username, p.createdAccount.oneTimePassword)).status,
      204,
    );
    assert.equal(
      (
        await c.post('/account/password', {
          currentPassword: p.createdAccount.oneTimePassword,
          newPassword: secret,
        })
      ).status,
      204,
    );
    assert.equal((await c.login(p.createdAccount.username, secret)).status, 204);
    return [c, secret];
  }
  const managed = await employee('Managed', 'ADMIN'),
    other = await employee('Otheradmin', 'ADMIN'),
    worker = await employee('Worker');
  let pair = await initialLogin(managed),
    admin = pair[0];
  password = pair[1];
  const [regular] = await initialLogin(worker);
  const endpoint = '/administration/account-permissions';
  assert.equal((await admin.request(endpoint)).status, 403);
  assert.equal((await regular.request(endpoint)).status, 403);
  /**
   * Odczytuję listę scenariusza testowego.
   * Nie przyjmuję argumentów.
   * @returns kolekcja wyników dotyczących scenariusza testowego
   */
  const list = async () => {
    const r = await owner.request(endpoint);
    assert.equal(r.status, 200);
    return r.data;
  };
  let row = (await list()).find((u) => u.id === managed.createdAccount.userId);
  const all = {
    canCreateEmployees: true,
    canEditEmployees: true,
    canManageCompensation: true,
    canResetPasswords: true,
    canReadEmployees: true,
    canReadCompensation: true,
    canCreateAccounts: true,
  };
  /**
   * Zapisuję zmiany scenariusza testowego.
   * @param flags flagi sterujące działaniem
   * @returns przygotowana wartość r
   */
  async function save(flags) {
    const before = row;
    const r = await owner.post(endpoint + '/' + row.id, {
      ...all,
      ...flags,
      expectedVersion: row.version,
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    row = r.data;
    assert.ok(row.version > before.version);
    return r;
  }
  assert.equal(
    (await admin.post(endpoint + '/' + row.id, { ...all, expectedVersion: row.version })).status,
    403,
  );
  const ownerId = (await owner.request('/auth/me')).data.id;
  assert.equal(
    (await owner.post(endpoint + '/' + ownerId, { ...all, expectedVersion: 0 })).status,
    404,
  );
  assert.equal(
    (
      await owner.post(endpoint + '/' + worker.createdAccount.userId, {
        ...all,
        expectedVersion: 0,
      })
    ).status,
    404,
  );
  assert.equal(
    (await owner.post(endpoint + '/' + row.id, { expectedVersion: row.version })).status,
    400,
  );
  await save({
    canEditEmployees: false,
    canManageCompensation: false,
    canResetPasswords: false,
    canReadCompensation: false,
  });
  assert.equal((await admin.request('/auth/me')).status, 401, 'Existing sessions must expire');
  admin = new Client();
  assert.equal((await admin.login('__cap_Managed', password)).status, 204);
  let me = (await admin.request('/auth/me')).data;
  assert.equal(me.canCreateEmployees, true);
  assert.equal(me.canManageEmployees, false);
  assert.equal(me.canManageCompensation, false);
  assert.equal(me.canResetPasswords, false);
  assert.equal(me.canCreateAccounts, true);
  assert.equal(me.canManageAccess, false);
  const created = await employee('Newhire', 'EMPLOYEE', admin);
  assert.equal(created.assignments[0].accessApproved, false);
  assert.equal(
    (
      await admin.post('/employees/' + worker.employee.id + '/personal', {
        firstName: 'Test',
        lastName: 'Updated',
        email: null,
        hiredOn: '2026-10-01',
        leftOn: null,
        expectedVersion: worker.employee.version,
      })
    ).status,
    403,
  );
  /**
   * Przygotowuję testową zmianę stawki godzinowej z aktualną wersją profilu.
   * @param profile dane profilu pracownika
   * @returns obiekt stawki brutto PLN z datą obowiązywania i expectedVersion
   */
  const rate = (profile) => ({
    amount: 55,
    currency: 'PLN',
    rateBasis: 'HOUR',
    amountBasis: 'GROSS',
    effectiveFrom: '2026-10-01',
    validTo: null,
    expectedVersion: profile.employee.version,
  });
  assert.equal(
    (
      await admin.post(
        '/employees/' + worker.employee.id + '/contracts/' + worker.contracts[0].id + '/rates',
        rate(worker),
      )
    ).status,
    403,
  );
  assert.equal(
    (await admin.post('/employees/' + worker.employee.id + '/account/reset-password', {})).status,
    403,
  );
  assert.equal(
    (await admin.request('/employees/' + worker.employee.id)).data.compensationVisible,
    false,
  );
  assert.equal(
    (
      await admin.post('/employees/' + other.employee.id + '/account/access', {
        role: 'ADMIN',
        deniedPermissions: [],
      })
    ).status,
    403,
  );
  await save({
    canCreateEmployees: false,
    canEditEmployees: true,
    canManageCompensation: false,
    canResetPasswords: true,
    canCreateAccounts: false,
  });
  admin = new Client();
  assert.equal((await admin.login('__cap_Managed', password)).status, 204);
  const count = (await owner.request('/employees')).data.total;
  assert.equal(
    (
      await admin.post('/employees', {
        firstName: 'Test',
        lastName: 'Forbidden',
        hiredOn: '2026-10-01',
        departmentId: dept,
        contractTypeId: opts.contractTypes[0].id,
        contractNumber: '__cap_contract_Forbidden',
        validFrom: '2026-10-01',
      })
    ).status,
    403,
  );
  assert.equal((await owner.request('/employees')).data.total, count);
  let p = (await admin.request('/employees/' + worker.employee.id)).data;
  let r = await admin.post('/employees/' + worker.employee.id + '/personal', {
    firstName: 'Test',
    lastName: 'Updated',
    email: null,
    hiredOn: '2026-10-01',
    leftOn: null,
    expectedVersion: p.employee.version,
  });
  assert.equal(r.status, 200);
  p = r.data;
  assert.equal(
    (await admin.post('/employees/' + worker.employee.id + '/account/reset-password', {})).status,
    200,
  );
  await save({
    canCreateEmployees: false,
    canEditEmployees: false,
    canManageCompensation: true,
    canResetPasswords: false,
  });
  admin = new Client();
  assert.equal((await admin.login('__cap_Managed', password)).status, 204);
  p = (await admin.request('/employees/' + worker.employee.id)).data;
  r = await admin.post(
    '/employees/' + worker.employee.id + '/contracts/' + worker.contracts[0].id + '/rates',
    rate(p),
  );
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(
    r.data.contracts[0].rates[0].amount,
    55,
    'Salary editing must work independently of employee-data editing',
  );
  const stale = row.version;
  await save({});
  assert.equal(
    (
      await owner.post(endpoint + '/' + row.id, {
        ...all,
        canEditEmployees: false,
        expectedVersion: stale,
      })
    ).status,
    409,
  );
  const concurrent = await Promise.all([
    owner.post(endpoint + '/' + row.id, {
      ...all,
      canCreateEmployees: false,
      expectedVersion: row.version,
    }),
    owner.post(endpoint + '/' + row.id, {
      ...all,
      canEditEmployees: false,
      expectedVersion: row.version,
    }),
  ]);
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
  row = (await list()).find((u) => u.id === managed.createdAccount.userId);
  await save({});
  admin = new Client();
  assert.equal((await admin.login('__cap_Managed', password)).status, 204);
  assert.equal((await admin.request('/auth/me')).data.canManageAccess, true);
  assert.equal(
    (
      await admin.post('/employees/' + other.employee.id + '/account/access', {
        role: 'ADMIN',
        deniedPermissions: [],
      })
    ).status,
    403,
    'Legacy endpoint must not bypass owner-only administrator settings',
  );
  const account = (await owner.request('/employees/' + managed.employee.id + '/account')).data;
  assert.ok(account.history.some((e) => e.action === 'access.owner.update'));
  assert.ok(
    Number(
      sql(
        `SELECT COUNT(*) FROM audit.events WHERE entity_type='user' AND entity_id='${row.id}' AND action='access.owner.update' AND actor_user_id=${ownerId} AND ISJSON(details_json)=1 AND JSON_VALUE(details_json,'$.before.canEditEmployees') IS NOT NULL AND JSON_VALUE(details_json,'$.after.canEditEmployees') IS NOT NULL`,
      ),
    ) >= 4,
  );
  console.log(
    'PASS: owner-only panel, protected owner/user targets, independent creation/edit/salary/reset capabilities, account creation without HR edit, denied operations, session expiry, history before/after, legacy bypass blocked, stale and concurrent writes.',
  );
} finally {
  cleanup();
}
