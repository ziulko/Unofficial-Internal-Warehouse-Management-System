// Disposable extra employee used only with ui-preview and ui-lifecycle-preview fixtures.
import assert from 'node:assert/strict';
import { Client, sql } from './http-client.mjs';
if (process.argv[2] === 'cleanup') {
  sql(
    `BEGIN TRANSACTION;DECLARE @e BIGINT=(SELECT employee_id FROM hr.employment_contracts WHERE contract_number='__ui_bulk_contract');DELETE hr.employee_changes WHERE employee_id=@e;DELETE audit.events WHERE entity_type='employee' AND entity_id=CONVERT(nvarchar(100),@e);DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id=@e);DELETE hr.employment_contracts WHERE employee_id=@e;DELETE hr.employee_departments WHERE employee_id=@e;DELETE hr.employment_periods WHERE employee_id=@e;DELETE hr.employees WHERE id=@e;COMMIT;`,
  );
  console.log('Extra bulk preview employee removed.');
} else {
  const c = new Client();
  assert.equal((await c.login()).status, 204);
  const o = (await c.request('/employees/options')).data;
  const dept = o.departments.find((d) => d.name === 'Magazyn').id,
    p = o.positions.find(
      (p) => p.departmentId === dept && p.name === 'Stanowisko testowe — dezaktywacja',
    );
  assert.ok(p);
  assert.equal(
    (
      await c.post('/employees', {
        firstName: 'Maria',
        lastName: 'Przykładowa',
        hiredOn: '2026-10-01',
        departmentId: dept,
        positionId: p.id,
        contractTypeId: o.contractTypes[0].id,
        contractNumber: '__ui_bulk_contract',
        validFrom: '2026-10-01',
      })
    ).status,
    201,
  );
  console.log('Extra bulk preview employee prepared.');
}
