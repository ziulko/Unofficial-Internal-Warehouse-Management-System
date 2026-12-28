// Isolated SQL Server database and backend only; never targets the production port.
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
 DECLARE @u TABLE(id bigint);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__gov_%';
 DECLARE @e TABLE(id bigint);INSERT @e SELECT employee_id FROM iam.users WHERE id IN(SELECT id FROM @u);
 DECLARE @o TABLE(id bigint);INSERT @o SELECT id FROM purchasing.orders WHERE requested_by IN(SELECT id FROM @u);
 DECLARE @n TABLE(id bigint);INSERT @n SELECT id FROM workspace.notifications WHERE created_by IN(SELECT id FROM @u) OR target_assignment_id IN(SELECT id FROM hr.employee_departments WHERE employee_id IN(SELECT id FROM @e)) OR id IN(SELECT notification_id FROM workspace.notification_recipients WHERE user_id IN(SELECT id FROM @u));
 DELETE workspace.notification_recipients WHERE notification_id IN(SELECT id FROM @n);DELETE workspace.notifications WHERE id IN(SELECT id FROM @n);
 UPDATE hr.employee_departments SET access_approved_by=NULL WHERE access_approved_by IN(SELECT id FROM @u);
 DELETE purchasing.order_decisions WHERE order_id IN(SELECT id FROM @o);DELETE purchasing.order_lines WHERE order_id IN(SELECT id FROM @o);DELETE purchasing.orders WHERE id IN(SELECT id FROM @o);
 DELETE purchasing.rule_approvers WHERE rule_id IN(SELECT id FROM purchasing.order_rules WHERE category_id IN(SELECT id FROM purchasing.categories WHERE code LIKE 'GOV[_]%'));
 DELETE purchasing.order_rules WHERE category_id IN(SELECT id FROM purchasing.categories WHERE code LIKE 'GOV[_]%');DELETE purchasing.categories WHERE code LIKE 'GOV[_]%';
 DELETE hr.employee_changes WHERE employee_id IN(SELECT id FROM @e) OR actor_user_id IN(SELECT id FROM @u);
 DELETE audit.events WHERE actor_user_id IN(SELECT id FROM @u) OR(entity_type='employee' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @e)) OR(entity_type='order' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @o));
 DELETE iam.user_permission_overrides WHERE user_id IN(SELECT id FROM @u);DELETE iam.user_roles WHERE user_id IN(SELECT id FROM @u);DELETE iam.credentials WHERE user_id IN(SELECT id FROM @u);DELETE iam.users WHERE id IN(SELECT id FROM @u);
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e));DELETE hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employee_departments WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employment_periods WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employees WHERE id IN(SELECT id FROM @e);
 DELETE org.position_permissions WHERE position_id IN(SELECT id FROM org.positions WHERE name LIKE '__gov_%');DELETE org.positions WHERE name LIKE '__gov_%';
 DELETE iam.permission_catalog WHERE module_code='custom.gov_machines';DELETE iam.permissions WHERE code LIKE 'custom.gov_machines.%';DELETE iam.modules WHERE code='custom.gov_machines';COMMIT;`);
}
let originalPool, warehouseId, admin;
try {
  cleanup();
  admin = new Client();
  assert.equal((await admin.login()).status, 204);
  let cfg = (await admin.request('/governance')).data;
  assert.ok(cfg.modules.length > 0);
  const opts = (await admin.request('/employees/options')).data;
  warehouseId = opts.departments.find((d) => d.name === 'Magazyn').id;
  const accounting = opts.departments.find((d) => d.name === 'Księgowość').id;
  originalPool = cfg.pools
    .filter((p) => p.departmentId === warehouseId)
    .map((p) => ({ code: p.code, enabled: p.enabled, delegateToHeads: p.delegateToHeads }));
  /**
   * Tworzę pracownika scenariusza z przekazanymi danymi i sprawdzam powodzenie żądania.
   * @param suffix przyrostek oznaczenia
   * @param dept identyfikator lub dane działu
   * @param role rola objęta zmianą lub sprawdzeniem
   * @param positionId identyfikator stanowiska
   * @returns Promise z danymi utworzonego pracownika oraz ewentualnie utworzonego konta
   */
  async function employee(suffix, dept, role = 'EMPLOYEE', positionId = null) {
    const r = await admin.post('/employees', {
      firstName: 'Test',
      lastName: suffix,
      hiredOn: '2026-10-01',
      departmentId: dept,
      positionId,
      contractTypeId: opts.contractTypes[0].id,
      contractNumber: '__gov_' + suffix,
      validFrom: '2026-10-01',
      account: { username: '__gov_' + suffix, role },
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    if (positionId !== null) {
      const detail = await admin.request('/departments/' + dept);
      assert.equal(detail.status, 200);
      const member = detail.data.members.find((m) => m.employeeId === r.data.employee.id);
      assert.equal(member.accessApproved, false);
      const decision = await admin.post(
        `/departments/${dept}/members/${member.assignmentId}/access`,
        {
          approved: true,
          expectedVersion: member.accessVersion,
        },
      );
      assert.equal(decision.status, 200, JSON.stringify(decision.data));
    }
    return r.data;
  }
  /**
   * Wysyłam dane logowania i obsługuję otrzymany stan sesji.
   * @param name nazwa elementu
   * @param p dane przetwarzanego wpisu
   * @returns przygotowana wartość c
   */
  async function login(name, p) {
    const c = new Client();
    const pwd = randomBytes(24).toString('base64url');
    assert.equal((await c.login('__gov_' + name, p.createdAccount.oneTimePassword)).status, 204);
    assert.equal(
      (
        await c.post('/account/password', {
          currentPassword: p.createdAccount.oneTimePassword,
          newPassword: pwd,
        })
      ).status,
      204,
    );
    assert.equal((await c.login('__gov_' + name, pwd)).status, 204);
    return c;
  }
  const accountingJobResult = await admin.post('/departments/' + accounting + '/positions', {
    name: '__gov_accounting_orderer',
    active: true,
    allowedPermissions: ['orders.create', 'orders.read'],
  });
  assert.equal(accountingJobResult.status, 200);
  const accountingJob = accountingJobResult.data.positions.find(
    (p) => p.name === '__gov_accounting_orderer',
  );
  const ap = await employee('Anna', accounting, 'EMPLOYEE', accountingJob.id),
    bp = await employee('Beata', accounting, 'EMPLOYEE', accountingJob.id),
    hp = await employee('Kierownik', warehouseId),
    wp = await employee('Magazynier', warehouseId),
    rp = await employee('Ograniczony', warehouseId, 'ADMIN');
  const anna = await login('Anna', ap),
    beata = await login('Beata', bp),
    head = await login('Kierownik', hp),
    worker = await login('Magazynier', wp),
    restricted = await login('Ograniczony', rp);
  const aid = ap.createdAccount.userId,
    bid = bp.createdAccount.userId;
  sql(
    `INSERT iam.user_roles(user_id,role_id,department_id) SELECT ${hp.createdAccount.userId},id,${warehouseId} FROM iam.roles WHERE code='DEPARTMENT_HEAD';INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) SELECT ${rp.createdAccount.userId},'access.manage','DENY',N'Test governance',id FROM iam.users WHERE username='admin';`,
  );
  assert.equal((await new Client().request('/governance')).status, 401);
  assert.equal((await head.request('/governance')).status, 403);
  assert.equal((await restricted.request('/governance')).status, 403);
  assert.ok(
    !(await head.request('/departments/' + warehouseId)).data.permissionOptions.some((p) =>
      p.code.startsWith('chat.'),
    ),
  );
  assert.equal(
    (await admin.post('/governance/modules', { code: 'gov_machines', name: 'Testowe maszyny' }))
      .status,
    200,
  );
  assert.equal(
    (
      await admin.post('/governance/permissions', {
        moduleCode: 'custom.gov_machines',
        action: 'operate',
        label: 'Sterowanie maszyną',
      })
    ).status,
    200,
  );
  cfg = (await admin.request('/governance')).data;
  assert.equal(
    cfg.permissions.find((p) => p.code === 'custom.gov_machines.operate').implemented,
    false,
  );
  let revision = cfg.departments.find((d) => d.id === warehouseId).revision;
  for (const code of [
    'compensation.manage',
    'credentials.reset',
    'chat.read',
    'custom.gov_machines.operate',
  ]) {
    assert.equal(
      (
        await admin.post('/governance/pools/' + warehouseId, {
          expectedRevision: revision,
          entries: [{ code, enabled: true, delegateToHeads: true }],
        })
      ).status,
      400,
    );
  }
  assert.equal(
    (
      await head.post('/governance/pools/' + warehouseId, {
        expectedRevision: revision,
        entries: [],
      })
    ).status,
    403,
  );
  /**
   * Odczytuję rewizję puli działu i zmieniam możliwość delegowania orders.create szefom.
   * @param enabled docelowy stan aktywności
   * @returns Promise z odpowiedzią zapisu puli uprawnień
   */
  const pool = async (enabled) => {
    cfg = (await admin.request('/governance')).data;
    return admin.post('/governance/pools/' + warehouseId, {
      expectedRevision: cfg.departments.find((d) => d.id === warehouseId).revision,
      entries: [{ code: 'orders.create', enabled: true, delegateToHeads: enabled }],
    });
  };
  assert.equal((await pool(false)).status, 200);
  assert.equal(
    (
      await head.post('/departments/' + warehouseId + '/positions', {
        name: '__gov_forbidden',
        active: true,
        allowedPermissions: ['orders.create'],
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await admin.post('/governance/pools/' + warehouseId, {
        expectedRevision: revision,
        entries: [],
      })
    ).status,
    409,
  );
  assert.equal((await pool(true)).status, 200);
  let r = await head.post('/departments/' + warehouseId + '/positions', {
    name: '__gov_orderer',
    active: true,
    allowedPermissions: ['orders.create'],
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  let job = r.data.positions.find((p) => p.name === '__gov_orderer');
  assert.ok(job.deniedPermissions.includes('warehouse.stock.issue'));
  assert.equal(
    (
      await worker.post('/orders', {
        departmentId: warehouseId,
        categoryId: 1,
        lines: [{ description: 'No implicit access', unitId: 1, quantity: '1', unitPrice: '1' }],
      })
    ).status,
    403,
    'No position must mean no implicit operational access',
  );
  const assigned = await admin.post('/employees/' + wp.employee.id + '/department', {
    departmentId: warehouseId,
    positionId: job.id,
    effectiveFrom: '2026-10-01',
    expectedVersion: wp.employee.version,
  });
  assert.equal(assigned.status, 200);
  const department = await head.request('/departments/' + warehouseId);
  assert.equal(department.status, 200);
  const pending = department.data.members.find((m) => m.employeeId === wp.employee.id);
  assert.equal(pending.accessApproved, false);
  const approved = await head.post(
    `/departments/${warehouseId}/members/${pending.assignmentId}/access`,
    {
      approved: true,
      expectedVersion: pending.accessVersion,
    },
  );
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  for (const [code, name] of [
    ['GOV_BUILD', 'Test budowlane'],
    ['GOV_OFFICE', 'Test biurowe'],
  ]) {
    assert.equal((await admin.post('/governance/categories', { code, name })).status, 200);
  }
  cfg = (await admin.request('/governance')).data;
  const building = cfg.categories.find((c) => c.code === 'GOV_BUILD').id,
    office = cfg.categories.find((c) => c.code === 'GOV_OFFICE').id;
  assert.equal(
    (
      await admin.post('/governance/rules', {
        departmentId: warehouseId,
        categoryId: building,
        maxAmount: '100',
        active: true,
        approverIds: [wp.createdAccount.userId],
      })
    ).status,
    400,
  );
  const ruleBody = {
    departmentId: warehouseId,
    categoryId: building,
    maxAmount: '100',
    active: true,
    approverIds: [aid],
  };
  assert.equal((await admin.post('/governance/rules', ruleBody)).status, 200);
  assert.equal(
    (
      await admin.post('/governance/rules', {
        departmentId: accounting,
        categoryId: office,
        maxAmount: '200',
        active: true,
        approverIds: [aid, bid],
      })
    ).status,
    200,
  );
  assert.ok(
    Number(
      sql(
        "SELECT COUNT(*) FROM audit.events WHERE action='order.rule.save' AND entity_type='governance' AND ISJSON(details_json)=1",
      ),
    ) > 0,
  );
  const ctx = (await worker.request('/orders/context')).data;
  const unitId = ctx.units[0].id;
  assert.deepEqual(
    ctx.departments
      .find((d) => d.id === warehouseId)
      .rules.filter((x) => [building, office].includes(x.categoryId))
      .map((r) => r.categoryId),
    [building],
  );
  const orderBody = {
    departmentId: warehouseId,
    categoryId: building,
    lines: [{ description: 'Beton testowy', unitId, quantity: '2', unitPrice: '25.5' }],
  };
  assert.equal((await worker.post('/orders', { ...orderBody, categoryId: office })).status, 400);
  assert.equal(
    (await worker.post('/orders', { ...orderBody, departmentId: accounting, categoryId: office }))
      .status,
    403,
  );
  assert.equal(
    (
      await worker.post('/orders', {
        ...orderBody,
        lines: [{ description: 'Limit', unitId, quantity: '2', unitPrice: '51' }],
      })
    ).status,
    400,
  );
  r = await worker.post('/orders', orderBody);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const orderId = r.data.id;
  assert.ok(
    (await head.request('/orders')).data.some((o) => o.id === orderId),
    'Granted department reader sees department orders',
  );
  assert.equal((await head.request('/orders/' + orderId)).status, 200);
  let order = (await anna.request('/orders')).data.find((o) => o.id === orderId);
  assert.ok(order.canDecide);
  assert.equal(Number(order.totalAmount), 51);
  const decision = { expectedVersion: order.version, decision: 'APPROVE', comment: 'Test decyzji' };
  assert.equal((await beata.post('/orders/' + orderId + '/decision', decision)).status, 403);
  assert.equal((await admin.post('/orders/' + orderId + '/decision', decision)).status, 403);
  assert.equal((await worker.post('/orders/' + orderId + '/decision', decision)).status, 403);
  assert.equal((await beata.request('/orders/' + orderId)).status, 403);
  cfg = (await admin.request('/governance')).data;
  let poolRev = cfg.departments.find((d) => d.id === warehouseId).revision;
  assert.equal(
    (
      await admin.post('/governance/pools/' + warehouseId, {
        expectedRevision: poolRev,
        entries: [{ code: 'orders.create', enabled: false, delegateToHeads: false }],
      })
    ).status,
    200,
  );
  assert.equal(
    (await worker.post('/orders', orderBody)).status,
    403,
    'Disabled pool overrides previous role and job grants',
  );
  assert.equal((await pool(true)).status, 200);
  const direct = sql(
    `BEGIN TRY INSERT purchasing.order_decisions(order_id,decided_by,decision) VALUES(${orderId},${bid},'APPROVE');SELECT 'unexpected';END TRY BEGIN CATCH SELECT ERROR_NUMBER();END CATCH;`,
  );
  assert.ok(direct.includes('51010'));
  const outcomes = await Promise.all([
    anna.post('/orders/' + orderId + '/decision', decision),
    anna.post('/orders/' + orderId + '/decision', decision),
  ]);
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    sql('SELECT COUNT(*) FROM purchasing.order_decisions WHERE order_id=' + orderId),
    '1',
  );
  assert.equal(
    (await worker.request('/orders/' + orderId)).data.decisions[0].decidedBy,
    'Test Anna',
  );
  const own = await anna.post('/orders', {
    ...orderBody,
    departmentId: accounting,
    categoryId: office,
  });
  assert.equal(own.status, 200);
  const ownOrder = (await anna.request('/orders')).data.find((o) => o.id === own.data.id);
  assert.equal(Number(ownOrder.canDecide), 0);
  assert.equal(
    (
      await anna.post('/orders/' + own.data.id + '/decision', {
        ...decision,
        expectedVersion: ownOrder.version,
      })
    ).status,
    403,
  );
  const next = await worker.post('/orders', orderBody);
  assert.equal(next.status, 200);
  order = (await anna.request('/orders')).data.find((o) => o.id === next.data.id);
  sql(
    `INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) SELECT ${aid},'orders.approve','DENY',N'Test',id FROM iam.users WHERE username='admin';`,
  );
  assert.equal(
    (
      await anna.post('/orders/' + next.data.id + '/decision', {
        ...decision,
        expectedVersion: order.version,
      })
    ).status,
    403,
  );
  sql(
    `DELETE iam.user_permission_overrides WHERE user_id=${aid} AND permission_code='orders.approve';UPDATE hr.employee_departments SET valid_to='2026-10-02' WHERE employee_id=${ap.employee.id};`,
  );
  assert.equal(
    (
      await anna.post('/orders/' + next.data.id + '/decision', {
        ...decision,
        expectedVersion: order.version,
      })
    ).status,
    403,
  );
  assert.equal((await worker.post('/orders', orderBody)).status, 400);
  sql(`UPDATE hr.employee_departments SET valid_to=NULL WHERE employee_id=${ap.employee.id};`);
  cfg = (await admin.request('/governance')).data;
  let rule = cfg.rules.find((r) => r.departmentId === warehouseId && r.categoryId === building);
  assert.equal(
    (
      await admin.post('/governance/rules', {
        ...ruleBody,
        active: false,
        expectedVersion: rule.version,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await anna.post('/orders/' + next.data.id + '/decision', {
        ...decision,
        expectedVersion: order.version,
      })
    ).status,
    409,
  );
  assert.equal((await worker.post('/orders', orderBody)).status, 400);
  assert.equal(
    (
      await head.post('/departments/' + warehouseId + '/positions/' + job.id, {
        name: job.name,
        active: true,
        allowedPermissions: [],
        expectedVersion: job.version,
      })
    ).status,
    200,
  );
  assert.equal(
    (await worker.post('/orders', orderBody)).status,
    403,
    'Unchecked means no privilege even with legacy role grant',
  );
  console.log(
    'PASS: dynamic planned catalog, protected module activation, department pools and head delegation, no chat privileges, default-deny positions, category/department/amount rules, named active accountants, SQL rejection, own-order ban, concurrent decisions, audit, lost membership and disabled policy.',
  );
} finally {
  if (originalPool && admin) {
    const c = (await admin.request('/governance')).data;
    const revision = c.departments.find((d) => d.id === warehouseId).revision;
    assert.equal(
      (
        await admin.post('/governance/pools/' + warehouseId, {
          expectedRevision: revision,
          entries: originalPool,
        })
      ).status,
      200,
    );
  }
  cleanup();
}
