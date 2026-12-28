// Explicit local demonstration data; never runs on startup or as a migration.
// node database/sqlserver/seed-inventory-demo.mjs --local-demo
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Client, config } from './tests/http-client.mjs';

assert.equal(process.argv[2], '--local-demo', 'Explicit --local-demo required');
const database = /databaseName=([^;]+)/i.exec(config.DATABASE_URL)?.[1];
assert.ok(database && /^[A-Za-z0-9_]+$/.test(database) && database !== 'uiwms_schema_test');
const base = 'http://localhost:8088',
  originalFetch = globalThis.fetch;
globalThis.fetch = (url, options) =>
  originalFetch(String(url).replace('http://localhost:18080', base), options);
const dir = new URL('../../.local/', import.meta.url);
mkdirSync(dir, { recursive: true });
const statePath = new URL('inventory-demo-state.json', dir);
const state = existsSync(statePath)
  ? JSON.parse(readFileSync(statePath, 'utf8'))
  : { database, base, products: {}, receipts: {}, createdAt: new Date().toISOString() };
assert.equal(state.database, database);
assert.equal(state.base, base);
/**
 * Zapisuję stan przykładowego magazynu do pliku tymczasowego i zastępuję nim docelowy plik stanu.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function save() {
  const temp = new URL('inventory-demo-state.tmp', dir);
  writeFileSync(temp, JSON.stringify(state, null, 2));
  renameSync(temp, statePath);
}
/**
 * Wykonuję SQL przez sqlcmd w kontenerze testowym, przekazując treść na standardowe wejście.
 * @param statement polecenie SQL
 * @returns tekst standardowego wyjścia bez zewnętrznych białych znaków; błąd procesu przerywa scenariusz
 */
function sql(statement) {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'sqlserver',
      'sh',
      '-c',
      `export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -h -1 -W -d ${database}`,
    ],
    {
      input: 'SET NOCOUNT ON; SET XACT_ABORT ON; SET QUOTED_IDENTIFIER ON; ' + statement,
      encoding: 'utf8',
    },
  ).trim();
}
const admin = new Client();
assert.equal((await admin.login()).status, 204, 'Administrator login failed');
/**
 * Pobieram dane przez klienta administratora i wymagam odpowiedzi HTTP 200.
 * @param path ścieżka pliku lub adres zasobu
 * @returns Promise z polem data odpowiedzi API
 */
