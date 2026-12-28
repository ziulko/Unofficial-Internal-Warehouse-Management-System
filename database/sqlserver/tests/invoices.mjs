// Isolated backend 18080 and uiwms_schema_test only.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { Client, sql } from './http-client.mjs';
import { pdfFixture } from './pdf-fixture.mjs';
/**
 * Sprzątam zasoby należące do wykonywanej operacji lub testu.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function cleanup() {
  sql(
    `BEGIN TRANSACTION;DECLARE @d TABLE(id bigint);INSERT @d SELECT id FROM billing.invoice_documents WHERE title LIKE 'BILL[_]%';DECLARE @u TABLE(id bigint);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__bill[_]%';DECLARE @e TABLE(id bigint);INSERT @e SELECT employee_id FROM iam.users WHERE id IN(SELECT id FROM @u);DELETE audit.events WHERE(actor_user_id IN(SELECT id FROM @u)) OR(entity_type='invoice_document' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @d));DELETE billing.invoice_documents WHERE id IN(SELECT id FROM @d);DELETE hr.employee_changes WHERE employee_id IN(SELECT id FROM @e);DELETE iam.user_permission_overrides WHERE user_id IN(SELECT id FROM @u);DELETE iam.user_roles WHERE user_id IN(SELECT id FROM @u);DELETE iam.credentials WHERE user_id IN(SELECT id FROM @u);DELETE iam.users WHERE id IN(SELECT id FROM @u);DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e));DELETE hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employee_departments WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employment_periods WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employees WHERE id IN(SELECT id FROM @e);COMMIT;`,
  );
}
/**
 * Wysyłam bezpośrednie żądanie HTTP z ciasteczkami klienta, zachowując dodatkowe opcje i nagłówki.
 * @param client klient testowego API
 * @param path ścieżka pliku lub adres zasobu
 * @param options opcje wywołania
 * @returns Promise<Response> pozwalający sprawdzić status, nagłówki i zawartość faktury
 */
async function raw(client, path, options = {}) {
  return fetch('http://localhost:18080/api/v1' + path, {
    ...options,
    headers: {
      Cookie: [...client.cookies].map(([k, v]) => k + '=' + v).join('; '),
      ...options.headers,
    },
  });
}
/**
 * Sprawdzam przesłany plik i zapisuję go z metadanymi wymaganymi przez moduł.
 * @param client klient testowego API
 * @param dept identyfikator lub dane działu
 * Dane wejściowe: pola bytes, pdfFixture, filename, invoice, pdf, title, BILL_document, requestId, randomUUID, csrf.
 * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
 */
