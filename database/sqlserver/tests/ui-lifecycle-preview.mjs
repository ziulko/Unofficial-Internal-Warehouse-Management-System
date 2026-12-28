// Uses only the fixed isolated backend and synthetic preview accounts.
import assert from 'node:assert/strict';
import { Client, sql } from './http-client.mjs';
const c = new Client();
assert.equal((await c.login()).status, 204);
const opts = (await c.request('/employees/options')).data;
const dept = opts.departments.find((d) => d.name === 'Magazyn').id;
let detail = (await c.request('/departments/' + dept)).data;
let p = detail.positions.find((p) => p.name === 'Stanowisko testowe — dezaktywacja');
if (process.argv[2] === 'cleanup') {
  sql(
    "DELETE org.position_permissions WHERE position_id IN(SELECT id FROM org.positions WHERE name=N'Stanowisko testowe — dezaktywacja');DELETE org.positions WHERE name=N'Stanowisko testowe — dezaktywacja' AND NOT EXISTS(SELECT 1 FROM hr.employee_departments ed WHERE ed.position_id=org.positions.id);",
  );
  console.log('Lifecycle preview position removed.');
} else if (process.argv[2] === 'deactivate') {
  assert.ok(p);
  const impact = (await c.request('/departments/' + dept + '/positions/' + p.id + '/impact')).data;
  const r = await c.post('/departments/' + dept + '/positions/' + p.id, {
    name: p.name,
    active: false,
    acceptsNewAssignments: false,
    expectedVersion: p.version,
    impactToken: impact.token,
    allowedPermissions: p.allowedPermissions,
  });
  assert.equal(r.status, 200);
  console.log('Synthetic preview position deactivated.');
} else {
  assert.ok(!p);
  const r = await c.post('/departments/' + dept + '/positions', {
    name: 'Stanowisko testowe — dezaktywacja',
    active: true,
    allowedPermissions: ['orders.create', 'orders.read'],
  });
  assert.equal(r.status, 200);
  p = r.data.positions.find((p) => p.name === 'Stanowisko testowe — dezaktywacja');
  const id = Number(sql("SELECT employee_id FROM iam.users WHERE username='__ui_preview_worker'"));
  const profile = (await c.request('/employees/' + id)).data;
  assert.equal(
    (
      await c.post('/employees/' + id + '/department', {
        departmentId: dept,
        positionId: p.id,
        effectiveFrom: '2026-10-01',
        expectedVersion: profile.employee.version,
      })
    ).status,
    200,
  );
  console.log('Synthetic lifecycle preview prepared.');
}
