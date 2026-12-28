// Run only with an isolated backend, uiwms_schema_test and its own upload volume.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Client, sql, baseUrl, backendContainer } from './http-client.mjs';
/**
 * Odkładam dalszy krok testu o wskazaną liczbę milisekund.
 * @param ms czas oczekiwania w milisekundach
 * @returns Promise<void> rozwiązywany po upływie ms
 */
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * Obliczam sumę SHA-256 przekazanej zawartości.
 * @param bytes bajty dokumentu
 * @returns szesnastkowa suma SHA-256 zawartości
 */
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
/**
 * Ponawiam odczyt do spełnienia warunku albo przekroczenia limitu prób.
 * @param check funkcja sprawdzająca oczekiwany stan przy kolejnym odpytywaniu
 * @param label etykieta elementu
 * @returns Promise zakończenia operacji
 */
async function until(check, label) {
  for (let n = 0; n < 40; n++) {
    if (await check()) {
      return;
    }
    await pause(250);
  }
  assert.fail(label);
}
/**
 * Przygotowuję załącznik do wywołania testowego.
 * @param id identyfikator zasobu objętego operacją scenariusza testowego
 * @param bytes bajty dokumentu
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function file(id, bytes) {
  assert.match(id, /^[a-f0-9-]{36}$/i);
  execFileSync(
    'docker',
    ['exec', '-i', backendContainer, 'sh', '-c', 'cat > /app/uploads/chat/' + id.toLowerCase()],
    { input: bytes },
  );
}
/**
 * Sprawdzam obecność pliku UUID w katalogu załączników kontenera backendu.
 * @param id identyfikator zasobu objętego operacją scenariusza testowego
 * @returns true po udanym test -f; false po błędzie polecenia, również gdy pliku nie ma
 */
function exists(id) {
  assert.match(id, /^[a-f0-9-]{36}$/i);
  try {
    execFileSync('docker', [
      'exec',
      backendContainer,
      'sh',
      '-c',
      'test -f /app/uploads/chat/' + id.toLowerCase(),
    ]);
    return true;
  } catch {
    return false;
  }
}
/**
 * Listuję fizyczne pliki katalogu załączników w kontenerze backendu.
 * Nie przyjmuję argumentów.
 * @returns Set nazw plików bez pustych wpisów
 */
function physicalIds() {
  return new Set(
    execFileSync('docker', ['exec', backendContainer, 'sh', '-c', 'ls -1 /app/uploads/chat'], {
      encoding: 'utf8',
    })
      .trim()
      .split(/\s+/)
      .filter(Boolean),
  );
}
/**
 * Odczytuję identyfikator współdzielonego pliku przypisanego do wskazanego załącznika.
 * @param attachment dane załącznika
 * @returns tekst UUID blob_id zapisany małymi literami
 */
const blob = (attachment) =>
  sql(
    `SELECT CONVERT(varchar(36),blob_id) FROM messaging.attachments WHERE id='${attachment}'`,
  ).toLowerCase();
/**
 * Zliczam rekordy współdzielonych plików o wskazanym SHA-256.
 * @param hash suma kontrolna danych
 * @returns liczba rekordów messaging.file_blobs pasujących do hasha
 */
const count = (hash) =>
  Number(sql(`SELECT COUNT(*) FROM messaging.file_blobs WHERE sha256='${hash}'`));
/**
 * Wysyłam wiadomość i pliki jako multipart z CSRF oraz identyfikatorem ponowienia clientId.
 * @param client klient testowego API
 * @param channel identyfikator rozmowy
 * @param uploads wybrane załączniki
 * @param body treść żądania
 * @param clientId identyfikator elementu po stronie interfejsu
 * @returns Promise z odpowiedzią klienta testowego, obejmującą status i dane
 */
async function send(client, channel, uploads, body = '', clientId = randomUUID()) {
  const csrf = (await client.request('/auth/csrf')).data;
  const form = new FormData();
  form.append(
    'payload',
    new Blob([JSON.stringify({ body, clientId })], { type: 'application/json' }),
  );
  for (const upload of uploads) {
    form.append(
      'files',
      new Blob([upload.bytes], { type: upload.type || 'application/octet-stream' }),
      upload.name,
    );
  }
  return client.request('/chat/channels/' + channel + '/messages', {
    method: 'POST',
    headers: { [csrf.headerName]: csrf.token },
    body: form,
  });
}
/**
 * Pobieram załącznik przez HTTP z ciasteczkami wskazanego klienta testowego.
 * @param client klient testowego API
 * @param attachment dane załącznika
 * @returns Promise<Response> z pełną odpowiedzią, aby test mógł sprawdzić status i bajty pliku
 */
