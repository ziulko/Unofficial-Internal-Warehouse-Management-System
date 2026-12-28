// Synthetic access-notification preview, fixed isolated database/backend.
import assert from 'node:assert/strict';
import { sql, Client } from './http-client.mjs';
sql(
  "INSERT iam.user_roles(user_id,role_id,department_id) SELECT u.id,r.id,d.id FROM iam.users u CROSS JOIN iam.roles r CROSS JOIN org.departments d WHERE u.username='__ui_preview_admin' AND r.code='DEPARTMENT_HEAD' AND d.code='WAREHOUSE' AND NOT EXISTS(SELECT 1 FROM iam.user_roles WHERE user_id=u.id AND role_id=r.id AND department_id=d.id)",
);
const c = new Client();
assert.equal((await c.login('__ui_preview_admin', 'PreviewOnly!Warehouse2026')).status, 204);
for (let i = 0; i < 35; i++) {
  if (
    (await c.request('/notifications')).data.items.some(
      (n) => n.targetKind === 'DEPARTMENT_ACCESS_PENDING',
    )
  ) {
    console.log('Pending notification prepared for synthetic department head.');
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 1000));
}
assert.fail('Pending notification not delivered');
