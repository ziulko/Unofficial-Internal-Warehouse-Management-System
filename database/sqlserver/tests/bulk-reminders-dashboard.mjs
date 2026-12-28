import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client, sql } from './http-client.mjs';
const admin = new Client(),
  worker = new Client(),
  accountant = new Client();
for (const [c, name] of [
  [admin, '__ui_preview_admin'],
  [worker, '__ui_preview_worker'],
  [accountant, '__ui_inv_accountant'],
]) {
  assert.equal((await c.login(name, 'PreviewOnly!Warehouse2026')).status, 204);
}
const workerId = (await worker.request('/auth/me')).data.employeeId,
  accountantId = (await accountant.request('/auth/me')).data.employeeId;
const ctx = (await admin.request('/inventory/context')).data,
  loc = ctx.locations.find((l) => l.canRead).id;
let assets = (await admin.request('/inventory/assets?locationId=' + loc)).data;
const second = assets.find((a) => a.tag === 'TEST-WK-002');
assert.equal(
  (
    await admin.post('/inventory/assets/' + second.id + '/issue', {
      requestId: randomUUID(),
      expectedVersion: second.version,
      employeeId: accountantId,
      reference: 'TEST bulk drugi odbiorca',
    })
  ).status,
  200,
);
const product = Number(sql("SELECT id FROM inventory.products WHERE sku='__ui_inv_drill'"));
assert.equal(
  (
    await admin.post('/inventory/receipts', {
      requestId: randomUUID(),
      productId: product,
      locationId: loc,
      quantity: '1',
      reference: 'TEST bulk trzecie urządzenie',
      assets: [{ tag: 'TEST-WK-003', serialNumber: 'DEMO-SN-003', accessoryNotes: 'TEST' }],
    })
  ).status,
  200,
);
assets = (await admin.request('/inventory/assets?locationId=' + loc)).data;
const third = assets.find((a) => a.tag === 'TEST-WK-003');
assert.equal(
  (
    await admin.post('/inventory/assets/' + third.id + '/issue', {
      requestId: randomUUID(),
      expectedVersion: third.version,
      employeeId: workerId,
      reference: 'TEST bulk druga sztuka jednej osoby',
    })
  ).status,
  200,
);
const bulk = '/inventory/assignments/reminders',
  payload = {
    locationId: loc,
    requestId: randomUUID(),
    kind: 'MESSAGE',
    employeeIds: [workerId, accountantId, workerId],
  };
assert.equal((await accountant.post(bulk, payload)).status, 403);
assert.equal((await admin.post(bulk, { ...payload, kind: 'EMAIL' })).status, 400);
assert.equal((await admin.post(bulk, { ...payload, employeeIds: [] })).status, 400);
assert.equal(
  (await admin.post(bulk, { ...payload, employeeIds: Array(101).fill(workerId) })).status,
  400,
);
const result = await admin.post(bulk, payload);
assert.equal(result.status, 200, JSON.stringify(result.data));
assert.equal(result.data.results.length, 2);
assert.ok(result.data.results.every((r) => r.sent));
assert.deepEqual((await admin.post(bulk, payload)).data, result.data);
for (const [client, tags] of [
  [worker, ['TEST-WK-001', 'TEST-WK-003']],
  [accountant, ['TEST-WK-002']],
]) {
  const channels = (await client.request('/chat/channels')).data;
  assert.equal(channels.length, 1);
  const history = (await client.request('/chat/channels/' + channels[0].id + '/messages')).data
    .items;
  const reminders = history.filter((m) => m.toolReminderJson);
  assert.equal(reminders.length, 1, 'one message per employee despite multiple rows');
  assert.deepEqual(
    JSON.parse(reminders[0].toolReminderJson)
      .map((t) => t.tag)
      .sort(),
    tags.sort(),
  );
}
const notification = { ...payload, requestId: randomUUID(), kind: 'NOTIFICATION' };
const parallel = await Promise.all([
  admin.post(bulk, notification),
  admin.post(bulk, notification),
]);
assert.ok(parallel.every((r) => r.data.results.every((x) => x.sent)));
assert.equal((await worker.request('/notifications')).data.unread, 1);
assert.equal((await accountant.request('/notifications')).data.unread, 1);
// An inactive recipient fails independently; it does not roll back another employee's reminder.
sql("UPDATE iam.users SET is_enabled=0 WHERE username='__ui_inv_accountant'");
try {
  const partial = await admin.post(bulk, { ...notification, requestId: randomUUID() });
  assert.equal(partial.status, 200);
  assert.equal(partial.data.results.find((r) => r.employeeId === workerId).sent, true);
  assert.equal(partial.data.results.find((r) => r.employeeId === accountantId).sent, false);
} finally {
  sql("UPDATE iam.users SET is_enabled=1 WHERE username='__ui_inv_accountant'");
}
const empty = await admin.post(bulk, {
  ...notification,
  requestId: randomUUID(),
  employeeIds: [99999999],
});
assert.equal(empty.status, 200);
assert.equal(empty.data.results[0].sent, false);
assert.equal((await new Client().request('/dashboard/layout')).status, 401);
const original = (await admin.request('/dashboard/layout')).data;
assert.equal(original.tiles.length, 4);
const desired = original.tiles
  .toReversed()
  .map((t, i) => ({ ...t, width: i === 0 ? 2 : 1, visible: t.id !== 'warehouse' }));
