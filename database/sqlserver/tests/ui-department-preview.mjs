// Synthetic UI accounts and positions in uiwms_schema_test only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Client, sql } from './http-client.mjs';
const mode = process.argv[2];
if (mode === 'cleanup') {
  sql(
    `BEGIN TRANSACTION;DECLARE @p TABLE(id bigint);INSERT @p SELECT id FROM org.positions WHERE name LIKE '__ui_dept[_]%';DELETE audit.events WHERE entity_type='position' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @p);DELETE org.position_permissions WHERE position_id IN(SELECT id FROM @p);DELETE org.positions WHERE id IN(SELECT id FROM @p);COMMIT;`,
  );
  execFileSync(process.execPath, ['database/sqlserver/tests/ui-preview.mjs', 'cleanup'], {
    stdio: 'inherit',
  });
} else if (mode === 'prepare') {
  execFileSync(process.execPath, ['database/sqlserver/tests/ui-preview.mjs', 'prepare'], {
    stdio: 'inherit',
  });
  const a = new Client();
  assert.equal((await a.login('__ui_preview_admin', 'PreviewOnly!Warehouse2026')).status, 204);
  const departments = (await a.request('/departments/mine')).data,
    dept = departments.find((d) => d.name === 'Magazyn').id;
  for (const c of 'abcdefghijk') {
    assert.equal(
      (
        await a.post('/departments/' + dept + '/positions', {
          name: '__ui_dept_Stanowisko ' + c,
          description: 'Fikcyjne stanowisko do kontroli interfejsu',
          duties: 'Przygotowanie dostaw i porządkowanie wyposażenia — TEST',
          active: true,
          allowedPermissions: [],
        })
      ).status,
      200,
    );
  }
  console.log('Synthetic department, read-only worker and searchable position list prepared.');
} else {
  assert.ok(['head', 'worker', 'restricted'].includes(mode));
  sql(
    `BEGIN TRANSACTION;DECLARE @u bigint=(SELECT id FROM iam.users WHERE username='__ui_preview_worker'),@a bigint=(SELECT id FROM iam.users WHERE username='__ui_preview_admin'),@d bigint=(SELECT id FROM org.departments WHERE name=N'Magazyn');IF @u IS NULL OR @a IS NULL THROW 51000,'Prepare preview accounts first',1;DELETE iam.user_roles WHERE user_id=@u AND role_id=(SELECT id FROM iam.roles WHERE code='DEPARTMENT_HEAD');DELETE iam.user_permission_overrides WHERE user_id IN(@u,@a) AND permission_code IN('positions.manage','warehouse.read');${mode === 'head' ? "INSERT iam.user_roles(user_id,role_id,department_id) SELECT @u,id,@d FROM iam.roles WHERE code='DEPARTMENT_HEAD';INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) VALUES(@u,'warehouse.read','DENY',N'TEST limited department head',@a);" : ''}${mode === 'restricted' ? "INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) VALUES(@a,'positions.manage','DENY',N'TEST no position management',@a);" : ''}UPDATE iam.credentials SET security_version=security_version+1 WHERE user_id IN(@u,@a);COMMIT;`,
  );
  const c = new Client();
  const username = mode === 'restricted' ? '__ui_preview_admin' : '__ui_preview_worker';
  assert.equal((await c.login(username, 'PreviewOnly!Warehouse2026')).status, 204);
  const departments = (await c.request('/departments/mine')).data,
    dept = departments.find((d) => d.name === 'Magazyn').id,
    d = (await c.request('/departments/' + dept)).data;
  assert.equal(d.department.canManagePositions, mode === 'head');
  if (mode === 'head') {
    assert.ok(d.permissionOptions.some((p) => p.canGrant));
    assert.ok(d.permissionOptions.some((p) => p.code === 'warehouse.read' && !p.canGrant));
    assert.equal(
      (
        await c.post('/departments/' + dept + '/positions', {
          name: '__ui_dept_forbidden',
          active: true,
          allowedPermissions: ['warehouse.read'],
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await c.post('/departments/' + dept + '/positions', {
          name: '__ui_dept_forbidden',
          active: true,
          allowedPermissions: ['credentials.reset'],
        })
      ).status,
      400,
    );
  } else {
    assert.equal(
      (
        await c.post('/departments/' + dept + '/positions', {
          name: '__ui_dept_forbidden',
          active: true,
          allowedPermissions: [],
        })
      ).status,
      403,
    );
  }
  await c.post('/auth/logout', {});
  console.log(
    'PASS: ' + mode + ' department visibility, management flags and forbidden grants/edits.',
  );
}
