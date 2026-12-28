// Requires the isolated backend on port 18080, never points at the main database.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Client, sql } from './http-client.mjs';
/**
 * Generuję losowe hasło wyłącznie do scenariusza testowego z 24 bajtów kryptograficznych i dodatkiem wymaganych znaków.
 * Nie przyjmuję argumentów.
 * @returns nowe losowe hasło testowe
 */
const newSecret = () => randomBytes(24).toString('base64url') + '!Aa1';
/**
 * Sprzątam zasoby należące do wykonywanej operacji lub testu.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function cleanup() {
  sql(`BEGIN TRANSACTION;
    DECLARE @users TABLE (id BIGINT PRIMARY KEY); INSERT @users SELECT id FROM iam.users WHERE username LIKE '__life_%';
    DECLARE @employees TABLE (id BIGINT PRIMARY KEY); INSERT @employees SELECT employee_id FROM iam.users WHERE id IN (SELECT id FROM @users) AND employee_id IS NOT NULL;
    DELETE audit.events WHERE actor_user_id IN (SELECT id FROM @users) OR (entity_type='user' AND entity_id IN (SELECT CONVERT(nvarchar(100),id) FROM @users)) OR (entity_type='employee' AND entity_id IN (SELECT CONVERT(nvarchar(100),id) FROM @employees));
    DELETE iam.user_permission_overrides WHERE user_id IN (SELECT id FROM @users);
    DELETE iam.user_roles WHERE user_id IN (SELECT id FROM @users);
    DELETE iam.credentials WHERE user_id IN (SELECT id FROM @users);
    DELETE iam.users WHERE id IN (SELECT id FROM @users);
    DELETE hr.compensation_rates WHERE contract_id IN (SELECT id FROM hr.employment_contracts WHERE employee_id IN (SELECT id FROM @employees));
    DELETE hr.employment_contracts WHERE employee_id IN (SELECT id FROM @employees);
    DELETE hr.employee_departments WHERE employee_id IN (SELECT id FROM @employees);
    DELETE hr.employment_periods WHERE employee_id IN (SELECT id FROM @employees); DELETE hr.employees WHERE id IN (SELECT id FROM @employees);
    COMMIT;`);
}
try {
  cleanup();
  const owner = new Client();
  assert.equal((await owner.login()).status, 204);
  const options = (await owner.request('/employees/options')).data;
  options.departments = options.departments.filter((d) =>
    options.positions.some((p) => p.departmentId === d.id && p.name === 'Pracownik'),
  );
  /**
   * Tworzę testowego pracownika z kontem, rolą i wybraną podstawą stawki.
   * @param client klient testowego API
   * @param suffix przyrostek oznaczenia
   * @param role rola objęta zmianą lub sprawdzeniem
   * @param basis podstawa rozliczenia
   * @returns Promise z danymi utworzonego pracownika i konta
   */
  async function create(client, suffix, role = 'EMPLOYEE', basis = 'HOUR') {
    const response = await client.post('/employees', {
      firstName: 'Lifecycle',
      lastName: suffix.replaceAll('_', ' '),
      email: `${suffix}@example.invalid`,
      hiredOn: '2026-10-01',
      departmentId: options.departments[0].id,
      positionId: options.data
        ? options.data.positions.find(
            (item) =>
              item.departmentId === options.data.departments[0].id && item.name === 'Pracownik',
          ).id
        : options.positions.find(
            (item) => item.departmentId === options.departments[0].id && item.name === 'Pracownik',
          ).id,
      contractTypeId: options.contractTypes[0].id,
      contractNumber: `__life_contract_${suffix}`,
      validFrom: '2026-10-01',
      weeklyHours: 40,
      rateAmount: basis === 'MONTH' ? 6000 : 35.5,
      rateCurrency: 'PLN',
      rateBasis: basis,
      amountBasis: 'GROSS',
      account: { username: `__life_${suffix}`, role },
    });
    assert.equal(response.status, 201, 'Employee and account must be created in one transaction');
    return response.data;
  }
  /**
   * Aktywuję wskazany wpis scenariusza testowego.
   * @param username login konta
   * @param initial początkowe hasło konta testowego
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  async function activate(username, initial) {
    const client = new Client();
    assert.equal((await client.login(username, initial)).status, 204);
    assert.equal((await client.request('/auth/me')).data.mustChangePassword, true);
    assert.equal(
      (await client.request('/employees/me')).status,
      403,
      'Initial password must not access HR',
    );
    assert.equal(
      (await client.request('/account/history')).status,
      403,
      'Initial password must not access history',
    );
    assert.equal(
      (
        await client.post('/account/password', {
          currentPassword: 'incorrect',
          newPassword: newSecret(),
        })
      ).status,
      400,
    );
    assert.equal(
      (await client.post('/account/password', { currentPassword: initial, newPassword: 'short' }))
        .status,
      400,
    );
    assert.equal(
      (await client.post('/account/password', { currentPassword: initial, newPassword: initial }))
        .status,
      400,
    );
    const otherSession = new Client();
    assert.equal((await otherSession.login(username, initial)).status, 204);
    const next = newSecret();
    assert.equal(
      (await client.post('/account/password', { currentPassword: initial, newPassword: next }))
        .status,
      204,
    );
    assert.equal(
      (await otherSession.request('/auth/me')).status,
      401,
      'Password change must revoke other sessions',
    );
    assert.equal((await new Client().login(username, initial)).status, 401);
    assert.equal((await client.login(username, next)).status, 204);
    assert.equal((await client.request('/auth/me')).data.mustChangePassword, false);
    return { client, password: next };
  }
  const a = await create(owner, 'admin_a', 'ADMIN', 'MONTH');
  assert.ok(a.createdAccount.oneTimePassword.length >= 20);
  const adminA = (await activate('__life_admin_a', a.createdAccount.oneTimePassword)).client;
  assert.equal((await adminA.request('/auth/me')).data.canManageAccess, true);
  assert.equal(
    (await adminA.request('/employees/me')).data.contracts[0].rates[0].monthlyAmount,
    6000,
  );
  const b = await create(adminA, 'admin_b', 'ADMIN');
  const activatedB = await activate('__life_admin_b', b.createdAccount.oneTimePassword);
  const adminB = activatedB.client;
  assert.equal(
    (
      await adminA.post(`/employees/${b.employee.id}/account/access`, {
        role: 'ADMIN',
        deniedPermissions: [],
      })
    ).status,
    403,
    'Only the owner may change another administrator account',
  );
  assert.equal(
    (
      await owner.post(`/employees/${b.employee.id}/account/access`, {
        role: 'ADMIN',
        deniedPermissions: [
          'compensation.read',
          'compensation.manage',
          'credentials.reset',
          'accounts.create',
          'access.manage',
        ],
      })
    ).status,
    204,
  );
  assert.equal(
    (await adminB.request('/auth/me')).status,
    401,
    'Role/restriction edits must revoke sessions',
  );
  assert.equal((await adminB.login('__life_admin_b', activatedB.password)).status, 204);
  const bMe = (await adminB.request('/auth/me')).data;
  assert.equal(bMe.canReadCompensation, false);
  assert.equal(bMe.canResetPasswords, false);
  assert.equal(bMe.canManageAccess, false);
  const hidden = await adminB.request(`/employees/${a.employee.id}`);
  assert.equal(hidden.status, 200);
  assert.deepEqual(hidden.data.contracts[0].rates, []);
  assert.equal(
    (await adminB.request('/employees/me')).data.compensationVisible,
    true,
    'Employee may see own salary',
  );
  assert.equal(
    (await adminB.post(`/employees/${a.employee.id}/account/reset-password`, {})).status,
    403,
  );
  assert.equal(
    (
      await adminB.post(`/employees/${b.employee.id}/account/access`, {
        role: 'ADMIN',
        deniedPermissions: [],
      })
    ).status,
    403,
    'Cannot remove own restrictions',
  );
  const before = (await adminA.request('/employees')).data.total;
  const deniedCreate = await adminB.post('/employees', {
    firstName: 'Test',
    lastName: 'Denied',
    hiredOn: '2026-10-01',
    departmentId: options.departments[0].id,
    contractTypeId: options.contractTypes[0].id,
    contractNumber: '__life_denied',
    validFrom: '2026-10-01',
    account: { username: '__life_denied', role: 'EMPLOYEE' },
  });
  assert.equal(deniedCreate.status, 403);
  assert.equal((await adminA.request('/employees')).data.total, before);
  const worker = await create(adminA, 'worker');
  const workerActivation = await activate('__life_worker', worker.createdAccount.oneTimePassword);
  const ordinary = workerActivation.client;
  assert.equal((await ordinary.request('/employees')).status, 403);
  assert.equal((await ordinary.request(`/employees/${a.employee.id}`)).status, 403);
  const own = await ordinary.request('/employees/me');
  assert.equal(own.status, 200);
  assert.equal(own.data.employee.id, worker.employee.id);
  assert.equal(own.data.contracts[0].rates[0].monthlyAmount, 6153.33);
  assert.equal(own.data.contracts[0].rates[0].monthlyEstimated, true);
  assert.ok(!own.data.createdAccount, 'GET profile must never return the initial password');
  const account = await ordinary.request(`/employees/${worker.employee.id}/account`);
  assert.equal(account.status, 200);
  assert.equal(account.data.canResetPassword, false);
  const initialHistory = (await ordinary.request('/account/history')).data;
  assert.ok(
    initialHistory.some(
      (event) => event.action === 'account.create' && event.actor === 'Lifecycle admin a',
    ),
  );
  assert.ok(initialHistory.some((event) => event.action === 'password.change.self'));
  assert.ok(
    !JSON.stringify(initialHistory).includes(worker.createdAccount.oneTimePassword),
    'History must not contain secrets',
  );
  assert.ok(!JSON.stringify(initialHistory).includes('password_hash'));
  const reset = await adminA.post(`/employees/${worker.employee.id}/account/reset-password`, {});
  assert.equal(reset.status, 200);
  assert.ok(reset.data.oneTimePassword.length >= 20);
  assert.equal(
    (await ordinary.request('/auth/me')).status,
    401,
    'Reset must revoke existing sessions',
  );
  assert.equal((await new Client().login('__life_worker', workerActivation.password)).status, 401);
  const afterReset = await activate('__life_worker', reset.data.oneTimePassword);
  const history = (await afterReset.client.request('/account/history')).data;
  assert.ok(
    history.some(
      (event) => event.action === 'password.reset.admin' && event.actor === 'Lifecycle admin a',
    ),
  );
  const manual = newSecret();
  const manualResponse = await adminA.post(
    `/employees/${worker.employee.id}/account/reset-password`,
    { newPassword: manual },
  );
  assert.equal(manualResponse.status, 200);
  assert.ok(!manualResponse.data.oneTimePassword);
  assert.equal((await new Client().login('__life_worker', manual)).status, 204);
  const accountAfter = (await adminA.request(`/employees/${worker.employee.id}/account`)).data;
  assert.ok(
    !('password' in accountAfter) &&
      !('passwordHash' in accountAfter) &&
      !('oneTimePassword' in accountAfter),
  );
  assert.equal(
    sql(
      "SELECT COUNT(*) FROM iam.credentials c JOIN iam.users u ON u.id=c.user_id WHERE u.username LIKE '__life_%' AND c.password_hash LIKE '$2a$12$%';",
    ),
    '3',
  );
  console.log(
    'PASS: account generation, first-login change, own profile/pay, monthly estimates, session revocation, manual/generated admin resets, audit authors, restricted admins, privilege escalation denial and atomic account creation.',
  );
} finally {
  cleanup();
}
