// Isolated backend (18080), database (uiwms_schema_test) and upload volume only.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Client, sql, baseUrl, backendContainer } from './http-client.mjs';
/**
 * Odkładam dalszy krok testu o wskazaną liczbę milisekund.
 * @param ms czas oczekiwania w milisekundach
 * @returns Promise<void> rozwiązywany po upływie ms
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * Sprzątam zasoby należące do wykonywanej operacji lub testu.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function cleanup() {
  sql(`BEGIN TRANSACTION;
 DECLARE @u TABLE(id bigint);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__msg[_]%';
 DECLARE @e TABLE(id bigint);INSERT @e SELECT employee_id FROM iam.users WHERE id IN(SELECT id FROM @u);
 DECLARE @c TABLE(id bigint);INSERT @c SELECT id FROM messaging.channels WHERE created_by IN(SELECT id FROM @u) OR pair_low IN(SELECT id FROM @u) OR pair_high IN(SELECT id FROM @u);
 DELETE messaging.messages WHERE channel_id IN(SELECT id FROM @c);DELETE messaging.channel_members WHERE channel_id IN(SELECT id FROM @c);DELETE messaging.channels WHERE id IN(SELECT id FROM @c);
 DELETE audit.events WHERE actor_user_id IN(SELECT id FROM @u) OR(entity_type='chat' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @c));DELETE hr.employee_changes WHERE employee_id IN(SELECT id FROM @e) OR actor_user_id IN(SELECT id FROM @u);
 DELETE iam.user_permission_overrides WHERE user_id IN(SELECT id FROM @u);DELETE iam.user_roles WHERE user_id IN(SELECT id FROM @u);DELETE iam.credentials WHERE user_id IN(SELECT id FROM @u);DELETE iam.users WHERE id IN(SELECT id FROM @u);
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e));DELETE hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employee_departments WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employment_periods WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employees WHERE id IN(SELECT id FROM @e);COMMIT;`);
}
/**
 * Wysyłam testową wiadomość multipart z opcjonalnym tokenem CSRF.
 * @param c przetwarzany wpis lub klient
 * @param id identyfikator zasobu objętego operacją scenariusza testowego
 * @param body treść żądania
 * @param files pliki objęte operacją
 * @param clientId identyfikator elementu po stronie interfejsu
 * @param csrf flaga lub token ochrony CSRF
 * @returns Promise z odpowiedzią klienta testowego ze statusem i danymi
 */
async function send(c, id, body = '', files = [], clientId = randomUUID(), csrf = true) {
  const f = new FormData();
  f.append('payload', new Blob([JSON.stringify({ body, clientId })], { type: 'application/json' }));
  for (const file of files) {
    f.append('files', new Blob([file.bytes]), file.name);
  }
  const token = csrf ? (await c.request('/auth/csrf')).data : null;
  return c.request('/chat/channels/' + id + '/messages', {
    method: 'POST',
    headers: token ? { [token.headerName]: token.token } : {},
    body: f,
  });
}
/**
 * Pobieram załącznik przez HTTP z ciasteczkami wskazanego klienta testowego.
 * @param c przetwarzany wpis lub klient
 * @param id identyfikator zasobu objętego operacją scenariusza testowego
 * @returns Promise<Response> z pełną odpowiedzią, aby test mógł sprawdzić status i bajty pliku
 */
