import assert from 'node:assert/strict';
import { Client, sql } from './http-client.mjs';
if (process.argv[2] === 'cleanup') {
  sql(`BEGIN TRANSACTION;
 DECLARE @o TABLE(id bigint);INSERT @o SELECT id FROM purchasing.orders WHERE rule_id IN(SELECT id FROM purchasing.order_rules WHERE category_id IN(SELECT id FROM purchasing.categories WHERE code LIKE 'GOVUI_%'));
 DELETE purchasing.order_decisions WHERE order_id IN(SELECT id FROM @o);DELETE purchasing.order_lines WHERE order_id IN(SELECT id FROM @o);DELETE purchasing.orders WHERE id IN(SELECT id FROM @o);
 DELETE purchasing.rule_approvers WHERE rule_id IN(SELECT id FROM purchasing.order_rules WHERE category_id IN(SELECT id FROM purchasing.categories WHERE code LIKE 'GOVUI_%'));
 DELETE purchasing.order_rules WHERE category_id IN(SELECT id FROM purchasing.categories WHERE code LIKE 'GOVUI_%');DELETE purchasing.categories WHERE code LIKE 'GOVUI_%';
 DECLARE @u bigint=(SELECT id FROM iam.users WHERE username='__ui_policy_accountant'),@e bigint=(SELECT employee_id FROM iam.users WHERE username='__ui_policy_accountant');
 DELETE audit.events WHERE actor_user_id=@u OR(entity_type='employee' AND entity_id=CONVERT(nvarchar(100),@e)) OR(entity_type='order' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @o));DELETE hr.employee_changes WHERE employee_id=@e;
 DELETE iam.user_permission_overrides WHERE user_id=@u;DELETE iam.user_roles WHERE user_id=@u;DELETE iam.credentials WHERE user_id=@u;DELETE iam.users WHERE id=@u;
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id=@e);DELETE hr.employment_contracts WHERE employee_id=@e;DELETE hr.employee_departments WHERE employee_id=@e;DELETE hr.employment_periods WHERE employee_id=@e;DELETE hr.employees WHERE id=@e;COMMIT;`);
  console.log('Orders preview fixtures removed.');
} else {
  const c = new Client();
  assert.equal((await c.login()).status, 204);
  let cfg = (await c.request('/governance')).data;
  const options = (await c.request('/employees/options')).data;
  const accounting = options.departments.find((d) => d.name === 'Księgowość').id,
    warehouse = options.departments.find((d) => d.name === 'Magazyn').id;
  const p = await c.post('/employees', {
    firstName: 'Anna',
    lastName: 'Testowa',
    hiredOn: '2026-10-01',
    departmentId: accounting,
    contractTypeId: options.contractTypes[0].id,
    contractNumber: '__ui_policy_contract',
    validFrom: '2026-10-01',
    account: { username: '__ui_policy_accountant', role: 'EMPLOYEE' },
  });
  assert.equal(p.status, 201);
  const a = new Client();
  assert.equal(
    (await a.login('__ui_policy_accountant', p.data.createdAccount.oneTimePassword)).status,
    204,
  );
  assert.equal(
    (
      await a.post('/account/password', {
        currentPassword: p.data.createdAccount.oneTimePassword,
        newPassword: 'PreviewOnly!Warehouse2026',
      })
    ).status,
    204,
  );
  for (const [code, name] of [
    ['GOVUI_BUILD', 'Budowlane — podgląd testowy'],
    ['GOVUI_OFFICE', 'Biurowe — podgląd testowy'],
  ]) {
    assert.equal((await c.post('/governance/categories', { code, name })).status, 200);
  }
  cfg = (await c.request('/governance')).data;
  for (const [dept, code, limit] of [
    [warehouse, 'GOVUI_BUILD', '10000'],
    [accounting, 'GOVUI_OFFICE', '2000'],
  ]) {
    assert.equal(
      (
        await c.post('/governance/rules', {
          departmentId: dept,
          categoryId: cfg.categories.find((x) => x.code === code).id,
          maxAmount: limit,
          active: true,
          approverIds: [p.data.createdAccount.userId],
        })
      ).status,
      200,
    );
  }
  const worker = new Client();
  assert.equal(
    (await worker.login('__ui_preview_worker', 'PreviewOnly!Warehouse2026')).status,
    204,
  );
  const context = (await worker.request('/orders/context')).data;
  assert.equal(
    (
      await worker.post('/orders', {
        departmentId: warehouse,
        categoryId: cfg.categories.find((x) => x.code === 'GOVUI_BUILD').id,
        lines: [
          {
            description: 'Beton — przykładowy wniosek',
            quantity: '10',
            unitPrice: '35',
            unitId: context.units[0].id,
          },
        ],
      })
    ).status,
    200,
  );
  console.log('Orders preview configured in isolated test database.');
}
