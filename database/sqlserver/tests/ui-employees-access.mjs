// Changes only the synthetic preview administrator in uiwms_schema_test.
import assert from 'node:assert/strict';
import { Client, sql } from './http-client.mjs';
const mode = process.argv[2];
assert.ok(['full', 'readonly', 'editor'].includes(mode));
const denied =
  mode === 'full'
    ? []
    : [
        'compensation.read',
        'compensation.manage',
        'credentials.reset',
        'accounts.create',
        'access.manage',
        'accounts.history.read',
        ...(mode === 'readonly' ? ['hr.manage'] : []),
      ];
sql(
  `BEGIN TRANSACTION;DECLARE @u bigint=(SELECT id FROM iam.users WHERE username='__ui_preview_admin');IF @u IS NULL THROW 51000,'Prepare preview accounts first',1;DELETE iam.user_permission_overrides WHERE user_id=@u;${denied.map((p) => `INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) VALUES(@u,'${p}','DENY',N'TEST ograniczenie podglądu',@u);`).join('')}UPDATE iam.credentials SET security_version=security_version+1 WHERE user_id=@u;COMMIT;`,
);
const c = new Client(),
  worker = new Client();
assert.equal((await c.login('__ui_preview_admin', 'PreviewOnly!Warehouse2026')).status, 204);
assert.equal((await worker.login('__ui_preview_worker', 'PreviewOnly!Warehouse2026')).status, 204);
const user = (await c.request('/auth/me')).data,
  employee = (await worker.request('/auth/me')).data.employeeId;
assert.equal(user.canViewEmployees, true);
assert.equal(user.canManageEmployees, mode !== 'readonly');
assert.equal(user.canReadCompensation, mode === 'full');
assert.equal(user.canManageCompensation, mode === 'full');
assert.equal(user.canResetPasswords, mode === 'full');
assert.equal((await c.request('/employees')).status, 200);
assert.equal((await worker.request('/employees')).status, 403);
const profile = (await c.request('/employees/' + employee)).data;
assert.equal(profile.compensationVisible, mode === 'full');
if (mode !== 'full') {
  assert.ok(profile.contracts.every((k) => k.rates.length === 0));
  const account = (await c.request('/employees/' + employee + '/account')).data;
  assert.equal(account.canResetPassword, false);
  assert.equal(account.canManagePermissions, false);
  assert.equal(account.historyVisible, false);
  assert.equal(account.history.length, 0);
  assert.equal(
    (await c.post('/employees/' + employee + '/account/reset-password', { newPassword: null }))
      .status,
    403,
  );
  const contract = profile.contracts[0];
  assert.equal(
    (
      await c.post('/employees/' + employee + '/contracts/' + contract.id + '/rates', {
        expectedVersion: profile.employee.version,
        amount: 55,
        currency: 'PLN',
        rateBasis: 'HOUR',
        amountBasis: 'GROSS',
        effectiveFrom: contract.validFrom,
        validTo: null,
      })
    ).status,
    403,
  );
  if (mode === 'readonly') {
    assert.equal(
      (
        await c.post('/employees/' + employee + '/personal', {
          ...profile.employee,
          expectedVersion: profile.employee.version,
        })
      ).status,
      403,
    );
  }
}
assert.equal((await worker.request('/employees/' + user.employeeId)).status, 403);
await c.post('/auth/logout', {});
await worker.post('/auth/logout', {});
console.log(
  'PASS: synthetic ' +
    mode +
    ' administrator — employee read/write flags, salary response filtering and forbidden password/rate/profile operations.',
);
