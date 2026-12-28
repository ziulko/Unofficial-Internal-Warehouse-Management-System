// Explicit local configuration through the authenticated, audited governance API.
// Does not assign permissions to employee positions or change technical account roles.
import assert from 'node:assert/strict';
import { Client, config } from './tests/http-client.mjs';
assert.equal(process.argv[2], '--local-demo', 'Explicit --local-demo required.');
assert.ok(
  config.DATABASE_URL.includes('databaseName=') &&
    !config.DATABASE_URL.includes('databaseName=uiwms_schema_test'),
  'Expected configured local main database.',
);
const original = globalThis.fetch;
globalThis.fetch = (url, options) =>
  original(String(url).replace('http://localhost:18080', 'http://localhost:8088'), options);
const client = new Client();
assert.equal((await client.login()).status, 204, 'Administrator login failed');
const me = (await client.request('/auth/me')).data;
assert.equal(me.canManageAccess, true, 'Full access administrator required');
const before = await client.request('/governance');
assert.equal(before.status, 200);
const data = before.data,
  department = data.departments.find((d) => d.name === 'Administracja');
assert.ok(department, 'Administration department missing');
const codes = [
  'orders.read',
  'orders.create',
  'calendar.manage',
  'invoices.read',
  'invoices.manage',
];
for (const code of codes) {
  assert.ok(
    data.permissions.some(
      (p) =>
        p.code === code &&
        p.delegable &&
        p.implemented &&
        data.modules.some((m) => m.code === p.moduleCode && m.implemented && m.active),
    ),
    'Unavailable permission ' + code,
  );
}
const oldDetail = (await client.request('/departments/' + department.id)).data;
/**
 * Zapisuję stanowiska i członków działu w porównywalnej reprezentacji JSON na potrzeby kontroli zmian.
 * @param detail szczegóły wybranego zasobu
 * @returns tekst JSON ze stanowiskami i członkami działu
 */
const unchanged = (detail) =>
  JSON.stringify({ positions: detail.positions, members: detail.members });
const oldFlags = JSON.stringify(me);
const entries = codes.map((code) => ({ code, enabled: true, delegateToHeads: true }));
const changed = entries.some(
  (e) =>
    !data.pools.some(
      (p) =>
        p.departmentId === department.id && p.code === e.code && p.enabled && p.delegateToHeads,
    ),
);
if (changed) {
  const saved = await client.post('/governance/pools/' + department.id, {
    expectedRevision: department.revision,
    entries,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
}
const after = (await client.request('/governance')).data;
for (const code of codes) {
  assert.ok(
    after.pools.some(
      (p) => p.departmentId === department.id && p.code === code && p.enabled && p.delegateToHeads,
    ),
  );
}
assert.deepEqual(
  after.pools.filter((p) => p.departmentId !== department.id),
  data.pools.filter((p) => p.departmentId !== department.id),
  'Other departments must remain unchanged',
);
const detail = (await client.request('/departments/' + department.id)).data;
assert.equal(
  unchanged(detail),
  unchanged(oldDetail),
  'Employee assignments and job permissions must remain unchanged',
);
assert.equal(
  JSON.stringify((await client.request('/auth/me')).data),
  oldFlags,
  'Technical administrator access must remain unchanged',
);
for (const code of codes) {
  assert.ok(
    detail.permissionOptions.some((p) => p.code === code && p.inPool && p.canGrant),
    'Permission not available in job editor: ' + code,
  );
}
console.log(
  changed
    ? 'Configured Administration pool through audited API.'
    : 'Administration pool already configured.',
);
for (const code of codes) {
  console.log('- ' + data.permissions.find((p) => p.code === code).label);
}
console.log(
  'PASS: five permissions available for delegation; positions, employee approvals, technical account access and other departments unchanged.',
);
