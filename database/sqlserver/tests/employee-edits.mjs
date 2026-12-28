// Real HTTP/SQL tests; fixed test backend and database, no main employee data.
import assert from 'node:assert/strict';
import { Client, sql } from './http-client.mjs';
/**
 * Sprzątam zasoby należące do wykonywanej operacji lub testu.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function cleanup() {
  sql(`BEGIN TRANSACTION;
    DECLARE @e TABLE(id BIGINT PRIMARY KEY); INSERT @e SELECT employee_id FROM hr.employment_contracts WHERE contract_number LIKE '__edit_%' UNION SELECT id FROM hr.employees WHERE employee_number='__edit_sqldup';
    DECLARE @u TABLE(id BIGINT PRIMARY KEY); INSERT @u SELECT id FROM iam.users WHERE username LIKE '__edit_%';
    DECLARE @n TABLE(id bigint);INSERT @n SELECT n.id FROM workspace.notifications n WHERE n.created_by IN(SELECT id FROM @u) OR n.id IN(SELECT notification_id FROM workspace.notification_recipients WHERE user_id IN(SELECT id FROM @u)) OR n.target_assignment_id IN(SELECT id FROM hr.employee_departments WHERE employee_id IN(SELECT id FROM @e));
 DELETE workspace.notification_recipients WHERE notification_id IN(SELECT id FROM @n);DELETE workspace.notifications WHERE id IN(SELECT id FROM @n);
 DELETE hr.employee_changes WHERE employee_id IN (SELECT id FROM @e) OR actor_user_id IN (SELECT id FROM @u);
    DELETE audit.events WHERE actor_user_id IN (SELECT id FROM @u) OR (entity_type='employee' AND entity_id IN (SELECT CONVERT(nvarchar(100),id) FROM @e));
    DELETE iam.user_permission_overrides WHERE user_id IN (SELECT id FROM @u); DELETE iam.user_roles WHERE user_id IN (SELECT id FROM @u);
    DELETE iam.credentials WHERE user_id IN (SELECT id FROM @u); DELETE iam.users WHERE id IN (SELECT id FROM @u);
    DELETE hr.compensation_rates WHERE contract_id IN (SELECT id FROM hr.employment_contracts WHERE employee_id IN (SELECT id FROM @e));
    DELETE hr.employment_contracts WHERE employee_id IN (SELECT id FROM @e); DELETE hr.employee_departments WHERE employee_id IN (SELECT id FROM @e); DELETE hr.employment_periods WHERE employee_id IN (SELECT id FROM @e); DELETE hr.employees WHERE id IN (SELECT id FROM @e); COMMIT;`);
}
try {
  cleanup();
  const admin = new Client();
  assert.equal((await admin.login()).status, 204);
  const options = (await admin.request('/employees/options')).data;
  options.departments = options.departments.filter((d) =>
    options.positions.some((p) => p.departmentId === d.id && p.name === 'Pracownik'),
  );
  for (const dept of options.departments) {
    for (const name of ['Brygadzista', 'Kierownik zmiany', 'Specjalista', 'Starszy specjalista']) {
      const detail = (await admin.request('/departments/' + dept.id)).data;
      if (!detail.positions.some((p) => p.name === name)) {
        assert.equal(
          (await admin.post('/departments/' + dept.id + '/positions', { name, active: true }))
            .status,
          200,
        );
      }
    }
  }
  const input = {
    firstName: 'Łukasz',
    lastName: 'O’Neill-Kowalski',
    email: '  Edit.Primary@Example.Invalid  ',
    hiredOn: '2026-10-01',
    departmentId: options.departments[0].id,
    positionTitle: 'Pracownik',
    contractTypeId: options.contractTypes[0].id,
    contractNumber: '__edit_primary',
    validFrom: '2026-10-01',
    weeklyHours: 40,
    rateAmount: 35.5,
    rateCurrency: 'PLN',
    rateBasis: 'HOUR',
    amountBasis: 'GROSS',
  };
  for (const firstName of ['123', 'Anna123', '---', '']) {
    assert.equal((await admin.post('/employees', { ...input, firstName })).status, 400);
  }
  assert.equal((await admin.post('/employees', { ...input, lastName: '123' })).status, 400);
  let response = await admin.post('/employees', input);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  let profile = response.data;
  const id = profile.employee.id;
  assert.equal(profile.employee.email, 'edit.primary@example.invalid');
  const before = (await admin.request('/employees')).data.total;
  const duplicate = await admin.post('/employees', {
    ...input,
    email: ' EDIT.PRIMARY@example.invalid ',
    contractNumber: '__edit_duplicate',
  });
  assert.equal(duplicate.status, 409);
  assert.ok(duplicate.data.message.includes('e-mail'));
  assert.equal((await admin.request('/employees')).data.total, before);
  response = await admin.post('/employees', {
    ...input,
    email: 'edit.other@example.invalid',
    contractNumber: '__edit_other',
  });
  assert.equal(response.status, 201);
  const other = response.data;
  response = await admin.post('/employees', {
    ...input,
    email: null,
    contractNumber: '__edit_blank',
  });
  assert.equal(response.status, 201);
  response = await admin.post('/employees', {
    ...input,
    email: ' ',
    contractNumber: '__edit_blank_two',
  });
  assert.equal(response.status, 201);
  const originalVersion = profile.employee.version;
  const personal = {
    firstName: 'Żaneta',
    lastName: profile.employee.lastName,
    email: profile.employee.email,
    hiredOn: '2026-10-01',
    leftOn: null,
    expectedVersion: originalVersion,
  };
  response = await admin.post(`/employees/${id}/personal`, personal);
  assert.equal(response.status, 200);
  profile = response.data;
  assert.notEqual(profile.employee.version, originalVersion);
  assert.equal(
    (await admin.post(`/employees/${id}/personal`, { ...personal, firstName: 'Anna' })).status,
    409,
  );
  assert.equal(
    (
      await admin.post(`/employees/${id}/personal`, {
        ...personal,
        expectedVersion: profile.employee.version,
        firstName: '123',
      })
    ).status,
    400,
  );
  const oldOtherHistory = (await admin.request(`/employees/${other.employee.id}/changes`)).data
    .length;
  assert.equal(
    (
      await admin.post(`/employees/${other.employee.id}/personal`, {
        ...personal,
        firstName: 'Nadpisane',
        email: 'EDIT.PRIMARY@EXAMPLE.INVALID',
        expectedVersion: other.employee.version,
      })
    ).status,
    409,
  );
  assert.equal(
    (await admin.request(`/employees/${other.employee.id}`)).data.employee.firstName,
    other.employee.firstName,
  );
  assert.equal(
    (await admin.request(`/employees/${other.employee.id}/changes`)).data.length,
    oldOtherHistory,
    'Failed email edit must roll back its history',
  );
  const otherDepartment = options.departments.find((item) => item.id !== input.departmentId);
  response = await admin.post(`/employees/${id}/department`, {
    departmentId: otherDepartment.id,
    positionTitle: 'Brygadzista',
    effectiveFrom: '2026-10-15',
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  assert.equal(profile.assignments.length, 2);
  assert.equal(profile.assignments.find((item) => item.validTo).validTo, '2026-10-14');
  response = await admin.post(`/employees/${id}/department`, {
    departmentId: otherDepartment.id,
    positionTitle: 'Kierownik zmiany',
    effectiveFrom: '2026-10-15',
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  assert.equal(
    profile.assignments.length,
    2,
    'Same-day department correction must not create an invalid time interval',
  );
  assert.equal(
    (
      await admin.post(`/employees/${id}/department`, {
        departmentId: input.departmentId,
        effectiveFrom: '2026-10-10',
        expectedVersion: profile.employee.version,
      })
    ).status,
    400,
  );
  let contract = profile.contracts[0];
  response = await admin.post(`/employees/${id}/contracts/${contract.id}`, {
    contractTypeId: options.contractTypes.at(-1).id,
    contractNumber: '__edit_primary_corrected',
    validFrom: contract.validFrom,
    validTo: null,
    weeklyHours: 30,
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  const previousId = contract.id;
  response = await admin.post(`/employees/${id}/contracts`, {
    contractTypeId: input.contractTypeId,
    contractNumber: '__edit_next',
    validFrom: '2027-01-01',
    validTo: null,
    weeklyHours: 40,
    previousContractId: previousId,
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  assert.equal(profile.contracts.length, 2);
  assert.equal(profile.contracts.find((item) => item.id === previousId).validTo, '2026-12-31');
  assert.equal(
    profile.contracts.find((item) => item.id === previousId).rates[0].validTo,
    '2026-12-31',
  );
  contract = profile.contracts.find((item) => item.number === '__edit_next');
  const rate = {
    amount: 50,
    currency: 'PLN',
    rateBasis: 'HOUR',
    amountBasis: 'GROSS',
    effectiveFrom: '2027-01-01',
    validTo: null,
  };
  response = await admin.post(`/employees/${id}/contracts/${contract.id}/rates`, {
    ...rate,
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  response = await admin.post(`/employees/${id}/contracts/${contract.id}/rates`, {
    ...rate,
    amount: 55,
    effectiveFrom: '2027-03-01',
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  assert.equal(profile.contracts[0].rates.length, 2);
  assert.equal(profile.contracts[0].rates[1].validTo, '2027-02-28');
  response = await admin.post(`/employees/${id}/contracts/${contract.id}/rates`, {
    ...rate,
    amount: 56,
    effectiveFrom: '2027-03-01',
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  assert.equal(profile.contracts[0].rates.length, 2);
  assert.equal(profile.contracts[0].rates[0].amount, 56);
  assert.equal(
    (
      await admin.post(`/employees/${id}/contracts/${contract.id}/rates`, {
        ...rate,
        effectiveFrom: '2027-02-01',
        expectedVersion: profile.employee.version,
      })
    ).status,
    400,
  );
  const changes = (await admin.request(`/employees/${id}/changes`)).data;
  assert.ok(
    changes.some(
      (item) =>
        item.field === 'firstName' &&
        item.oldValue === 'Łukasz' &&
        item.newValue === 'Żaneta' &&
        item.actor === 'Administrator',
    ),
  );
  assert.ok(
    changes.some(
      (item) => item.field === 'rate.amount' && item.oldValue === '55' && item.newValue === '56',
    ),
  );
  assert.ok(
    changes.some((item) => item.field === 'department' && item.effectiveOn === '2026-10-15'),
  );
  sql(`DECLARE @hash VARCHAR(255)=(SELECT c.password_hash FROM iam.credentials c JOIN iam.users u ON u.id=c.user_id WHERE u.username='admin');
    INSERT iam.users(username,display_name,employee_id) VALUES ('__edit_restricted',N'Restricted edit admin',NULL),('__edit_self',N'Self edit worker',${id});
    INSERT iam.credentials(user_id,password_hash,must_change_password) SELECT id,@hash,0 FROM iam.users WHERE username LIKE '__edit_%';
    INSERT iam.user_roles(user_id,role_id) SELECT u.id,r.id FROM iam.users u CROSS JOIN iam.roles r WHERE (u.username='__edit_restricted' AND r.code='ADMIN') OR (u.username='__edit_self' AND r.code='EMPLOYEE');
    INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) SELECT u.id,p.code,'DENY',N'Regression',a.id FROM iam.users u CROSS JOIN iam.permissions p CROSS JOIN iam.users a WHERE u.username='__edit_restricted' AND p.code IN ('compensation.read','compensation.manage') AND a.username='admin';`);
  const restricted = new Client();
  assert.equal((await restricted.login('__edit_restricted')).status, 204);
  const hidden = (await restricted.request(`/employees/${id}/changes`)).data;
  assert.ok(hidden.length > 0);
  assert.ok(
    hidden.every((item) => !item.field.startsWith('rate.')),
    'Salary history must be filtered on the server',
  );
  assert.deepEqual((await restricted.request(`/employees/${id}`)).data.contracts[0].rates, []);
  assert.equal(
    (
      await restricted.post(`/employees/${id}/contracts/${contract.id}/rates`, {
        ...rate,
        expectedVersion: profile.employee.version,
      })
    ).status,
    403,
  );
  const ordinary = new Client();
  assert.equal((await ordinary.login('__edit_self')).status, 204);
  assert.ok(
    (await ordinary.request(`/employees/${id}/changes`)).data.some(
      (item) => item.field === 'rate.amount',
    ),
  );
  assert.equal((await ordinary.request(`/employees/${other.employee.id}/changes`)).status, 403);
  assert.equal(
    (
      await ordinary.post(`/employees/${id}/personal`, {
        ...personal,
        expectedVersion: profile.employee.version,
      })
    ).status,
    403,
  );
  const periodId = profile.employmentPeriods[0].id;
  response = await admin.post(`/employees/${id}/employment-periods/${periodId}`, {
    validFrom: '2026-10-01',
    validTo: '2027-12-31',
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  assert.equal(profile.employmentPeriods[0].validTo, '2027-12-31');
  assert.ok(profile.assignments.every((item) => item.validTo !== null));
  assert.ok(profile.contracts.every((item) => item.validTo !== null));
  assert.equal(
    (
      await admin.post(`/employees/${id}/employment-periods`, {
        validFrom: '2027-12-31',
        validTo: null,
        expectedVersion: profile.employee.version,
      })
    ).status,
    400,
    'Employment periods cannot overlap',
  );
  response = await admin.post(`/employees/${id}/employment-periods`, {
    validFrom: '2030-02-01',
    validTo: null,
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  assert.equal(profile.employmentPeriods.length, 2);
  assert.equal(profile.employee.hiredOn, '2026-10-01');
  assert.equal(
    (
      await admin.post(`/employees/${id}/department`, {
        departmentId: input.departmentId,
        positionTitle: 'Pracownik',
        effectiveFrom: '2028-01-01',
        expectedVersion: profile.employee.version,
      })
    ).status,
    400,
    'Department changes cannot occur in an employment gap',
  );
  response = await admin.post(`/employees/${id}/department`, {
    departmentId: input.departmentId,
    positionTitle: 'Specjalista',
    effectiveFrom: '2030-02-01',
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  response = await admin.post(`/employees/${id}/department`, {
    departmentId: input.departmentId,
    positionTitle: 'Starszy specjalista',
    effectiveFrom: '2030-03-01',
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  assert.ok(
    profile.assignments.some(
      (item) => item.positionTitle === 'Specjalista' && item.validTo === '2030-02-28',
    ),
  );
  assert.ok(
    profile.assignments.some(
      (item) => item.positionTitle === 'Starszy specjalista' && item.validFrom === '2030-03-01',
    ),
  );
  assert.equal(
    sql(
      `SELECT COUNT(*) FROM hr.employee_departments WHERE employee_id=${id} AND valid_from<='2028-06-01' AND (valid_to IS NULL OR valid_to>='2028-06-01');`,
    ),
    '0',
    'A return must not fill the employment gap',
  );
  response = await admin.post(`/employees/${id}/contracts`, {
    contractTypeId: input.contractTypeId,
    contractNumber: '__edit_return',
    validFrom: '2030-02-01',
    validTo: null,
    weeklyHours: 40,
    previousContractId: null,
    expectedVersion: profile.employee.version,
  });
  assert.equal(response.status, 200);
  profile = response.data;
  assert.ok(
    (await admin.request(`/employees/${id}/changes`)).data.some(
      (item) => item.field === 'employment.validFrom' && item.newValue === '2030-02-01',
    ),
  );
  const concurrent = new Client();
  assert.equal((await concurrent.login()).status, 204);
  const race = await Promise.all([
    admin.post('/employees', {
      ...input,
      email: 'edit.race@example.invalid',
      contractNumber: '__edit_race_one',
    }),
    concurrent.post('/employees', {
      ...input,
      email: ' EDIT.RACE@example.invalid ',
      contractNumber: '__edit_race_two',
    }),
  ]);
  assert.deepEqual(race.map((item) => item.status).sort(), [201, 409]);
  assert.equal(
    sql("SELECT COUNT(*) FROM hr.employees WHERE email_normalized='edit.race@example.invalid';"),
    '1',
  );
  sql(`BEGIN TRY
    INSERT hr.employees(employee_number,first_name,last_name,email,hired_on) VALUES ('__edit_sqldup',N'Test',N'Duplicate','EDIT.PRIMARY@EXAMPLE.INVALID','2026-10-01');
    THROW 55000,'Unique email index did not reject a direct SQL duplicate.',1;
  END TRY BEGIN CATCH IF ERROR_NUMBER() NOT IN (2601,2627) THROW; END CATCH;`);
  console.log(
    'PASS: Unicode names, unique/normalized email, direct SQL/concurrent duplicate blocking, profile/pay edits, promotions, dated history, locking, permissions, employment gaps and return with a new contract.',
  );
} finally {
  cleanup();
}
