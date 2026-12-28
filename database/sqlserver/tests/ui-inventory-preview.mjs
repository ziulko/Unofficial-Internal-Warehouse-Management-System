// Temporary synthetic preview ONLY on backend 18080 / uiwms_schema_test.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Client, sql } from './http-client.mjs';
if (process.argv[2] === 'cleanup') {
  sql(`BEGIN TRANSACTION;DELETE workspace.dashboard_layouts WHERE user_id IN(SELECT id FROM iam.users WHERE username IN('__ui_preview_admin','__ui_preview_worker','__ui_inv_accountant'));DECLARE @ce TABLE(id bigint);INSERT @ce SELECT id FROM workspace.calendar_events WHERE created_by IN(SELECT id FROM iam.users WHERE username IN('__ui_preview_admin','__ui_preview_worker'));DELETE workspace.calendar_participants WHERE event_id IN(SELECT id FROM @ce);DELETE workspace.calendar_events WHERE id IN(SELECT id FROM @ce);DELETE audit.events WHERE entity_type='calendar_event' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @ce);DELETE workspace.notification_recipients WHERE notification_id IN(SELECT id FROM workspace.notifications WHERE created_by IN(SELECT id FROM iam.users WHERE username IN('__ui_preview_admin','__ui_preview_worker')));DELETE workspace.notifications WHERE created_by IN(SELECT id FROM iam.users WHERE username IN('__ui_preview_admin','__ui_preview_worker'));DECLARE @ch TABLE(id bigint);INSERT @ch SELECT channel_id FROM messaging.channel_members WHERE user_id IN(SELECT id FROM iam.users WHERE username IN('__ui_preview_admin','__ui_preview_worker'));DELETE messaging.bookmarks WHERE message_id IN(SELECT id FROM messaging.messages WHERE channel_id IN(SELECT id FROM @ch));DELETE messaging.messages WHERE channel_id IN(SELECT id FROM @ch);DELETE messaging.channel_members WHERE channel_id IN(SELECT id FROM @ch);DELETE messaging.channels WHERE id IN(SELECT id FROM @ch);DECLARE @p TABLE(id bigint);INSERT @p SELECT id FROM inventory.products WHERE sku LIKE '__ui_inv[_]%';DECLARE @o TABLE(id bigint);INSERT @o SELECT order_id FROM purchasing.order_lines WHERE product_id IN(SELECT id FROM @p);
 DECLARE @i TABLE(id bigint);INSERT @i SELECT id FROM inventory.issue_documents WHERE performed_by IN(SELECT id FROM iam.users WHERE username IN('__ui_preview_admin','__ui_preview_worker')) OR id IN(SELECT document_id FROM inventory.issue_document_materials WHERE product_id IN(SELECT id FROM @p));DELETE audit.events WHERE entity_type='issue_document' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @i);DELETE inventory.material_returns WHERE document_id IN(SELECT id FROM @i);DELETE inventory.issue_document_materials WHERE document_id IN(SELECT id FROM @i);DELETE inventory.issue_document_assets WHERE document_id IN(SELECT id FROM @i);DELETE inventory.issue_documents WHERE id IN(SELECT id FROM @i);
 DECLARE @rd TABLE(id bigint);INSERT @rd SELECT id FROM inventory.receipt_documents WHERE performed_by IN(SELECT id FROM iam.users WHERE username IN('__ui_preview_admin','__ui_preview_worker'));DELETE inventory.receipt_document_lines WHERE document_id IN(SELECT id FROM @rd);DELETE inventory.receipt_documents WHERE id IN(SELECT id FROM @rd);
 DELETE inventory.stock_policies WHERE product_id IN(SELECT id FROM @p);DELETE inventory.replenishment_requests WHERE order_id IN(SELECT id FROM @o);DELETE billing.invoice_documents WHERE uploaded_by IN(SELECT id FROM iam.users WHERE username IN('__ui_preview_admin','__ui_preview_worker'));
 DELETE inventory.asset_inspections WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p));DELETE inventory.asset_kit_events WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p));DELETE inventory.assignment_kit_items WHERE assignment_id IN(SELECT id FROM inventory.asset_assignments WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p)));DELETE inventory.asset_kit_items WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p));DELETE inventory.tool_movements WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p));DELETE inventory.assignment_kit_items WHERE assignment_id IN(SELECT id FROM inventory.asset_assignments WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p)));DELETE inventory.asset_assignments WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p));DELETE inventory.assets WHERE product_id IN(SELECT id FROM @p);DELETE inventory.stock_movements WHERE product_id IN(SELECT id FROM @p);DELETE inventory.stock_balances WHERE product_id IN(SELECT id FROM @p);DELETE inventory.receipts WHERE product_id IN(SELECT id FROM @p);DELETE purchasing.order_decisions WHERE order_id IN(SELECT id FROM @o);DELETE purchasing.order_lines WHERE order_id IN(SELECT id FROM @o);DELETE purchasing.orders WHERE id IN(SELECT id FROM @o);DELETE inventory.product_attributes WHERE product_id IN(SELECT id FROM @p);DELETE inventory.product_units WHERE product_id IN(SELECT id FROM @p);DELETE inventory.products WHERE id IN(SELECT id FROM @p);
 DELETE inventory.locations WHERE warehouse_id IN(SELECT id FROM inventory.warehouses WHERE code LIKE 'UI[_]HALL[_]%');DELETE inventory.warehouses WHERE code LIKE 'UI[_]HALL[_]%';
 DELETE inventory.category_attributes WHERE category_id IN(SELECT id FROM inventory.categories WHERE code='UI_INV_CEMENT');DELETE inventory.categories WHERE code='UI_INV_CEMENT';DELETE purchasing.rule_approvers WHERE rule_id IN(SELECT id FROM purchasing.order_rules WHERE category_id IN(SELECT id FROM purchasing.categories WHERE code='UI_INV_BUILD'));DELETE purchasing.order_rules WHERE category_id IN(SELECT id FROM purchasing.categories WHERE code='UI_INV_BUILD');DELETE purchasing.categories WHERE code='UI_INV_BUILD';
 DECLARE @u bigint=(SELECT id FROM iam.users WHERE username='__ui_inv_accountant');DECLARE @e bigint=(SELECT employee_id FROM iam.users WHERE id=@u);DELETE audit.events WHERE actor_user_id IN(SELECT id FROM iam.users WHERE username IN('__ui_inv_accountant','__ui_preview_admin','__ui_preview_worker'));DELETE hr.employee_changes WHERE employee_id=@e;DELETE iam.user_roles WHERE user_id=@u;DELETE iam.credentials WHERE user_id=@u;DELETE iam.users WHERE id=@u;DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id=@e);DELETE hr.employment_contracts WHERE employee_id=@e;DELETE hr.employee_departments WHERE employee_id=@e;DELETE hr.employment_periods WHERE employee_id=@e;DELETE hr.employees WHERE id=@e;COMMIT;`);
  execFileSync(process.execPath, ['database/sqlserver/tests/ui-preview.mjs', 'cleanup'], {
    stdio: 'inherit',
  });
} else {
  execFileSync(process.execPath, ['database/sqlserver/tests/ui-preview.mjs', 'prepare'], {
    stdio: 'inherit',
  });
  const root = new Client();
  assert.equal((await root.login()).status, 204);
  const admin = new Client();
  assert.equal((await admin.login('__ui_preview_admin', 'PreviewOnly!Warehouse2026')).status, 204);
  const worker = new Client();
  assert.equal(
    (await worker.login('__ui_preview_worker', 'PreviewOnly!Warehouse2026')).status,
    204,
  );
  const employee = (await worker.request('/auth/me')).data.employeeId;
  const ctx = (await admin.request('/inventory/context')).data,
    loc = ctx.locations.find((l) => l.canReceive).id,
    pcs = ctx.units.find((u) => u.code === 'PCS').id,
    kg = ctx.units.find((u) => u.code === 'KG').id,
    bag = ctx.units.find((u) => u.code === 'BAG').id,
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
  /**
   * Tworzę przykładowy wariant produktu z jednostką, atrybutami i przelicznikami do podglądu UI.
   * @param sku kod produktu
   * @param name nazwa elementu
   * @param family rodzina produktów
   * @param cat kategoria produktu
   * @param attributes atrybuty wariantu produktu
   * @param kind rodzaj operacji lub zasobu
   * @param unit jednostka miary
   * @param conversions przeliczniki jednostek
   * @returns Promise z danymi nowego produktu
   */
  async function product(
    sku,
    name,
    family,
    cat,
    attributes,
    kind = 'MATERIAL',
    unit = pcs,
    conversions = [],
  ) {
    const r = await admin.post('/inventory/products', {
      sku: '__ui_inv_' + sku,
      name,
      family,
      brand: 'Marka przykładowa',
      categoryId: cat,
      baseUnitId: unit,
      kind,
      description: 'Fikcyjne dane do podglądu interfejsu.',
      active: true,
      attributes,
      conversions,
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data;
  }
  /**
   * Przygotowuję przyjęcie produktów używanych w scenariuszu.
   * @param p dane przetwarzanego wpisu
   * @param quantity ilość produktu lub elementu zestawu
   * @param assets egzemplarze narzędzi
   * @returns Promise zakończenia operacji
   */
  async function receipt(p, quantity, assets = []) {
    const r = await admin.post('/inventory/receipts', {
      requestId: randomUUID(),
      productId: p.id,
      locationId: loc,
      quantity,
      reference: 'Dostawa TEST / podgląd',
      assets,
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  for (const [suffix, color, qty] of [
    ['green', 'Zielona', '80'],
    ['red', 'Czerwona', '60'],
    ['white', 'Biała', '120'],
  ]) {
    const p = await product(
      'gk_' + suffix,
      'Płyta GK ' + color.toLowerCase() + ' 12,5 mm',
      'Płyty gipsowo-kartonowe',
      category('GK'),
      [
        { attributeId: attr('COLOR'), textValue: color },
        { attributeId: attr('THICKNESS_MM'), numberValue: '12.5' },
        { attributeId: attr('WIDTH_MM'), numberValue: '1200' },
        { attributeId: attr('LENGTH_MM'), numberValue: '2600' },
      ],
    );
    await receipt(p, qty);
  }
  const screw = await product(
    'screw',
    'Wkręt czarny do drewna 3,5 × 45 mm',
    'Wkręty',
    category('SCREWS'),
    [
      { attributeId: attr('PURPOSE'), textValue: 'Drewno / płyty GK' },
      { attributeId: attr('COLOR'), textValue: 'Czarny' },
      { attributeId: attr('COATING'), textValue: 'Fosfatowany' },
      { attributeId: attr('DIAMETER_MM'), numberValue: '3.5' },
      { attributeId: attr('LENGTH_MM'), numberValue: '45' },
    ],
  );
  await receipt(screw, '2400');
  const power = ctx.options.find(
    (o) => o.attributeId === attr('POWER_SOURCE') && o.label.includes('Akumulator'),
  ).id;
  const tool = await product(
    'drill',
    'Wkrętarka 18 V · zestaw z 2 bateriami',
    'Elektronarzędzia',
    category('TOOLS'),
    [
      { attributeId: attr('POWER_SOURCE'), optionId: power },
      { attributeId: attr('MODEL'), textValue: 'Model demonstracyjny' },
      { attributeId: attr('VOLTAGE'), numberValue: '18' },
      { attributeId: attr('BATTERY_CAPACITY'), numberValue: '2' },
      { attributeId: attr('BATTERY_INCLUDED'), booleanValue: true },
      { attributeId: attr('BATTERY_COUNT'), numberValue: '2' },
      { attributeId: attr('CHARGER_INCLUDED'), booleanValue: true },
      { attributeId: attr('OWN_PACKAGING'), booleanValue: true },
      { attributeId: attr('PACKAGING_TYPE'), textValue: 'Walizka transportowa' },
      { attributeId: attr('ACCESSORIES'), textValue: 'Uchwyt boczny, bity i pasek' },
    ],
    'TOOL',
  );
  await receipt(tool, '2', [
    { tag: 'TEST-WK-001', serialNumber: 'DEMO-SN-001', accessoryNotes: 'Zestaw kompletny' },
    { tag: 'TEST-WK-002', serialNumber: 'DEMO-SN-002', accessoryNotes: 'Dodatkowy uchwyt' },
  ]);
  const asset = (await admin.request('/inventory/assets?locationId=' + loc)).data.find(
    (a) => a.tag === 'TEST-WK-001',
  );
  assert.equal(
    (
      await admin.post('/inventory/assets/' + asset.id + '/issue', {
        requestId: randomUUID(),
        expectedVersion: asset.version,
        employeeId: employee,
        reference: 'Wydanie TEST — projekt',
      })
    ).status,
    200,
  );
  const options = (await root.request('/employees/options')).data;
  const accountant = await root.post('/employees', {
    firstName: 'Julia',
    lastName: 'Testowa',
    departmentId: options.departments.find((d) => d.name === 'Księgowość').id,
    hiredOn: '2026-10-01',
    contractTypeId: options.contractTypes[0].id,
    contractNumber: '__ui_inv_contract',
    validFrom: '2026-10-01',
    account: { username: '__ui_inv_accountant', role: 'EMPLOYEE' },
  });
  assert.equal(accountant.status, 201);
  const ac = new Client();
  assert.equal(
    (await ac.login('__ui_inv_accountant', accountant.data.createdAccount.oneTimePassword)).status,
    204,
  );
  assert.equal(
    (
      await ac.post('/account/password', {
        currentPassword: accountant.data.createdAccount.oneTimePassword,
        newPassword: 'PreviewOnly!Warehouse2026',
      })
    ).status,
    204,
  );
  assert.equal((await ac.login('__ui_inv_accountant', 'PreviewOnly!Warehouse2026')).status, 204);
  assert.equal(
    (
      await admin.post('/governance/categories', {
        code: 'UI_INV_BUILD',
        name: 'TEST — dostawy materiałów',
      })
    ).status,
    200,
  );
  const purchase = (await admin.request('/governance')).data.categories.find(
    (c) => c.code === 'UI_INV_BUILD',
  ).id;
  assert.equal(
    (
      await admin.post('/governance/rules', {
        departmentId: options.departments.find((d) => d.name === 'Magazyn').id,
        categoryId: purchase,
        maxAmount: '100000',
        active: true,
        approverIds: [accountant.data.createdAccount.userId],
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await admin.post('/inventory/categories', {
        code: 'UI_INV_CEMENT',
        name: 'Cement — podgląd',
        purchasingCategoryId: purchase,
        attributeIds: [attr('CEMENT_CLASS')],
      })
    ).status,
    200,
  );
  const cc = (await admin.request('/inventory/context')).data.categories.find(
    (c) => c.code === 'UI_INV_CEMENT',
  ).id;
  const cement = await product(
    'cement',
    'Cement 32,5 R · worek 25 kg',
    'Cementy',
    cc,
    [{ attributeId: attr('CEMENT_CLASS'), textValue: 'CEM II 32,5 R' }],
    'MATERIAL',
    kg,
    [{ unitId: bag, baseQuantity: '25' }],
  );
  const order = await worker.post('/orders', {
    departmentId: options.departments.find((d) => d.name === 'Magazyn').id,
    categoryId: purchase,
    lines: [
      {
        description: cement.name,
        productId: cement.id,
        unitId: bag,
        quantity: '8',
        unitPrice: '22.5',
      },
    ],
  });
  assert.equal(order.status, 200);
  const pending = (await ac.request('/orders')).data.find((o) => o.id === order.data.id);
  assert.equal(
    (
      await ac.post('/orders/' + pending.id + '/decision', {
        expectedVersion: pending.version,
        decision: 'APPROVE',
        comment: 'Zatwierdzenie TEST',
      })
    ).status,
    200,
  );
  const d = (await admin.request('/inventory/receivable-orders?locationId=' + loc)).data.find(
    (l) => l.orderId === pending.id,
  );
  assert.equal(
    (
      await admin.post('/inventory/receipts', {
        requestId: randomUUID(),
        productId: cement.id,
        locationId: loc,
        orderLineId: d.lineId,
        expectedOrderVersion: d.version,
        quantity: '3',
        reference: 'Dostawa TEST — część 1/2',
        assets: [],
      })
    ).status,
    200,
  );
  console.log(
    'Synthetic GK variants, screws, cement order/partial delivery and two equipped tools prepared on isolated test database.',
  );
}
