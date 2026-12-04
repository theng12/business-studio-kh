const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let db = null;
let companies = null;
let products = null;
let sales = null;
let skipReason = false;

try {
  const Database = require('better-sqlite3');
  new Database(':memory:').close();
  db = require('../main/db/index');
  companies = require('../main/db/companies');
  products = require('../main/db/products');
  sales = require('../main/db/sales');
} catch (_) {
  skipReason = 'better-sqlite3 is compiled for Electron ABI; run via ELECTRON_RUN_AS_NODE=1 electron --test';
}

function withTempDb(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-bundles-'));
  try {
    db.initDb(dir);
    return fn();
  } finally {
    try { db.closeDb(); } catch (_) { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('product types (goods, service, bundle), self-reference guard, and virtual buildable stock', { skip: skipReason }, () => {
  withTempDb(() => {
    const co = companies.create({ name: 'KT Ceramic' });

    const inlet = products.create({
      companyId: co.id,
      sku: 'PART-INLET',
      name: 'Water Inlet',
      unit: 'pcs',
      priceRetail: 8,
      priceWholesale: 5,
      stockQty: 1000,
    });
    assert.equal(inlet.productType, 'goods');

    const outletA = products.create({
      companyId: co.id,
      sku: 'PART-OUT-A',
      name: 'Outlet A',
      unit: 'pcs',
      priceRetail: 12,
      priceWholesale: 8,
      stockQty: 200,
      productType: 'goods',
    });

    const outletB = products.create({
      companyId: co.id,
      sku: 'PART-OUT-B',
      name: 'Outlet B',
      unit: 'pcs',
      priceRetail: 14,
      priceWholesale: 9,
      stockQty: 200,
      productType: 'goods',
    });

    const svc = products.create({
      companyId: co.id,
      sku: 'SVC-INSTALL',
      name: 'Toilet Installation Service',
      unit: 'job',
      priceRetail: 25,
      stockQty: 10,
      productType: 'service',
    });
    assert.equal(svc.productType, 'service');

    const bundle = products.create({
      companyId: co.id,
      sku: 'KIT-TOILET-SET',
      name: 'Complete Toilet Fittings Kit',
      unit: 'set',
      priceRetail: 22,
      priceWholesale: 15,
      productType: 'bundle',
    });
    assert.equal(bundle.productType, 'bundle');
    assert.equal(bundle.stockQty, 0);
    assert.equal(bundle.bundleStockQty, 0);
    assert.deepEqual(bundle.bundleItems, []);

    // Reject self-reference
    assert.throws(() => {
      products.saveBundleItems(bundle.id, [
        { componentProductId: bundle.id, qtyPerBundle: 1, slotName: '' },
      ]);
    }, /cannot include itself/i);

    // Save fixed + swappable choice slot components
    const saved = products.saveBundleItems(bundle.id, [
      { componentProductId: inlet.id, qtyPerBundle: 1, slotName: '', isDefault: true, sortOrder: 0 },
      { componentProductId: outletA.id, qtyPerBundle: 1, slotName: 'Outlet', isDefault: true, sortOrder: 1 },
      { componentProductId: outletB.id, qtyPerBundle: 1, slotName: 'Outlet', isDefault: false, sortOrder: 2 },
    ]);
    assert.equal(saved.length, 3);
    assert.equal(saved[0].componentSku, 'PART-INLET');
    assert.equal(saved[0].componentName, 'Water Inlet');
    assert.equal(saved[0].componentStockQty, 1000);
    assert.equal(saved[0].componentPriceRetail, 8);
    assert.equal(saved[0].componentPriceWholesale, 5);
    assert.equal(saved[0].componentUnit, 'pcs');
    assert.equal(saved[1].slotName, 'Outlet');
    assert.equal(saved[1].isDefault, true);
    assert.equal(saved[2].slotName, 'Outlet');
    assert.equal(saved[2].isDefault, false);

    // Live virtual buildable stock on get() and list()
    const fetched = products.get(bundle.id);
    assert.equal(fetched.bundleStockQty, 200);
    assert.equal(fetched.stockQty, 200);
    assert.equal(fetched.bundleItems.length, 3);

    const listed = products.list(co.id);
    const listedBundle = listed.find((p) => p.id === bundle.id);
    assert.ok(listedBundle);
    assert.equal(listedBundle.bundleStockQty, 200);
    assert.equal(listedBundle.stockQty, 200);
    assert.equal(listedBundle.bundleItems.length, 3);

    // Verify qtyPerBundle > 1 bottleneck math (2 inlets per set -> 500, Outlet max = 200 -> min = 200)
    // Lower Inlet to 100 with qtyPerBundle = 2 -> 50 buildable sets
    products.update(inlet.id, { stockQty: 100 });
    products.saveBundleItems(bundle.id, [
      { componentProductId: inlet.id, qtyPerBundle: 2, slotName: '' },
      { componentProductId: outletA.id, qtyPerBundle: 1, slotName: 'Outlet', isDefault: true },
      { componentProductId: outletB.id, qtyPerBundle: 1, slotName: 'Outlet', isDefault: false },
    ]);
    assert.equal(products.get(bundle.id).bundleStockQty, 50);
  });
});

test('selling bundle deducts selected components (products + warehouse_stock), leaves unselected untouched, and service never deducts stock', { skip: skipReason }, () => {
  withTempDb(() => {
    const co = companies.create({ name: 'KT Ceramic' });
    const rawDb = db.getDb();

    const inlet = products.create({
      companyId: co.id,
      sku: 'PART-INLET',
      name: 'Water Inlet',
      unit: 'pcs',
      priceRetail: 8,
      stockQty: 1000,
    });
    const outletA = products.create({
      companyId: co.id,
      sku: 'PART-OUT-A',
      name: 'Outlet A',
      unit: 'pcs',
      priceRetail: 12,
      stockQty: 200,
    });
    const outletB = products.create({
      companyId: co.id,
      sku: 'PART-OUT-B',
      name: 'Outlet B',
      unit: 'pcs',
      priceRetail: 14,
      stockQty: 200,
    });
    const svc = products.create({
      companyId: co.id,
      sku: 'SVC-INSTALL',
      name: 'Installation',
      unit: 'job',
      priceRetail: 25,
      stockQty: 50,
      productType: 'service',
    });
    const bundle = products.create({
      companyId: co.id,
      sku: 'KIT-FLUSH',
      name: 'Flush Valve Kit',
      unit: 'set',
      priceRetail: 20,
      productType: 'bundle',
    });

    products.saveBundleItems(bundle.id, [
      { componentProductId: inlet.id, qtyPerBundle: 1, slotName: '' },
      { componentProductId: outletA.id, qtyPerBundle: 1, slotName: 'Outlet', isDefault: true },
      { componentProductId: outletB.id, qtyPerBundle: 1, slotName: 'Outlet', isDefault: false },
    ]);

    // Seed warehouse_stock rows for branch-1 to verify warehouse deduction too
    const branchId = 'branch-main';
    const now = Date.now();
    const insWh = rawDb.prepare(`
      INSERT INTO warehouse_stock (id, company_id, branch_id, product_id, batch_lot, qty, updated_at)
      VALUES (?, ?, ?, ?, '', ?, ?)
    `);
    insWh.run('wh-inlet', co.id, branchId, inlet.id, 1000, now);
    insWh.run('wh-outA', co.id, branchId, outletA.id, 200, now);
    insWh.run('wh-outB', co.id, branchId, outletB.id, 200, now);
    insWh.run('wh-svc', co.id, branchId, svc.id, 50, now);

    // 1. Sell 5 sets with Outlet A selected + 2 service jobs
    const sale = sales.createDoc({
      companyId: co.id,
      branchId,
      docType: 'pos',
      paymentMethod: 'cash',
      lines: [
        {
          productId: bundle.id,
          sku: bundle.sku,
          name: bundle.name,
          unit: 'set',
          qty: 5,
          unitPrice: 20,
          bundleSelections: [
            { componentProductId: inlet.id, sku: inlet.sku, name: inlet.name, qtyPerBundle: 1, slotName: '' },
            { componentProductId: outletA.id, sku: outletA.sku, name: outletA.name, qtyPerBundle: 1, slotName: 'Outlet' },
          ],
        },
        {
          productId: svc.id,
          sku: svc.sku,
          name: svc.name,
          unit: 'job',
          qty: 2,
          unitPrice: 25,
        },
      ],
    });

    // bundleSelections persisted and returned on getDoc()
    assert.equal(sale.lines.length, 2);
    assert.equal(sale.lines[0].bundleSelections.length, 2);
    assert.equal(sale.lines[0].bundleSelections[0].componentProductId, inlet.id);
    assert.equal(sale.lines[0].bundleSelections[1].componentProductId, outletA.id);
    assert.equal(sale.lines[1].bundleSelections, null);

    // Component stock deducted: Inlet 995, Outlet A 195, Outlet B untouched 200
    assert.equal(products.get(inlet.id).stockQty, 995);
    assert.equal(products.get(outletA.id).stockQty, 195);
    assert.equal(products.get(outletB.id).stockQty, 200);
    // Service product stock untouched
    assert.equal(products.get(svc.id).stockQty, 50);

    // Warehouse stock matches
    const getWh = (pid) => rawDb.prepare('SELECT qty FROM warehouse_stock WHERE branch_id = ? AND product_id = ?').get(branchId, pid).qty;
    assert.equal(getWh(inlet.id), 995);
    assert.equal(getWh(outletA.id), 195);
    assert.equal(getWh(outletB.id), 200);
    assert.equal(getWh(svc.id), 50);

    // Live virtual stock of bundle: min(995, max(195, 200)) = 200
    assert.equal(products.get(bundle.id).bundleStockQty, 200);

    // 2. Return 2 sets with restock=true and Outlet A selected
    const ret = sales.createDoc({
      companyId: co.id,
      branchId,
      docType: 'return',
      sourceDocId: sale.id,
      restock: true,
      lines: [
        {
          productId: bundle.id,
          sku: bundle.sku,
          name: bundle.name,
          unit: 'set',
          qty: 2,
          unitPrice: 20,
          bundleSelections: [
            { componentProductId: inlet.id, sku: inlet.sku, name: inlet.name, qtyPerBundle: 1, slotName: '' },
            { componentProductId: outletA.id, sku: outletA.sku, name: outletA.name, qtyPerBundle: 1, slotName: 'Outlet' },
          ],
        },
      ],
    });
    assert.equal(ret.restock, true);
    assert.equal(products.get(inlet.id).stockQty, 997);
    assert.equal(products.get(outletA.id).stockQty, 197);
    assert.equal(products.get(outletB.id).stockQty, 200);
    assert.equal(getWh(inlet.id), 997);
    assert.equal(getWh(outletA.id), 197);

    // 3. Quotation -> Invoice conversion preserves bundleSelections and deducts on invoice
    const qt = sales.createDoc({
      companyId: co.id,
      branchId,
      docType: 'quotation',
      lines: [
        {
          productId: bundle.id,
          sku: bundle.sku,
          name: bundle.name,
          qty: 3,
          unitPrice: 20,
          bundleSelections: [
            { componentProductId: inlet.id, sku: inlet.sku, name: inlet.name, qtyPerBundle: 1, slotName: '' },
            { componentProductId: outletB.id, sku: outletB.sku, name: outletB.name, qtyPerBundle: 1, slotName: 'Outlet' },
          ],
        },
      ],
    });
    assert.equal(products.get(outletB.id).stockQty, 200, 'Quotation does not deduct stock');

    const inv = sales.convertDoc(qt.id, 'invoice');
    assert.equal(inv.lines[0].bundleSelections[1].componentProductId, outletB.id);
    assert.equal(products.get(inlet.id).stockQty, 994);
    assert.equal(products.get(outletA.id).stockQty, 197);
    assert.equal(products.get(outletB.id).stockQty, 197);

    // 4. Fallback when bundleSelections is omitted: uses fixed + default slot (Outlet A)
    sales.createDoc({
      companyId: co.id,
      branchId,
      docType: 'invoice',
      lines: [
        {
          productId: bundle.id,
          sku: bundle.sku,
          name: bundle.name,
          qty: 4,
          unitPrice: 20,
        },
      ],
    });
    assert.equal(products.get(inlet.id).stockQty, 990);
    assert.equal(products.get(outletA.id).stockQty, 193);
    assert.equal(products.get(outletB.id).stockQty, 197);
  });
});
