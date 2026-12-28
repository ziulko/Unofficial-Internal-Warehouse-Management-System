// Synthetic preview accounts in uiwms_schema_test; no production data.
import assert from 'node:assert/strict';
import { Client, sql } from './http-client.mjs';
const secret = 'PreviewOnly!Warehouse2026';
if (process.argv[2] === 'cleanup') {
  sql(`BEGIN TRANSACTION;
    DECLARE @u TABLE(id BIGINT PRIMARY KEY); INSERT @u SELECT id FROM iam.users WHERE username IN ('__ui_preview_admin','__ui_preview_worker');
    DECLARE @e TABLE(id BIGINT PRIMARY KEY); INSERT @e SELECT employee_id FROM iam.users WHERE id IN (SELECT id FROM @u);
    DECLARE @n TABLE(id bigint);INSERT @n SELECT n.id FROM workspace.notifications n WHERE n.created_by IN(SELECT id FROM @u) OR n.id IN(SELECT notification_id FROM workspace.notification_recipients WHERE user_id IN(SELECT id FROM @u)) OR n.target_assignment_id IN(SELECT id FROM hr.employee_departments WHERE employee_id IN(SELECT id FROM @e));
    DELETE workspace.notification_recipients WHERE notification_id IN(SELECT id FROM @n);DELETE workspace.notifications WHERE id IN(SELECT id FROM @n);
    UPDATE hr.employee_departments SET access_approved_by=NULL WHERE access_approved_by IN(SELECT id FROM @u);
    DELETE hr.employee_changes WHERE employee_id IN (SELECT id FROM @e);
    DELETE audit.events WHERE actor_user_id IN (SELECT id FROM @u) OR (entity_type='user' AND entity_id IN (SELECT CONVERT(nvarchar(100),id) FROM @u)) OR (entity_type='employee' AND entity_id IN (SELECT CONVERT(nvarchar(100),id) FROM @e));
    DELETE iam.user_permission_overrides WHERE user_id IN (SELECT id FROM @u); DELETE iam.user_roles WHERE user_id IN (SELECT id FROM @u);
    DELETE iam.credentials WHERE user_id IN (SELECT id FROM @u); DELETE iam.users WHERE id IN (SELECT id FROM @u);
    DELETE hr.compensation_rates WHERE contract_id IN (SELECT id FROM hr.employment_contracts WHERE employee_id IN (SELECT id FROM @e));
    DELETE hr.employment_contracts WHERE employee_id IN (SELECT id FROM @e); DELETE hr.employee_departments WHERE employee_id IN (SELECT id FROM @e); DELETE hr.employment_periods WHERE employee_id IN (SELECT id FROM @e); DELETE hr.employees WHERE id IN (SELECT id FROM @e); COMMIT;`);
  console.log('Preview fixtures removed from isolated test database.');
} else {
  const client = new Client();
  assert.equal((await client.login()).status, 204);
  const options = (await client.request('/employees/options')).data;
  const deptId = options.departments.find((item) => item.name === 'Magazyn').id;
  for (const title of ['Administrator systemu', 'Magazynier']) {
    const detail = (await client.request('/departments/' + deptId)).data;
    if (!detail.positions.some((p) => p.name === title)) {
      assert.equal(
        (await client.post('/departments/' + deptId + '/positions', { name: title, active: true }))
          .status,
        200,
      );
    }
  }
  const warehouseDetail = (await client.request('/departments/' + deptId)).data;
  const previewJob = warehouseDetail.positions.find((p) => p.name === 'Magazynier');
  assert.equal(
    (
      await client.post('/departments/' + deptId + '/positions/' + previewJob.id, {
        name: previewJob.name,
        active: true,
        expectedVersion: previewJob.version,
        allowedPermissions: ['orders.create', 'orders.read'],
      })
    ).status,
    200,
  );
  for (const [suffix, firstName, lastName, role] of [
    ['admin', 'Administrator', 'Testowy', 'ADMIN'],
    ['worker', 'Jan', 'Przykładowy', 'EMPLOYEE'],
  ]) {
    const response = await client.post('/employees', {
      firstName,
      lastName,
      hiredOn: '2026-10-01',
      departmentId: options.departments.find((item) => item.name === 'Magazyn').id,
      positionTitle: suffix === 'admin' ? null : 'Magazynier',
      contractTypeId: options.contractTypes.find((item) => item.name === 'Umowa o pracę').id,
      contractNumber: `__ui_contract_${suffix}`,
      validFrom: '2026-10-01',
      weeklyHours: 40,
      rateAmount: 40,
      rateCurrency: 'PLN',
      rateBasis: 'HOUR',
      amountBasis: 'GROSS',
      account: { username: `__ui_preview_${suffix}`, role },
    });
    assert.equal(response.status, 201);
    const account = new Client();
    assert.equal(
      (await account.login(`__ui_preview_${suffix}`, response.data.createdAccount.oneTimePassword))
        .status,
      204,
    );
    assert.equal(
      (
        await account.post('/account/password', {
          currentPassword: response.data.createdAccount.oneTimePassword,
          newPassword: secret,
        })
      ).status,
      204,
    );
  }
  console.log('Synthetic preview accounts prepared on the isolated backend.');
}