async function download(c, id) {
  return fetch(baseUrl + '/api/v1/chat/attachments/' + id, {
    headers: { Cookie: [...c.cookies].map(([k, v]) => k + '=' + v).join('; ') },
  });
}
let originalDays = 30;
try {
  cleanup();
  const root = new Client();
  assert.equal((await root.login()).status, 204);
  const settings = (await root.request('/chat/settings')).data;
  originalDays = settings.retentionDays;
  const opts = (await root.request('/employees/options')).data;
  /**
   * Przygotowuję osobę do operacji scenariusza testowego.
   * @param name nazwa elementu
   * @param role rola objęta zmianą lub sprawdzeniem
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  async function person(name, role = 'EMPLOYEE') {
    const r = await root.post('/employees', {
      firstName: 'Chat',
      lastName: 'Test' + name,
      departmentId: opts.departments.find((d) => d.name === 'Magazyn').id,
      hiredOn: '2026-10-01',
      contractTypeId: opts.contractTypes[0].id,
      contractNumber: '__msg_' + name,
      validFrom: '2026-10-01',
      account: { username: '__msg_' + name, role },
    });
    assert.equal(r.status, 201);
    const c = new Client(),
      password = randomBytes(20).toString('base64url') + '!aA1';
    assert.equal(
      (await c.login('__msg_' + name, r.data.createdAccount.oneTimePassword)).status,
      204,
    );
    assert.equal(
      (
        await c.post('/account/password', {
          currentPassword: r.data.createdAccount.oneTimePassword,
          newPassword: password,
        })
      ).status,
      204,
    );
    assert.equal((await c.login('__msg_' + name, password)).status, 204);
    return {
      c,
      user: r.data.createdAccount.userId,
      employee: r.data.employee.id,
      password,
      login: '__msg_' + name,
    };
  }
  const a = await person('Alpha'),
    b = await person('Beta'),
    c = await person('Gamma'),
    d = await person('Admin', 'ADMIN');
  assert.equal((await new Client().request('/chat/channels')).status, 401);
  assert.equal((await a.c.request('/chat/settings')).status, 403);
  assert.equal((await a.c.request('/chat/context')).data.canUseEcho, false);
  const bot = (await d.c.request('/chat/contacts?q=test')).data.find((x) => x.echo);
  assert.ok(bot);
  assert.ok(!(await a.c.request('/chat/contacts?q=test')).data.some((x) => x.echo));
  assert.equal((await a.c.post('/chat/direct', { userId: bot.id })).status, 404);
  assert.equal(
    (await a.c.post('/chat/groups', { name: '__msg_bot_group', memberIds: [bot.id] })).status,
    400,
  );
  const concurrent = await Promise.all([
    a.c.post('/chat/direct', { userId: b.user }),
    b.c.post('/chat/direct', { userId: a.user }),
  ]);
  assert.ok(concurrent.every((x) => x.status === 200));
  assert.equal(concurrent[0].data.id, concurrent[1].data.id);
  const dm = concurrent[0].data.id;
  assert.equal((await c.c.request('/chat/channels/' + dm)).status, 404);
  assert.equal((await d.c.request('/chat/channels/' + dm)).status, 404);
  assert.equal((await send(a.c, dm, 'CSRF', [], randomUUID(), false)).status, 403);
  const text = '  Zażółć gęślą jaźń 🚀\nDruga linia <script>bez wykonywania</script>  ';
  let r = await send(a.c, dm, text);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.body, text);
  assert.ok((await b.c.request('/chat/channels')).data.some((x) => x.id === dm && x.unread === 1));
  assert.equal((await a.c.request('/chat/channels')).data.length, 1);
  assert.equal((await send(a.c, dm, 'słowo '.repeat(501))).status, 400);
  assert.equal((await send(a.c, dm, 'x'.repeat(4001))).status, 400);
  assert.equal((await send(a.c, dm, '   ')).status, 400);
  assert.equal((await send(a.c, dm, 'słowo '.repeat(500))).status, 200);
  const nonce = randomUUID();
  const twice = await Promise.all([
    send(a.c, dm, 'Ponowione wysłanie', [], nonce),
    send(a.c, dm, 'Ponowione wysłanie', [], nonce),
  ]);
  assert.ok(twice.every((x) => x.status === 200));
  assert.equal(twice[0].data.id, twice[1].data.id);
  assert.equal((await send(a.c, dm, 'Inna treść', [], nonce)).status, 409);
  for (let i = 0; i < 53; i++) {
    assert.equal((await send(a.c, dm, 'Strona ' + i)).status, 200);
  }
  let page = (await b.c.request('/chat/channels/' + dm + '/messages')).data;
  assert.equal(page.items.length, 50);
  assert.equal(page.hasMore, true);
  const older = (await b.c.request('/chat/channels/' + dm + '/messages?before=' + page.items[0].id))
    .data;
  assert.ok(older.items.length > 0 && older.items.every((m) => m.id < page.items[0].id));
  assert.equal(
    (await b.c.post('/chat/channels/' + dm + '/read', { throughId: page.items.at(-1).id })).status,
    200,
  );
  assert.equal((await b.c.request('/chat/channels')).data.find((x) => x.id === dm).unread, 0);
  const group = (await a.c.post('/chat/groups', { name: '__msg_group', memberIds: [b.user] })).data
    .id;
  const beforeJoin = (await send(a.c, group, 'Przed dołączeniem')).data;
  let detail = (await a.c.request('/chat/channels/' + group)).data;
  assert.equal(
    (
      await b.c.post('/chat/channels/' + group + '/members', {
        name: 'Niedozwolone',
        memberIds: [c.user],
        expectedVersion: detail.version,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await a.c.post('/chat/channels/' + group + '/members', {
        name: '__msg_group',
        memberIds: [b.user, c.user],
        expectedVersion: detail.version,
      })
    ).status,
    200,
  );
  assert.deepEqual((await c.c.request('/chat/channels/' + group + '/messages')).data.items, []);
  assert.equal(
    (await c.c.post('/chat/messages/' + beforeJoin.id + '/bookmark', { saved: true })).status,
    404,
  );
  assert.equal(
    (
      await a.c.post('/chat/channels/' + group + '/members', {
        name: '__msg_group',
        memberIds: [b.user],
        expectedVersion: detail.version,
      })
    ).status,
    409,
  );
  const groupMessage = (await send(b.c, group, 'Po dołączeniu')).data;
  assert.ok(
    (await c.c.request('/chat/channels/' + group + '/messages')).data.items.some(
      (m) => m.id === groupMessage.id,
    ),
  );
  assert.equal((await c.c.post('/chat/channels/' + group + '/leave')).status, 200);
  assert.equal((await send(c.c, group, 'Nie wolno')).status, 404);
  // Exact 10 MiB file limit, byte-preserving administrator-only echo and downloads.
  const echo = (await d.c.post('/chat/direct', { userId: bot.id })).data.id,
    bytes = new Uint8Array(10 * 1024 * 1024);
  bytes[0] = 123;
  bytes[bytes.length - 1] = 249;
  const digest = createHash('sha256').update(bytes).digest('hex');
  const echoNonce = randomUUID();
  r = await send(d.c, echo, text, [{ name: 'próba.bin', bytes }], echoNonce);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const sent = r.data;
  assert.equal(sent.attachments[0].sha256, digest);
  const echoRetry = await send(d.c, echo, text, [{ name: 'próba.bin', bytes }], echoNonce);
  assert.equal(echoRetry.status, 200);
  assert.equal(echoRetry.data.id, sent.id);
  page = (await d.c.request('/chat/channels/' + echo + '/messages')).data;
  assert.equal(page.items.length, 2);
  const reply = page.items.find((m) => m.senderId === bot.id);
  assert.equal(reply.body, text);
  assert.equal(reply.attachments[0].sha256, digest);
  let file = await download(d.c, reply.attachments[0].id);
  assert.equal(file.status, 200);
  assert.ok(file.headers.get('content-disposition').startsWith('attachment;'));
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(
    createHash('sha256')
      .update(new Uint8Array(await file.arrayBuffer()))
      .digest('hex'),
    digest,
  );
  assert.equal((await download(a.c, reply.attachments[0].id)).status, 404);
  assert.equal(
    (
      await send(d.c, echo, 'Za duży', [
        { name: 'duzy.bin', bytes: new Uint8Array(10 * 1024 * 1024 + 1) },
      ])
    ).status,
    413,
  );
  assert.equal(
    (
      await send(
        a.c,
        dm,
        'Za wiele',
        Array.from({ length: 6 }, () => ({ name: 'x.txt', bytes: new Uint8Array([1]) })),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await send(a.c, dm, '', [
        { name: 'plik.txt', bytes: new TextEncoder().encode('Sam załącznik') },
      ])
    ).status,
    200,
  );
  // Losing the technical administrator role revokes echo and its attachments immediately.
  assert.equal(
    (
      await root.post('/employees/' + d.employee + '/account/access', {
        role: 'EMPLOYEE',
        deniedPermissions: [],
      })
    ).status,
    204,
  );
  assert.equal((await d.c.request('/auth/me')).status, 401);
  d.c = new Client();
  assert.equal((await d.c.login(d.login, d.password)).status, 204);
  assert.equal((await d.c.request('/chat/context')).data.canUseEcho, false);
  assert.equal((await d.c.request('/chat/channels/' + echo)).status, 404);
  assert.equal((await download(d.c, reply.attachments[0].id)).status, 404);
  assert.equal(
    (
      await root.post('/employees/' + d.employee + '/account/access', {
        role: 'ADMIN',
        deniedPermissions: [],
      })
    ).status,
    204,
  );
  assert.equal((await d.c.request('/auth/me')).status, 401);
  d.c = new Client();
  assert.equal((await d.c.login(d.login, d.password)).status, 204);
  // Retention is configurable and only bookmarks preserve old data and files.
  let cfg = (await root.request('/chat/settings')).data;
  assert.equal(
    (await root.post('/chat/settings', { retentionDays: 90, expectedVersion: cfg.version })).status,
    200,
  );
  assert.equal(
    (await root.post('/chat/settings', { retentionDays: 91, expectedVersion: cfg.version })).status,
    409,
  );
  cfg = (await root.request('/chat/settings')).data;
  assert.equal(
    (await root.post('/chat/settings', { retentionDays: 30, expectedVersion: cfg.version })).status,
    400,
  );
  assert.equal(
    (
      await root.post('/chat/settings', {
        retentionDays: 30,
        expectedVersion: cfg.version,
        acknowledgeShorterRetention: true,
      })
    ).status,
    200,
  );
  assert.equal(
    (await d.c.post('/chat/messages/' + sent.id + '/bookmark', { saved: true })).status,
    200,
  );
  assert.equal(
    (await a.c.post('/chat/messages/' + sent.id + '/bookmark', { saved: true })).status,
    404,
  );
  const blobId = sql(
    `SELECT CONVERT(varchar(36),blob_id) FROM messaging.attachments WHERE id='${sent.attachments[0].id}'`,
  );
  assert.match(blobId, /^[a-f0-9-]{36}$/i);
  sql(
    `UPDATE messaging.messages SET created_at=DATEADD(day,-40,SYSUTCDATETIME()) WHERE channel_id=${echo};UPDATE messaging.channels SET last_activity_at=DATEADD(day,-40,SYSUTCDATETIME()) WHERE id=${echo};`,
  );
  assert.ok((await d.c.request('/chat/bookmarks')).data.some((m) => m.id === sent.id));
  assert.ok((await d.c.request('/chat/channels')).data.some((x) => x.id === echo));
  assert.equal((await download(d.c, sent.attachments[0].id)).status, 200);
  await sleep(2200);
  assert.equal(
    Number(sql(`SELECT COUNT(*) FROM messaging.messages WHERE id=${reply.id}`)),
    0,
    'Scheduled retention should remove unbookmarked echo',
  );
  assert.equal(
    Number(sql(`SELECT COUNT(*) FROM messaging.file_blobs WHERE id='${blobId}'`)),
    1,
    'Shared file remains while bookmarked message refers to it',
  );
  assert.equal(
    (await d.c.post('/chat/messages/' + sent.id + '/bookmark', { saved: false })).status,
    200,
  );
  assert.equal((await download(d.c, sent.attachments[0].id)).status, 404);
  assert.ok(!(await d.c.request('/chat/channels')).data.some((x) => x.id === echo));
  for (
    let i = 0;
    i < 20 && Number(sql(`SELECT COUNT(*) FROM messaging.file_blobs WHERE id='${blobId}'`)) > 0;
    i++
  ) {
    await sleep(500);
  }
  assert.equal(Number(sql(`SELECT COUNT(*) FROM messaging.messages WHERE id=${sent.id}`)), 0);
  assert.equal(Number(sql(`SELECT COUNT(*) FROM messaging.file_blobs WHERE id='${blobId}'`)), 0);
  execFileSync('docker', [
    'exec',
    backendContainer,
    'sh',
    '-c',
    'test ! -e /app/uploads/chat/' + blobId.toLowerCase(),
  ]);
  console.log(
    'PASS: participant-only DM/groups (including admin privacy), echo restrictions and exact Unicode/file round-trip, 500 words/4000 chars, 10 MiB and five-file limits, CSRF, concurrent DM and idempotent sends, pagination/unread, group ownership and join-history boundary, bookmarks, retention settings/concurrency, scheduled physical expiry and shared-file garbage collection.',
  );
} finally {
  sql(`UPDATE messaging.settings SET retention_days=${originalDays} WHERE id=1;`);
  cleanup();
}
