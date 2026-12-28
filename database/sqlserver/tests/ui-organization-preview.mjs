// Synthetic UI fixtures; http-client pins SQL to uiwms_schema_test.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Client, sql } from './http-client.mjs';
if (process.argv[2] === 'cleanup') {
  sql(`BEGIN TRANSACTION;
 DECLARE @g TABLE(id bigint);INSERT @g SELECT id FROM org.work_groups WHERE name=N'Podgląd — przygotowanie dostaw';
 DELETE org.work_group_members WHERE group_id IN(SELECT id FROM @g);DELETE org.work_groups WHERE id IN(SELECT id FROM @g);
 DELETE audit.events WHERE entity_type='work_group' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @g);
 DELETE org.department_supervision WHERE board_user_id IN(SELECT id FROM iam.users WHERE username='__ui_preview_admin');COMMIT;`);
  execFileSync(process.execPath, ['database/sqlserver/tests/ui-preview.mjs', 'cleanup'], {
    stdio: 'inherit',
  });
} else {
  execFileSync(process.execPath, ['database/sqlserver/tests/ui-preview.mjs', 'prepare'], {
    stdio: 'inherit',
  });
  const c = new Client();
  assert.equal((await c.login()).status, 204);
  const people = (await c.request('/organization/people')).data;
  const admin = people.find((p) => p.name === 'Administrator Testowy'),
    worker = people.find((p) => p.name === 'Jan Przykładowy');
  assert.ok(admin && worker);
  let data = (await c.request('/organization')).data;
  const dept = data.departments.find((d) => d.name === 'Magazyn').id;
  assert.equal(
    (
      await c.post('/organization/appointments', {
        employeeId: admin.id,
        kind: 'BOARD_MEMBER',
        enabled: true,
        expectedRevision: data.revision,
      })
    ).status,
    200,
  );
  data = (await c.request('/organization')).data;
  assert.equal(
    (
      await c.post('/organization/supervision', {
        departmentId: dept,
        boardUserId: admin.userId,
        expectedRevision: data.revision,
      })
    ).status,
    200,
  );
  data = (await c.request('/organization')).data;
  assert.equal(
    (
      await c.post('/organization/appointments', {
        employeeId: worker.id,
        kind: 'DEPARTMENT_HEAD',
        departmentId: dept,
        enabled: true,
        expectedRevision: data.revision,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await c.post('/organization/groups', {
        departmentId: dept,
        name: 'Podgląd — przygotowanie dostaw',
        purpose: 'Koordynacja przygotowania materiałów i podział obowiązków przed dostawą.',
        type: 'PROJECT',
        leaderEmployeeId: worker.id,
        memberIds: [admin.id],
        active: true,
      })
    ).status,
    200,
  );
  console.log('Organization preview prepared on isolated test database.');
}
