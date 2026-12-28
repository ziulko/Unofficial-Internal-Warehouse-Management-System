// Screenshot fixtures only. Uses the fixed isolated backend/database, never the main application.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client, sql } from './http-client.mjs';
assert.equal(process.argv[2], 'prepare');
const admin = new Client(),
  worker = new Client();
for (const [c, name] of [
  [admin, 'admin'],
  [worker, 'worker'],
]) {
  assert.equal((await c.login('__ui_preview_' + name, 'PreviewOnly!Warehouse2026')).status, 204);
}
const am = (await admin.request('/auth/me')).data,
  wm = (await worker.request('/auth/me')).data;
const ctx = (await admin.request('/inventory/context')).data,
  loc = ctx.locations.find((l) => l.canReceive).id,
  pcs = ctx.units.find((u) => u.code === 'PCS').id,
  /**
   * Wyszukuję definicję atrybutu produktu po kodzie w wczytanym katalogu.
   * @param code kod elementu lub wynik operacji
   * @returns identyfikator znalezionej definicji atrybutu
   */
  attr = (code) => ctx.definitions.find((d) => d.code === code).id,
  /**
   * Wyszukuję kategorię produktu po kodzie w wczytanym katalogu.
   * @param code kod elementu lub wynik operacji
   * @returns identyfikator znalezionej kategorii
   */
  category = (code) => ctx.categories.find((c) => c.code === code).id;
for (const [sku, name, qty, color] of [
  ['green', 'Płyta GK zielona 12,5 mm', '80', 'Zielona'],
  ['red', 'Płyta GK czerwona 12,5 mm', '60', 'Czerwona'],
  ['white', 'Płyta GK biała 12,5 mm', '120', 'Biała'],
  ['screw', 'Wkręty do drewna 3,5 x 45 mm', '2400', null],
]) {
  const attributes = color
    ? [
        { attributeId: attr('COLOR'), textValue: color },
        { attributeId: attr('THICKNESS_MM'), numberValue: '12.5' },
        { attributeId: attr('WIDTH_MM'), numberValue: '1200' },
        { attributeId: attr('LENGTH_MM'), numberValue: '2600' },
      ]
    : [
        { attributeId: attr('PURPOSE'), textValue: 'Drewno / płyty GK' },
        { attributeId: attr('COLOR'), textValue: 'Czarny' },
        { attributeId: attr('COATING'), textValue: 'Fosfatowany' },
        { attributeId: attr('DIAMETER_MM'), numberValue: '3.5' },
        { attributeId: attr('LENGTH_MM'), numberValue: '45' },
      ];
  const r = await admin.post('/inventory/products', {
    sku: '__ui_inv_' + sku,
    name,
    family: color ? 'Płyty gipsowo-kartonowe' : 'Wkręty',
    brand: 'Marka demonstracyjna',
    categoryId: category(color ? 'GK' : 'SCREWS'),
    baseUnitId: pcs,
    kind: 'MATERIAL',
    description: 'Dane demonstracyjne do README.',
    active: true,
    attributes,
    conversions: [],
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const received = await admin.post('/inventory/receipts', {
    requestId: randomUUID(),
    productId: r.data.id,
    locationId: loc,
    quantity: qty,
    reference: 'Dostawa demonstracyjna',
    assets: [],
  });
  assert.equal(received.status, 200, JSON.stringify(received.data));
}
const dm = (await admin.post('/chat/direct', { userId: wm.id })).data.id;
/**
 * Wysyłam wiadomość do demonstracyjnej rozmowy prywatnej i sprawdzam powodzenie żądania.
 * @param c przetwarzany wpis lub klient
 * @param body treść żądania
 * @returns Promise z danymi zapisanej wiadomości
 */
async function send(c, body) {
  const f = new FormData();
  f.append(
    'payload',
    new Blob([JSON.stringify({ body, clientId: randomUUID() })], { type: 'application/json' }),
  );
  const token = (await c.request('/auth/csrf')).data;
  const r = await c.request('/chat/channels/' + dm + '/messages', {
    method: 'POST',
    headers: { [token.headerName]: token.token },
    body: f,
  });
  assert.equal(r.status, 200);
  return r.data;
}
await send(
  worker,
  'Cześć! Przyjechała dostawa płyt GK. Potwierdziłem ilości i odłożyłem materiały w strefie ogólnej.',
);
const saved = await send(
  admin,
  'Dziękuję za informację. Na jutrzejszej odprawie ustalimy kolejność wydań na budowę.',
);
assert.equal(
  (await admin.post('/chat/messages/' + saved.id + '/bookmark', { saved: true })).status,
  200,
);
await send(worker, 'Jasne. Przygotuję zestawienie materiałów i zgłoszę brakujące produkty.');
const dept =
  ctx.warehouses[0].departmentId ||
  Number(sql("SELECT id FROM org.departments WHERE code='WAREHOUSE'"));
sql(
  `INSERT iam.user_roles(user_id,role_id,department_id) SELECT ${am.id},id,${dept} FROM iam.roles WHERE code='DEPARTMENT_HEAD' AND NOT EXISTS(SELECT 1 FROM iam.user_roles ur WHERE ur.user_id=${am.id} AND ur.role_id=iam.roles.id AND ur.department_id=${dept});`,
);
for (const [title, day, start, end, description] of [
  [
    'Planowanie dostaw',
    '2026-12-03',
    '09:00',
    '10:00',
    'Omawiamy kolejność dostaw, dostępność materiałów i podział obowiązków w zespole.',
  ],
  [
    'Odprawa magazynu',
    '2026-12-04',
    '10:30',
    '11:30',
    'Ustalamy wydania materiałów i zwroty narzędzi.',
  ],
  [
    'Przegląd stanów',
    '2026-12-04',
    '14:00',
    '15:00',
    'Sprawdzamy minima i przygotowujemy zamówienia uzupełniające.',
  ],
]) {
  const body = {
    departmentId: dept,
    title,
    description,
    location: 'Magazyn, sala odpraw',
    startsAt: day + 'T' + start + ':00',
    endsAt: day + 'T' + end + ':00',
    participantIds: [am.employeeId, wm.employeeId],
  };
  const preview = await admin.post('/calendar/preview', body);
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  const r = await admin.post('/calendar/events', { ...body, previewToken: preview.data.token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
}
console.log('Prepared synthetic products, stock, messages and calendar for README screenshots.');