async function upload(
  client,
  dept,
  {
    bytes = pdfFixture(),
    filename = 'invoice.pdf',
    title = 'BILL_document',
    requestId = randomUUID(),
    csrf = true,
  } = {},
) {
  const body = new FormData();
  body.set('departmentId', String(dept));
  body.set('requestId', requestId);
  body.set('title', title);
  body.set('file', new Blob([bytes], { type: 'application/pdf' }), filename);
  const token = await client.request('/auth/csrf');
  const response = await raw(client, '/invoices', {
    method: 'POST',
    headers: csrf ? { [token.data.headerName]: token.data.token } : {},
    body,
  });
  let data;
  try {
    data = await response.json();
  } catch {}
  return { status: response.status, data };
}
let originalPools, policyDept;
try {
  cleanup();
  const admin = new Client();
  assert.equal((await admin.login()).status, 204);
  const opts = (await admin.request('/employees/options')).data,
    dept = opts.departments.find((d) => d.name === 'Magazyn').id,
    accounting = opts.departments.find((d) => d.name === 'Księgowość').id;
  /**
   * Przygotowuję osobę do operacji scenariusza testowego.
   * @param name nazwa elementu
   * @param departmentId identyfikator działu
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  async function person(name, departmentId) {
    const created = await admin.post('/employees', {
      firstName: 'Test',
      lastName: name,
      departmentId,
      hiredOn: '2026-10-01',
      contractTypeId: opts.contractTypes[0].id,
      contractNumber: '__bill_' + name,
      validFrom: '2026-10-01',
      account: { username: '__bill_' + name, role: 'EMPLOYEE' },
    });
    assert.equal(created.status, 201);
    const client = new Client(),
      pwd = randomBytes(20).toString('base64url') + '!Aa1';
    assert.equal(
      (await client.login('__bill_' + name, created.data.createdAccount.oneTimePassword)).status,
      204,
    );
    assert.equal(
      (
        await client.post('/account/password', {
          currentPassword: created.data.createdAccount.oneTimePassword,
          newPassword: pwd,
        })
      ).status,
      204,
    );
    assert.equal((await client.login('__bill_' + name, pwd)).status, 204);
    return { client, id: created.data.createdAccount.userId };
  }
  const governance = (await admin.request('/governance')).data;
  policyDept = dept;
  originalPools = governance.pools.filter(
    (p) => p.departmentId === dept && ['invoices.read', 'invoices.manage'].includes(p.code),
  );
  assert.equal(
    (
      await admin.post('/governance/pools/' + dept, {
        expectedRevision: governance.departments.find((d) => d.id === dept).revision,
        entries: [
          { code: 'invoices.read', enabled: true, delegateToHeads: false },
          { code: 'invoices.manage', enabled: true, delegateToHeads: false },
        ],
      })
    ).status,
    200,
  );
  const reader = await person('Czytelnik', dept),
    foreign = await person('Obcy', accounting);
  sql(
    `INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,department_id,assigned_by) SELECT ${reader.id},'invoices.read','ALLOW',N'Test',${dept},id FROM iam.users WHERE username='admin';`,
  );
  assert.equal((await new Client().request('/invoices/context')).status, 401);
  const context = (await reader.client.request('/invoices/context')).data;
  assert.equal(context.departments.length, 1);
  assert.equal(context.departments[0].canUpload, false);
  assert.equal((await foreign.client.request('/invoices?departmentId=' + dept)).status, 403);
  assert.equal((await upload(reader.client, dept)).status, 403);
  assert.equal((await upload(admin, dept, { csrf: false })).status, 403);
  for (const [bytes, filename] of [
    [Buffer.from('pretending to be PDF'), 'fake.pdf'],
    [pdfFixture(), 'wrong.html'],
    [Buffer.from('%PDF-1.7\nnot a document\n%%EOF'), 'fake.pdf'],
    [pdfFixture({ script: true }), 'script.pdf'],
    [Buffer.alloc(0), 'empty.pdf'],
    [pdfFixture().subarray(0, 200), 'truncated.pdf'],
  ]) {
    assert.equal(
      (await upload(admin, dept, { bytes, filename })).status,
      bytes.length === 0 ? 413 : 400,
      filename,
    );
  }
  assert.equal(
    (await upload(admin, dept, { bytes: Buffer.alloc(10 * 1024 * 1024 + 1) })).status,
    413,
  );
  const requestId = randomUUID(),
    created = await upload(admin, dept, { requestId });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const id = created.data.id;
  assert.equal((await upload(admin, dept, { requestId })).data.id, id);
  assert.equal((await upload(admin, dept, { requestId, title: 'BILL_changed' })).status, 409);
  assert.equal((await upload(admin, dept)).status, 409);
  const response = await raw(reader.client, '/invoices/' + id + '/pdf');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.match(response.headers.get('cache-control'), /no-store/);
  const downloaded = Buffer.from(await response.arrayBuffer());
  assert.equal(
    createHash('sha256').update(downloaded).digest('hex'),
    createHash('sha256').update(pdfFixture()).digest('hex'),
  );
  assert.ok(downloaded.equals(pdfFixture()));
  assert.equal((await raw(foreign.client, '/invoices/' + id + '/pdf')).status, 403);
  assert.equal(
    (await reader.client.request('/invoices?departmentId=' + dept + '&q=BILL_')).data.total,
    1,
  );
  const races = await Promise.all([
    upload(admin, dept, { bytes: pdfFixture({ label: 'CONCURRENT TEST' }), title: 'BILL_race' }),
    upload(admin, dept, { bytes: pdfFixture({ label: 'CONCURRENT TEST' }), title: 'BILL_race' }),
  ]);
  assert.deepEqual(races.map((r) => r.status).sort(), [200, 409], JSON.stringify(races));
  sql(
    `UPDATE iam.user_permission_overrides SET effect='DENY' WHERE user_id=${reader.id} AND permission_code='invoices.read'`,
  );
  assert.equal((await raw(reader.client, '/invoices/' + id + '/pdf')).status, 403);
  console.log(
    'PASS: invoice PDF structure, spoof/truncated/script/empty/size rejection, CSRF, department scope/read-only access, exact binary/hash, safe headers, list search, duplicate/race/idempotency and immediate permission revocation.',
  );
} finally {
  cleanup();
  if (originalPools && policyDept) {
    sql(
      `BEGIN TRANSACTION;DELETE org.department_permission_pool WHERE department_id=${policyDept} AND permission_code IN('invoices.read','invoices.manage');${originalPools.map((p) => `INSERT org.department_permission_pool(department_id,permission_code,is_enabled,delegate_to_heads) VALUES(${policyDept},'${p.code}',${p.enabled ? 1 : 0},${p.delegateToHeads ? 1 : 0});`).join('')}COMMIT;`,
    );
  }
}
