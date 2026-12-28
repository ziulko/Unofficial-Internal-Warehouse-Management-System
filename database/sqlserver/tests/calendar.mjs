// Uses only localhost:18080 and uiwms_schema_test through http-client.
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
 DECLARE @u TABLE(id bigint);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__cal[_]%';
 DECLARE @e TABLE(id bigint);INSERT @e SELECT employee_id FROM iam.users WHERE id IN(SELECT id FROM @u);
 DECLARE @v TABLE(id bigint);INSERT @v SELECT id FROM workspace.calendar_events WHERE created_by IN(SELECT id FROM @u) OR title LIKE '__cal[_]%';
 DELETE workspace.calendar_participants WHERE event_id IN(SELECT id FROM @v);DELETE workspace.calendar_events WHERE id IN(SELECT id FROM @v);
 DELETE org.department_supervision WHERE board_user_id IN(SELECT id FROM @u);
 DELETE org.work_group_members WHERE group_id IN(SELECT id FROM org.work_groups WHERE name LIKE '__cal[_]%');DELETE org.work_groups WHERE name LIKE '__cal[_]%';
 DELETE audit.events WHERE actor_user_id IN(SELECT id FROM @u) OR(entity_type='calendar_event' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @v));
 DELETE hr.employee_changes WHERE employee_id IN(SELECT id FROM @e) OR actor_user_id IN(SELECT id FROM @u);
 DELETE iam.user_permission_overrides WHERE user_id IN(SELECT id FROM @u);DELETE iam.user_roles WHERE user_id IN(SELECT id FROM @u);DELETE iam.credentials WHERE user_id IN(SELECT id FROM @u);DELETE iam.users WHERE id IN(SELECT id FROM @u);
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e));DELETE hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employee_departments WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employment_periods WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employees WHERE id IN(SELECT id FROM @e);COMMIT;`);
}
try {
  cleanup();
  const admin = new Client();
  assert.equal((await admin.login()).status, 204);
  const opts = (await admin.request('/employees/options')).data,
    dept = opts.departments.find((d) => d.name === 'Magazyn').id,
    foreignDept = opts.departments.find((d) => d.name === 'Księgowość').id;
  /**
   * Przygotowuję osobę do operacji scenariusza testowego.
   * @param name nazwa elementu
   * @param departmentId identyfikator działu
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  async function person(name, departmentId = dept) {
    const r = await admin.post('/employees', {
      firstName: 'Test',
      lastName: name,
      departmentId,
      hiredOn: '2026-10-01',
      contractTypeId: opts.contractTypes[0].id,
      contractNumber: '__cal_' + name,
      validFrom: '2026-10-01',
      account: { username: '__cal_' + name, role: 'EMPLOYEE' },
    });
    assert.equal(r.status, 201);
    const c = new Client(),
      password = randomBytes(20).toString('base64url') + '!Aa1';
    assert.equal(
      (await c.login('__cal_' + name, r.data.createdAccount.oneTimePassword)).status,
      204,
    );
    assert.equal(
      (
        await c.post('/account/password', {
          currentPassword: r.data.createdAccount.oneTimePassword,
          newPassword: password,
        })
      ).status,
      204,
    );
    assert.equal((await c.login('__cal_' + name, password)).status, 204);
    return { c, id: r.data.employee.id, user: r.data.createdAccount.userId };
  }
  const head = await person('Head'),
    leader = await person('Leader'),
    member = await person('Member'),
    outside = await person('Outside'),
    foreign = await person('Foreign', foreignDept),
    board = await person('Board'),
    peer = await person('Peer');
  /**
   * Zapisuję powołanie w zakresie scenariusza testowego.
   * @param p dane przetwarzanego wpisu
   * @param kind rodzaj operacji lub zasobu
   * @returns Promise zakończenia operacji
   */
  async function appoint(p, kind) {
    const o = (await admin.request('/organization')).data;
    assert.equal(
      (
        await admin.post('/organization/appointments', {
          employeeId: p.id,
          kind,
          departmentId: kind === 'DEPARTMENT_HEAD' ? dept : null,
          enabled: true,
          expectedRevision: o.revision,
        })
      ).status,
      200,
    );
  }
  await appoint(head, 'DEPARTMENT_HEAD');
  await appoint(peer, 'DEPARTMENT_HEAD');
  await appoint(board, 'BOARD_MEMBER');
  let o = (await admin.request('/organization')).data;
  assert.equal(
    (
      await admin.post('/organization/supervision', {
        departmentId: dept,
        boardUserId: board.user,
        expectedRevision: o.revision,
      })
    ).status,
    200,
  );
  let group = (
    await head.c.post('/organization/groups', {
      departmentId: dept,
      name: '__cal_group',
      type: 'PROJECT',
      leaderEmployeeId: leader.id,
      active: true,
      memberIds: [member.id],
    })
  ).data;
  assert.ok(group.id);
  assert.equal((await new Client().request('/calendar/context')).status, 401);
  assert.deepEqual((await member.c.request('/calendar/context')).data.departments, []);
  assert.equal((await member.c.request('/calendar/people?departmentId=' + dept)).status, 403);
  const ctx = (await leader.c.request('/calendar/context')).data;
  assert.deepEqual(
    ctx.departments.map((d) => d.id),
    [dept],
  );
  const people = (await leader.c.request('/calendar/people?departmentId=' + dept)).data;
  assert.ok(people.some((p) => p.id === member.id && p.participationStatus === 'CONFIRMED'));
  assert.ok(people.some((p) => p.id === head.id && p.participationStatus === 'INVITED'));
  assert.ok(!people.some((p) => p.id === outside.id || p.id === foreign.id));
  const body = {
    departmentId: dept,
    title: '__cal_hierarchy',
    description: 'Pełny opis wydarzenia',
    location: 'Sala TEST',
    startsAt: '2027-01-11T09:00',
    endsAt: '2027-01-11T10:00',
    participantIds: [leader.id, member.id, board.id, peer.id],
  };
  assert.equal((await member.c.post('/calendar/preview', body)).status, 403);
  assert.equal(
    (await leader.c.post('/calendar/preview', { ...body, participantIds: [outside.id] })).status,
    403,
  );
  assert.equal(
    (await head.c.post('/calendar/preview', { ...body, participantIds: [foreign.id] })).status,
    403,
  );
  let r = await head.c.post('/calendar/preview', body);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  let preview = r.data;
  assert.equal(preview.startsAt, '2027-01-11T08:00:00Z');
  assert.ok(
    preview.participants.some((p) => p.id === head.id && p.participationStatus === 'CONFIRMED'),
  );
  for (const id of [board.id, peer.id]) {
    assert.equal(preview.participants.find((p) => p.id === id).participationStatus, 'INVITED');
  }
  assert.equal((await head.c.post('/calendar/events', body)).status, 409);
  r = await head.c.post('/calendar/events', { ...body, previewToken: preview.token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const first = r.data;
  assert.equal(first.location, 'Sala TEST');
  assert.equal(first.participants.length, 5);
  assert.equal((await member.c.request('/calendar/events/' + first.id)).status, 200);
  assert.equal((await foreign.c.request('/calendar/events/' + first.id)).status, 404);
  assert.ok(
    (await board.c.request('/calendar/events?from=2027-01-11&to=2027-01-18')).data.some(
      (e) => e.id === first.id,
    ),
  );
  assert.deepEqual(
    (await foreign.c.request('/calendar/events?from=2027-01-11&to=2027-01-18')).data,
    [],
  );
  const conflictBody = {
    ...body,
    title: '__cal_conflict',
    startsAt: '2027-01-11T09:30',
    endsAt: '2027-01-11T10:30',
    participantIds: [member.id],
  };
  preview = (await leader.c.post('/calendar/preview', conflictBody)).data;
  assert.ok(preview.conflicts.some((c) => c.employeeId === member.id));
  assert.ok(preview.conflicts.every((c) => !('title' in c) && !('eventId' in c)));
  assert.equal(
    (await leader.c.post('/calendar/events', { ...conflictBody, previewToken: preview.token }))
      .status,
    409,
  );
  assert.equal(
    (
      await leader.c.post('/calendar/events', {
        ...conflictBody,
        previewToken: preview.token,
        acknowledgeConflicts: true,
      })
    ).status,
    200,
  );
  // An invitation itself is not a confirmed busy interval for its recipient.
  const invitedPreview = (
    await board.c.post('/calendar/preview', {
      ...body,
      title: '__cal_invited_not_busy',
      participantIds: [],
      startsAt: '2027-01-11T09:05',
      endsAt: '2027-01-11T09:25',
    })
  ).data;
  assert.deepEqual(invitedPreview.conflicts, []);
  // Touching intervals do not overlap.
  preview = (
    await head.c.post('/calendar/preview', {
      ...body,
      title: '__cal_boundary',
      participantIds: [],
      startsAt: '2027-01-11T10:00',
      endsAt: '2027-01-11T11:00',
    })
  ).data;
  assert.deepEqual(preview.conflicts, []);
  // Fresh availability is mandatory when two writes race.
  const race = {
    ...body,
    title: '__cal_race',
    participantIds: [member.id],
    startsAt: '2027-01-12T09:00',
    endsAt: '2027-01-12T10:00',
  };
  const p1 = (await head.c.post('/calendar/preview', race)).data,
    p2 = (await leader.c.post('/calendar/preview', race)).data;
  const results = await Promise.all([
    head.c.post('/calendar/events', { ...race, previewToken: p1.token }),
    leader.c.post('/calendar/events', { ...race, previewToken: p2.token }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  // Validations and local time handling: summer offset and both DST transitions.
  assert.equal(
    (
      await head.c.post('/calendar/preview', {
        ...body,
        startsAt: '2027-03-28T02:30',
        endsAt: '2027-03-28T04:00',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await head.c.post('/calendar/preview', {
        ...body,
        startsAt: '2027-10-31T02:30',
        endsAt: '2027-10-31T04:00',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await head.c.post('/calendar/preview', {
        ...body,
        startsAt: '2027-07-11T09:00',
        endsAt: '2027-07-11T10:00',
      })
    ).data.startsAt,
    '2027-07-11T07:00:00Z',
  );
  for (const invalid of [
    { endsAt: body.startsAt },
    { title: '  ' },
    { endsAt: '2027-03-12T10:00' },
  ]) {
    assert.equal((await head.c.post('/calendar/preview', { ...body, ...invalid })).status, 400);
  }
  assert.equal(
    (await head.c.request('/calendar/events?from=2027-01-01&to=2028-01-01')).status,
    400,
  );
  // Cancellation is versioned, preserves history, frees busy time, and needs ownership.
  assert.equal(
    (
      await member.c.post('/calendar/events/' + first.id + '/cancel', {
        expectedVersion: first.version,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await head.c.post('/calendar/events/' + first.id + '/cancel', {
        expectedVersion: '0000000000000000',
      })
    ).status,
    409,
  );
  const cancelResult = await head.c.post('/calendar/events/' + first.id + '/cancel', {
    expectedVersion: first.version,
  });
  assert.equal(
    cancelResult.status,
    200,
    JSON.stringify({
      error: cancelResult.data,
      originalVersion: first.version,
      currentVersion: (await head.c.request('/calendar/events/' + first.id)).data.version,
    }),
  );
  assert.equal((await member.c.request('/calendar/events/' + first.id)).data.status, 'CANCELLED');
  assert.ok(
    !(await member.c.request('/calendar/events?from=2027-01-11&to=2027-01-18')).data.some(
      (e) => e.id === first.id,
    ),
  );
  sql(
    `INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) SELECT ${leader.user},'calendar.events.create','DENY',N'Test',id FROM iam.users WHERE username='admin';`,
  );
  assert.deepEqual((await leader.c.request('/calendar/context')).data.departments, []);
  sql(
    `DELETE iam.user_permission_overrides WHERE user_id=${leader.user} AND permission_code='calendar.events.create';`,
  );
  assert.equal(
    (
      await head.c.post('/organization/groups/' + group.id, {
        departmentId: dept,
        name: group.name,
        type: 'PROJECT',
        leaderEmployeeId: leader.id,
        active: false,
        memberIds: [member.id],
        expectedVersion: group.version,
      })
    ).status,
    200,
  );
  assert.deepEqual((await leader.c.request('/calendar/context')).data.departments, []);
  const next = (await member.c.request('/calendar/next')).data;
  assert.ok(next.event && next.event.status === 'ACTIVE');
  assert.ok(
    Number(
      sql(
        "SELECT COUNT(*) FROM audit.events WHERE action='calendar.create' AND ISJSON(details_json)=1",
      ),
    ) > 0,
  );
  console.log(
    'PASS: weekly calendar, leadership scopes, higher/peer invitations, participant privacy, winter/summer time and DST validation, conflicts/acknowledgement, concurrent stale previews, versioned cancellation, audit and revocation.',
  );
} finally {
  cleanup();
}
