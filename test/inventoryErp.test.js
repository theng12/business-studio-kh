const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let db = null;
let companies = null;
let products = null;
let inv = null;
let sales = null;
let skipReason = false;

try {
  const Database = require('better-sqlite3');
  new Database(':memory:').close();
  db = require('../main/db/index');
  companies = require('../main/db/companies');
  products = require('../main/db/products');
  inv = require('../main/db/inventory');
  sales = require('../main/db/sales');
} catch (_) {
  skipReason = 'better-sqlite3 is compiled for Electron ABI; run via ELECTRON_RUN_AS_NODE=1 electron --test';
}

function withTempDb(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-inventory-erp-'));
  try {
    db.initDb(dir);
    return fn();
  } finally {
    try { db.closeDb(); } catch (_) { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('Inventory overview, transfers, adjustments, stock history, and Product/Sales overviews work end-to-end', { skip: skipReason }, () => {
  withTempDb(() => {
    const co = companies.create({ name: 'KT Ceramic' });
    const p1 = products.create({ companyId: co.id, sku: 'BL-D41', name: 'Tile D41', priceRetail: 10, priceWholesale: 6, stockQty: 100 });
    products.create({ companyId: co.id, sku: 'BL-NO-PRICE', name: 'Unpriced Item', stockQty: 0 });

    // Stock adjustment (+20 with batch lot)
    const adj = inv.createAdjustment({
      companyId: co.id,
      branchId: 'wh-kiensvay',
      reason: 'Opening stock',
      lines: [{ productId: p1.id, sku: p1.sku, name: p1.name, batchLot: 'SHADE-A1', qtyDelta: 20 }],
    });
    assert.equal(adj.adjustmentNumber, 'ADJ-0001');
    assert.equal(products.get(p1.id).stockQty, 120);

    // Inter-warehouse transfer
    const tr = inv.createTransfer({
      companyId: co.id,
      fromBranchId: 'wh-kiensvay',
      toBranchId: 'wh-vengsreng',
      lines: [{ productId: p1.id, sku: p1.sku, name: p1.name, batchLot: 'SHADE-A1', qty: 10 }],
    });
    assert.equal(tr.transferNumber, 'TR-0001');
    assert.equal(inv.listMovements(co.id).length, 3); // 1 adj + transfer_out + transfer_in

    // Sale for overview verification
    sales.createDoc({
      companyId: co.id,
      docType: 'pos',
      lines: [{ productId: p1.id, sku: p1.sku, name: p1.name, qty: 5, unitPrice: 10 }],
    });

    const invOv = inv.getInventoryOverview(co.id, { days: 30 });
    assert.equal(invOv.productCount, 2);
    assert.equal(invOv.onHandQty, 115);
    assert.equal(invOv.outOfStock, 1);

    const prodOv = inv.getProductOverview(co.id, { days: 30 });
    assert.equal(prodOv.priceChecks.noRetailPrice, 1);
    assert.equal(prodOv.salesRevenue, 50);

    const salesOv = inv.getSalesOverview(co.id, { days: 30 });
    assert.equal(salesOv.revenue, 50);
    assert.equal(salesOv.posCount, 1);
  });
});
