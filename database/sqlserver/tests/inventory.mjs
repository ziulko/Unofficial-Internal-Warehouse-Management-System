// Isolated database and backend only. No production stock is changed.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { Client, sql } from './http-client.mjs';
/**
 * Sprzątam zasoby należące do wykonywanej operacji lub testu.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function cleanup() {
  sql(`BEGIN TRANSACTION;
 DECLARE @u TABLE(id bigint);INSERT @u SELECT id FROM iam.users WHERE username LIKE '__inv[_]%';DECLARE @e TABLE(id bigint);INSERT @e SELECT employee_id FROM iam.users WHERE id IN(SELECT id FROM @u);
 DECLARE @n TABLE(id bigint);INSERT @n SELECT id FROM workspace.notifications WHERE created_by IN(SELECT id FROM @u) OR target_assignment_id IN(SELECT id FROM hr.employee_departments WHERE employee_id IN(SELECT id FROM @e)) OR id IN(SELECT notification_id FROM workspace.notification_recipients WHERE user_id IN(SELECT id FROM @u));
 DELETE workspace.notification_recipients WHERE notification_id IN(SELECT id FROM @n);DELETE workspace.notifications WHERE id IN(SELECT id FROM @n);
 UPDATE hr.employee_departments SET access_approved_by=NULL WHERE access_approved_by IN(SELECT id FROM @u);
 DECLARE @p TABLE(id bigint);INSERT @p SELECT id FROM inventory.products WHERE sku LIKE '__inv[_]%';DECLARE @o TABLE(id bigint);INSERT @o SELECT id FROM purchasing.orders WHERE requested_by IN(SELECT id FROM @u) OR id IN(SELECT order_id FROM purchasing.order_lines WHERE product_id IN(SELECT id FROM @p));
 DECLARE @i TABLE(id bigint);INSERT @i SELECT id FROM inventory.issue_documents WHERE performed_by IN(SELECT id FROM @u);DELETE inventory.material_returns WHERE document_id IN(SELECT id FROM @i);DELETE inventory.issue_document_materials WHERE document_id IN(SELECT id FROM @i);DELETE inventory.issue_document_assets WHERE document_id IN(SELECT id FROM @i);DELETE inventory.issue_documents WHERE id IN(SELECT id FROM @i);
 DELETE billing.invoice_documents WHERE title LIKE '__inv[_]%';
 DECLARE @rd TABLE(id bigint);INSERT @rd SELECT id FROM inventory.receipt_documents WHERE performed_by IN(SELECT id FROM @u);DELETE inventory.receipt_document_lines WHERE document_id IN(SELECT id FROM @rd);DELETE inventory.receipt_documents WHERE id IN(SELECT id FROM @rd);
 DELETE inventory.stock_policies WHERE product_id IN(SELECT id FROM @p);DELETE inventory.replenishment_requests WHERE order_id IN(SELECT id FROM @o);
 DELETE inventory.asset_inspections WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p));DELETE inventory.asset_kit_events WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p));DELETE inventory.assignment_kit_items WHERE assignment_id IN(SELECT id FROM inventory.asset_assignments WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p)));DELETE inventory.asset_kit_items WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p));DELETE inventory.tool_movements WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p));DELETE inventory.assignment_kit_items WHERE assignment_id IN(SELECT id FROM inventory.asset_assignments WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p)));DELETE inventory.asset_assignments WHERE asset_id IN(SELECT id FROM inventory.assets WHERE product_id IN(SELECT id FROM @p));DELETE inventory.assets WHERE product_id IN(SELECT id FROM @p);DELETE inventory.stock_movements WHERE product_id IN(SELECT id FROM @p);DELETE inventory.stock_balances WHERE product_id IN(SELECT id FROM @p);DELETE inventory.receipts WHERE product_id IN(SELECT id FROM @p);
 DELETE purchasing.order_decisions WHERE order_id IN(SELECT id FROM @o);DELETE purchasing.order_lines WHERE order_id IN(SELECT id FROM @o);DELETE purchasing.orders WHERE id IN(SELECT id FROM @o);
 DELETE inventory.product_attributes WHERE product_id IN(SELECT id FROM @p);DELETE inventory.product_units WHERE product_id IN(SELECT id FROM @p);DELETE inventory.products WHERE id IN(SELECT id FROM @p);
 DELETE inventory.category_attributes WHERE category_id IN(SELECT id FROM inventory.categories WHERE code LIKE 'INV[_]%');DELETE inventory.categories WHERE code LIKE 'INV[_]%';
 DELETE purchasing.rule_approvers WHERE rule_id IN(SELECT id FROM purchasing.order_rules WHERE category_id IN(SELECT id FROM purchasing.categories WHERE code LIKE 'INV[_]%'));DELETE purchasing.order_rules WHERE category_id IN(SELECT id FROM purchasing.categories WHERE code LIKE 'INV[_]%');DELETE purchasing.categories WHERE code LIKE 'INV[_]%';
 DELETE audit.events WHERE actor_user_id IN(SELECT id FROM @u) OR(entity_type='order' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @o));DELETE hr.employee_changes WHERE employee_id IN(SELECT id FROM @e) OR actor_user_id IN(SELECT id FROM @u);
 DELETE iam.user_permission_overrides WHERE user_id IN(SELECT id FROM @u);DELETE iam.user_roles WHERE user_id IN(SELECT id FROM @u);DELETE iam.credentials WHERE user_id IN(SELECT id FROM @u);DELETE iam.users WHERE id IN(SELECT id FROM @u);DELETE hr.compensation_rates WHERE contract_id IN(SELECT id FROM hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e));DELETE hr.employment_contracts WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employee_departments WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employment_periods WHERE employee_id IN(SELECT id FROM @e);DELETE hr.employees WHERE id IN(SELECT id FROM @e);
 DELETE inventory.locations WHERE code='INV_SECOND' OR warehouse_id IN(SELECT id FROM inventory.warehouses WHERE code LIKE 'INV_HALL[_]%');DELETE inventory.warehouses WHERE code LIKE 'INV_HALL[_]%';
 DELETE org.position_permissions WHERE position_id IN(SELECT id FROM org.positions WHERE name LIKE '__inv[_]%');DELETE org.positions WHERE name LIKE '__inv[_]%';COMMIT;`);
}
try {
  cleanup();
  const root = new Client();
  assert.equal((await root.login()).status, 204);
  const opts = (await root.request('/employees/options')).data;
  const dept = opts.departments.find((d) => d.name === 'Magazyn').id,
    accounting = opts.departments.find((d) => d.name === 'Księgowość').id;
  const allowed = [
    'warehouse.read',
    'warehouse.stock.receive',
    'warehouse.stock.issue',
    'orders.create',
    'orders.read',
  ];
  const job = (
    await root.post('/departments/' + dept + '/positions', {
      name: '__inv_operator',
      active: true,
      allowedPermissions: allowed,
    })
  ).data.positions.find((p) => p.name === '__inv_operator');
  /**
   * Przygotowuję osobę do operacji scenariusza testowego.
   * @param name nazwa elementu
   * @param departmentId identyfikator działu
   * @param positionId identyfikator stanowiska
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  async function person(name, departmentId, positionId = null) {
    const p = await root.post('/employees', {
      firstName: 'Test',
      lastName: name,
      departmentId,
      positionId,
      hiredOn: '2026-10-01',
      contractTypeId: opts.contractTypes[0].id,
      contractNumber: '__inv_' + name,
      validFrom: '2026-10-01',
      account: { username: '__inv_' + name, role: 'EMPLOYEE' },
    });
    assert.equal(p.status, 201);
    if (positionId !== null) {
      const detail = await root.request('/departments/' + departmentId);
      assert.equal(detail.status, 200);
      const member = detail.data.members.find((m) => m.employeeId === p.data.employee.id);
      assert.equal(member.accessApproved, false);
      const decision = await root.post(
        `/departments/${departmentId}/members/${member.assignmentId}/access`,
        {
          approved: true,
          expectedVersion: member.accessVersion,
        },
      );
      assert.equal(decision.status, 200, JSON.stringify(decision.data));
    }
    const c = new Client(),
      pwd = randomBytes(20).toString('base64url') + '!aA1';
    assert.equal(
      (await c.login('__inv_' + name, p.data.createdAccount.oneTimePassword)).status,
      204,
    );
    assert.equal(
      (
        await c.post('/account/password', {
          currentPassword: p.data.createdAccount.oneTimePassword,
          newPassword: pwd,
        })
      ).status,
      204,
    );
    assert.equal((await c.login('__inv_' + name, pwd)).status, 204);
    return { c, employee: p.data.employee.id, user: p.data.createdAccount.userId };
  }
  const operator = await person('Magazyn', dept, job.id),
    approver = await person('Ksiegowa', accounting),
    foreign = await person('Obcy', accounting);
  const ctx = (await root.request('/inventory/context')).data;
  assert.ok(ctx.canManage);
  const loc = ctx.locations.find((l) => l.canReceive).id,
    pcs = ctx.units.find((u) => u.code === 'PCS').id,
    kg = ctx.units.find((u) => u.code === 'KG').id,
    bag = ctx.units.find((u) => u.code === 'BAG').id;
  assert.equal((await new Client().request('/inventory/context')).status, 401);
  assert.equal((await foreign.c.request('/inventory/stock?locationId=' + loc)).status, 403);
  assert.equal((await operator.c.request('/inventory/context')).data.canManage, false);
  assert.equal(
    (
      await root.post('/governance/categories', {
        code: 'INV_BUILD',
        name: 'TEST zakupy magazynowe',
      })
    ).status,
    200,
  );
  let gov = (await root.request('/governance')).data;
  const purchase = gov.categories.find((c) => c.code === 'INV_BUILD').id;
  assert.equal(
    (
      await root.post('/governance/rules', {
        departmentId: dept,
        categoryId: purchase,
        maxAmount: '100000',
        active: true,
        approverIds: [approver.user],
      })
    ).status,
    200,
  );
  /**
   * Wyszukuję definicję atrybutu produktu po kodzie w wczytanym katalogu.
   * @param code kod elementu lub wynik operacji
   * @returns identyfikator znalezionej definicji atrybutu
   */
  const attr = (code) => ctx.definitions.find((d) => d.code === code).id;
  for (const [code, name, attrs] of [
    ['INV_MATERIAL', 'Materiały TEST', ['CEMENT_CLASS', 'COLOR']],
    [
      'INV_TOOLS',
      'Narzędzia TEST',
      [
        'POWER_SOURCE',
        'MODEL',
        'BATTERY_INCLUDED',
        'BATTERY_COUNT',
        'CHARGER_INCLUDED',
        'OWN_PACKAGING',
        'PACKAGING_TYPE',
        'ACCESSORIES',
      ],
    ],
  ]) {
    assert.equal(
      (
        await root.post('/inventory/categories', {
          code,
          name,
          purchasingCategoryId: purchase,
          attributeIds: attrs.map(attr),
        })
      ).status,
      200,
    );
  }
  const updated = (await root.request('/inventory/context')).data;
  const matCat = updated.categories.find((c) => c.code === 'INV_MATERIAL').id,
    toolCat = updated.categories.find((c) => c.code === 'INV_TOOLS').id;
  const cementBody = {
    sku: '__inv_cement',
    name: 'Cement 32,5 R',
    family: 'Cement TEST',
    brand: 'Marka TEST',
    categoryId: matCat,
    baseUnitId: kg,
    kind: 'MATERIAL',
    description: 'Dane fikcyjne',
    active: true,
    attributes: [{ attributeId: attr('CEMENT_CLASS'), textValue: '32,5 R' }],
    conversions: [{ unitId: bag, baseQuantity: '25' }],
  };
  let r = await root.post('/inventory/products', cementBody);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  let cement = r.data;
  assert.equal((await root.post('/inventory/products', cementBody)).status, 409);
  assert.equal(
    (await operator.c.post('/inventory/products', { ...cementBody, sku: '__inv_forbidden' }))
      .status,
    403,
  );
  assert.ok(
    (
      await operator.c.request(
        '/inventory/products?q=' + encodeURIComponent('cement 32,5 __inv_cement'),
      )
    ).data.items.some((p) => p.id === cement.id),
  );
  /**
   * Tworzę lub odczytuję zamówienie wykorzystywane przez operację.
   * @param productId identyfikator produktu
   * @param unitId identyfikator jednostki
   * @param quantity ilość produktu lub elementu zestawu
   * @param price cena produktu
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  async function order(productId, unitId, quantity, price = '10') {
    const r = await operator.c.post('/orders', {
      departmentId: dept,
      warehouseId: ctx.locations.find((l) => l.id === loc).warehouseId,
      categoryId: purchase,
      lines: [
        {
          description: 'Opis z klienta nie może podmienić SKU',
          productId,
          unitId,
          quantity,
          unitPrice: price,
        },
      ],
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const id = r.data.id;
    return { id, ...(await operator.c.request('/orders/' + id)).data };
  }
  /**
   * Pobieram zamówienia operatora i wybieram wskazany rekord.
   * @param id identyfikator zasobu objętego operacją scenariusza testowego
   * @returns Promise z zamówieniem o podanym id albo undefined, jeśli go nie ma na liście
   */
  async function state(id) {
    return (await operator.c.request('/orders')).data.find((o) => o.id === id);
  }
  /**
   * Zapisuję decyzję zatwierdzającą wskazany zasób.
   * @param id identyfikator zasobu objętego operacją scenariusza testowego
   * @returns Promise zakończenia operacji
   */
  async function approve(id) {
    const current = (await approver.c.request('/orders')).data.find((o) => o.id === id);
    assert.equal(
      (
        await approver.c.post('/orders/' + id + '/decision', {
          expectedVersion: current.version,
          decision: 'APPROVE',
          comment: 'TEST',
        })
      ).status,
      200,
    );
  }
  const o = await order(cement.id, bag, '4');
  assert.ok(o.lines[0].description.includes('__inv_cement'));
  assert.equal(JSON.parse(o.lines[0].productSnapshot).baseQuantityPerUnit, 25);
  let request = {
    requestId: randomUUID(),
    productId: cement.id,
    locationId: loc,
    orderLineId: o.lines[0].id,
    expectedOrderVersion: (await state(o.id)).version,
    quantity: '2',
    reference: '__inv_partial',
    assets: [],
  };
  assert.equal(
    (await root.post('/inventory/receipts', request)).status,
    400,
    'Unapproved order must not enter stock',
  );
  await approve(o.id);
  request.expectedOrderVersion = (await state(o.id)).version;
  const deniedReceipt = await foreign.c.post('/inventory/receipts', request);
  assert.equal(deniedReceipt.status, 403, JSON.stringify({ error: deniedReceipt.data, request }));
  r = await operator.c.post('/inventory/receipts', request);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const rid = r.data.receiptId;
  assert.equal((await operator.c.post('/inventory/receipts', request)).data.receiptId, rid);
  assert.equal(
    (await operator.c.request('/inventory/stock?locationId=' + loc)).data.find(
      (p) => p.id === cement.id,
    ).quantity,
    50,
  );
  assert.equal((await state(o.id)).status, 'APPROVED');
  assert.equal((await operator.c.request('/orders/' + o.id)).data.lines[0].received, 2);
  // Editing a packaging conversion does not change an already ordered unit.
  r = await root.post('/inventory/products/' + cement.id, {
    ...cementBody,
    conversions: [{ unitId: bag, baseQuantity: '30' }],
    expectedVersion: cement.version,
  });
  assert.equal(r.status, 200);
  cement = r.data;
  assert.equal(
    (
      await root.post('/inventory/products/' + cement.id, {
        ...cementBody,
        expectedVersion: '0000000000000000',
      })
    ).status,
    409,
  );
  const current = (await state(o.id)).version;
  assert.equal(
    (
      await operator.c.post('/inventory/receipts', {
        ...request,
        requestId: randomUUID(),
        quantity: '3',
        expectedOrderVersion: current,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/receipts', {
        ...request,
        requestId: randomUUID(),
        expectedOrderVersion: current,
      })
    ).status,
    200,
  );
  assert.equal((await state(o.id)).status, 'RECEIVED');
  assert.equal(
    (await operator.c.request('/inventory/stock?locationId=' + loc)).data.find(
      (p) => p.id === cement.id,
    ).quantity,
    100,
  );
  assert.equal((await operator.c.post('/inventory/receipts', request)).data.receiptId, rid);
  assert.equal(
    (
      await root.post('/inventory/products/' + cement.id, {
        ...cementBody,
        baseUnitId: pcs,
        expectedVersion: cement.version,
      })
    ).status,
    400,
  );
  const issues = await Promise.all([
    operator.c.post('/inventory/issues', {
      requestId: randomUUID(),
      productId: cement.id,
      locationId: loc,
      quantity: '80',
      reference: '__inv_issue_a',
    }),
    operator.c.post('/inventory/issues', {
      requestId: randomUUID(),
      productId: cement.id,
      locationId: loc,
      quantity: '80',
      reference: '__inv_issue_b',
    }),
  ]);
  assert.deepEqual(issues.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (await operator.c.request('/inventory/stock?locationId=' + loc)).data.find(
      (p) => p.id === cement.id,
    ).quantity,
    20,
  );
  const manual = {
    requestId: randomUUID(),
    productId: cement.id,
    locationId: loc,
    quantity: '0.0001',
    reference: '__inv_bad_precision',
    assets: [],
  };
  assert.equal((await root.post('/inventory/receipts', manual)).status, 400);
  assert.equal((await root.post('/inventory/receipts', { ...manual, quantity: '2' })).status, 200);
  assert.equal((await root.post('/inventory/receipts', { ...manual, quantity: '3' })).status, 409);
  // Serialized tools, original ordered kit, unique tags, rollback, issue/return races.
  const power = ctx.options.find(
    (o) => o.attributeId === attr('POWER_SOURCE') && o.label.includes('Akumulator'),
  ).id;
  const toolBody = {
    sku: '__inv_drill',
    name: 'Wiertarka 18 V z zestawem',
    family: 'Wiertarka TEST',
    brand: 'Marka TEST',
    categoryId: toolCat,
    baseUnitId: pcs,
    kind: 'TOOL',
    description: 'Zestaw testowy',
    active: true,
    conversions: [],
    attributes: [
      { attributeId: attr('POWER_SOURCE'), optionId: power },
      { attributeId: attr('MODEL'), textValue: 'Model A' },
      { attributeId: attr('BATTERY_INCLUDED'), booleanValue: true },
      { attributeId: attr('BATTERY_COUNT'), numberValue: '2' },
      { attributeId: attr('CHARGER_INCLUDED'), booleanValue: true },
      { attributeId: attr('OWN_PACKAGING'), booleanValue: true },
      { attributeId: attr('PACKAGING_TYPE'), textValue: 'Walizka' },
      { attributeId: attr('ACCESSORIES'), textValue: 'Uchwyt boczny i zestaw wierteł' },
    ],
  };
  r = await root.post('/inventory/products', toolBody);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  let tool = r.data;
  const to = await order(tool.id, pcs, '2', '100');
  await approve(to.id);
  assert.equal(
    (
      await root.post('/inventory/products/' + tool.id, {
        ...toolBody,
        name: 'Wiertarka — oferta bez ładowarki',
        attributes: toolBody.attributes.map((a) =>
          a.attributeId === attr('CHARGER_INCLUDED') ? { ...a, booleanValue: false } : a,
        ),
        expectedVersion: tool.version,
      })
    ).status,
    200,
  );
  let toolReceipt = {
    requestId: randomUUID(),
    productId: tool.id,
    locationId: loc,
    orderLineId: to.lines[0].id,
    expectedOrderVersion: (await state(to.id)).version,
    quantity: '2',
    reference: '__inv_tools',
    assets: [
      { tag: '__inv_T1', serialNumber: 'SN1', accessoryNotes: 'Dodatkowy uchwyt' },
      { tag: '__inv_T2', serialNumber: 'SN2' },
    ],
  };
  assert.equal(
    (
      await operator.c.post('/inventory/receipts', {
        ...toolReceipt,
        assets: toolReceipt.assets.slice(0, 1),
      })
    ).status,
    400,
  );
  assert.equal((await operator.c.post('/inventory/receipts', toolReceipt)).status, 200);
  let assetList = (await operator.c.request('/inventory/assets?locationId=' + loc)).data.filter(
    (a) => a.sku === '__inv_drill',
  );
  assert.equal(assetList.length, 2);
  assert.ok(
    JSON.parse(assetList[0].kitSnapshot).attributes.some(
      (a) => a.name === 'Ładowarka w zestawie' && a.value === 'Tak',
    ),
  );
  assert.equal(
    (
      await root.post('/inventory/receipts', {
        requestId: randomUUID(),
        productId: tool.id,
        locationId: loc,
        quantity: '2',
        reference: '__inv_duplicate_tag',
        assets: [{ tag: '__inv_rollback' }, { tag: '__inv_T1' }],
      })
    ).status,
    409,
  );
  assert.equal(
    (await operator.c.request('/inventory/assets?locationId=' + loc)).data.filter(
      (a) => a.sku === '__inv_drill',
    ).length,
    2,
  );
  const asset = assetList[0],
    issue = {
      requestId: randomUUID(),
      expectedVersion: asset.version,
      employeeId: operator.employee,
      reference: '__inv_tool_issue',
    };
  const race = await Promise.all([
    operator.c.post('/inventory/assets/' + asset.id + '/issue', issue),
    operator.c.post('/inventory/assets/' + asset.id + '/issue', {
      ...issue,
      requestId: randomUUID(),
    }),
  ]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  let issued = (await operator.c.request('/inventory/assets?locationId=' + loc)).data.find(
    (a) => a.id === asset.id,
  );
  assert.equal(issued.status, 'ISSUED');
  assert.ok(issued.assignedTo);
  const ret = {
    requestId: randomUUID(),
    expectedVersion: issued.version,
    reference: '__inv_tool_return',
    employeeId: null,
    kitComplete: true,
  };
  assert.equal(
    (await operator.c.post('/inventory/assets/' + asset.id + '/return', ret)).status,
    200,
  );
  assert.equal(
    (await operator.c.post('/inventory/assets/' + asset.id + '/return', ret)).status,
    200,
  );
  assert.equal(
    (await operator.c.request('/inventory/assets?locationId=' + loc)).data.find(
      (a) => a.id === asset.id,
    ).status,
    'AVAILABLE',
  );
  assert.equal(
    Number(
      sql(
        `SELECT COUNT(*) FROM inventory.asset_assignments WHERE asset_id=${asset.id} AND returned_at IS NULL`,
      ),
    ),
    0,
  );
  assert.ok(
    (await operator.c.request('/inventory/history?locationId=' + loc)).data.materials.length > 0,
  );
  assert.ok(
    (await operator.c.request('/inventory/history?locationId=' + loc)).data.tools.some(
      (t) => t.type === 'RETURN',
    ),
  );
  assert.equal((await foreign.c.request('/inventory/people?locationId=' + loc)).status, 403);
  const wrongCategory = await operator.c.post('/orders', {
    departmentId: dept,
    categoryId: purchase,
    lines: [
      { description: 'TEST', productId: tool.id, unitId: bag, quantity: '1', unitPrice: '10' },
    ],
  });
  assert.equal(wrongCategory.status, 400);
  // A department may order to the shared warehouse without giving its staff access to stock.
  assert.equal(
    (
      await root.post('/governance/rules', {
        departmentId: accounting,
        categoryId: purchase,
        maxAmount: '100000',
        active: true,
        approverIds: [approver.user],
      })
    ).status,
    200,
  );
  sql(
    `INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,department_id,assigned_by) SELECT ${foreign.user},'orders.create','ALLOW',N'Test',${accounting},id FROM iam.users WHERE username='admin';`,
  );
  const shared = await foreign.c.post('/orders', {
    departmentId: accounting,
    categoryId: purchase,
    warehouseId: ctx.locations.find((l) => l.id === loc).warehouseId,
    lines: [
      { description: 'TEST', productId: cement.id, unitId: bag, quantity: '1', unitPrice: '10' },
    ],
  });
  assert.equal(shared.status, 200, JSON.stringify(shared.data));
  await approve(shared.data.id);
  const expected = (
    await operator.c.request('/inventory/receivable-orders?locationId=' + loc)
  ).data.find((l) => l.orderId === shared.data.id);
  assert.ok(expected);
  assert.ok(!('unitPrice' in expected));
  assert.equal((await operator.c.request('/orders/' + shared.data.id)).status, 403);
  assert.equal(
    (
      await operator.c.post('/inventory/receipts', {
        requestId: randomUUID(),
        productId: cement.id,
        locationId: loc,
        orderLineId: expected.lineId,
        expectedOrderVersion: expected.version,
        quantity: '1',
        reference: '__inv_shared_warehouse',
        assets: [],
      })
    ).status,
    200,
  );
  // A single atomic document can contain multiple materials and concrete tools.
  const screwsResult = await root.post('/inventory/products', {
    ...cementBody,
    sku: '__inv_batch_screws',
    name: 'Wkręty do wydania zbiorowego',
    family: 'Wkręty TEST',
    baseUnitId: pcs,
    attributes: [],
    conversions: [],
  });
  assert.equal(screwsResult.status, 200);
  const screws = screwsResult.data;
  assert.equal(
    (
      await root.post('/inventory/receipts', {
        requestId: randomUUID(),
        productId: screws.id,
        locationId: loc,
        quantity: '100',
        reference: '__inv_batch_initial',
        assets: [],
      })
    ).status,
    200,
  );
  /**
   * Odczytuję stan produktu w wybranej lokalizacji magazynowej.
   * @param id identyfikator zasobu objętego operacją scenariusza testowego
   * @returns Promise z polem quantity wskazanego produktu
   */
  const balance = async (id) =>
    (await operator.c.request('/inventory/stock?locationId=' + loc)).data.find((p) => p.id === id)
      .quantity;
  const beforeBatch = await balance(cement.id),
    beforeDocs = (await operator.c.request('/inventory/issue-documents?locationId=' + loc)).data
      .length;
  /**
   * Pobieram aktualny wykaz egzemplarzy narzędzi dla lokalizacji.
   * Nie przyjmuję argumentów.
   * @returns Promise z odpowiedzią klienta testowego ze statusem i listą egzemplarzy
   */
  const freshTools = () => operator.c.request('/inventory/assets?locationId=' + loc);
  let batchTools = (await freshTools()).data.filter((t) => t.sku === '__inv_drill');
  const batch = {
    requestId: randomUUID(),
    locationId: loc,
    employeeId: operator.employee,
    reference: '__inv_mixed_document',
    materials: [
      { productId: cement.id, quantity: '5' },
      { productId: screws.id, quantity: '10' },
    ],
    assets: [{ assetId: batchTools[0].id, expectedVersion: batchTools[0].version }],
  };
  assert.equal((await foreign.c.post('/inventory/issue-documents', batch)).status, 403);
  assert.equal(
    (await operator.c.post('/inventory/issue-documents', { ...batch, assets: [], materials: [] }))
      .status,
    400,
  );
  assert.equal(
    (await operator.c.post('/inventory/issue-documents', { ...batch, employeeId: null })).status,
    400,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/issue-documents', {
        ...batch,
        materials: [batch.materials[0], batch.materials[0]],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/issue-documents', {
        ...batch,
        assets: [batch.assets[0], batch.assets[0]],
      })
    ).status,
    400,
  );
  const doc = await operator.c.post('/inventory/issue-documents', batch);
  assert.equal(doc.status, 200, JSON.stringify(doc.data));
  assert.match(doc.data.number, /^WYD-/);
  assert.equal(await balance(cement.id), beforeBatch - 5);
  assert.equal(await balance(screws.id), 90);
  const docDetail = (await operator.c.request('/inventory/issue-documents/' + doc.data.id)).data;
  assert.equal(docDetail.materials.length, 2);
  assert.equal(docDetail.tools.length, 1);
  assert.equal((await foreign.c.request('/inventory/issue-documents/' + doc.data.id)).status, 403);
  assert.equal(
    (
      await operator.c.post('/inventory/issue-documents', {
        ...batch,
        materials: [...batch.materials].reverse(),
      })
    ).data.id,
    doc.data.id,
  );
  assert.equal(await balance(cement.id), beforeBatch - 5);
  assert.equal(
    (await operator.c.post('/inventory/issue-documents', { ...batch, reference: 'changed' }))
      .status,
    409,
  );
  // The first valid material must roll back when a later line has insufficient stock.
  const beforeRollback = await balance(cement.id);
  const rollback = await operator.c.post('/inventory/issue-documents', {
    ...batch,
    requestId: randomUUID(),
    assets: [],
    materials: [
      { productId: cement.id, quantity: '1' },
      { productId: screws.id, quantity: '999' },
    ],
  });
  assert.equal(rollback.status, 409, JSON.stringify(rollback.data));
  assert.equal(await balance(cement.id), beforeRollback);
  assert.equal(await balance(screws.id), 90);
  assert.equal(
    (await operator.c.request('/inventory/issue-documents?locationId=' + loc)).data.length,
    beforeDocs + 1,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/issue-documents', {
        ...batch,
        requestId: randomUUID(),
        assets: [],
        materials: [
          { productId: cement.id, quantity: '1' },
          { productId: screws.id, quantity: '0.5' },
        ],
      })
    ).status,
    400,
  );
  assert.equal(await balance(cement.id), beforeRollback);
  // Two different documents cannot issue the same remaining tool, or partially consume material.
  batchTools = (await freshTools()).data.filter((t) => t.sku === '__inv_drill');
  const available = batchTools.find((t) => t.status === 'AVAILABLE');
  const contender = {
    ...batch,
    materials: [{ productId: cement.id, quantity: '1' }],
    assets: [{ assetId: available.id, expectedVersion: available.version }],
  };
  const documentsRace = await Promise.all([
    operator.c.post('/inventory/issue-documents', { ...contender, requestId: randomUUID() }),
    operator.c.post('/inventory/issue-documents', { ...contender, requestId: randomUUID() }),
  ]);
  assert.deepEqual(
    documentsRace.map((r) => r.status).sort(),
    [200, 409],
    JSON.stringify(documentsRace),
  );
  assert.equal(await balance(cement.id), beforeRollback - 1);
  for (const tool of (await freshTools()).data.filter(
    (t) => t.sku === '__inv_drill' && t.status === 'ISSUED',
  )) {
    assert.equal(
      (
        await operator.c.post('/inventory/assets/' + tool.id + '/return', {
          requestId: randomUUID(),
          expectedVersion: tool.version,
          reference: '__inv_batch_return',
          employeeId: null,
          kitComplete: true,
        })
      ).status,
      200,
    );
  }
  const materialOnly = {
    requestId: randomUUID(),
    locationId: loc,
    employeeId: null,
    reference: '__inv_material_only',
    materials: [{ productId: screws.id, quantity: '1' }],
    assets: [],
  };
  const duplicateBatch = await Promise.all([
    operator.c.post('/inventory/issue-documents', materialOnly),
    operator.c.post('/inventory/issue-documents', materialOnly),
  ]);
  assert.deepEqual(
    duplicateBatch.map((r) => r.status),
    [200, 200],
    JSON.stringify(duplicateBatch),
  );
  assert.equal(duplicateBatch[0].data.id, duplicateBatch[1].data.id);
  assert.equal(await balance(screws.id), 89);
  assert.equal(
    Number(
      sql(
        `SELECT COUNT(*) FROM inventory.issue_document_materials m JOIN inventory.stock_movements sm ON sm.id=m.movement_id WHERE m.document_id=${doc.data.id} AND sm.quantity_delta=-m.quantity`,
      ),
    ),
    2,
  );
  assert.equal(
    Number(
      sql(
        `SELECT COUNT(*) FROM inventory.issue_document_assets a JOIN inventory.tool_movements tm ON tm.id=a.movement_id WHERE a.document_id=${doc.data.id} AND tm.movement_type='ISSUE'`,
      ),
    ),
    1,
  );
  // Combined receipts: multiple lines of one order must share its original version and commit together.
  const receiptToolResult = await root.post('/inventory/products', {
    ...toolBody,
    sku: '__inv_batch_drill',
    name: 'Narzędzie do przyjęcia zbiorowego',
  });
  assert.equal(receiptToolResult.status, 200);
  const receiptTool = receiptToolResult.data;
  const receiptOrder = await operator.c.post('/orders', {
    departmentId: dept,
    categoryId: purchase,
    lines: [
      {
        description: 'TEST cement',
        productId: cement.id,
        unitId: bag,
        quantity: '2',
        unitPrice: '10',
      },
      {
        description: 'TEST screws',
        productId: screws.id,
        unitId: pcs,
        quantity: '20',
        unitPrice: '1',
      },
      {
        description: 'TEST tool',
        productId: receiptTool.id,
        unitId: pcs,
        quantity: '2',
        unitPrice: '100',
      },
    ],
  });
  assert.equal(receiptOrder.status, 200);
  await approve(receiptOrder.data.id);
  const receiptOrderDetail = (await operator.c.request('/orders/' + receiptOrder.data.id)).data,
    receiptVersion = (await state(receiptOrder.data.id)).version;
  const receiveBatch = {
    requestId: randomUUID(),
    locationId: loc,
    reference: '__inv_receipt_batch',
    lines: receiptOrderDetail.lines.map((l) => ({
      productId: l.productId,
      orderLineId: l.id,
      expectedOrderVersion: receiptVersion,
      quantity: l.productId === screws.id ? '10' : '1',
      assets:
        l.productId === receiptTool.id
          ? [{ tag: '__inv_RT1', serialNumber: '__inv_RSN1', accessoryNotes: 'Komplet' }]
          : [],
    })),
  };
  const beforeReceiptCement = await balance(cement.id),
    beforeReceiptScrews = await balance(screws.id);
  assert.equal((await foreign.c.post('/inventory/receipt-documents', receiveBatch)).status, 403);
  assert.equal(
    (await operator.c.post('/inventory/receipt-documents', { ...receiveBatch, lines: [] })).status,
    400,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/receipt-documents', {
        ...receiveBatch,
        lines: [receiveBatch.lines[0], receiveBatch.lines[0]],
      })
    ).status,
    400,
  );
  const batchReceipt = await operator.c.post('/inventory/receipt-documents', receiveBatch);
  assert.equal(batchReceipt.status, 200, JSON.stringify(batchReceipt.data));
  assert.match(batchReceipt.data.number, /^PZ-/);
  assert.equal(await balance(cement.id), beforeReceiptCement + 30);
  assert.equal(await balance(screws.id), beforeReceiptScrews + 10);
  assert.equal((await state(receiptOrder.data.id)).status, 'APPROVED');
  const receiptDetail = (
    await operator.c.request('/inventory/receipt-documents/' + batchReceipt.data.id)
  ).data;
  assert.equal(receiptDetail.lines.length, 3);
  assert.equal(receiptDetail.tools.length, 1);
  assert.equal(
    (await foreign.c.request('/inventory/receipt-documents/' + batchReceipt.data.id)).status,
    403,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/receipt-documents', {
        ...receiveBatch,
        lines: [...receiveBatch.lines].reverse(),
      })
    ).data.id,
    batchReceipt.data.id,
  );
  assert.equal(await balance(cement.id), beforeReceiptCement + 30);
  assert.equal(
    (
      await operator.c.post('/inventory/receipt-documents', {
        ...receiveBatch,
        reference: 'changed',
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/receipt-documents', {
        ...receiveBatch,
        requestId: randomUUID(),
      })
    ).status,
    409,
    'Stale original order version',
  );
  const remainingVersion = (await state(receiptOrder.data.id)).version;
  const finishReceipt = {
    ...receiveBatch,
    requestId: randomUUID(),
    lines: receiveBatch.lines.map((l) => ({
      ...l,
      expectedOrderVersion: remainingVersion,
      assets: l.assets.length ? [{ tag: '__inv_RT2' }] : [],
    })),
  };
  const receiptRace = await Promise.all([
    operator.c.post('/inventory/receipt-documents', finishReceipt),
    operator.c.post('/inventory/receipt-documents', finishReceipt),
  ]);
  assert.deepEqual(
    receiptRace.map((r) => r.status),
    [200, 200],
    JSON.stringify(receiptRace),
  );
  assert.equal(receiptRace[0].data.id, receiptRace[1].data.id);
  assert.equal((await state(receiptOrder.data.id)).status, 'RECEIVED');
  assert.equal(await balance(cement.id), beforeReceiptCement + 60);
  const docsBeforeRollback = (
      await operator.c.request('/inventory/receipt-documents?locationId=' + loc)
    ).data.length,
    receiptsBeforeRollback = Number(
      sql(`SELECT COUNT(*) FROM inventory.receipts WHERE product_id=${cement.id}`),
    ),
    stockBeforeBadReceipt = await balance(cement.id);
  const invalidReceipt = await operator.c.post('/inventory/receipt-documents', {
    requestId: randomUUID(),
    locationId: loc,
    reference: '__inv_receipt_rollback',
    lines: [
      {
        productId: cement.id,
        orderLineId: null,
        expectedOrderVersion: null,
        quantity: '1',
        assets: [],
      },
      {
        productId: receiptTool.id,
        orderLineId: null,
        expectedOrderVersion: null,
        quantity: '1',
        assets: [{ tag: '__inv_RT1' }],
      },
    ],
  });
  assert.equal(invalidReceipt.status, 409, JSON.stringify(invalidReceipt.data));
  assert.equal(await balance(cement.id), stockBeforeBadReceipt);
  assert.equal(
    (await operator.c.request('/inventory/receipt-documents?locationId=' + loc)).data.length,
    docsBeforeRollback,
  );
  assert.equal(
    Number(sql(`SELECT COUNT(*) FROM inventory.receipts WHERE product_id=${cement.id}`)),
    receiptsBeforeRollback,
  );
  assert.equal(
    Number(
      sql(
        `SELECT COUNT(*) FROM inventory.receipt_document_lines l JOIN inventory.receipts r ON r.id=l.receipt_id WHERE l.document_id=${batchReceipt.data.id}`,
      ),
    ),
    3,
  );
  // Warehouse thresholds: aggregate all locations, include missing stock, and count unreceived open orders.
  const wh = ctx.locations.find((l) => l.id === loc).warehouseId;
  assert.equal(
    (
      await root.post('/inventory/locations', {
        warehouseId: wh,
        code: 'INV_SECOND',
        name: 'TEST druga lokalizacja',
      })
    ).status,
    200,
  );
  const secondLoc = (await root.request('/inventory/context')).data.locations.find(
    (l) => l.code === 'INV_SECOND',
  ).id;
  assert.equal(
    (
      await root.post('/inventory/receipts', {
        requestId: randomUUID(),
        productId: cement.id,
        locationId: secondLoc,
        quantity: '10',
        reference: '__inv_second_location',
        assets: [],
      })
    ).status,
    200,
  );
  const policyPath = '/inventory/products/' + cement.id + '/stock-policy?locationId=' + loc;
  let policy = (await root.request(policyPath)).data;
  const actual = Number(policy.warehouseQuantity);
  assert.equal(policy.minimum, null);
  assert.equal(
    (await operator.c.post(policyPath, { minimum: String(actual), target: String(actual + 90) }))
      .status,
    403,
  );
  assert.equal(
    (await root.post(policyPath, { minimum: String(actual), target: String(actual) })).status,
    400,
  );
  r = await root.post(policyPath, { minimum: String(actual), target: String(actual + 90) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  policy = r.data;
  assert.equal(policy.lowStock, true);
  assert.equal(policy.suggested, 90);
  assert.equal((await root.post(policyPath, { minimum: '1', target: '2' })).status, 409);
  assert.equal(
    (
      await root.post('/inventory/products/' + tool.id + '/stock-policy?locationId=' + loc, {
        minimum: '1.5',
        target: '3',
      })
    ).status,
    400,
  );
  assert.equal((await foreign.c.request('/inventory/stock-alerts?locationId=' + loc)).status, 403);
  const alert = (await operator.c.request('/inventory/stock-alerts?locationId=' + loc)).data.find(
    (a) => a.id === cement.id,
  );
  assert.equal(alert.warehouseQuantity, actual);
  const preview = await operator.c.request(
    '/inventory/replenishment?locationId=' + loc + '&productId=' + cement.id,
  );
  assert.equal(preview.status, 200);
  assert.equal(preview.data.hasRule, true);
  assert.equal(preview.data.units.find((u) => u.id === bag).factor, 30);
  const replenish = {
    requestId: randomUUID(),
    productId: cement.id,
    locationId: loc,
    unitId: bag,
    quantity: '3',
    unitPrice: '10',
  };
  const replenishRace = await Promise.all([
    operator.c.post('/inventory/replenishment', replenish),
    operator.c.post('/inventory/replenishment', { ...replenish, requestId: randomUUID() }),
  ]);
  assert.deepEqual(
    replenishRace.map((r) => r.status).sort(),
    [200, 409],
    JSON.stringify(replenishRace),
  );
  const winner = replenishRace.find((r) => r.status === 200);
  assert.equal(
    (
      await operator.c.request(
        '/inventory/replenishment?locationId=' + loc + '&productId=' + cement.id,
      )
    ).data.suggested,
    0,
  );
  const used = replenishRace[0].status === 200 ? replenish : { ...replenish, requestId: null };
  if (used.requestId) {
    assert.equal((await operator.c.post('/inventory/replenishment', used)).data.id, winner.data.id);
    assert.equal(
      (await operator.c.post('/inventory/replenishment', { ...used, quantity: '2' })).status,
      409,
    );
  }
  await approve(winner.data.id);
  const ordered = (await operator.c.request('/orders/' + winner.data.id)).data;
  assert.equal(
    (
      await operator.c.post('/inventory/receipts', {
        requestId: randomUUID(),
        productId: cement.id,
        locationId: loc,
        orderLineId: ordered.lines[0].id,
        expectedOrderVersion: (await state(winner.data.id)).version,
        quantity: '1',
        reference: '__inv_replenishment_partial',
        assets: [],
      })
    ).status,
    200,
  );
  policy = (await root.request(policyPath)).data;
  assert.equal(policy.incoming, 60);
  assert.equal(policy.warehouseQuantity, actual + 30);
  assert.equal(policy.lowStock, false);
  assert.equal(policy.suggested, 0);
  assert.equal(
    (
      await root.post(policyPath, {
        minimum: '0',
        target: '0',
        expectedVersion: policy.policyVersion,
      })
    ).status,
    200,
  );
  const empty = await root.post('/inventory/products', {
    ...cementBody,
    sku: '__inv_empty',
    name: 'Pusty produkt z minimum',
  });
  assert.equal(empty.status, 200);
  assert.equal(
    (
      await root.post('/inventory/products/' + empty.data.id + '/stock-policy?locationId=' + loc, {
        minimum: '5',
        target: '10',
      })
    ).status,
    200,
  );
  const emptyStock = (
    await operator.c.request('/inventory/stock?locationId=' + loc + '&q=__inv_empty')
  ).data;
  assert.equal(emptyStock.length, 1);
  assert.equal(emptyStock[0].quantity, 0);
  assert.equal(emptyStock[0].lowStock, true);
  // Combined server filters run before pagination; packaging includes conversion units.
  const filtered = await operator.c.request(
    '/inventory/products?kind=MATERIAL&categoryId=' +
      matCat +
      '&unitId=' +
      bag +
      '&q=' +
      encodeURIComponent('cement 32,5 __inv_cement'),
  );
  assert.equal(filtered.status, 200);
  assert.equal(filtered.data.total, 1);
  assert.equal(filtered.data.items[0].id, cement.id);
  assert.equal(
    (await operator.c.request('/inventory/products?kind=TOOL&unitId=' + bag)).data.total,
    0,
  );
  const stockFilter = (
    await operator.c.request(
      '/inventory/stock?locationId=' + loc + '&kind=MATERIAL&unitId=' + bag + '&q=__inv_cement',
    )
  ).data;
  assert.equal(stockFilter.length, 1);
  assert.equal(stockFilter[0].id, cement.id);
  assert.equal(
    (await foreign.c.request('/inventory/stock?locationId=' + loc + '&unitId=' + bag)).status,
    403,
  );
  for (const query of ['kind=unknown', 'categoryId=-1', 'unitId=abc', 'powerSourceId=0']) {
    assert.equal((await operator.c.request('/inventory/products?' + query)).status, 400);
  }
  assert.equal(
    (await operator.c.request('/inventory/products?q=' + encodeURIComponent("%' OR 1=1 --"))).data
      .total,
    0,
  );
  const corded = ctx.options.find(
    (o) => o.attributeId === attr('POWER_SOURCE') && o.code === 'CORDED',
  ).id;
  const latest = (await root.request('/inventory/products/' + tool.id)).data;
  assert.equal(
    (
      await root.post('/inventory/products/' + tool.id, {
        ...toolBody,
        attributes: toolBody.attributes.map((a) =>
          a.attributeId === attr('POWER_SOURCE') ? { ...a, optionId: corded } : a,
        ),
        expectedVersion: latest.version,
      })
    ).status,
    200,
  );
  assert.equal(
    (await operator.c.request('/inventory/products?powerSourceId=' + power + '&q=__inv_drill')).data
      .total,
    0,
  );
  assert.equal(
    (await operator.c.request('/inventory/products?powerSourceId=' + corded + '&q=__inv_drill'))
      .data.total,
    1,
  );
  // New snapshots use code; pre-existing order snapshots have only name. Both must retain original power.
  sql(
    `UPDATE inventory.assets SET kit_snapshot=REPLACE(kit_snapshot,'"code":"POWER_SOURCE",','') WHERE id=${asset.id}`,
  );
  const filteredTools = await operator.c.request(
    '/inventory/assets?locationId=' +
      loc +
      '&powerSourceId=' +
      power +
      '&status=AVAILABLE&q=__inv_T',
  );
  assert.equal(filteredTools.status, 200, JSON.stringify(filteredTools.data));
  assert.equal(filteredTools.data.length, 2);
  assert.equal(
    (
      await operator.c.request(
        '/inventory/assets?locationId=' + loc + '&powerSourceId=' + corded + '&q=__inv_T',
      )
    ).data.length,
    0,
  );
  assert.equal(
    (await operator.c.request('/inventory/assets?locationId=' + loc + '&q=SN1%20__inv_drill')).data
      .length,
    1,
  );
  assert.equal(
    (await operator.c.request('/inventory/assets?locationId=' + loc + '&status=ISSUED&q=__inv_T'))
      .data.length,
    0,
  );
  assert.equal(
    (await operator.c.request('/inventory/assets?locationId=' + loc + '&status=invalid')).status,
    400,
  );
  for (let i = 0; i < 21; i++) {
    const created = await root.post('/inventory/products', {
      ...cementBody,
      sku: '__inv_filter_' + i,
      name: 'Filtr stronicowania ' + i,
    });
    assert.equal(created.status, 200);
  }
  const first = (
      await operator.c.request(
        '/inventory/products?categoryId=' + matCat + '&unitId=' + bag + '&q=__inv_filter_',
      )
    ).data,
    second = (
      await operator.c.request(
        '/inventory/products?categoryId=' + matCat + '&unitId=' + bag + '&q=__inv_filter_&page=1',
      )
    ).data;
  assert.equal(first.total, 21);
  assert.equal(first.items.length, 20);
  assert.equal(second.items.length, 1);
  assert.ok(!first.items.some((p) => p.id === second.items[0].id));
  // Hall -> sector structure, atomic creation, scoped management and renaming without moving stock.
  const hallBody = {
    departmentId: dept,
    code: 'INV_HALL_A',
    name: 'TEST nowa hala',
    sectors: [
      { code: 'A', name: 'Sektor A' },
      { code: 'B', name: 'Sektor B' },
      { code: 'C', name: 'Sektor C' },
    ],
  };
  assert.equal((await operator.c.post('/inventory/warehouses', hallBody)).status, 403);
  const hall = await root.post('/inventory/warehouses', hallBody);
  assert.equal(hall.status, 200, JSON.stringify(hall.data));
  assert.equal(hall.data.locationIds.length, 3);
  let structure = (await root.request('/inventory/context')).data;
  assert.equal(structure.warehouses.find((w) => w.id === hall.data.id).sectorCount, 3);
  assert.equal(
    structure.structureLocations.filter((l) => l.warehouseId === hall.data.id).length,
    3,
  );
  assert.equal((await root.post('/inventory/warehouses', hallBody)).status, 409);
  assert.equal(
    (
      await root.post('/inventory/warehouses', {
        ...hallBody,
        code: 'INV_HALL_INVALID',
        sectors: [
          { code: 'A', name: 'Sektor A' },
          { code: 'A', name: 'Powtórzony' },
        ],
      })
    ).status,
    400,
  );
  assert.ok(
    !(await root.request('/inventory/context')).data.warehouses.some(
      (w) => w.code === 'INV_HALL_INVALID',
    ),
  );
  assert.equal(
    (
      await root.post('/inventory/warehouses', {
        ...hallBody,
        code: 'INV_HALL_INVALID',
        sectors: [
          { code: 'A', name: 'Poprawny' },
          { code: 'B', name: ' ' },
        ],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await root.post('/inventory/locations', {
        warehouseId: hall.data.id,
        code: 'B',
        name: 'Duplikat',
      })
    ).status,
    409,
  );
  const newSector = await root.post('/inventory/locations', {
    warehouseId: hall.data.id,
    code: 'D',
    name: 'Sektor D',
  });
  assert.equal(newSector.status, 200);
  assert.ok(newSector.data.id);
  const hallB = await root.post('/inventory/warehouses', {
    ...hallBody,
    code: 'INV_HALL_B',
    name: 'TEST druga hala',
    sectors: [{ code: 'A', name: 'Sektor A' }],
  });
  assert.equal(hallB.status, 200);
  const a = structure.structureLocations.find(
    (l) => l.warehouseId === hall.data.id && l.code === 'A',
  );
  const renameSector = {
    code: 'ZONE-A',
    name: 'Sektor A — materiały',
    expectedCode: a.code,
    expectedName: a.name,
  };
  assert.equal(
    (
      await root.post('/inventory/receipts', {
        requestId: randomUUID(),
        productId: cement.id,
        locationId: a.id,
        quantity: '7',
        reference: 'INV_HALL_delivery',
        assets: [],
      })
    ).status,
    200,
  );
  const originalSectorStock = (await root.request('/inventory/stock?locationId=' + a.id)).data.find(
    (p) => p.id === cement.id,
  ).quantity;
  assert.equal((await operator.c.post('/inventory/locations/' + a.id, renameSector)).status, 403);
  assert.equal((await root.post('/inventory/locations/' + a.id, renameSector)).status, 200);
  assert.equal((await root.post('/inventory/locations/' + a.id, renameSector)).status, 409);
  assert.equal(
    (await root.request('/inventory/stock?locationId=' + a.id)).data.find((p) => p.id === cement.id)
      .quantity,
    originalSectorStock,
  );
  assert.equal(originalSectorStock, 7);
  assert.equal(
    (
      await root.post('/inventory/warehouses/' + hall.data.id, {
        code: 'INV_HALL_RENAMED',
        name: 'TEST hala A',
        expectedCode: hallBody.code,
        expectedName: hallBody.name,
      })
    ).status,
    200,
  );
  structure = (await root.request('/inventory/context')).data;
  assert.equal(structure.locations.find((l) => l.id === a.id).name, renameSector.name);
  assert.equal(structure.locations.find((l) => l.id === a.id).warehouse, 'TEST hala A');
  assert.equal(structure.warehouses.find((w) => w.id === hall.data.id).sectorCount, 4);
  const operatorContext = (await operator.c.request('/inventory/context')).data;
  assert.equal(operatorContext.warehouses.find((w) => w.id === hall.data.id).canManage, false);
  assert.ok(!operatorContext.structureLocations.some((l) => l.warehouseId === hall.data.id));
  assert.equal((await foreign.c.request('/inventory/stock?locationId=' + a.id)).status, 403);
  sql(
    `INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,department_id,assigned_by) SELECT ${operator.user},'warehouse.catalog.manage','ALLOW',N'Test scope',${dept},id FROM iam.users WHERE username='admin';`,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/warehouses', {
        ...hallBody,
        departmentId: accounting,
        code: 'INV_HALL_SCOPE',
      })
    ).status,
    403,
  );
  assert.equal(
    (await operator.c.request('/inventory/context')).data.departments.some(
      (d) => d.id === accounting,
    ),
    false,
  );
  sql(
    `DELETE iam.user_permission_overrides WHERE user_id=${operator.user} AND permission_code='warehouse.catalog.manage';`,
  );
  assert.ok(
    Number(
      sql(
        `SELECT COUNT(*) FROM audit.events WHERE action='inventory.sector.rename' AND entity_id='${a.id}' AND ISJSON(details_json)=1 AND JSON_VALUE(details_json,'$.before.code')='A' AND JSON_VALUE(details_json,'$.after.code')='ZONE-A'`,
      ),
    ) > 0,
  );

  // FIFO: base units -> oldest orders, cross-order spill, fractional purchase units, surplus, retries.
  const fp = await root.post('/inventory/products', {
    ...cementBody,
    sku: '__inv_fifo',
    name: 'FIFO TEST',
  });
  assert.equal(fp.status, 200);
  const fifo = fp.data;
  const fo1 = await order(fifo.id, bag, '2'),
    fo2 = await order(fifo.id, bag, '3');
  await approve(fo1.id);
  await approve(fo2.id);
  const auto = {
    requestId: randomUUID(),
    locationId: loc,
    reference: '__inv_fifo',
    autoAllocate: true,
    lines: [{ productId: fifo.id, quantity: '60', assets: [] }],
  };
  assert.equal((await foreign.c.post('/inventory/receipt-documents', auto)).status, 403);
  const ar = await operator.c.post('/inventory/receipt-documents', auto);
  assert.equal(ar.status, 200, JSON.stringify(ar.data));
  assert.equal((await state(fo1.id)).status, 'RECEIVED');
  assert.equal(
    Number(sql(`SELECT received_quantity FROM purchasing.order_lines WHERE order_id=${fo2.id}`)),
    0.4,
  );
  assert.equal(await balance(fifo.id), 60);
  const ad = (await operator.c.request('/inventory/receipt-documents/' + ar.data.id)).data;
  assert.equal(ad.lines.length, 2);
  assert.equal(
    ad.lines.reduce((a, l) => a + l.baseQuantity, 0),
    60,
  );
  assert.equal((await operator.c.post('/inventory/receipt-documents', auto)).data.id, ar.data.id);
  assert.equal(await balance(fifo.id), 60);
  const spill = {
    ...auto,
    requestId: randomUUID(),
    lines: [{ productId: fifo.id, quantity: '80', assets: [] }],
  };
  const rr = await Promise.all([
    operator.c.post('/inventory/receipt-documents', spill),
    operator.c.post('/inventory/receipt-documents', spill),
  ]);
  assert.deepEqual(
    rr.map((r) => r.status),
    [200, 200],
    JSON.stringify(rr),
  );
  assert.equal(rr[0].data.id, rr[1].data.id);
  assert.equal(await balance(fifo.id), 140);
  assert.equal((await state(fo2.id)).status, 'RECEIVED');
  const sd = (await operator.c.request('/inventory/receipt-documents/' + rr[0].data.id)).data;
  assert.equal(sd.lines.find((l) => !l.orderNumber).baseQuantity, 15);
  // Returns bounded by original issue; unused consumables can return, never settle supplier orders.
  const beforeReturn = await balance(screws.id),
    returnsPath = '/inventory/issue-documents/' + doc.data.id + '/returns';
  const back = {
    requestId: randomUUID(),
    productId: screws.id,
    quantity: '3',
    reference: '__inv_unused',
  };
  assert.equal((await foreign.c.post(returnsPath, back)).status, 403);
  const returned = await operator.c.post(returnsPath, back);
  assert.equal(returned.status, 200, JSON.stringify(returned.data));
  assert.equal((await operator.c.post(returnsPath, back)).data.id, returned.data.id);
  assert.equal(await balance(screws.id), beforeReturn + 3);
  assert.equal((await operator.c.post(returnsPath, { ...back, quantity: '2' })).status, 409);
  const raceReturn = await Promise.all([
    operator.c.post(returnsPath, { ...back, requestId: randomUUID(), quantity: '5' }),
    operator.c.post(returnsPath, { ...back, requestId: randomUUID(), quantity: '5' }),
  ]);
  assert.deepEqual(raceReturn.map((r) => r.status).sort(), [200, 409], JSON.stringify(raceReturn));
  assert.equal(await balance(screws.id), beforeReturn + 8);
  assert.equal(
    (await operator.c.post(returnsPath, { ...back, requestId: randomUUID(), quantity: '3' }))
      .status,
    409,
  );
  const rd = (await operator.c.request('/inventory/issue-documents/' + doc.data.id)).data;
  assert.equal(rd.materials.find((m) => m.productId === screws.id).returned, 8);
  assert.equal(rd.returns.length, 2);
  const toolBack = (await freshTools()).data.find((t) => t.status === 'AVAILABLE');
  assert.equal(
    (
      await operator.c.post('/inventory/assets/' + toolBack.id + '/issue', {
        requestId: randomUUID(),
        expectedVersion: toolBack.version,
        employeeId: operator.employee,
        reference: '__inv_kit',
      })
    ).status,
    200,
  );
  const issuedBack = (await freshTools()).data.find((t) => t.id === toolBack.id);
  const kitBack = {
    requestId: randomUUID(),
    expectedVersion: issuedBack.version,
    employeeId: null,
    reference: '__inv_kit_return',
  };
  assert.equal(
    (await operator.c.post('/inventory/assets/' + toolBack.id + '/return', kitBack)).status,
    400,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/assets/' + toolBack.id + '/return', {
        ...kitBack,
        kitComplete: true,
      })
    ).status,
    200,
  );
  assert.equal(
    Number(
      sql(
        `SELECT COUNT(*) FROM inventory.asset_assignments WHERE asset_id=${toolBack.id} AND returned_at IS NOT NULL AND kit_complete=1`,
      ),
    ) > 0,
    true,
  );

  const reusable = await root.post('/inventory/products', {
    ...cementBody,
    sku: '__inv_wedges',
    name: 'Kliny TEST',
    baseUnitId: pcs,
    attributes: [],
    conversions: [],
    returnable: true,
  });
  assert.equal(reusable.status, 200);
  assert.equal(reusable.data.returnable, true);
  assert.ok(
    (
      await operator.c.request('/inventory/products?returnable=true&q=__inv_wedges')
    ).data.items.some((p) => p.id === reusable.data.id),
  );
  assert.equal((await operator.c.request('/inventory/products?returnable=invalid')).status, 400);
  assert.equal(
    (
      await root.post('/inventory/receipts', {
        requestId: randomUUID(),
        productId: reusable.data.id,
        locationId: loc,
        quantity: '20',
        reference: '__inv_wedges',
        assets: [],
      })
    ).status,
    200,
  );
  const reusableIssue = {
    requestId: randomUUID(),
    locationId: loc,
    employeeId: null,
    reference: '__inv_reusable',
    materials: [{ productId: reusable.data.id, quantity: '10' }],
    assets: [],
  };
  assert.equal((await operator.c.post('/inventory/issue-documents', reusableIssue)).status, 400);
  assert.equal(
    (
      await operator.c.post('/inventory/issue-documents', {
        ...reusableIssue,
        employeeId: operator.employee,
      })
    ).status,
    200,
  );
  const fo3 = await order(fifo.id, kg, '10');
  await approve(fo3.id);
  const fifoRace = await Promise.all([
    operator.c.post('/inventory/receipt-documents', {
      ...auto,
      requestId: randomUUID(),
      lines: [{ productId: fifo.id, quantity: '7', assets: [] }],
    }),
    operator.c.post('/inventory/receipt-documents', {
      ...auto,
      requestId: randomUUID(),
      lines: [{ productId: fifo.id, quantity: '7', assets: [] }],
    }),
  ]);
  assert.deepEqual(
    fifoRace.map((r) => r.status),
    [200, 200],
    JSON.stringify(fifoRace),
  );
  assert.equal(
    Number(sql(`SELECT received_quantity FROM purchasing.order_lines WHERE order_id=${fo3.id}`)),
    10,
  );
  assert.equal(await balance(fifo.id), 154);

  // Device physically returned despite a damaged/missing battery; replacement restores availability.
  let device = (await freshTools()).data.find((t) => t.id === toolBack.id);
  assert.equal(
    (
      await operator.c.post('/inventory/assets/' + device.id + '/issue', {
        requestId: randomUUID(),
        expectedVersion: device.version,
        employeeId: operator.employee,
        reference: '__inv_incomplete',
      })
    ).status,
    200,
  );
  const kitPath = '/inventory/assets/' + device.id + '/kit';
  let kd = (await operator.c.request(kitPath)).data;
  assert.ok(kd.items.length);
  assert.equal((await foreign.c.request(kitPath)).status, 403);
  const battery = kd.items.find((i) => i.name.includes('Bateria'));
  assert.ok(battery);
  const inspect = {
    requestId: randomUUID(),
    expectedVersion: kd.asset.version,
    itemId: battery.id,
    action: 'INSPECT',
    goodQuantity: 0,
    note: 'TEST bateria uszkodzona',
  };
  assert.equal((await operator.c.post(kitPath, inspect)).status, 200);
  device = (await freshTools()).data.find((t) => t.id === device.id);
  const incomplete = {
    requestId: randomUUID(),
    expectedVersion: device.version,
    employeeId: null,
    reference: '__inv_physical_return',
    kitComplete: false,
  };
  assert.equal(
    (await operator.c.post('/inventory/assets/' + device.id + '/return', incomplete)).status,
    200,
  );
  assert.equal(
    (await operator.c.post('/inventory/assets/' + device.id + '/return', incomplete)).status,
    200,
  );
  device = (await freshTools()).data.find((t) => t.id === device.id);
  assert.equal(device.status, 'SERVICE');
  assert.ok(device.needsAttention);
  assert.equal(
    Number(
      sql(
        `SELECT COUNT(*) FROM inventory.asset_assignments WHERE asset_id=${device.id} AND returned_at IS NULL`,
      ),
    ),
    0,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/assets/' + device.id + '/issue', {
        requestId: randomUUID(),
        expectedVersion: device.version,
        employeeId: operator.employee,
        reference: '__inv_blocked',
      })
    ).status,
    400,
  );
  kd = (await operator.c.request(kitPath)).data;
  const replacement = {
    requestId: randomUUID(),
    expectedVersion: kd.asset.version,
    itemId: battery.id,
    action: 'REPLACE',
    goodQuantity: battery.expectedQuantity,
    serialNumber: '__inv_NEW_BATTERY',
    note: 'TEST wymieniono na nową baterię',
  };
  assert.equal(
    (await operator.c.post(kitPath, { ...replacement, expectedVersion: inspect.expectedVersion }))
      .status,
    409,
  );
  assert.equal((await foreign.c.post(kitPath, replacement)).status, 403);
  assert.equal((await operator.c.post(kitPath, replacement)).status, 200);
  assert.equal((await operator.c.post(kitPath, replacement)).status, 200);
  assert.equal((await operator.c.post(kitPath, { ...replacement, note: 'inne' })).status, 409);
  kd = (await operator.c.request(kitPath)).data;
  assert.equal(kd.asset.status, 'AVAILABLE');
  assert.equal(kd.items.find((i) => i.id === battery.id).serialNumber, '__inv_NEW_BATTERY');
  assert.ok(
    kd.events.some(
      (e) =>
        e.action === 'REPLACE' &&
        JSON.parse(e.beforeJson).goodQuantity === 0 &&
        JSON.parse(e.afterJson).serialNumber === '__inv_NEW_BATTERY',
    ),
  );
  // Same SKU in two halls: receipt only settles the explicit destination; unassigned legacy orders are excluded.
  /**
   * Tworzę zamówienie testowe dla wskazanej hali i sprawdzam powodzenie zapisu.
   * @param warehouseId identyfikator hali magazynowej
   * @param quantity ilość produktu lub elementu zestawu
   * @returns Promise z identyfikatorem nowego zamówienia
   */
  async function hallOrder(warehouseId, quantity) {
    const r = await operator.c.post('/orders', {
      departmentId: dept,
      warehouseId,
      categoryId: purchase,
      lines: [
        { description: 'TEST per hall', productId: fifo.id, unitId: kg, quantity, unitPrice: '1' },
      ],
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    await approve(r.data.id);
    return r.data.id;
  }
  const oa = await hallOrder(hall.data.id, '4'),
    ob = await hallOrder(hallB.data.id, '6'),
    legacy = await hallOrder(hall.data.id, '5');
  sql(`UPDATE purchasing.orders SET destination_warehouse_id=NULL WHERE id=${legacy}`);
  const autoHall = await operator.c.post('/inventory/receipt-documents', {
    ...auto,
    requestId: randomUUID(),
    locationId: a.id,
    lines: [{ productId: fifo.id, quantity: '7', assets: [] }],
  });
  assert.equal(autoHall.status, 200, JSON.stringify(autoHall.data));
  assert.equal((await state(oa)).status, 'RECEIVED');
  for (const id of [ob, legacy]) {
    assert.equal(
      Number(sql(`SELECT received_quantity FROM purchasing.order_lines WHERE order_id=${id}`)),
      0,
    );
  }
  assert.ok(
    !(await operator.c.request('/inventory/receivable-orders?locationId=' + a.id)).data.some(
      (l) => l.orderId === ob || l.orderId === legacy,
    ),
  );
  const filteredOrders = await operator.c.request('/orders?warehouseId=' + hall.data.id);
  assert.equal(filteredOrders.status, 200, JSON.stringify(filteredOrders.data));
  assert.ok(filteredOrders.data.every((o) => o.warehouseId === hall.data.id));
  assert.ok(!filteredOrders.data.some((o) => o.id === ob));
  const haIssue = await operator.c.post('/inventory/issue-documents', {
    requestId: randomUUID(),
    locationId: a.id,
    employeeId: null,
    reference: '__inv_hall_issue',
    materials: [{ productId: fifo.id, quantity: '2' }],
    assets: [],
  });
  assert.equal(haIssue.status, 200);
  assert.equal(
    (
      await operator.c.post('/inventory/issue-documents/' + haIssue.data.id + '/returns', {
        requestId: randomUUID(),
        productId: fifo.id,
        quantity: '1',
        reference: '__inv_hall_return',
      })
    ).status,
    200,
  );
  assert.equal(
    (await operator.c.request('/inventory/stock?locationId=' + a.id)).data.find(
      (p) => p.id === fifo.id,
    ).quantity,
    6,
  );
  assert.ok(
    !(
      await operator.c.request('/inventory/stock?locationId=' + hallB.data.locationIds[0])
    ).data.some((p) => p.id === fifo.id),
  );

  // New receipt inspection records actual checked quantities; unchecked items do not become complete.
  const templateResult = await operator.c.request(
    '/inventory/kit-template?productId=' + receiptTool.id + '&locationId=' + loc,
  );
  assert.equal(templateResult.status, 200, JSON.stringify(templateResult.data));
  const template = templateResult.data;
  assert.ok(template.some((i) => i.name.includes('Urządzenie')));
  const newInspection = {
    requestId: randomUUID(),
    locationId: loc,
    reference: '__inv_checklist_receipt',
    autoAllocate: false,
    lines: [
      {
        productId: receiptTool.id,
        quantity: '1',
        assets: [
          {
            tag: '__inv_CHECKLIST',
            accessoryNotes: 'TEST uszkodzone opakowanie, brak baterii',
            kitChecks: template.map((i) => ({
              name: i.name,
              goodQuantity: i.name.includes('Urządzenie') ? 1 : 0,
            })),
          },
        ],
      },
    ],
  };
  let inspectionReceipt = await operator.c.post('/inventory/receipt-documents', newInspection);
  assert.equal(inspectionReceipt.status, 200, JSON.stringify(inspectionReceipt.data));
  assert.equal(
    (await operator.c.post('/inventory/receipt-documents', newInspection)).data.id,
    inspectionReceipt.data.id,
  );
  let inspected = (await freshTools()).data.find((t) => t.tag === '__inv_CHECKLIST');
  assert.equal(inspected.status, 'SERVICE');
  assert.equal(
    Number(
      sql(
        `SELECT COUNT(*) FROM inventory.asset_inspections WHERE asset_id=${inspected.id} AND purpose='RECEIPT'`,
      ),
    ),
    1,
  );
  assert.equal(
    Number(
      sql(
        `SELECT good_quantity FROM inventory.asset_kit_items WHERE asset_id=${inspected.id} AND name=N'Bateria / akumulator'`,
      ),
    ),
    0,
  );
  const malformed = {
    ...newInspection,
    requestId: randomUUID(),
    lines: [
      {
        ...newInspection.lines[0],
        assets: [
          {
            tag: '__inv_BAD_CHECK',
            kitChecks: [{ name: 'Nieistniejący element', goodQuantity: 1 }],
          },
        ],
      },
    ],
  };
  assert.equal((await operator.c.post('/inventory/receipt-documents', malformed)).status, 400);
  assert.equal(
    Number(sql("SELECT COUNT(*) FROM inventory.assets WHERE asset_tag='__inv_BAD_CHECK'")),
    0,
  );
  // Existing device checklist clears prior missing flags only for checked returned elements, atomically.
  device = (await freshTools()).data.find((t) => t.id === toolBack.id);
  assert.equal(
    (
      await operator.c.post('/inventory/assets/' + device.id + '/issue', {
        requestId: randomUUID(),
        expectedVersion: device.version,
        employeeId: operator.employee,
        reference: '__inv_quick_return',
      })
    ).status,
    200,
  );
  kd = (await operator.c.post('/inventory/assets/' + device.id + '/kit/initialize', {})).data;
  const checkPath = '/inventory/assets/' + device.id + '/kit/check-in';
  const checkReturn = {
    requestId: randomUUID(),
    expectedVersion: kd.asset.version,
    checks: kd.items.map((i) => ({
      itemId: i.id,
      name: i.name,
      goodQuantity: i.name === 'Bateria / akumulator' ? 0 : i.expectedQuantity,
    })),
    comment: 'TEST brak baterii przy zwrocie',
  };
  assert.equal((await foreign.c.post(checkPath, checkReturn)).status, 403);
  assert.equal((await operator.c.post(checkPath, { ...checkReturn, checks: [] })).status, 400);
  assert.equal(
    (await operator.c.post(checkPath, { ...checkReturn, checks: checkReturn.checks.slice(1) }))
      .status,
    400,
  );
  const checkedBack = await operator.c.post(checkPath, checkReturn);
  assert.equal(checkedBack.status, 200, JSON.stringify(checkedBack.data));
  assert.equal(checkedBack.data.asset.status, 'SERVICE');
  assert.equal((await operator.c.post(checkPath, checkReturn)).status, 200);
  assert.equal(
    (await operator.c.post(checkPath, { ...checkReturn, comment: 'inne dane' })).status,
    409,
  );
  assert.equal(
    Number(
      sql(
        `SELECT COUNT(*) FROM inventory.asset_inspections WHERE asset_id=${device.id} AND purpose='RETURN'`,
      ),
    ),
    1,
  );

  const fullInspection = {
    ...newInspection,
    requestId: randomUUID(),
    lines: [
      {
        ...newInspection.lines[0],
        assets: [
          {
            tag: '__inv_CHECKLIST_FULL',
            kitChecks: template.map((i) => ({ name: i.name, goodQuantity: i.quantity })),
          },
        ],
      },
    ],
  };
  assert.equal((await operator.c.post('/inventory/receipt-documents', fullInspection)).status, 200);
  let completeDevice = (await freshTools()).data.find((t) => t.tag === '__inv_CHECKLIST_FULL');
  assert.equal(completeDevice.status, 'AVAILABLE');
  assert.equal(
    (
      await operator.c.post('/inventory/assets/' + completeDevice.id + '/issue', {
        requestId: randomUUID(),
        expectedVersion: completeDevice.version,
        employeeId: operator.employee,
        reference: '__inv_checklist_complete',
      })
    ).status,
    200,
  );
  const completePath = '/inventory/assets/' + completeDevice.id + '/kit';
  let completeKit = (await operator.c.post(completePath + '/initialize', {})).data;
  const completeBattery = completeKit.items.find((i) => i.name === 'Bateria / akumulator');
  assert.equal(
    (
      await operator.c.post(completePath, {
        requestId: randomUUID(),
        expectedVersion: completeKit.asset.version,
        itemId: completeBattery.id,
        action: 'INSPECT',
        goodQuantity: 0,
        note: 'TEST poprzednie oznaczenie braku',
      })
    ).status,
    200,
  );
  completeKit = (await operator.c.request(completePath)).data;
  const allReturned = {
    requestId: randomUUID(),
    expectedVersion: completeKit.asset.version,
    checks: completeKit.items.map((i) => ({
      itemId: i.id,
      name: i.name,
      goodQuantity: i.expectedQuantity,
    })),
    comment: 'TEST wszystko faktycznie zwrócono',
  };
  const completeRace = await Promise.all([
    operator.c.post(completePath + '/check-in', allReturned),
    operator.c.post(completePath + '/check-in', allReturned),
  ]);
  assert.deepEqual(
    completeRace.map((r) => r.status),
    [200, 200],
    JSON.stringify(completeRace),
  );
  assert.equal(completeRace[0].data.asset.status, 'AVAILABLE');
  assert.equal(
    Number(
      sql(
        `SELECT COUNT(*) FROM inventory.asset_inspections WHERE asset_id=${completeDevice.id} AND purpose='RETURN'`,
      ),
    ),
    1,
  );

  // Immutable issued-kit snapshot: only one of two batteries is handed to this employee.
  let partialDevice = (await freshTools()).data.find((t) => t.tag === '__inv_CHECKLIST_FULL');
  assert.equal(partialDevice.status, 'AVAILABLE');
  const partialPath = '/inventory/assets/' + partialDevice.id + '/kit';
  let issuePrepared = (await operator.c.post(partialPath + '/prepare-issue', {})).data;
  assert.ok(issuePrepared.asset.version);
  const partialChecks = issuePrepared.items.map((i) => ({
    itemId: i.id,
    name: i.name,
    goodQuantity:
      i.name === 'Bateria / akumulator' ? 1 : i.name === 'Ładowarka' ? 0 : i.goodQuantity,
  }));
  const kitIssue = {
    requestId: randomUUID(),
    locationId: loc,
    employeeId: operator.employee,
    reference: '__inv_partial_kit',
    materials: [],
    assets: [
      {
        assetId: partialDevice.id,
        expectedVersion: issuePrepared.asset.version,
        kitChecks: partialChecks,
        comment: 'TEST jedna bateria, bez ładowarki',
      },
    ],
  };
  const noDevice = partialChecks.map((c) =>
    c.name.includes('Urządzenie') ? { ...c, goodQuantity: 0 } : c,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/issue-documents', {
        ...kitIssue,
        assets: [{ ...kitIssue.assets[0], kitChecks: noDevice }],
      })
    ).status,
    400,
  );
  const partialDoc = await operator.c.post('/inventory/issue-documents', kitIssue);
  assert.equal(partialDoc.status, 200, JSON.stringify(partialDoc.data));
  assert.equal(
    (await operator.c.post('/inventory/issue-documents', kitIssue)).data.id,
    partialDoc.data.id,
  );
  assert.equal(
    (
      await operator.c.post('/inventory/issue-documents', {
        ...kitIssue,
        assets: [{ ...kitIssue.assets[0], comment: 'Inny zestaw' }],
      })
    ).status,
    409,
  );
  const issuedDetail = (
    await operator.c.request('/inventory/issue-documents/' + partialDoc.data.id)
  ).data;
  const issuedSnapshot = JSON.parse(issuedDetail.tools[0].kitJson);
  assert.equal(issuedSnapshot.find((i) => i.name === 'Bateria / akumulator').quantity, 1);
  assert.equal(issuedSnapshot.find((i) => i.name === 'Ładowarka').quantity, 0);
  let returning = (await operator.c.post(partialPath + '/initialize', {})).data;
  assert.equal(
    returning.returnItems.find((i) => i.name === 'Bateria / akumulator').expectedQuantity,
    1,
  );
  assert.equal(returning.returnItems.find((i) => i.name === 'Ładowarka').expectedQuantity, 0);
  // Later kit additions are not retroactively charged to the employee.
  assert.equal(
    (
      await operator.c.post(partialPath, {
        requestId: randomUUID(),
        expectedVersion: returning.asset.version,
        action: 'ADD',
        name: 'TEST nowy uchwyt po wydaniu',
        expectedQuantity: 1,
        goodQuantity: 1,
        consumable: false,
        note: 'TEST późniejsza zmiana zestawu',
      })
    ).status,
    200,
  );
  returning = (await operator.c.request(partialPath)).data;
  assert.ok(!returning.returnItems.some((i) => i.name === 'TEST nowy uchwyt po wydaniu'));
  const partialReturn = {
    requestId: randomUUID(),
    expectedVersion: returning.asset.version,
    checks: returning.returnItems.map((i) => ({
      itemId: i.id,
      name: i.name,
      goodQuantity: i.expectedQuantity,
    })),
    comment: 'TEST zwrócono dokładnie wydany zestaw',
  };
  const excess = partialReturn.checks.map((c) =>
    c.name === 'Bateria / akumulator' ? { ...c, goodQuantity: 2 } : c,
  );
  assert.equal(
    (await operator.c.post(partialPath + '/check-in', { ...partialReturn, checks: excess })).status,
    400,
  );
  const returnedPartial = await operator.c.post(partialPath + '/check-in', partialReturn);
  assert.equal(returnedPartial.status, 200, JSON.stringify(returnedPartial.data));
  assert.equal(returnedPartial.data.asset.status, 'AVAILABLE');
  assert.equal(
    returnedPartial.data.items.find((i) => i.name === 'Bateria / akumulator').goodQuantity,
    2,
  );
  assert.equal(returnedPartial.data.items.find((i) => i.name === 'Ładowarka').goodQuantity, 1);
  const comparison = JSON.parse(returnedPartial.data.comparisons[0].comparisonJson);
  assert.deepEqual(
    comparison.filter((i) => i.name === 'Bateria / akumulator').map((i) => [i.issued, i.returned]),
    [[1, 1]],
  );
  assert.equal(
    JSON.parse(
      (await operator.c.request('/inventory/issue-documents/' + partialDoc.data.id)).data.tools[0]
        .kitJson,
    ).find((i) => i.name === 'Bateria / akumulator').quantity,
    1,
  );

  // Employee equipment profiles are visible to the employee or HR, warehouse register only within its location.
  const employeeTools = await operator.c.request('/employees/' + operator.employee + '/tools');
  assert.equal(employeeTools.status, 200, JSON.stringify(employeeTools.data));
  assert.ok(employeeTools.data.summary.returned > 0);
  assert.ok(employeeTools.data.summary.withDifferences > 0);
  assert.equal((await foreign.c.request('/employees/' + operator.employee + '/tools')).status, 403);
  assert.equal(
    (await operator.c.request('/employees/' + approver.employee + '/tools')).status,
    403,
  );
  assert.equal((await root.request('/employees/' + operator.employee + '/tools')).status, 200);
  const warehouseAssignments = await operator.c.request(
    '/inventory/assignments?locationId=' + loc + '&status=ALL',
  );
  assert.equal(warehouseAssignments.status, 200, JSON.stringify(warehouseAssignments.data));
  assert.ok(warehouseAssignments.data.items.every((a) => a.locationId === loc));
  assert.equal((await foreign.c.request('/inventory/assignments?locationId=' + loc)).status, 403);
  assert.equal(
    (await operator.c.request('/inventory/assignments?locationId=' + loc + '&status=invalid'))
      .status,
    400,
  );
  const partialAssignment = employeeTools.data.items.find(
    (a) => a.documentNumber === partialDoc.data.number,
  );
  assert.ok(partialAssignment);
  const profileDetail = await operator.c.request('/inventory/assignments/' + partialAssignment.id);
  assert.equal(profileDetail.status, 200, JSON.stringify(profileDetail.data));
  assert.deepEqual(
    profileDetail.data.items
      .filter((i) => i.name === 'Bateria / akumulator')
      .map((i) => [i.issued, i.returned, i.missingAtReturn]),
    [[1, 1, 0]],
  );
  assert.equal(profileDetail.data.items.find((i) => i.name === 'Ładowarka').issued, 0);
  assert.equal(
    (await foreign.c.request('/inventory/assignments/' + partialAssignment.id)).status,
    403,
  );
  const differences = await operator.c.request(
    '/employees/' + operator.employee + '/tools?status=DIFFERENCES',
  );
  assert.equal(differences.status, 200);
  assert.ok(
    differences.data.items.length > 0 &&
      differences.data.items.every((a) => a.returnedAt && a.hasDifferences),
  );
  assert.equal(
    (
      await operator.c.request(
        '/employees/' + operator.employee + '/tools?q=' + encodeURIComponent("%' OR 1=1 --"),
      )
    ).data.total,
    0,
  );
  const activeTool = (await freshTools()).data.find((t) => t.status === 'AVAILABLE');
  assert.equal(
    (
      await operator.c.post('/inventory/assets/' + activeTool.id + '/issue', {
        requestId: randomUUID(),
        expectedVersion: activeTool.version,
        employeeId: operator.employee,
        reference: '__inv_profile_open',
      })
    ).status,
    200,
  );
  const activeList = await operator.c.request(
    '/employees/' +
      operator.employee +
      '/tools?status=OPEN&q=' +
      encodeURIComponent(activeTool.tag),
  );
  assert.equal(activeList.status, 200);
  assert.ok(
    activeList.data.items.some((a) => a.assetId === activeTool.id && a.returnedAt === null),
  );
  const activeDetail = (
    await operator.c.request('/inventory/assignments/' + activeList.data.items[0].id)
  ).data;
  assert.ok(activeDetail.items.every((i) => i.returned === null && i.missingAtReturn === null));
  assert.ok(
    !(
      await operator.c.request(
        '/inventory/assignments?locationId=' + hallB.data.locationIds[0] + '&status=ALL',
      )
    ).data.items.some((a) => a.assetId === activeTool.id),
  );
  console.log(
    'PASS: own/HR employee equipment visibility, scoped warehouse assignment register, historical kit/return quantities, open vs missing distinction, filters and cross-employee/location isolation',
  );
  console.log(
    'PASS: selected issued-kit snapshot, zero/nonissued elements, immutable WYD history, return against actual assignment, excess rejection and later kit additions excluded',
  );
  console.log(
    'PASS: receipt and return checklists, unchecked missing quantities, inspection comments/history, atomic rollback, scope and idempotent retry protection',
  );
  console.log(
    'PASS: incomplete physical device return, warning and blocked issue, replacement SN and before/after history, stale/retry/scope protection; independent FIFO/orders/issues/returns in two halls, legacy unassigned orders excluded',
  );
  console.log(
    'PASS: FIFO across orders and surplus, fractional bags, idempotency, bounded unused material returns and concurrent returns, mandatory kit completeness',
  );
  console.log(
    'PASS: hall/sector structure, atomic 3-sector creation, scoped management, duplicate/stale rejection and stock-preserving rename; atomic multi-line receipt documents, shared order version, partial/full receipt, retries and rollback; atomic combined material/tool issue documents, mixed lines, permissions, idempotency, rollback, duplicate lines, tool races and ledger links; warehouse minimum/target, aggregate locations and empty stock, stale versions, replenishment concurrency, incoming orders and partial receipts, combined category/type/packaging/power filters before pagination, literal search, original tool power and status, catalog variants, typed features, purchase units and immutable snapshots, scoped permissions, approval before receipt, partial/over receipts, retries, unit precision, concurrent nonnegative stock, serialized tools and original kit, duplicate-tag atomic rollback, issue/return concurrency, history and existing manual order compatibility.',
  );
} finally {
  cleanup();
}
