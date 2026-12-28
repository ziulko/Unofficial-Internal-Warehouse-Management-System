import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client, sql } from './http-client.mjs';
const admin = new Client(),
  worker = new Client(),
  other = new Client();
assert.equal((await admin.login('__ui_preview_admin', 'PreviewOnly!Warehouse2026')).status, 204);
assert.equal((await worker.login('__ui_preview_worker', 'PreviewOnly!Warehouse2026')).status, 204);
assert.equal((await other.login('__ui_inv_accountant', 'PreviewOnly!Warehouse2026')).status, 204);
const ctx = (await admin.request('/inventory/context')).data,
  loc = ctx.locations.find((l) => l.canRead).id;
const assignment = (
  await admin.request('/inventory/assignments?locationId=' + loc)
).data.items.find((a) => a.tag === 'TEST-WK-001');
assert.ok(assignment);
const path = '/inventory/assignments/' + assignment.id;
assert.equal((await other.post(path + '/notification', { requestId: randomUUID() })).status, 403);
assert.equal((await new Client().request('/notifications')).status, 401);
const nonce = randomUUID();
const before = (await worker.request('/notifications')).data.unread;
const sent = await admin.post(path + '/notification', { requestId: nonce });
assert.equal(sent.status, 200, JSON.stringify(sent.data));
assert.deepEqual((await admin.post(path + '/notification', { requestId: nonce })).data, sent.data);
let inbox = (await worker.request('/notifications')).data;
assert.equal(inbox.unread, before + 1);
assert.ok(inbox.items.some((n) => n.id === sent.data.id && n.body.includes('profil')));
assert.ok(!(await other.request('/notifications')).data.items.some((n) => n.id === sent.data.id));
await other.post('/notifications/' + sent.data.id + '/read', {});
assert.equal((await worker.request('/notifications')).data.unread, before + 1);
await worker.post('/notifications/' + sent.data.id + '/read', {});
assert.equal((await worker.request('/notifications')).data.unread, before);
const messageNonce = randomUUID();
const message = await admin.post(path + '/message', { requestId: messageNonce });
assert.equal(message.status, 200, JSON.stringify(message.data));
assert.deepEqual(
  (await admin.post(path + '/message', { requestId: messageNonce })).data,
  message.data,
);
const history = (await worker.request('/chat/channels/' + message.data.channelId + '/messages'))
  .data.items;
const reminders = history.filter((m) => m.toolReminderJson);
assert.equal(reminders.length, 1);
const reminder = reminders[0];
assert.ok(reminder.body.includes('nadawcą'));
assert.equal(reminder.sender, 'Administrator Testowy');
const tools = JSON.parse(reminder.toolReminderJson);
assert.ok(
  tools.some(
    (t) => t.tag === 'TEST-WK-001' && t.issuedAt.endsWith('Z') && JSON.parse(t.kitJson).length > 0,
  ),
);
assert.ok(!tools.some((t) => t.tag === 'TEST-WK-002'));
assert.equal(
  (await other.request('/chat/channels/' + message.data.channelId + '/messages')).status,
  404,
);
const concurrent = randomUUID();
const results = await Promise.all([
  admin.post(path + '/notification', { requestId: concurrent }),
  admin.post(path + '/notification', { requestId: concurrent }),
]);
assert.ok(results.every((r) => r.status === 200));
assert.equal(results[0].data.id, results[1].data.id);
await worker.post('/notifications/read-all', {});
assert.equal((await worker.request('/notifications')).data.unread, 0);
console.log(
  'PASS: recipient isolation, unread/read, permission scopes, direct chat snapshot/kit, retries and simultaneous sends.',
);
