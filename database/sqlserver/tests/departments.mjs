// Fixed isolated backend/database only. All member and job fixtures are synthetic.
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
 DECLARE @e TABLE(id BIGINT PRIMARY KEY);INSERT @e SELECT employee_id FROM hr.employment_contracts WHERE contract_number LIKE '__dept_contract_%';
 DECLARE @u TABLE(id BIGINT PRIMARY KEY);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__dept_%';
 DECLARE @n TABLE(id bigint);INSERT @n SELECT n.id FROM workspace.notifications n WHERE n.created_by IN(SELECT id FROM @u) OR n.id IN(SELECT notification_id FROM workspace.notification_recipients WHERE user_id IN(SELECT id FROM @u)) OR n.target_assignment_id IN(SELECT id FROM hr.employee_departments WHERE employee_id IN(SELECT id FROM @e));
 DELETE workspace.notification_recipients WHERE notification_id IN(SELECT id FROM @n);DELETE workspace.notifications WHERE id IN(SELECT id FROM @n);
 DELETE hr.employee_changes WHERE employee_id IN(SELECT id FROM @e) OR actor_user_id IN(SELECT id FROM @u);
 DELETE audit.events WHERE actor_user_id IN(SELECT id FROM @u) OR(entity_type='employee' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @e));
 UPDATE hr.employee_departments SET access_approved_by=NULL WHERE access_approved_by IN(SELECT id FROM @u);
 DELETE iam.user_permission_overrides WHERE user_id IN(SELECT id FROM @u);DELETE iam.user_roles WHERE user_id IN(SELECT id FROM @u);DELETE iam.credentials WHERE user_id IN(SELECT id FROM @u);DELETE iam.users WHERE id IN(SELECT id FROM @u);
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e));DELETE hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employee_departments WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employment_periods WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employees WHERE id IN(SELECT id FROM @e);
 DELETE org.position_permissions WHERE position_id IN(SELECT id FROM org.positions WHERE name LIKE '__dept_%');
 DELETE org.positions WHERE name LIKE '__dept_%' AND NOT EXISTS(SELECT 1 FROM hr.employee_departments ed WHERE ed.position_id=org.positions.id);COMMIT;`);
}
try {
  cleanup();
  const admin = new Client();
  assert.equal((await admin.login()).status, 204);
  const options = (await admin.request('/employees/options')).data;
  const [a, b] = [
    options.departments.find((d) => d.name === 'Księgowość'),
    options.departments.find((d) => d.name === 'Magazyn'),
  ];
  /**
   * Tworzę pracownika scenariusza z przekazanymi danymi i sprawdzam powodzenie żądania.
   * @param suffix przyrostek oznaczenia
   * @param dept identyfikator lub dane działu
   * @param role rola objęta zmianą lub sprawdzeniem
   * @param positionId identyfikator stanowiska
   * @returns Promise z danymi utworzonego pracownika oraz ewentualnie utworzonego konta
   */
  async function employee(suffix, dept, role = 'EMPLOYEE', positionId = null) {
    const created = await admin.post('/employees', {
      firstName: 'Test',
      lastName: suffix,
      hiredOn: '2026-10-01',
      departmentId: dept,
      positionId,
      contractTypeId: options.contractTypes[0].id,
      contractNumber: `__dept_contract_${suffix}`,
      validFrom: '2026-10-01',
      account: { username: `__dept_${suffix}`, role },
    });
    assert.equal(created.status, 201);
    return created.data;
  }
  /**
   * Wysyłam dane logowania i obsługuję otrzymany stan sesji.
   * @param suffix przyrostek oznaczenia
   * @param profile dane profilu pracownika
   * @returns przygotowana wartość c
   */
  async function login(suffix, profile) {
    const c = new Client();
    const initial = profile.createdAccount.oneTimePassword;
    assert.equal((await c.login(`__dept_${suffix}`, initial)).status, 204);
    const password = randomBytes(24).toString('base64url');
    assert.equal(
      (await c.post('/account/password', { currentPassword: initial, newPassword: password }))
        .status,
      204,
    );
    assert.equal((await c.login(`__dept_${suffix}`, password)).status, 204);
    return c;
  }
  const headProfile = await employee('head', a.id);
  const workerProfile = await employee('worker', a.id);
  const foreignProfile = await employee('foreign', b.id);
  const restrictedProfile = await employee('restricted', a.id, 'ADMIN');
  sql(`INSERT iam.user_roles(user_id,role_id,department_id) SELECT u.id,r.id,${a.id} FROM iam.users u CROSS JOIN iam.roles r WHERE u.username='__dept_head' AND r.code='DEPARTMENT_HEAD';
 INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) SELECT u.id,'positions.manage','DENY',N'Department regression',admin.id FROM iam.users u CROSS JOIN iam.users admin WHERE u.username='__dept_restricted' AND admin.username='admin';`);
  for (const letter of 'abcdefghijk') {
    await employee('Pagination' + letter, a.id);
  }
  const pageA = (await admin.request('/employees?q=Pagination&page=0')).data;
  const pageB = (await admin.request('/employees?q=Pagination&page=1')).data;
  assert.equal(pageA.total, 11);
  assert.equal(pageA.items.length, 10);
  assert.equal(pageB.items.length, 1);
  assert.ok(!pageA.items.some((p) => p.id === pageB.items[0].id));
  assert.equal(
    (
      await admin.request(
        '/employees?q=' + encodeURIComponent(pageB.items[0].employeeNumber + ' Pagination'),
      )
    ).data.total,
    1,
  );
  const head = await login('head', headProfile),
    worker = await login('worker', workerProfile),
    foreign = await login('foreign', foreignProfile),
    restricted = await login('restricted', restrictedProfile);
  assert.equal((await new Client().request('/departments/mine')).status, 401);
  const mine = (await worker.request('/departments/mine')).data;
  assert.deepEqual(
    mine.map((d) => d.id),
    [a.id],
  );
  assert.equal(mine[0].canManagePositions, false);
  assert.equal(mine[0].canCreateChat, false);
  assert.equal((await worker.request(`/departments/${b.id}`)).status, 403);
  assert.equal((await foreign.request(`/departments/${a.id}`)).status, 403);
  const headDetail = (await head.request(`/departments/${a.id}`)).data;
  assert.equal(headDetail.department.canManagePositions, true);
  assert.equal(headDetail.department.canCreateChat, true);
  assert.equal(
    (await head.post(`/departments/${b.id}/positions`, { name: '__dept_forbidden', active: true }))
      .status,
    403,
  );
  assert.equal(
    (
      await worker.post(`/departments/${a.id}/positions`, {
        name: '__dept_forbidden',
        active: true,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await restricted.post(`/departments/${a.id}/positions`, {
        name: '__dept_forbidden',
        active: true,
      })
    ).status,
    403,
  );
  assert.equal(
    (await restricted.request('/auth/me')).data.canManageAccess,
    false,
    'A restricted admin must not delegate around job-management DENY',
  );
  assert.equal(
    (
      await restricted.post(`/employees/${workerProfile.employee.id}/account/access`, {
        role: 'ADMIN',
        deniedPermissions: [],
      })
    ).status,
    403,
  );
  for (const code of ['hr.compensation.write', 'credentials.reset', 'access.manage']) {
    assert.equal(
      (
        await head.post('/departments/' + a.id + '/positions', {
          name: '__dept_unsafe',
          active: true,
          allowedPermissions: [code],
        })
      ).status,
      400,
    );
  }
  const pool = headDetail.permissionOptions;
  assert.ok(pool.every((p) => !p.code.startsWith('hr.') && !p.code.startsWith('credentials.')));
  const ownDenied = pool.find((p) => p.canGrant);
  assert.ok(ownDenied);
  sql(
    "INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) SELECT u.id,'" +
      ownDenied.code +
      "','DENY',N'Test pool',a.id FROM iam.users u CROSS JOIN iam.users a WHERE u.username='__dept_head' AND a.username='admin'",
  );
  assert.equal(
    (
      await head.post('/departments/' + a.id + '/positions', {
        name: '__dept_cannot_grant',
        active: true,
        allowedPermissions: [ownDenied.code],
      })
    ).status,
    403,
  );
  sql(
    "DELETE iam.user_permission_overrides WHERE user_id=(SELECT id FROM iam.users WHERE username='__dept_head') AND permission_code='" +
      ownDenied.code +
      "'",
  );
  const rule = pool.find((p) => p.canGrant);
  assert.ok(rule);
  const created = await head.post(`/departments/${a.id}/positions`, {
    name: '  __dept_brygadzista  ',
    description: 'Test dictionary',
    duties: 'Sprawdzanie dostaw',
    active: true,
    allowedPermissions: [rule.code],
    deniedPermissions: [],
  });
  assert.equal(created.status, 200);
  let job = created.data.positions.find((p) => p.name === '__dept_brygadzista');
  assert.ok(job);
  assert.equal(
    (
      await admin.post(`/departments/${a.id}/positions`, {
        name: '__DEPT_BRYGADZISTA',
        active: true,
      })
    ).status,
    409,
  );
  const details = (await worker.request(`/departments/${a.id}`)).data;
  assert.ok(
    details.members.every((m) =>
      ['employeeId', 'name', 'position', 'primary', 'accessApproved', 'accessVersion'].every(
        (k) => k in m,
      ),
    ),
  );
  assert.equal(details.department.canManagePositions, false);
  const assigned = await admin.post(`/employees/${workerProfile.employee.id}/department`, {
    departmentId: a.id,
    positionId: job.id,
    effectiveFrom: '2026-10-01',
    expectedVersion: workerProfile.employee.version,
  });
  assert.equal(assigned.status, 200);
  const uid = Number(sql("SELECT id FROM iam.users WHERE username='__dept_worker'"));
  assert.equal(
    sql('SELECT CONVERT(int,iam.has_permission(' + uid + ",'" + rule.code + "'," + a.id + '))'),
    '0',
    'New assignment must await head approval',
  );
  let approval = (await head.request('/departments/' + a.id)).data.members.find(
    (m) => m.employeeId === workerProfile.employee.id,
  );
  assert.equal(approval.accessApproved, false);
  /**
   * Oczekuję na powiadomienie spełniające warunek scenariusza.
   * @param client klient testowego API
   * @param kind rodzaj operacji lub zasobu
   * @param id identyfikator zasobu objętego operacją scenariusza testowego
   * @returns przygotowana wartość n
   */
  async function waitForNotice(client, kind, id) {
    for (let i = 0; i < 35; i++) {
      const n = (await client.request('/notifications')).data.items.find(
        (n) => n.targetKind === kind && n.targetAssignmentId === id,
      );
      if (n) {
        return n;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert.fail('Expected department notification ' + kind);
  }
  const pendingNotice = await waitForNotice(
    head,
    'DEPARTMENT_ACCESS_PENDING',
    approval.assignmentId,
  );
  assert.equal(pendingNotice.targetDepartmentId, a.id);
  assert.equal(pendingNotice.sender, 'System');
  assert.ok(
    !(await foreign.request('/notifications')).data.items.some((n) => n.id === pendingNotice.id),
  );
  assert.ok(
    !(await worker.request('/notifications')).data.items.some((n) => n.id === pendingNotice.id),
  );
  /**
   * Zliczam powiadomienia o oczekującym zatwierdzeniu konkretnego przypisania pracownika.
   * Nie przyjmuję argumentów.
   * @returns tekst wyniku COUNT z zapytania SQL
   */
  const pendingCount = () =>
    sql(
      `SELECT COUNT(*) FROM workspace.notifications WHERE target_assignment_id=${approval.assignmentId} AND target_kind='DEPARTMENT_ACCESS_PENDING'`,
    );
  assert.equal(pendingCount(), '1');

  assert.equal(
    (
      await restricted.post(
        '/departments/' + a.id + '/members/' + approval.assignmentId + '/access',
        { approved: true, expectedVersion: approval.accessVersion },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await foreign.post('/departments/' + a.id + '/members/' + approval.assignmentId + '/access', {
        approved: true,
        expectedVersion: approval.accessVersion,
      })
    ).status,
    403,
  );
  let decision = await head.post(
    '/departments/' + a.id + '/members/' + approval.assignmentId + '/access',
    { approved: true, expectedVersion: approval.accessVersion },
  );
  assert.equal(decision.status, 200, JSON.stringify(decision.data));
  assert.equal(
    (
      await head.post('/departments/' + a.id + '/members/' + approval.assignmentId + '/access', {
        approved: false,
        expectedVersion: approval.accessVersion,
      })
    ).status,
    409,
  );
  assert.equal(
    sql('SELECT CONVERT(int,iam.has_permission(' + uid + ",'" + rule.code + "'," + a.id + '))'),
    '1',
  );
  const approvedNotice = await waitForNotice(
    worker,
    'DEPARTMENT_ACCESS_APPROVED',
    approval.assignmentId,
  );
  assert.equal(approvedNotice.targetDepartmentId, a.id);
  let currentApproval = decision.data.members.find(
    (m) => m.employeeId === workerProfile.employee.id,
  );
  assert.equal(
    (
      await head.post('/departments/' + a.id + '/members/' + approval.assignmentId + '/access', {
        approved: true,
        expectedVersion: currentApproval.accessVersion,
      })
    ).status,
    200,
  );
  assert.equal(
    sql(
      `SELECT COUNT(*) FROM workspace.notifications WHERE target_assignment_id=${approval.assignmentId} AND target_kind='DEPARTMENT_ACCESS_APPROVED'`,
    ),
    '1',
    'Repeated approval must not duplicate the notification',
  );

  assert.ok(
    !(await foreign.request('/notifications')).data.items.some((n) => n.id === approvedNotice.id),
  );
  assert.equal((await worker.post('/notifications/' + pendingNotice.id + '/read', {})).status, 200);
  assert.equal(
    sql(
      `SELECT COUNT(*) FROM workspace.notification_recipients WHERE notification_id=${pendingNotice.id} AND read_at IS NOT NULL`,
    ),
    '0',
    'Foreign read must not alter another inbox',
  );

  approval = decision.data.members.find((m) => m.employeeId === workerProfile.employee.id);
  decision = await head.post(
    '/departments/' + a.id + '/members/' + approval.assignmentId + '/access',
    { approved: false, expectedVersion: approval.accessVersion },
  );
  assert.equal(decision.status, 200);
  assert.equal(
    sql('SELECT CONVERT(int,iam.has_permission(' + uid + ",'" + rule.code + "'," + a.id + '))'),
    '0',
  );
  approval = decision.data.members.find((m) => m.employeeId === workerProfile.employee.id);
  decision = await head.post(
    '/departments/' + a.id + '/members/' + approval.assignmentId + '/access',
    { approved: true, expectedVersion: approval.accessVersion },
  );
  assert.equal(decision.status, 200);
  assert.ok(
    (await admin.request('/employees/' + workerProfile.employee.id + '/changes')).data.some(
      (c) => c.field === 'department.access' && c.actor,
    ),
  );
  assert.equal(
    sql(
      `BEGIN TRANSACTION;UPDATE hr.employee_departments SET valid_from=DATEADD(day,-1,valid_from) WHERE id=${approval.assignmentId};SELECT CONVERT(int,access_approved) FROM hr.employee_departments WHERE id=${approval.assignmentId};ROLLBACK;`,
    ),
    '0',
    'Changing assignment start must reset approval',
  );
  assert.equal(
    sql(
      `BEGIN TRANSACTION;UPDATE hr.employee_departments SET position_id=NULL WHERE id=${approval.assignmentId};SELECT CONVERT(int,access_approved) FROM hr.employee_departments WHERE id=${approval.assignmentId};ROLLBACK;`,
    ),
    '0',
    'Changing job must reset approval',
  );

  const blocked = await head.post('/departments/' + a.id + '/positions/' + job.id, {
    name: job.name,
    active: true,
    expectedVersion: job.version,
    allowedPermissions: [],
    deniedPermissions: [rule.code],
  });
  assert.equal(blocked.status, 200);
  job = blocked.data.positions.find((p) => p.id === job.id);
  assert.equal(
    sql('SELECT CONVERT(int,iam.has_permission(' + uid + ",'" + rule.code + "'," + a.id + '))'),
    '0',
  );
  const results = await admin.request(
    '/employees?q=' + encodeURIComponent('Test worker ' + a.name),
  );
  assert.equal(results.status, 200);
  assert.equal(results.data.total, 1);
  assert.equal(results.data.items[0].id, workerProfile.employee.id);
  assert.equal(results.data.pageSize, 10);
  assert.equal((await admin.request('/employees?q=' + encodeURIComponent('%'))).data.total, 0);
  assert.equal((await worker.request('/employees?q=Test')).status, 403);
  assert.equal(assigned.data.assignments[0].positionId, job.id);
  assert.equal(assigned.data.assignments[0].positionTitle, '__dept_brygadzista');
  const renamed = await head.post(`/departments/${a.id}/positions/${job.id}`, {
    name: '__dept_mistrz',
    description: 'Renamed',
    active: true,
    expectedVersion: job.version,
  });
  assert.equal(renamed.status, 200);
  assert.equal(
    (
      await head.post(`/departments/${a.id}/positions/${job.id}`, {
        name: '__dept_stale',
        active: true,
        expectedVersion: job.version,
      })
    ).status,
    409,
  );
  job = renamed.data.positions.find((p) => p.id === job.id);
  assert.equal(
    (await admin.request(`/employees/${workerProfile.employee.id}`)).data.assignments[0]
      .positionTitle,
    '__dept_brygadzista',
    'Dictionary rename must preserve historical assignment snapshot',
  );
  assert.equal(
    (
      await head.post(`/departments/${a.id}/positions/${job.id}/delete`, {
        expectedVersion: job.version,
      })
    ).status,
    409,
  );
  const deactivated = await head.post(`/departments/${a.id}/positions/${job.id}`, {
    name: job.name,
    description: job.description,
    active: false,
    expectedVersion: job.version,
    impactToken: (await head.request(`/departments/${a.id}/positions/${job.id}/impact`)).data.token,
  });
  assert.equal(deactivated.status, 200);
  assert.ok(
    !(await worker.request(`/departments/${a.id}`)).data.positions.some((p) => p.id === job.id),
  );
  const workerCurrent = (await admin.request(`/employees/${workerProfile.employee.id}`)).data;
  assert.equal(
    (
      await admin.post(`/employees/${workerProfile.employee.id}/department`, {
        departmentId: a.id,
        positionId: job.id,
        effectiveFrom: '2026-10-02',
        expectedVersion: workerCurrent.employee.version,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await admin.post(`/employees/${workerProfile.employee.id}/department`, {
        departmentId: b.id,
        positionId: job.id,
        effectiveFrom: '2026-10-02',
        expectedVersion: workerCurrent.employee.version,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await admin.post(`/employees/${workerProfile.employee.id}/department`, {
        departmentId: a.id,
        positionTitle: 'not in dictionary',
        effectiveFrom: '2026-10-02',
        expectedVersion: workerCurrent.employee.version,
      })
    ).status,
    400,
  );
  const unused = await head.post(`/departments/${a.id}/positions`, {
    name: '__dept_unused',
    active: true,
  });
  const unusedJob = unused.data.positions.find((p) => p.name === '__dept_unused');
  assert.equal(
    (
      await head.post(`/departments/${a.id}/positions/${unusedJob.id}/delete`, {
        expectedVersion: unusedJob.version,
      })
    ).status,
    200,
  );
  sql(
    `UPDATE hr.employee_departments SET valid_to='2026-10-02' WHERE employee_id=${headProfile.employee.id};`,
  );
  assert.deepEqual((await head.request('/departments/mine')).data, []);
  assert.equal(
    (
      await head.post(`/departments/${a.id}/positions`, {
        name: '__dept_after_transfer',
        active: true,
      })
    ).status,
    403,
    'A department role without current membership must not retain management',
  );

  const administration = options.departments.find((d) => d.name === 'Administracja');
  const empty = (await admin.request('/departments/' + administration.id)).data;
  assert.ok(empty.permissionOptions.length > 0, 'An empty pool must still show the safe catalogue');
  assert.ok(empty.permissionOptions.every((p) => !p.inPool && !p.canGrant));
  assert.equal(
    (
      await admin.post('/departments/' + administration.id + '/positions', {
        name: '__dept_empty_pool',
        active: true,
        allowedPermissions: [rule.code],
      })
    ).status,
    400,
    'Showing the catalogue must not grant access outside the pool',
  );
  console.log(
    'PASS: department membership scope, head/admin/owner access, DENY, job CRUD and uniqueness, history-safe deactivation, foreign/inactive position rejection, limited member DTO and manager access revocation.',
  );
} finally {
  cleanup();
}