const saved = await admin.post('/dashboard/layout', {
  tiles: desired,
  expectedVersion: original.version ?? null,
});
assert.equal(saved.status, 200, JSON.stringify(saved.data));
assert.deepEqual(saved.data.tiles, desired);
assert.ok(saved.data.version);
assert.deepEqual((await admin.request('/dashboard/layout')).data, saved.data);
assert.equal(
  (await worker.request('/dashboard/layout')).data.tiles.find((t) => t.id === 'warehouse').visible,
  true,
);
assert.equal(
  (
    await admin.post('/dashboard/layout', {
      tiles: desired,
      expectedVersion: original.version ?? null,
    })
  ).status,
  409,
);
assert.equal(
  (
    await admin.post('/dashboard/layout', {
      tiles: desired.map(() => desired[0]),
      expectedVersion: saved.data.version,
    })
  ).status,
  400,
);
assert.equal(
  (
    await admin.post('/dashboard/layout', {
      tiles: desired.map((t) => ({ ...t, width: 3 })),
      expectedVersion: saved.data.version,
    })
  ).status,
  400,
);
const secondSession = new Client();
assert.equal(
  (await secondSession.login('__ui_preview_admin', 'PreviewOnly!Warehouse2026')).status,
  204,
);
assert.deepEqual((await secondSession.request('/dashboard/layout')).data.tiles, desired);
const warehouse = await admin.request('/dashboard/warehouse?locationId=' + loc);
assert.equal(warehouse.status, 200, JSON.stringify(warehouse.data));
assert.ok(warehouse.data.tools.issued >= 3);
assert.ok(warehouse.data.locations.some((l) => l.id === loc));
assert.equal((await admin.request('/dashboard/warehouse?locationId=99999999')).status, 403);
assert.deepEqual((await accountant.request('/dashboard/warehouse')).data.locations, []);
// Accessible calendar event, used by the live calendar tile and its detail shortcut.
const today = new Date();
today.setUTCDate(today.getUTCDate() + 1);
const day = today.toISOString().slice(0, 10),
  dept = ctx.locations.find((l) => l.id === loc).departmentId;
const event = {
  departmentId: dept,
  title: 'TEST planowanie wydań',
  description: 'Dane fikcyjne pulpitu',
  location: 'Sala testowa',
  startsAt: day + 'T10:00',
  endsAt: day + 'T11:00',
  participantIds: [workerId],
};
const preview = await admin.post('/calendar/preview', event);
assert.equal(preview.status, 200, JSON.stringify(preview.data));
assert.equal(
  (
    await admin.post('/calendar/events', {
      ...event,
      previewToken: preview.data.token,
      acknowledgeConflicts: true,
    })
  ).status,
  200,
);
assert.ok((await worker.request('/calendar/next')).data.event);
assert.equal((await accountant.request('/calendar/next')).data.event, null);
// Restore default admin layout for UI verification while retaining a stored version.
assert.equal(
  (
    await admin.post('/dashboard/layout', {
      tiles: original.tiles,
      expectedVersion: saved.data.version,
    })
  ).status,
  200,
);
console.log(
  'PASS: bulk employee deduplication, separate private tool lists, partial failures, retries/concurrency, scope, layout persistence/isolation/version checks, warehouse access and live calendar.',
);
