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
 DECLARE @e TABLE(id bigint);INSERT @e SELECT employee_id FROM hr.employment_contracts WHERE contract_number LIKE '__policy_contract_%';DECLARE @u TABLE(id bigint);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__policy_%';DECLARE @g TABLE(id bigint);INSERT @g SELECT id FROM org.work_groups WHERE name LIKE '__policy_%';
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
let originalOwnerSeat = false;
try {
  cleanup();
  assert.equal((await owner.login()).status, 204);
  const opts = (await owner.request('/employees/options')).data,
    dept = opts.departments.find((d) => d.name === 'Magazyn').id;
  /**
   * Tworzę pracownika scenariusza z przekazanymi danymi i sprawdzam powodzenie żądania.
   * @param name nazwa elementu
   * @param role rola objęta zmianą lub sprawdzeniem
   * @returns Promise z danymi utworzonego pracownika oraz ewentualnie utworzonego konta
   */
  async function employee(name, role) {
    const r = await owner.post('/employees', {
      firstName: 'Test',
      lastName: name,
      hiredOn: '2026-10-01',
      departmentId: dept,
      contractTypeId: opts.contractTypes[0].id,
      contractNumber: '__policy_contract_' + name,
      validFrom: '2026-10-01',
      account: { username: '__policy_' + name, role },
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data;
  }
  /**
   * Wysyłam dane logowania i obsługuję otrzymany stan sesji.
   * @param p dane przetwarzanego wpisu
   * @returns przygotowana wartość c
   */
  async function login(p) {
    const c = new Client(),
      pwd = randomBytes(24).toString('base64url'),
      initial = p.createdAccount.oneTimePassword;
    assert.equal((await c.login(p.createdAccount.username, initial)).status, 204);
    assert.equal(
      (await c.post('/account/password', { currentPassword: initial, newPassword: pwd })).status,
      204,
    );
    assert.equal((await c.login(p.createdAccount.username, pwd)).status, 204);
    return c;
  }
  const bp = await employee('Board', 'EMPLOYEE'),
    ap = await employee('Admin', 'ADMIN'),
    rp = await employee('Limited', 'ADMIN');
  const board = await login(bp),
    admin = await login(ap),
    limited = await login(rp);
  sql(
    `INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) SELECT ${rp.createdAccount.userId},'credentials.reset','DENY',N'Test',id FROM iam.users WHERE username='admin';`,
  );
  /**
   * Odczytuję aktualną rewizję organizacji jako właściciel.
   * Nie przyjmuję argumentów.
   * @returns Promise z polem revision odpowiedzi /organization
   */
  const rev = async () => (await owner.request('/organization')).data.revision;
  /**
   * Wysyłam zmianę członkostwa testowego pracownika w zarządzie z aktualną rewizją organizacji.
   * @param c przetwarzany wpis lub klient
   * @param enabled docelowy stan aktywności
   * @returns Promise z odpowiedzią endpointu powołań
   */
  const appoint = async (c, enabled) =>
    c.post('/organization/appointments', {
      employeeId: bp.employee.id,
      kind: 'BOARD_MEMBER',
      enabled,
      expectedRevision: await rev(),
    });
  assert.equal((await appoint(admin, true)).status, 403);
  assert.equal((await appoint(owner, true)).status, 200);
  assert.equal((await appoint(admin, false)).status, 403);
  let org = (await owner.request('/organization')).data;
  originalOwnerSeat = org.owner.onBoard;
  assert.equal(
    (
      await owner.post('/organization/owner-board', {
        enabled: !originalOwnerSeat,
        expectedRevision: org.revision,
      })
    ).status,
    200,
  );
  assert.equal((await owner.request('/auth/me')).data.role, 'OWNER');
  assert.equal(
    (
      await owner.post('/organization/owner-board', {
        enabled: originalOwnerSeat,
        expectedRevision: await rev(),
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await admin.post('/organization/owner-board', {
        enabled: true,
        expectedRevision: await rev(),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await admin.post('/organization/appointments', {
        employeeId: ap.employee.id,
        kind: 'DEPARTMENT_HEAD',
        departmentId: dept,
        enabled: true,
        expectedRevision: await rev(),
      })
    ).status,
    403,
  );
  let req = await admin.post('/organization/board-removals', {
    targetUserId: bp.createdAccount.userId,
    reason: 'Test potwierdzenia właściciela',
    expectedRevision: await rev(),
  });
  assert.equal(req.status, 200, JSON.stringify(req.data));
  assert.equal(
    (await board.request('/auth/me')).data.organizationLevel,
    'BOARD_MEMBER',
    'Request must not remove board role',
  );
  assert.equal(
    (
      await admin.post('/organization/board-removals', {
        targetUserId: bp.createdAccount.userId,
        reason: 'Duplikat',
        expectedRevision: await rev(),
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await admin.post('/organization/board-removals/' + req.data.id + '/decision', {
        approved: true,
        expectedRevision: await rev(),
      })
    ).status,
    403,
  );
  assert.ok(
    (await owner.request('/notifications')).data.items.some((n) => n.targetKind === 'ORGANIZATION'),
  );
  assert.equal(
    (await limited.request('/organization')).data.boardRemovalRequests.length,
    0,
    'Requests are private to owner and requester',
  );
  assert.equal(
    (
      await owner.post('/organization/board-removals/' + req.data.id + '/decision', {
        approved: false,
        expectedRevision: await rev(),
      })
    ).status,
    200,
  );
  assert.equal((await board.request('/auth/me')).data.organizationLevel, 'BOARD_MEMBER');
  req = await admin.post('/organization/board-removals', {
    targetUserId: bp.createdAccount.userId,
    reason: 'Drugi test',
    expectedRevision: await rev(),
  });
  assert.equal(req.status, 200);
  const revision = await rev(),
    results = await Promise.all([
      owner.post('/organization/board-removals/' + req.data.id + '/decision', {
        approved: true,
        expectedRevision: revision,
      }),
      owner.post('/organization/board-removals/' + req.data.id + '/decision', {
        approved: false,
        expectedRevision: revision,
      }),
    ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const result = (await owner.request('/organization')).data.boardRemovalRequests.find(
    (r) => r.id === req.data.id,
  );
  assert.equal(
    (await board.request('/auth/me')).data.organizationLevel,
    result.status === 'APPROVED' ? 'EMPLOYEE' : 'BOARD_MEMBER',
  );
  assert.ok(
    (await admin.request('/notifications')).data.items.some((n) => n.targetKind === 'ORGANIZATION'),
  );
  // Account creation remains available without password-reset permission.
  const me = (await limited.request('/auth/me')).data;
  assert.equal(me.canCreateAccounts, true);
  assert.equal(me.canResetPasswords, false);
  assert.equal(me.canManageAccess, false);
  const r = await limited.post('/employees', {
    firstName: 'Test',
    lastName: 'Newhire',
    hiredOn: '2026-10-01',
    departmentId: dept,
    contractTypeId: opts.contractTypes[0].id,
    contractNumber: '__policy_contract_Newhire',
    validFrom: '2026-10-01',
    account: { username: '__policy_Newhire', role: 'EMPLOYEE' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.assignments[0].accessApproved, false);
  assert.equal(
    (
      await limited.post('/employees/' + r.data.employee.id + '/account/access', {
        role: 'ADMIN',
        deniedPermissions: [],
      })
    ).status,
    403,
  );
  console.log(
    'PASS: owner-only appointments; admin removal requires owner confirmation; private requests and notifications; duplicate/concurrent decisions; owner board seat preserves ownership; limited administrator creates accounts without resetting passwords.',
  );
} finally {
  try {
    const d = (await owner.request('/organization')).data;
    if (d && d.owner.onBoard !== originalOwnerSeat) {
      await owner.post('/organization/owner-board', {
        enabled: originalOwnerSeat,
        expectedRevision: d.revision,
      });
    }
  } finally {
    cleanup();
  }
}