async function get(path) {
  const r = await admin.request(path);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
/**
 * Wysyłam dane przez klienta administratora i wymagam odpowiedzi HTTP 200.
 * @param path ścieżka pliku lub adres zasobu
 * @param body treść żądania
 * @returns Promise z polem data odpowiedzi API
 */
async function post(path, body) {
  const r = await admin.post(path, body);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
try {
  const me = await get('/auth/me'),
    ctx = await get('/inventory/context'),
    cfg = await get('/governance'),
    oc = await get('/orders/context');
  const loc = ctx.locations.find((l) => l.code === 'GENERAL' && l.canReceive && l.canIssue);
  assert.ok(loc, 'Main storage location required');
  const dept = oc.departments.find((d) => d.id === loc.departmentId);
  assert.ok(dept);
  const testAccountIds = new Set(
    cfg.approvers
      .filter((a) => /^test\.pracownik\.ksiegowosc\.[ab]$/.test(a.username))
      .map((a) => a.id),
  );
  const rule = cfg.rules.find(
    (r) =>
      r.departmentId === dept.id &&
      r.active &&
      cfg.ruleApprovers.some((a) => a.ruleId === r.id && testAccountIds.has(a.userId)) &&
      cfg.categories.some((c) => c.id === r.categoryId && c.code.startsWith('TEST_')),
  );
  assert.ok(rule, 'Existing TEST purchasing rule with designated demo accountants required');
  const approver = cfg.ruleApprovers.find(
    (a) => a.ruleId === rule.id && testAccountIds.has(a.userId) && a.userId !== me.id,
  );
  assert.ok(approver);
  /**
   * Wyszukuję definicję atrybutu produktu po kodzie w wczytanym katalogu.
   * @param code kod elementu lub wynik operacji
   * @returns identyfikator znalezionej definicji atrybutu
   */
  const attr = (code) => {
    const a = ctx.definitions.find((d) => d.code === code);
    assert.ok(a, code);
    return a.id;
  };
  /**
   * Wyszukuję jednostkę miary po kodzie w wczytanym katalogu.
   * @param code kod elementu lub wynik operacji
   * @returns identyfikator znalezionej jednostki
   */
  const unit = (code) => {
    const u = ctx.units.find((u) => u.code === code);
    assert.ok(u, code);
    return u.id;
  };
  /**
   * Buduję tekstowy atrybut produktu z identyfikatorem definicji znalezionej po kodzie.
   * @param code kod elementu lub wynik operacji
   * @param value wartość wejściowa do sprawdzenia lub przekształcenia
   * @returns obiekt attributeId i textValue
   */
  const text = (code, value) => ({ attributeId: attr(code), textValue: value }),
    /**
     * Buduję liczbowy atrybut produktu, zapisując liczbę jako tekst w żądaniu.
     * @param code kod elementu lub wynik operacji
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia
     * @returns obiekt attributeId i numberValue
     */
    num = (code, value) => ({ attributeId: attr(code), numberValue: String(value) }),
    /**
     * Buduję atrybut logiczny o wartości true dla definicji znalezionej po kodzie.
     * @param code kod elementu lub wynik operacji
     * @returns obiekt attributeId i booleanValue równe true
     */
    yes = (code) => ({ attributeId: attr(code), booleanValue: true });
  const categories = {};
  for (const code of ['GK', 'SCREWS', 'CEMENT', 'TOOLS']) {
    const source = ctx.categories.find((c) => c.code === code);
    assert.ok(source);
    let category = ctx.categories.find((c) => c.code === 'DEMO_' + code);
    if (!category) {
      await post('/inventory/categories', {
        code: 'DEMO_' + code,
        name: 'DEMO — ' + source.name,
        purchasingCategoryId: rule.categoryId,
        attributeIds: ctx.categoryAttributes
          .filter((a) => a.categoryId === source.id)
          .map((a) => a.attributeId),
      });
      category = (await get('/inventory/context')).categories.find(
        (c) => c.code === 'DEMO_' + code,
      );
    }
    assert.equal(category.purchasingCategoryId, rule.categoryId);
    categories[code] = category.id;
  }
  const power = ctx.options.find(
    (o) => o.attributeId === attr('POWER_SOURCE') && o.label.includes('Akumulator'),
  );
  assert.ok(power);
  const specs = [];
  for (const [suffix, color, initial, ordered] of [
    ['GREEN', 'zielona', 20, 20],
    ['RED', 'czerwona', 15, 15],
    ['WHITE', 'biała', 25, 25],
  ]) {
    specs.push({
      sku: 'DEMO-GK-' + suffix,
      name: 'DEMO — Płyta GK ' + color + ' 12,5 × 1200 × 2600 mm',
      family: 'DEMO — Płyty GK',
      category: 'GK',
      attributes: [
        text('COLOR', color),
        num('THICKNESS_MM', 12.5),
        num('WIDTH_MM', 1200),
        num('LENGTH_MM', 2600),
      ],
      initial,
      ordered,
      price: '42.50',
    });
  }
  for (const [suffix, purpose, color, coating, diameter, length, initial] of [
    ['WOOD', 'Drewno / płyty GK', 'Czarny', 'Fosfatowany', 3.5, 45, 1000],
    ['METAL', 'Metal', 'Srebrny', 'Ocynkowany', 4.2, 19, 800],
  ]) {
    specs.push({
      sku: 'DEMO-SCREW-' + suffix,
      name: `DEMO — Wkręt do ${suffix === 'WOOD' ? 'drewna' : 'metalu'} ${diameter} × ${length} mm`,
      family: 'DEMO — Wkręty',
      category: 'SCREWS',
      attributes: [
        text('PURPOSE', purpose),
        text('COLOR', color),
        text('COATING', coating),
        num('DIAMETER_MM', diameter),
        num('LENGTH_MM', length),
      ],
      conversions: [{ unitId: unit('BOX'), baseQuantity: '1000' }],
      initial,
      ordered: 2,
      orderUnit: unit('BOX'),
      price: '65',
    });
  }
  specs.push({
    sku: 'DEMO-CEMENT-325',
    name: 'DEMO — Cement CEM II 32,5 R, worek 25 kg',
    family: 'DEMO — Cementy',
    category: 'CEMENT',
    baseUnit: unit('KG'),
    attributes: [text('CEMENT_CLASS', 'CEM II 32,5 R')],
    conversions: [{ unitId: unit('BAG'), baseQuantity: '25' }],
    initial: 250,
    ordered: 10,
    orderUnit: unit('BAG'),
    price: '24.90',
  });
  for (const [suffix, title, capacity, ordered, price] of [
    ['DRILL', 'Wkrętarka', 2, 2, '499'],
    ['HAMMER', 'Młotowiertarka', 4, 1, '899'],
  ]) {
    specs.push({
      sku: 'DEMO-TOOL-' + suffix,
      name: `DEMO — ${title} 18 V, 2 baterie ${capacity} Ah + ładowarka + walizka`,
      family: 'DEMO — Elektronarzędzia',
      category: 'TOOLS',
      kind: 'TOOL',
      attributes: [
        { attributeId: attr('POWER_SOURCE'), optionId: power.id },
        text('MODEL', 'DEMO ' + suffix + ' 18V'),
        text('BATTERY_SYSTEM', 'DEMO 18 V'),
        num('VOLTAGE', 18),
        num('BATTERY_CAPACITY', capacity),
        yes('BATTERY_INCLUDED'),
        num('BATTERY_COUNT', 2),
        yes('CHARGER_INCLUDED'),
        yes('OWN_PACKAGING'),
        text('PACKAGING_TYPE', 'Walizka transportowa'),
        text(
          'ACCESSORIES',
          suffix === 'DRILL'
            ? 'Zestaw bitów, uchwyt do paska'
            : 'Uchwyt boczny, ogranicznik głębokości, 3 wiertła',
        ),
      ],
      initial: 1,
      ordered,
      price,
    });
  }
  const total = specs.reduce((sum, s) => sum + s.ordered * Number(s.price), 0);
  assert.ok(rule.maxAmount == null || total <= Number(rule.maxAmount));
  // Save receipt UUIDs before sending: re-running never replenishes stock already consumed in tests.
  for (const s of specs) {
    let p = state.products[s.sku];
    if (!p) {
      const found = (await get('/inventory/products?q=' + encodeURIComponent(s.sku))).items.filter(
        (p) => p.sku === s.sku,
      );
      assert.ok(found.length <= 1);
      p =
        found[0] ??
        (await post('/inventory/products', {
          sku: s.sku,
          name: s.name,
          family: s.family,
          brand: 'Marka demonstracyjna',
          categoryId: categories[s.category],
          baseUnitId: s.baseUnit ?? unit('PCS'),
          kind: s.kind ?? 'MATERIAL',
          description:
            'Dane demonstracyjne do testowania przyjęć i wydań. Nie jest to rzeczywisty stan magazynu.',
          active: true,
          attributes: s.attributes,
          conversions: s.conversions ?? [],
        }));
      state.products[s.sku] = { id: p.id, name: s.name };
      save();
    }
    if (!state.receipts[s.sku]) {
      state.receipts[s.sku] = { requestId: randomUUID(), done: false };
      save();
    }
    const r = state.receipts[s.sku];
    if (!r.done) {
      await post('/inventory/receipts', {
        requestId: r.requestId,
        productId: p.id,
        locationId: loc.id,
        quantity: String(s.initial),
        reference: 'DEMO — stan początkowy do testów',
        assets:
          s.kind === 'TOOL'
            ? [
                {
                  tag: 'DEMO-' + s.sku.replace('DEMO-TOOL-', '') + '-001',
                  serialNumber: 'DEMO-SN-' + s.sku.replace('DEMO-TOOL-', '') + '-001',
                  accessoryNotes:
                    'Komplet: 2 baterie, ładowarka, walizka i akcesoria z karty produktu.',
                },
              ]
            : [],
      });
      r.done = true;
      save();
    }
  }
  if (!state.order) {
    // Recover a submitted demo order if execution stopped between HTTP response and local state write.
    const productIds = Object.values(state.products).map((p) => p.id);
    assert.ok(productIds.every(Number.isSafeInteger));
    const recovered = sql(
      `SELECT TOP(1) o.id FROM purchasing.orders o WHERE o.requested_by=${me.id} AND o.rule_id=${rule.id} AND (SELECT COUNT(*) FROM purchasing.order_lines l WHERE l.order_id=o.id)=${specs.length} AND NOT EXISTS(SELECT 1 FROM purchasing.order_lines l WHERE l.order_id=o.id AND(l.product_id IS NULL OR l.product_id NOT IN(${productIds.join(',')}))) ORDER BY o.id;`,
    );
    state.order = recovered
      ? { id: Number(recovered) }
      : await post('/orders', {
          departmentId: dept.id,
          categoryId: rule.categoryId,
          warehouseId: loc.warehouseId,
          lines: specs.map((s) => ({
            description: s.name,
            productId: state.products[s.sku].id,
            unitId: s.orderUnit ?? s.baseUnit ?? unit('PCS'),
            quantity: String(s.ordered),
            unitPrice: s.price,
          })),
        });
    save();
  }
  // Explicit synthetic decision, with provenance in both comment and audit; no credentials or permissions changed.
  // SQL trigger independently checks the designated accountant and prevents approval by the requester.
  sql(
    `BEGIN TRANSACTION;DECLARE @status varchar(20);SELECT @status=status FROM purchasing.orders WITH(UPDLOCK,HOLDLOCK) WHERE id=${state.order.id};IF @status='SUBMITTED' BEGIN INSERT purchasing.order_decisions(order_id,decided_by,decision,comment) VALUES(${state.order.id},${approver.userId},'APPROVE',N'DEMO: przykładowa decyzja wygenerowana przez administratora skryptem seed-inventory-demo; nie jest rzeczywistą decyzją księgowej.');UPDATE purchasing.orders SET status='APPROVED' WHERE id=${state.order.id};INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(${me.id},'demo.order.approve','order','${state.order.id}',N'{"source":"seed-inventory-demo","synthetic":true,"designatedDemoApproverId":${approver.userId}}');END;COMMIT;`,
  );
  const order = (await get('/orders')).find((o) => o.id === state.order.id);
  assert.ok(order);
  state.order.number = order.number;
  state.location = loc.name;
  state.warehouse = loc.warehouse;
  save();
  const stock = await get('/inventory/stock?locationId=' + loc.id),
    assets = await get('/inventory/assets?locationId=' + loc.id),
    receivable = await get('/inventory/receivable-orders?locationId=' + loc.id),
    detail = await get('/orders/' + order.id);
  assert.equal(detail.lines.length, specs.length);
  assert.equal(
    assets.filter((a) => ['DEMO-DRILL-001', 'DEMO-HAMMER-001'].includes(a.tag)).length,
    2,
  );
  if (order.status === 'APPROVED') {
    assert.ok(receivable.some((l) => l.orderId === order.id));
  }
  const lines = [
    '# Przykładowy magazyn — DEMO',
    '',
    `Aplikacja: ${base}. Magazyn: ${loc.warehouse}, lokalizacja: ${loc.name}.`,
    '',
    'Wszystkie produkty, ilości, ceny i decyzja zakupowa są demonstracyjne. SKU, kategorie oraz dokument stanu początkowego mają oznaczenie DEMO. Dane znajdują się w głównej lokalnej bazie, żeby można było testować interfejs.',
    '',
    '| SKU | Produkt | Stan początkowy | Zamówienie do przyjęcia |',
    '| --- | --- | --- | --- |',
    ...specs.map(
      (s) =>
        `| ${s.sku} | ${s.name} | ${s.initial} ${s.baseUnit ? 'kg' : 'szt.'} | ${s.ordered} ${s.orderUnit === unit('BOX') ? 'pudełka × 1000 szt.' : s.orderUnit === unit('BAG') ? 'worków × 25 kg' : 'szt.'} |`,
    ),
    '',
    `Zamówienie: **${order.number}** (ID ${order.id}), wartość ${total.toFixed(2)} PLN. Status po przygotowaniu: zatwierdzone; pozycje nieprzyjęte.`,
    '',
    '1. Magazyn → Stany: wybierz „Strefa ogólna” i wydaj np. 5 płyt albo 100 wkrętów. Cement wydaje się w kg (jeden worek = 25 kg).',
    '2. Magazyn → Narzędzia: dostępne DEMO-DRILL-001 i DEMO-HAMMER-001 można wydać aktualnie zatrudnionemu pracownikowi, a potem zwrócić.',
    '3. Magazyn → Przyjęcia: wybierz powyższe zamówienie i pozycję. Przyjmij np. 3 z 10 worków cementu; stan wzrośnie o 75 kg, a do przyjęcia zostanie 7 worków.',
    '4. Przy przyjmowaniu narzędzi wpisz nowe, unikalne numery, np. DEMO-DRILL-002 i DEMO-DRILL-003. Nie używaj numerów istniejących egzemplarzy.',
    '5. Historia pokazuje przyjęcia, wydania i zwroty. Samo zatwierdzenie zamówienia nie zmienia stanów.',
    '',
    'Decyzja zatwierdzająca została wygenerowana jako jawny przykład przez administratora. Komentarz i audyt zawierają źródło oraz oznaczenie synthetic; nie zmieniono haseł ani uprawnień istniejących kont.',
    '',
    'Skrypt: `node database/sqlserver/seed-inventory-demo.mjs --local-demo`. Lokalny stan wykonania w `.local/inventory-demo-state.json` zabezpiecza przed ponownym dodaniem stanów przy kolejnym uruchomieniu. Nie usuwaj tego pliku przy ponawianiu. Skrypt nie resetuje przeprowadzonych testów ani nie odtwarza zużytego towaru.',
    '',
  ];
  writeFileSync(new URL('Magazyn-demo.md', dir), lines.join('\n'));
  console.log(
    JSON.stringify(
      {
        result: 'PASS',
        products: specs.length,
        initialStockRows: stock.filter((p) => p.sku.startsWith('DEMO-')).length,
        tools: assets.filter((a) => a.sku.startsWith('DEMO-')).length,
        orderId: order.id,
        orderNumber: order.number,
        status: order.status,
        remainingLines: receivable.filter((l) => l.orderId === order.id).length,
        totalPLN: total,
        guide: '.local/Magazyn-demo.md',
      },
      null,
      2,
    ),
  );
} finally {
  await admin.post('/auth/logout');
}
