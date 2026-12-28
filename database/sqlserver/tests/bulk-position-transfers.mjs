// All fixtures and fault injection are confined to uiwms_schema_test / localhost:18080.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Client, sql } from './http-client.mjs';
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
/**
 * Przesuwam datę YYYY-MM-DD o podaną liczbę dni, używając południa UTC.
 * @param date data używana przez operację
 * @param n liczba używana do obliczenia lub formatowania
 * @returns data YYYY-MM-DD po przesunięciu
 */
function addDays(date, n) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/**
 * Sprzątam zasoby należące do wykonywanej operacji lub testu.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function cleanup() {
  sql(`DROP TRIGGER IF EXISTS hr.__bulk_failure;BEGIN TRANSACTION;
 DECLARE @e TABLE(id bigint);INSERT @e SELECT employee_id FROM hr.employment_contracts WHERE contract_number LIKE '__bulk_contract_%';
 DECLARE @u TABLE(id bigint);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__bulk_%';
 DELETE hr.employee_changes WHERE employee_id IN(SELECT id FROM @e) OR actor_user_id IN(SELECT id FROM @u);
 DELETE audit.events WHERE actor_user_id IN(SELECT id FROM @u) OR(entity_type='employee' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @e));
 DELETE iam.user_permission_overrides WHERE user_id IN(SELECT id FROM @u);DELETE iam.user_roles WHERE user_id IN(SELECT id FROM @u);DELETE iam.credentials WHERE user_id IN(SELECT id FROM @u);DELETE iam.users WHERE id IN(SELECT id FROM @u);
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e));DELETE hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employee_departments WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employment_periods WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employees WHERE id IN(SELECT id FROM @e);
 DELETE org.position_permissions WHERE position_id IN(SELECT id FROM org.positions WHERE name LIKE '__bulk_%');DELETE org.positions WHERE name LIKE '__bulk_%';COMMIT;`);
}
try {
  cleanup();
  const c = new Client();
  assert.equal((await c.login()).status, 204);
  const options = (await c.request('/employees/options')).data;
  const [a, b] = [
    options.departments.find((d) => d.name === 'Księgowość'),
    options.departments.find((d) => d.name === 'Magazyn'),
  ];
  /**
   * Tworzę stanowisko testowe z prawami zamówień w wybranym dziale.
   * @param name nazwa elementu
   * @param dept identyfikator lub dane działu
   * @returns Promise ze znalezionym w odpowiedzi wpisem nowego stanowiska
   */
  async function job(name, dept = a.id) {
    const r = await c.post('/departments/' + dept + '/positions', {
      name: '__bulk_' + name,
      active: true,
      allowedPermissions: ['orders.create', 'orders.read'],
    });
    assert.equal(r.status, 200);
    return r.data.positions.find((p) => p.name === '__bulk_' + name);
  }
  /**
   * Odczytuję wpływ zmiany stanowiska i zapisuję jego aktywność oraz przyjmowanie nowych przypisań.
   * @param p dane przetwarzanego wpisu
   * @param active informacja o aktywności
   * @param accepts dopuszczalne typy plików
   * @returns Promise ze zaktualizowanym wpisem stanowiska
   */
  async function status(p, active, accepts = active) {
    const impact = (
      await c.request('/departments/' + p.departmentId + '/positions/' + p.id + '/impact')
    ).data;
    const r = await c.post('/departments/' + p.departmentId + '/positions/' + p.id, {
      name: p.name,
      active,
      acceptsNewAssignments: accepts,
      allowedPermissions: p.allowedPermissions,
      expectedVersion: impact.version,
      impactToken: impact.token,
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data.positions.find((j) => j.id === p.id);
  }
  let source = await job('source'),
    target = await job('target');
  let retired = await job('retired'),
    inactive = await job('inactive'),
    foreign = await job('foreign', b.id),
    scheduledTarget = await job('scheduled');
  /**
   * Tworzę pracownika scenariusza z przekazanymi danymi i sprawdzam powodzenie żądania.
   * @param name nazwa elementu
   * @param position dane stanowiska
   * @param hired data zatrudnienia
   * @param account dane konta użytkownika
   * @returns Promise z danymi utworzonego pracownika oraz ewentualnie utworzonego konta
   */
  async function employee(name, position = source.id, hired = '2026-10-01', account = null) {
    const r = await c.post('/employees', {
      firstName: 'Test',
      lastName: name,
      email: 'bulk_' + name.toLowerCase() + '@test.invalid',
      hiredOn: hired,
      departmentId: a.id,
      positionId: position,
      contractTypeId: options.contractTypes[0].id,
      contractNumber: '__bulk_contract_' + name,
      validFrom: hired,
      rateAmount: '42',
      rateCurrency: 'PLN',
      rateBasis: 'HOUR',
      amountBasis: 'GROSS',
      account,
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data;
  }
  const people = [];
  for (const ch of 'abcdefghijklm') {
    people.push(await employee('Batch' + ch));
  }
  const sameDay = await employee('SameDay', source.id, day),
    outsider = await employee('Outsider', target.id),
    leaver = await employee('Leaver'),
    future = await employee('Future', source.id, addDays(day, 10));
  const staff = await employee('Staff', target.id, '2026-10-01', {
    username: '__bulk_staff',
    role: 'EMPLOYEE',
  });
  const worker = new Client();
  const pwd = randomBytes(24).toString('base64url');
  assert.equal(
    (await worker.login('__bulk_staff', staff.createdAccount.oneTimePassword)).status,
    204,
  );
  assert.equal(
    (
      await worker.post('/account/password', {
        currentPassword: staff.createdAccount.oneTimePassword,
        newPassword: pwd,
      })
    ).status,
    204,
  );
  assert.equal((await worker.login('__bulk_staff', pwd)).status, 204);
  sql(`INSERT hr.employee_departments(employee_id,department_id,position_id,position_title,valid_from,is_primary) SELECT employee_id,department_id,position_id,position_title,valid_from,0 FROM hr.employee_departments WHERE employee_id=${people[12].employee.id};
 UPDATE hr.employee_departments SET position_id=${scheduledTarget.id},position_title=N'__bulk_scheduled' WHERE employee_id=${people[11].employee.id};
 INSERT hr.employee_departments(employee_id,department_id,position_id,position_title,valid_from,is_primary) VALUES(${people[11].employee.id},${a.id},${source.id},N'__bulk_source','2026-10-01',0);`);
  sql(
    `UPDATE hr.employment_periods SET valid_to='2026-10-02' WHERE employee_id=${leaver.employee.id};`,
  );
  source = await status(source, false);
  retired = await status(retired, true, false);
  inactive = await status(inactive, false);
  const base = '/employees/bulk-position-transfers';
  assert.equal((await new Client().request(base + '/options')).status, 401);
  assert.equal((await worker.request(base + '/options')).status, 403);
  const opts = await c.request(base + '/options');
  assert.equal(opts.status, 200);
  assert.equal(opts.data.sources.find((s) => s.id === source.id).employees, 14);
  assert.ok(!opts.data.targets.some((p) => p.id === retired.id || p.id === inactive.id));
  /**
   * Odczytuję kandydatów do operacji scenariusza testowego.
   * Nie przyjmuję argumentów.
   * @returns przygotowana wartość rows
   */
  async function candidates() {
    const rows = [];
    for (let page = 0; ; page++) {
      const r = await c.request(
        base + '/candidates?sourcePositionId=' + source.id + '&page=' + page,
      );
      assert.equal(r.status, 200, JSON.stringify(r.data));
      rows.push(...r.data.items);
      if (rows.length >= r.data.total) {
        break;
      }
    }
    return rows;
  }
  let rows = await candidates();
  assert.equal(rows.length, 14);
  assert.ok(rows.filter((e) => e.employeeId !== people[12].employee.id).every((e) => e.eligible));
  assert.equal(rows.find((e) => e.employeeId === people[12].employee.id).eligible, false);
  assert.ok(!rows.some((e) => [leaver.employee.id, future.employee.id].includes(e.employeeId)));
  assert.ok(!Object.keys(rows[0]).some((k) => /rate|salary|contract/i.test(k)));
  assert.equal(
    (
      await c.request(
        base +
          '/candidates?sourcePositionId=' +
          source.id +
          '&q=' +
          encodeURIComponent('Batcha bulk_batcha@test.invalid'),
      )
    ).data.total,
    1,
  );
  assert.equal(
    (await c.request(base + '/candidates?sourcePositionId=' + source.id + '&q=%25')).data.total,
    0,
  );
  /**
   * Przygotowuję unikalne oznaczenie dokumentu testowego.
   * @param id identyfikator zasobu objętego operacją scenariusza testowego
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  const ref = (id) => {
    const e = rows.find((e) => e.employeeId === id);
    assert.ok(e);
    return { employeeId: e.employeeId, assignmentId: e.assignmentId, expectedVersion: e.version };
  };
  /**
   * Składam żądanie przeniesienia wskazanych pracowników ze stanowiska źródłowego na docelowe.
   * @param ids identyfikatory wybranych elementów
   * @param date data używana przez operację
   * @returns obiekt sourcePositionId, targetPositionId, effectiveFrom i employees z wersjami przypisań
   */
  const body = (ids, date = day) => ({
    sourcePositionId: source.id,
    targetPositionId: target.id,
    effectiveFrom: date,
    employees: ids.map(ref),
  });
  /**
   * Wysyłam dane przeniesienia do endpointu podglądu.
   * @param b drugi porównywany obiekt
   * @returns Promise z odpowiedzią podglądu, w tym tokenem potrzebnym do zatwierdzenia
   */
  const preview = (b) => c.post(base + '/preview', b);
  /**
   * Wymagam poprawnego podglądu i zapisuję przeniesienie z otrzymanym previewToken.
   * @param b drugi porównywany obiekt
   * @returns Promise z odpowiedzią endpointu przeniesienia
   */
  const commit = async (b) => {
    const p = await preview(b);
    assert.equal(p.status, 200, JSON.stringify(p.data));
    return c.post(base, { ...b, previewToken: p.data.token });
  };
  let first = body([people[0].employee.id, people[1].employee.id]);
  assert.equal((await worker.post(base + '/preview', first)).status, 403);
  assert.equal((await worker.post(base, first)).status, 403);
  assert.equal(
    (await preview(body([people[12].employee.id]))).status,
    409,
    'Ambiguous duplicate assignment requires individual correction',
  );
  sql(
    `INSERT iam.user_roles(user_id,role_id) SELECT ${staff.createdAccount.userId},id FROM iam.roles WHERE code='ADMIN';INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) SELECT ${staff.createdAccount.userId},'hr.manage','DENY',N'Read-only test',id FROM iam.users WHERE username='admin';`,
  );
  assert.equal((await worker.request('/employees')).status, 200);
  assert.equal(
    (await worker.request(base + '/options')).status,
    403,
    'HR read access is insufficient to move employees',
  );
  assert.equal((await c.post(base, first)).status, 409, 'Explicit review is mandatory');
  assert.equal((await preview({ ...first, employees: [] })).status, 400);
  assert.equal(
    (await preview({ ...first, employees: [first.employees[0], first.employees[0]] })).status,
    400,
  );
  assert.equal(
    (await preview({ ...first, employees: Array(101).fill(first.employees[0]) })).status,
    400,
  );
  for (const targetPositionId of [retired.id, inactive.id, foreign.id]) {
    assert.equal((await preview({ ...first, targetPositionId })).status, 400);
  }
  assert.equal((await preview({ ...first, effectiveFrom: '2020-01-01' })).status, 400);
  /**
   * Odczytuję umowy i stawki pracowników testu, aby porównać je po przeniesieniu.
   * Nie przyjmuję argumentów.
   * @returns tekst JSON uporządkowany według identyfikatorów umowy i stawki
   */
  const payroll = () =>
    sql(
      `SELECT c.id,c.contract_number,c.valid_from,c.valid_to,c.weekly_hours,r.amount,r.valid_from AS rate_from,r.valid_to AS rate_to FROM hr.employment_contracts c JOIN hr.compensation_rates r ON r.contract_id=c.id WHERE c.contract_number LIKE '__bulk_contract_%' ORDER BY c.id,r.id FOR JSON PATH`,
    );
  const payBefore = payroll();
  const result = await commit(first);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.transferred, 2);
  for (const p of people.slice(0, 2)) {
    const assignments = (await c.request('/employees/' + p.employee.id)).data.assignments;
    assert.equal(assignments[0].positionId, target.id);
    assert.equal(assignments[0].validFrom, day);
    assert.equal(assignments[1].positionId, source.id);
    assert.equal(assignments[1].validTo, addDays(day, -1));
    const h = (await c.request('/employees/' + p.employee.id + '/changes')).data.filter(
      (h) => h.action === 'position.bulk-transfer',
    );
    assert.ok(h.length >= 2);
    assert.ok(
      h.every(
        (h) =>
          h.eventId.toLowerCase() === result.data.batchId.toLowerCase() &&
          h.effectiveOn === day &&
          h.actor,
      ),
    );
  }
  assert.equal(payroll(), payBefore, 'Contracts and pay remain unchanged');
  rows = await candidates();
  let atomic = body([people[2].employee.id, people[3].employee.id]);
  let review = await preview(atomic);
  assert.equal(review.status, 200);
  const old = await c.request('/employees/' + people[3].employee.id);
  assert.equal(
    (
      await c.post('/employees/' + people[3].employee.id + '/personal', {
        firstName: 'Zmienione',
        lastName: old.data.employee.lastName,
        email: old.data.employee.email,
        hiredOn: old.data.employee.hiredOn,
        leftOn: old.data.employee.leftOn,
        expectedVersion: old.data.employee.version,
      })
    ).status,
    200,
  );
  assert.equal((await c.post(base, { ...atomic, previewToken: review.data.token })).status, 409);
  assert.equal(
    (await c.request('/employees/' + people[2].employee.id)).data.assignments[0].positionId,
    source.id,
    'No partial update after stale second employee',
  );
  rows = await candidates();
  atomic = body([people[2].employee.id, people[3].employee.id]);
  review = await preview(atomic);
  assert.equal(review.status, 200);
  let td = (await c.request('/departments/' + a.id)).data.positions.find((p) => p.id === target.id);
  let rename = await c.post('/departments/' + a.id + '/positions/' + target.id, {
    name: '__bulk_target_renamed',
    active: true,
    allowedPermissions: target.allowedPermissions,
    expectedVersion: td.version,
  });
  assert.equal(rename.status, 200);
  target = rename.data.positions.find((p) => p.id === target.id);
  assert.equal(
    (await c.post(base, { ...atomic, previewToken: review.data.token })).status,
    409,
    'Destination change invalidates review',
  );
  const malformed = {
    ...atomic,
    employees: [
      atomic.employees[0],
      {
        employeeId: outsider.employee.id,
        assignmentId: outsider.assignments[0].id,
        expectedVersion: outsider.employee.version,
      },
    ],
  };
  assert.equal((await preview(malformed)).status, 409);
  // Explicit source and destination lifecycle changes invalidate the reviewed batch.
  rows = await candidates();
  atomic = body([people[2].employee.id, people[3].employee.id]);
  review = await preview(atomic);
  source = await status(source, true);
  assert.equal((await c.post(base, { ...atomic, previewToken: review.data.token })).status, 400);
  source = await status(source, false);
  review = await preview(atomic);
  target = await status(target, true, false);
  assert.equal((await c.post(base, { ...atomic, previewToken: review.data.token })).status, 400);
  target = await status(target, true);
  // Employment boundary caps the new assignment, and an additional assignment stays additional.
  sql(
    `UPDATE hr.employment_periods SET valid_to='${addDays(day, 5)}' WHERE employee_id=${people[10].employee.id};`,
  );
  rows = await candidates();
  let bounded = body([people[10].employee.id], addDays(day, 6));
  assert.equal((await preview(bounded)).status, 400);
  bounded = body([people[10].employee.id], addDays(day, 2));
  let bp = await preview(bounded);
  assert.equal(bp.status, 200);
  assert.equal(bp.data.employees[0].targetTo, addDays(day, 5));
  assert.equal((await c.post(base, { ...bounded, previewToken: bp.data.token })).status, 200);
  rows = await candidates();
  assert.equal((await commit(body([people[11].employee.id]))).status, 200);
  assert.equal(
    sql(
      `SELECT COUNT(*) FROM hr.employee_departments WHERE employee_id=${people[11].employee.id} AND position_id=${target.id} AND is_primary=0 AND valid_from='${day}'`,
    ),
    '1',
  );
  assert.equal(
    sql(
      `SELECT COUNT(*) FROM hr.employee_departments WHERE employee_id=${people[11].employee.id} AND position_id=${scheduledTarget.id} AND is_primary=1`,
    ),
    '1',
  );
  // Existing later promotion is preserved, including its assignment ID and start date.
  let profile = (await c.request('/employees/' + people[4].employee.id)).data;
  const later = addDays(day, 20),
    effective = addDays(day, 7);
  assert.equal(
    (
      await c.post('/employees/' + people[4].employee.id + '/department', {
        departmentId: a.id,
        positionId: scheduledTarget.id,
        effectiveFrom: later,
        expectedVersion: profile.employee.version,
      })
    ).status,
    200,
  );
  rows = await candidates();
  let planned = body([people[4].employee.id], effective);
  assert.equal((await preview({ ...planned, effectiveFrom: addDays(day, 21) })).status, 400);
  let plannedReview = await preview(planned);
  assert.equal(plannedReview.status, 200);
  assert.equal(plannedReview.data.employees[0].targetTo, addDays(later, -1));
  assert.equal(
    (await c.post(base, { ...planned, previewToken: plannedReview.data.token })).status,
    200,
  );
  profile = (await c.request('/employees/' + people[4].employee.id)).data;
  assert.equal(profile.assignments[0].positionId, scheduledTarget.id);
  assert.equal(profile.assignments[0].validFrom, later);
  assert.equal(profile.assignments[1].positionId, target.id);
  assert.equal(profile.assignments[1].validTo, addDays(later, -1));
  assert.ok(
    profile.employee.positionWarnings.includes('INACTIVE_POSITION'),
    'Future transfer does not clear current attention early',
  );
  // Same-day correction preserves the old values in field history without creating a zero-day interval.
  rows = await candidates();
  const before = (await c.request('/employees/' + sameDay.employee.id)).data.assignments[0].id;
  assert.equal((await commit(body([sameDay.employee.id]))).status, 200);
  profile = (await c.request('/employees/' + sameDay.employee.id)).data;
  assert.equal(profile.assignments[0].id, before);
  assert.equal(profile.assignments[0].positionId, target.id);
  // A write-time database error on a later member rolls back earlier members, audit and versions.
  rows = await candidates();
  atomic = body([people[5].employee.id, people[6].employee.id]);
  review = await preview(atomic);
  assert.equal(review.status, 200);
  sql(
    `\nGO\nCREATE OR ALTER TRIGGER hr.__bulk_failure ON hr.employee_departments AFTER INSERT,UPDATE AS BEGIN IF EXISTS(SELECT 1 FROM inserted WHERE employee_id=${people[6].employee.id} AND position_id=${target.id}) THROW 51040,'Injected isolated bulk test failure',1;END;\nGO`,
  );
  const failed = await c.post(base, { ...atomic, previewToken: review.data.token });
  assert.ok(failed.status >= 400);
  sql('DROP TRIGGER hr.__bulk_failure;');
  for (const p of people.slice(5, 7)) {
    profile = (await c.request('/employees/' + p.employee.id)).data;
    assert.equal(profile.assignments[0].positionId, source.id);
    assert.equal(profile.employee.version, ref(p.employee.id).expectedVersion);
    assert.ok(
      !(await c.request('/employees/' + p.employee.id + '/changes')).data.some(
        (h) => h.action === 'position.bulk-transfer',
      ),
    );
  }
  rows = await candidates();
  atomic = body([people[5].employee.id, people[6].employee.id]);
  review = await preview(atomic);
  const pair = await Promise.all([
    c.post(base, { ...atomic, previewToken: review.data.token }),
    c.post(base, { ...atomic, previewToken: review.data.token }),
  ]);
  assert.deepEqual(
    pair.map((r) => r.status).sort(),
    [200, 409],
    'Repeated concurrent commit writes once',
  );
  // A source used only in a same-day correction must remain protected from deletion.
  let singleSource = await job('single_source');
  const singleEmployee = await employee('OnlySame', singleSource.id, day);
  singleSource = await status(singleSource, false);
  const only = (await c.request(base + '/candidates?sourcePositionId=' + singleSource.id)).data
    .items[0];
  const sb = {
    sourcePositionId: singleSource.id,
    targetPositionId: target.id,
    effectiveFrom: day,
    employees: [
      {
        employeeId: only.employeeId,
        assignmentId: only.assignmentId,
        expectedVersion: only.version,
      },
    ],
  };
  assert.equal((await commit(sb)).status, 200);
  assert.equal(
    sql(`SELECT COUNT(*) FROM hr.employee_departments WHERE position_id=${singleSource.id}`),
    '0',
  );
  assert.equal(
    (
      await c.post('/departments/' + a.id + '/positions/' + singleSource.id + '/delete', {
        expectedVersion: singleSource.version,
      })
    ).status,
    409,
    'History prevents deleting a same-day source after its assignment row changes',
  );
  console.log(
    'PASS: 14 candidates over pages, literal multi-token search, HR access, reviewed atomic transfers, stale employee/destination protection, dates, future promotions, same-day history, unchanged payroll, mid-write rollback and duplicate concurrent submission.',
  );
} finally {
  cleanup();
}
