const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let db = null;
let companies = null;
let suppliers = null;
let products = null;
let ops = null;
let sales = null;
let skipReason = false;

try {
  const Database = require('better-sqlite3');
  new Database(':memory:').close();
  db = require('../main/db/index');
  companies = require('../main/db/companies');
  suppliers = require('../main/db/suppliers');
  products = require('../main/db/products');
  ops = require('../main/db/purchasingOps');
  sales = require('../main/db/sales');
} catch (_) {
  skipReason = 'better-sqlite3 is compiled for Electron ABI; run via ELECTRON_RUN_AS_NODE=1 electron --test';
}

function withTempDb(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-purchasing-ops-'));
  try {
    db.initDb(dir);
    return fn();
  } finally {
    try { db.closeDb(); } catch (_) { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('Purchase-In, Purchase Return, Supplier Statement, and Sales partial payments work end-to-end', { skip: skipReason }, () => {
  withTempDb(() => {
    const co = companies.create({ name: 'KT Ceramic' });
    const sup = suppliers.create({ companyId: co.id, name: 'Foshan Ceramics Co.' });
    const prod = products.create({ companyId: co.id, sku: 'TILE-6060', name: '60x60 Marble Tile', priceRetail: 12, stockQty: 10 });

    // 1. Purchase-In increments stock and tracks damaged qty
    const rec = ops.createReceipt({
      companyId: co.id,
      supplierId: sup.id,
      lines: [{ productId: prod.id, sku: prod.sku, name: prod.name, receivedQty: 50, damagedQty: 2, unitCost: 6 }],
    });
    assert.equal(rec.receiptNumber, 'PI-0001');
    assert.equal(rec.totalAmount, 300);
    assert.equal(rec.damagedQty, 2);
    assert.equal(products.get(prod.id).stockQty, 60);

    // 2. Purchase Return deducts stock and credits supplier
    const ret = ops.createReturn({
      companyId: co.id,
      supplierId: sup.id,
      reason: 'Broken corners',
      deductStock: true,
      lines: [{ productId: prod.id, sku: prod.sku, name: prod.name, qty: 5, unitCost: 6 }],
    });
    assert.equal(ret.returnNumber, 'PR-0001');
    assert.equal(products.get(prod.id).stockQty, 55);

    // 3. Supplier Payment + Statement balance check: 300 - 30 - 100 = 170
    ops.recordSupplierPayment({ companyId: co.id, supplierId: sup.id, amount: 100, method: 'bank', reference: 'TT-01' });
    const stmts = ops.getSupplierStatements(co.id);
    assert.equal(stmts.length, 1);
    assert.equal(stmts[0].totalReceived, 300);
    assert.equal(stmts[0].totalReturned, 30);
    assert.equal(stmts[0].totalPaid, 100);
    assert.equal(stmts[0].balanceDue, 170);
    assert.equal(ops.getSupplierLedger(co.id, sup.id).length, 3);

    // 4. Sales partial/deposit payment transitions invoice unpaid -> partial -> paid
    const inv = sales.createDoc({
      companyId: co.id,
      docType: 'invoice',
      customerName: 'Builder Co.',
      lines: [{ productId: prod.id, sku: prod.sku, name: prod.name, qty: 10, unitPrice: 12 }],
    });
    assert.equal(inv.status, 'unpaid');
    const p1 = sales.recordPayment({ documentId: inv.id, amount: 40, method: 'aba', reference: 'Deposit' });
    assert.equal(p1.doc.status, 'partial');
    assert.equal(p1.doc.paidTotal, 40);
    const p2 = sales.recordPayment({ documentId: inv.id, amount: 80, method: 'cash' });
    assert.equal(p2.doc.status, 'paid');
    assert.equal(p2.doc.paidTotal, 120);
    assert.equal(sales.listPayments(inv.id).length, 2);
  });
});
