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
 DECLARE @e TABLE(id bigint);INSERT @e SELECT employee_id FROM hr.employment_contracts WHERE contract_number LIKE '__org_contract_%';DECLARE @u TABLE(id bigint);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__org_%';DECLARE @g TABLE(id bigint);INSERT @g SELECT id FROM org.work_groups WHERE name LIKE '__org_%';
 DELETE org.department_supervision WHERE board_user_id IN(SELECT id FROM @u);DELETE org.work_group_members WHERE group_id IN(SELECT id FROM @g);DELETE org.work_groups WHERE id IN(SELECT id FROM @g);
 DECLARE @n TABLE(id bigint);INSERT @n SELECT n.id FROM workspace.notifications n WHERE n.created_by IN(SELECT id FROM @u) OR n.id IN(SELECT notification_id FROM workspace.notification_recipients WHERE user_id IN(SELECT id FROM @u)) OR n.target_assignment_id IN(SELECT id FROM hr.employee_departments WHERE employee_id IN(SELECT id FROM @e));
 DELETE workspace.notification_recipients WHERE notification_id IN(SELECT id FROM @n);DELETE workspace.notifications WHERE id IN(SELECT id FROM @n);
 DELETE hr.employee_changes WHERE employee_id IN(SELECT id FROM @e) OR actor_user_id IN(SELECT id FROM @u);DELETE audit.events WHERE actor_user_id IN(SELECT id FROM @u) OR(entity_type='employee' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @e)) OR(entity_type='work_group' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @g));
 DELETE iam.user_permission_overrides WHERE user_id IN(SELECT id FROM @u);DELETE iam.user_roles WHERE user_id IN(SELECT id FROM @u);DELETE iam.credentials WHERE user_id IN(SELECT id FROM @u);DELETE iam.users WHERE id IN(SELECT id FROM @u);
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e));DELETE hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employee_departments WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employment_periods WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employees WHERE id IN(SELECT id FROM @e);COMMIT;`);
}
try {
  cleanup();
  const admin = new Client();
  assert.equal((await admin.login()).status, 204);
  const options = (await admin.request('/employees/options')).data;
  const a = options.departments.find((d) => d.name === 'Magazyn').id,
    b = options.departments.find((d) => d.name === 'Księgowość').id;
  assert.ok(options.departments.some((d) => d.name === 'Administracja'));
  /**
   * Tworzę pracownika scenariusza z przekazanymi danymi i sprawdzam powodzenie żądania.
   * @param name nazwa elementu
   * @param dept identyfikator lub dane działu
   * @param role rola objęta zmianą lub sprawdzeniem
   * @param account dane konta użytkownika
   * @returns Promise z danymi utworzonego pracownika oraz ewentualnie utworzonego konta
   */
  async function employee(name, dept = a, role = 'EMPLOYEE', account = true) {
    const r = await admin.post('/employees', {
      firstName: 'Test',
      lastName: name,
      hiredOn: '2026-10-01',
      departmentId: dept,
      contractTypeId: options.contractTypes[0].id,
      contractNumber: '__org_contract_' + name,
      validFrom: '2026-10-01',
      account: account ? { username: '__org_' + name, role } : null,
    });
    assert.equal(r.status, 201);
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
    assert.equal((await c.login('__org_' + name, p.createdAccount.oneTimePassword)).status, 204);
    assert.equal(
      (
        await c.post('/account/password', {
          currentPassword: p.createdAccount.oneTimePassword,
          newPassword: pwd,
        })
      ).status,
      204,
    );
    assert.equal((await c.login('__org_' + name, pwd)).status, 204);
    return c;
  }
  const ba = await employee('Boarda'),
    bb = await employee('Boardb', b),
    ha = await employee('Heada'),
    hb = await employee('Headb', b),
    lp = await employee('Leader'),
    mp = await employee('Member'),
    fp = await employee('Foreign', b),
    rp = await employee('Restricted', a, 'ADMIN'),
    nc = await employee('Noaccount', a, 'EMPLOYEE', false);
  const boardA = await login('Boarda', ba),
    boardB = await login('Boardb', bb),
    headA = await login('Heada', ha),
    headB = await login('Headb', hb),
    leader = await login('Leader', lp),
    member = await login('Member', mp),
    foreign = await login('Foreign', fp),
    restricted = await login('Restricted', rp);
  sql(
    `INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) SELECT ${rp.createdAccount.userId},'access.manage','DENY',N'Organization test',id FROM iam.users WHERE username='admin';`,
  );
  /**
   * Pobieram widok organizacji jako wskazany klient testowy.
   * @param c przetwarzany wpis lub klient
   * @returns Promise z odpowiedzią /organization ze statusem i danymi
   */
  const overview = (c) => c.request('/organization');
  /**
   * Pobieram rewizję organizacji i wysyłam powołanie lub odwołanie wskazanego pracownika.
   * @param c przetwarzany wpis lub klient
   * @param employeeId identyfikator pracownika
   * @param kind rodzaj operacji lub zasobu
   * @param departmentId identyfikator działu
   * @param enabled docelowy stan aktywności
   * @returns Promise z odpowiedzią zapisu powołania
   */
  async function appoint(c, employeeId, kind, departmentId = null, enabled = true) {
    const d = (await overview(c)).data;
    return c.post('/organization/appointments', {
      employeeId,
      kind,
      departmentId,
      enabled,
      expectedRevision: d.revision,
    });
  }
  assert.equal((await new Client().request('/organization')).status, 401);
  assert.equal((await member.request('/organization/people')).status, 403);
  assert.equal((await appoint(restricted, ba.employee.id, 'BOARD_MEMBER')).status, 403);
  assert.equal((await appoint(admin, nc.employee.id, 'BOARD_MEMBER')).status, 400);
  let r = await appoint(admin, ba.employee.id, 'BOARD_MEMBER');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await appoint(admin, bb.employee.id, 'BOARD_MEMBER')).status, 200);
  let me = (await boardA.request('/auth/me')).data;
  assert.equal(me.organizationLevel, 'BOARD_MEMBER');
  assert.equal(me.role, 'USER');
  for (const flag of [
    'canViewEmployees',
    'canReadCompensation',
    'canManageCompensation',
    'canResetPasswords',
    'canManageAccess',
  ]) {
    assert.equal(me[flag], false);
  }
  assert.equal((await boardA.request('/employees')).status, 403);
  assert.equal((await boardA.request('/governance')).status, 403);
  assert.equal(
    (await appoint(boardA, ha.employee.id, 'DEPARTMENT_HEAD', a)).status,
    403,
    'Board requires explicit department supervision',
  );
  for (const [dept, who] of [
    [a, ba],
    [b, bb],
  ]) {
    const d = (await overview(admin)).data;
    assert.equal(
      (
        await admin.post('/organization/supervision', {
          departmentId: dept,
          boardUserId: who.createdAccount.userId,
          expectedRevision: d.revision,
        })
      ).status,
      200,
    );
  }
  assert.equal((await appoint(boardA, ha.employee.id, 'DEPARTMENT_HEAD', a)).status, 200);
  assert.equal((await appoint(boardA, hb.employee.id, 'DEPARTMENT_HEAD', b)).status, 403);
  assert.equal((await appoint(boardB, hb.employee.id, 'DEPARTMENT_HEAD', b)).status, 200);
  assert.equal((await appoint(headA, lp.employee.id, 'DEPARTMENT_HEAD', a)).status, 403);
  assert.equal((await headA.request('/auth/me')).data.organizationLevel, 'DEPARTMENT_HEAD');
  assert.equal((await headA.request('/auth/me')).data.canReadCompensation, false);
  assert.equal((await headA.request('/organization/people?departmentId=' + a)).status, 200);
  assert.equal((await headA.request('/organization/people?departmentId=' + b)).status, 403);
  assert.equal((await boardB.request('/organization/people?departmentId=' + a)).status, 403);
  const body = {
    departmentId: a,
    name: '__org_team',
    purpose: 'Przygotowanie materiałów',
    type: 'TEAM',
    leaderEmployeeId: lp.employee.id,
    active: true,
    memberIds: [mp.employee.id],
  };
  assert.equal((await member.post('/organization/groups', body)).status, 403);
  assert.equal((await headB.post('/organization/groups', body)).status, 403);
  assert.equal(
    (await headA.post('/organization/groups', { ...body, memberIds: [fp.employee.id] })).status,
    400,
  );
  r = await headA.post('/organization/groups', body);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  let group = r.data;
  assert.deepEqual(
    group.members.map((m) => m.id).sort((x, y) => x - y),
    [lp.employee.id, mp.employee.id].sort((x, y) => x - y),
  );
  assert.equal((await foreign.request('/organization/groups/' + group.id)).status, 403);
  assert.ok(!(await overview(foreign)).data.groups.some((g) => g.id === group.id));
  assert.equal((await member.request('/organization/groups/' + group.id)).status, 200);
  assert.equal(
    (
      await leader.post('/organization/groups/' + group.id, {
        ...body,
        name: '__org_escalation',
        expectedVersion: group.version,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await leader.post('/organization/groups/' + group.id + '/members', {
        expectedVersion: group.version,
        memberIds: [fp.employee.id],
      })
    ).status,
    400,
  );
  r = await leader.post('/organization/groups/' + group.id + '/members', {
    expectedVersion: group.version,
    memberIds: [mp.employee.id, nc.employee.id],
  });
  assert.equal(r.status, 200);
  const stale = group.version;
  group = r.data;
  assert.equal(
    (
      await leader.post('/organization/groups/' + group.id + '/members', {
        expectedVersion: stale,
        memberIds: [],
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await member.post('/organization/groups/' + group.id + '/members', {
        expectedVersion: group.version,
        memberIds: [],
      })
    ).status,
    403,
  );
  assert.equal((await leader.request('/organization/people?departmentId=' + a)).status, 200);
  me = (await leader.request('/auth/me')).data;
  assert.equal(me.organizationLevel, 'EMPLOYEE');
  assert.equal(me.canViewEmployees, false);
  assert.equal(me.canResetPasswords, false);
  let org = (await leader.request('/organization/employees/' + lp.employee.id)).data;
  assert.equal(org.groups[0].isLeader, 1);
  assert.equal((await leader.request('/organization/employees/' + mp.employee.id)).status, 403);
  r = await headA.post('/organization/groups', {
    ...body,
    name: '__org_project',
    type: 'PROJECT',
    purpose: 'x'.repeat(2000),
    memberIds: [lp.employee.id],
  });
  assert.equal(r.status, 200);
  const project = r.data;
  const employeeResult = (await admin.request('/employees/' + lp.employee.id)).data.employee;
  assert.ok(
    employeeResult.leadingGroups.includes('__org_team') &&
      employeeResult.leadingGroups.includes('__org_project'),
  );
  assert.ok(
    (await leader.request('/employees/' + lp.employee.id + '/changes')).data.some(
      (c) => c.field === 'group.leader',
    ),
  );
  assert.ok(
    (await admin.request('/employees/' + mp.employee.id + '/changes')).data.some(
      (c) => c.field === 'group.member',
    ),
  );
  // Only one same-version membership update commits; the leader is always retained.
  const concurrent = await Promise.all([
    leader.post('/organization/groups/' + group.id + '/members', {
      expectedVersion: group.version,
      memberIds: [],
    }),
    leader.post('/organization/groups/' + group.id + '/members', {
      expectedVersion: group.version,
      memberIds: [mp.employee.id],
    }),
  ]);
  assert.deepEqual(concurrent.map((x) => x.status).sort(), [200, 409]);
  group = (await headA.request('/organization/groups/' + group.id)).data;
  const archive = await headA.post('/organization/groups/' + group.id, {
    ...body,
    memberIds: group.members.map((m) => m.id),
    active: false,
    expectedVersion: group.version,
  });
  assert.equal(archive.status, 200);
  assert.equal(
    (
      await leader.post('/organization/groups/' + group.id + '/members', {
        expectedVersion: archive.data.version,
        memberIds: [],
      })
    ).status,
    403,
  );
  // Moving out of the department removes the former leader's authority without erasing membership history.
  const before = (await admin.request('/employees/' + lp.employee.id)).data;
  assert.equal(
    (
      await admin.post('/employees/' + lp.employee.id + '/department', {
        departmentId: b,
        effectiveFrom: '2026-10-01',
        expectedVersion: before.employee.version,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await leader.post('/organization/groups/' + project.id + '/members', {
        expectedVersion: project.version,
        memberIds: [],
      })
    ).status,
    403,
  );
  assert.equal((await leader.request('/organization/people?departmentId=' + a)).status, 403);
  assert.equal(
    (await leader.request('/organization/employees/' + lp.employee.id)).data.groups.length,
    0,
  );
  assert.equal((await appoint(admin, ba.employee.id, 'BOARD_MEMBER', null, false)).status, 200);
  assert.equal((await appoint(boardA, ha.employee.id, 'DEPARTMENT_HEAD', a, false)).status, 403);
  assert.equal((await boardA.request('/auth/me')).data.organizationLevel, 'EMPLOYEE');
  sql(
    `UPDATE hr.employee_departments SET valid_to='2026-10-02' WHERE employee_id=${ha.employee.id};`,
  );
  assert.equal(
    (await headA.post('/organization/groups', { ...body, name: '__org_after_departure' })).status,
    403,
  );
  assert.equal((await headA.request('/auth/me')).data.organizationLevel, 'EMPLOYEE');
  assert.ok(
    Number(
      sql(
        `SELECT COUNT(*) FROM org.work_group_members WHERE group_id=${group.id} AND valid_to IS NOT NULL`,
      ),
    ) > 0,
  );
  assert.ok(
    Number(
      sql(
        `SELECT COUNT(*) FROM audit.events WHERE entity_type='work_group' AND entity_id='${group.id}' AND ISJSON(details_json)=1`,
      ),
    ) > 0,
  );
  console.log(
    'PASS: hierarchy and Administration department, scoped board/head appointments, no implicit HR/pay/password access, group leaders and members, multiple groups/project type, validation and history, stale/concurrent writes, archive and authority revocation after transfer or dismissal.',
  );
} finally {
  cleanup();
}