async function download(client, attachment) {
  return fetch(baseUrl + '/api/v1/chat/attachments/' + attachment, {
    headers: { Cookie: [...client.cookies].map(([k, v]) => k + '=' + v).join('; ') },
  });
}
const users = [];
/**
 * Sprzątam zasoby należące do wykonywanej operacji lub testu.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function cleanup() {
  sql(
    `IF OBJECT_ID('messaging.tr_dedup_test_failure','TR') IS NOT NULL DROP TRIGGER messaging.tr_dedup_test_failure;`,
  );
  if (!users.length) {
    return;
  }
  const ids = users.map((u) => u.id).join(','),
    employees = users.map((u) => u.employee).join(',');
  sql(`BEGIN TRANSACTION;
 DECLARE @channels TABLE(id bigint);INSERT @channels SELECT channel_id FROM messaging.channel_members WHERE user_id IN(${ids});
 DELETE messaging.messages WHERE channel_id IN(SELECT id FROM @channels);DELETE messaging.channel_members WHERE channel_id IN(SELECT id FROM @channels);DELETE messaging.channels WHERE id IN(SELECT id FROM @channels);
 DELETE hr.employee_changes WHERE employee_id IN(${employees}) OR actor_user_id IN(${ids});DELETE audit.events WHERE actor_user_id IN(${ids}) OR(entity_type='employee' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM hr.employees WHERE id IN(${employees})));
 DELETE iam.user_permission_overrides WHERE user_id IN(${ids});DELETE iam.user_roles WHERE user_id IN(${ids});DELETE iam.credentials WHERE user_id IN(${ids});DELETE iam.users WHERE id IN(${ids});
 DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(${employees}));DELETE hr.employment_contracts WHERE employee_id IN(${employees});DELETE hr.employee_departments WHERE employee_id IN(${employees});DELETE hr.employment_periods WHERE employee_id IN(${employees});DELETE hr.employees WHERE id IN(${employees});COMMIT;`);
}
try {
  const root = new Client();
  assert.equal((await root.login()).status, 204);
  const options = (await root.request('/employees/options')).data;
  for (const name of ['Alpha', 'Beta', 'Gamma', 'Delta']) {
    const username = '__dedup_' + name + '_' + randomBytes(4).toString('hex');
    const response = await root.post('/employees', {
      firstName: 'Dedup',
      lastName: name,
      departmentId: options.departments.find((d) => d.name === 'Magazyn').id,
      hiredOn: '2026-10-01',
      contractTypeId: options.contractTypes[0].id,
      contractNumber: username,
      validFrom: '2026-10-01',
      account: { username, role: 'EMPLOYEE' },
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const item = {
      id: response.data.createdAccount.userId,
      employee: response.data.employee.id,
      c: new Client(),
    };
    users.push(item);
    const old = response.data.createdAccount.oneTimePassword,
      password = randomBytes(24).toString('base64url');
    assert.equal((await item.c.login(username, old)).status, 204);
    assert.equal(
      (await item.c.post('/account/password', { currentPassword: old, newPassword: password }))
        .status,
      204,
    );
    assert.equal((await item.c.login(username, password)).status, 204);
  }
  const [a, b, c, d] = users;
  const ab = (await a.c.post('/chat/direct', { userId: b.id })).data.id,
    cd = (await c.c.post('/chat/direct', { userId: d.id })).data.id;
  const bytes = randomBytes(4096),
    upload = { name: 'original.bin', bytes };
  const first = await send(a.c, ab, [upload]);
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const second = await send(c.c, cd, [{ name: 'renamed.pdf', bytes, type: 'application/pdf' }]);
  assert.equal(second.status, 200, JSON.stringify(second.data));
  const originalId = blob(first.data.attachments[0].id);
  assert.equal(blob(second.data.attachments[0].id), originalId);
  assert.equal(count(sha(bytes)), 1);
  assert.notEqual(first.data.attachments[0].id, second.data.attachments[0].id);
  assert.equal(first.data.attachments[0].filename, 'original.bin');
  assert.equal(second.data.attachments[0].filename, 'renamed.pdf');
  assert.equal((await download(c.c, first.data.attachments[0].id)).status, 404);
  assert.equal((await download(root, first.data.attachments[0].id)).status, 404);
  const downloaded = await download(d.c, second.data.attachments[0].id);
  assert.equal(downloaded.status, 200);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), bytes);
  assert.match(downloaded.headers.get('content-disposition'), /renamed.pdf/);
  const different = Buffer.from(bytes);
  different[0] ^= 1;
  const third = await send(a.c, ab, [{ name: 'original.bin', bytes: different }]);
  assert.equal(third.status, 200);
  assert.notEqual(blob(third.data.attachments[0].id), originalId);
  const nonce = randomUUID();
  const twice = await Promise.all([
    send(a.c, ab, [upload], 'repeat', nonce),
    send(a.c, ab, [upload], 'repeat', nonce),
  ]);
  assert.ok(twice.every((r) => r.status === 200));
  assert.equal(twice[0].data.id, twice[1].data.id);
  assert.equal(count(sha(bytes)), 1);
  const duplicated = await send(a.c, ab, [upload, { name: 'another-name.bin', bytes }]);
  assert.equal(duplicated.status, 200);
  assert.equal(blob(duplicated.data.attachments[0].id), blob(duplicated.data.attachments[1].id));
  console.log(
    'PASS: renamed files/MIME, full byte round-trip, separate permissions/names, same-size differences, retries and duplicate parts.',
  );

  const raceBytes = randomBytes(1024),
    race = await Promise.all([
      send(a.c, ab, [{ name: 'one.bin', bytes: raceBytes }]),
      send(c.c, cd, [{ name: 'two.bin', bytes: raceBytes }]),
    ]);
  assert.ok(
    race.every((r) => r.status === 200),
    JSON.stringify(race),
  );
  assert.equal(blob(race[0].data.attachments[0].id), blob(race[1].data.attachments[0].id));
  assert.equal(count(sha(raceBytes)), 1);
  const x = randomBytes(133),
    y = randomBytes(177);
  const reversed = await Promise.all([
    send(a.c, ab, [
      { name: 'x', bytes: x },
      { name: 'y', bytes: y },
    ]),
    send(c.c, cd, [
      { name: 'y', bytes: y },
      { name: 'x', bytes: x },
    ]),
  ]);
  assert.ok(
    reversed.every((r) => r.status === 200),
    JSON.stringify(reversed),
  );
  assert.equal(count(sha(x)), 1);
  assert.equal(count(sha(y)), 1);
  console.log('PASS: cross-conversation concurrent uploads and reversed multi-file lock ordering.');

  // An existing pre-V34 attachment can be adopted only after comparing disk bytes.
  const legacyBytes = randomBytes(231),
    legacyId = randomUUID();
  file(legacyId, legacyBytes);
  sql(
    `INSERT messaging.file_blobs(id,byte_size,sha256) VALUES('${legacyId}',${legacyBytes.length},'${sha(legacyBytes).toUpperCase()}');INSERT messaging.attachments(id,message_id,blob_id,filename) VALUES('${randomUUID()}',${first.data.id},'${legacyId}','legacy.bin');`,
  );
  const adopted = await send(c.c, cd, [{ name: 'adopted.bin', bytes: legacyBytes }]);
  assert.equal(adopted.status, 200);
  assert.equal(blob(adopted.data.attachments[0].id), legacyId);
  assert.equal(count(sha(legacyBytes)), 1);
  assert.equal(
    (await send(c.c, cd, [{ name: 'legacy-again.bin', bytes: legacyBytes }])).status,
    200,
  );
  const forgedBytes = randomBytes(245),
    forgedId = randomUUID(),
    wrong = Buffer.from(forgedBytes);
  wrong[0] ^= 1;
  file(forgedId, wrong);
  sql(
    `INSERT messaging.file_blobs(id,byte_size,sha256) VALUES('${forgedId}',${forgedBytes.length},'${sha(forgedBytes)}');INSERT messaging.attachments(id,message_id,blob_id,filename) VALUES('${randomUUID()}',${first.data.id},'${forgedId}','forged.bin');`,
  );
  const verified = await send(c.c, cd, [{ name: 'verified.bin', bytes: forgedBytes }]);
  assert.equal(verified.status, 200);
  assert.notEqual(blob(verified.data.attachments[0].id), forgedId);
  // A damaged canonical file fails closed; neither bytes nor pointers are overwritten.
  file(originalId, different);
  try {
    const id = randomUUID(),
      rejected = await send(a.c, ab, [upload], '', id);
    assert.equal(rejected.status, 503);
    assert.equal(
      Number(sql(`SELECT COUNT(*) FROM messaging.messages WHERE client_nonce='${id}'`)),
      0,
    );
    assert.equal(count(sha(bytes)), 1);
  } finally {
    file(originalId, bytes);
  }
  console.log(
    'PASS: verified legacy adoption, forged metadata rejection and damaged canonical content fail closed.',
  );

  sql(
    `EXEC(N'CREATE TRIGGER messaging.tr_dedup_test_failure ON messaging.attachments AFTER INSERT AS BEGIN IF EXISTS(SELECT 1 FROM inserted i JOIN messaging.messages m ON m.id=i.message_id WHERE m.body=''__dedup_fail'') THROW 53900,''Intentional isolated rollback test'',1;END;');`,
  );
  const rollbackBytes = randomBytes(201),
    rollbackNonce = randomUUID(),
    beforeRollback = physicalIds();
  try {
    const rejected = await send(
      a.c,
      ab,
      [upload, { name: 'new.bin', bytes: rollbackBytes }],
      '__dedup_fail',
      rollbackNonce,
    );
    assert.equal(rejected.status, 500);
    assert.equal(count(sha(rollbackBytes)), 0);
    assert.ok(
      [...physicalIds()].every((id) => beforeRollback.has(id)),
      'Rollback left a new physical file',
    );
    assert.equal(
      Number(sql(`SELECT COUNT(*) FROM messaging.messages WHERE client_nonce='${rollbackNonce}'`)),
      0,
    );
    assert.ok(exists(originalId));
    assert.equal((await download(b.c, first.data.attachments[0].id)).status, 200);
  } finally {
    sql('DROP TRIGGER messaging.tr_dedup_test_failure;');
  }
  console.log(
    'PASS: transactional failure leaves no new blob/message and never deletes shared committed content.',
  );

  const retainedBytes = randomBytes(323),
    r1 = await send(a.c, ab, [{ name: 'expires.bin', bytes: retainedBytes }]),
    r2 = await send(c.c, cd, [{ name: 'saved.bin', bytes: retainedBytes }]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  const retainedId = blob(r1.data.attachments[0].id);
  assert.equal(
    (await c.c.post('/chat/messages/' + r2.data.id + '/bookmark', { saved: true })).status,
    200,
  );
  sql(
    `UPDATE messaging.messages SET created_at=DATEADD(day,-4000,SYSUTCDATETIME()) WHERE id IN(${r1.data.id},${r2.data.id});`,
  );
  await until(
    () => Number(sql(`SELECT COUNT(*) FROM messaging.messages WHERE id=${r1.data.id}`)) === 0,
    'Expired unbookmarked message should disappear',
  );
  assert.ok(exists(retainedId));
  assert.equal((await download(d.c, r2.data.attachments[0].id)).status, 200);
  assert.equal((await download(b.c, r1.data.attachments[0].id)).status, 404);
  assert.equal(
    (await c.c.post('/chat/messages/' + r2.data.id + '/bookmark', { saved: false })).status,
    200,
  );
  await until(
    () => count(sha(retainedBytes)) === 0 && !exists(retainedId),
    'Last unreferenced blob and physical file should disappear',
  );
  assert.equal(
    Number(
      sql(`SELECT COUNT(*) FROM messaging.file_contents WHERE sha256='${sha(retainedBytes)}'`),
    ),
    0,
  );
  // Race new references against scheduled collection of an orphaned canonical blob.
  for (let n = 0; n < 4; n++) {
    const content = randomBytes(256 + n),
      id = randomUUID();
    file(id, content);
    sql(
      `BEGIN TRANSACTION;INSERT messaging.file_blobs(id,byte_size,sha256) VALUES('${id}',${content.length},'${sha(content)}');INSERT messaging.file_contents(sha256,byte_size,blob_id) VALUES('${sha(content)}',${content.length},'${id}');COMMIT;`,
    );
    const r = await send(a.c, ab, [{ name: 'revived.bin', bytes: content }]);
    assert.equal(r.status, 200, JSON.stringify(r));
    await pause(600);
    const read = await download(b.c, r.data.attachments[0].id);
    assert.equal(read.status, 200);
    assert.deepEqual(Buffer.from(await read.arrayBuffer()), content);
    assert.equal(count(sha(content)), 1);
  }
  console.log(
    'PASS: bookmarks preserve shared files, last-reference removal deletes bytes and registry, and upload/collector races preserve live content.',
  );
} finally {
  cleanup();
}

await until(
  () => Number(sql('SELECT COUNT(*) FROM messaging.file_blobs')) === 0 && physicalIds().size === 0,
  'All isolated fixture blobs and files should be collected',
);
console.log('PASS: test cleanup leaves no blobs, canonical registrations or physical files.');
