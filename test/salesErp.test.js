const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let db = null;
let companies = null;
let products = null;
let sales = null;
let audit = null;
let skipReason = false;

try {
  const Database = require('better-sqlite3');
  new Database(':memory:').close();
  db = require('../main/db/index');
  companies = require('../main/db/companies');
  products = require('../main/db/products');
  sales = require('../main/db/sales');
  audit = require('../main/db/auditLog');
} catch (_) {
  skipReason = 'better-sqlite3 is compiled for Electron ABI; run via ELECTRON_RUN_AS_NODE=1 electron --test';
}

function withTempDb(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-sales-erp-'));
  try {
    db.initDb(dir);
    return fn();
  } finally {
    try { db.closeDb(); } catch (_) { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('POS sale deducts stock, converts Quotation -> Order -> Invoice -> Return with restock, and logs per-doc history', { skip: skipReason }, () => {
  withTempDb(() => {
    const co = companies.create({ name: 'KT Ceramic' });
    const prod = products.create({
      companyId: co.id,
      sku: 'AV-K1922-SS',
      name: 'KASA Angle Valve',
      priceRetail: 5.2,
      stockQty: 100,
    });

    // 1. POS Sale deducts tracked stock
    const pos = sales.createDoc({
      companyId: co.id,
      docType: 'pos',
      paymentMethod: 'aba',
      lines: [{ productId: prod.id, sku: prod.sku, name: prod.name, qty: 4, unitPrice: 5.2 }],
    });
    assert.equal(pos.docNumber, 'POS-0001');
    assert.equal(pos.grandTotal, 20.8);
    assert.equal(products.get(prod.id).stockQty, 96);

    // 2. Quotation -> Sales Order -> Invoice -> Return (with restock)
    const qt = sales.createDoc({
      companyId: co.id,
      docType: 'quotation',
      customerName: 'Sokha Construction',
      lines: [{ productId: prod.id, sku: prod.sku, name: prod.name, qty: 10, unitPrice: 5.0 }],
    });
    assert.equal(qt.docNumber, 'QT-0001');
    assert.equal(products.get(prod.id).stockQty, 96, 'Quotation does not deduct stock');

    const order = sales.convertDoc(qt.id, 'order');
    assert.equal(order.docNumber, 'SO-0001');
    assert.equal(sales.getDoc(qt.id).status, 'converted');

    const inv = sales.convertDoc(order.id, 'invoice');
    assert.equal(inv.docNumber, 'INV-0001');
    assert.equal(products.get(prod.id).stockQty, 86, 'Invoice deducts stock');

    const ret = sales.createDoc({
      companyId: co.id,
      docType: 'return',
      sourceDocId: inv.id,
      restock: true,
      lines: [{ productId: prod.id, sku: prod.sku, name: prod.name, qty: 2, unitPrice: 5.0 }],
    });
    assert.equal(ret.docNumber, 'RET-0001');
    assert.equal(products.get(prod.id).stockQty, 88, 'Restock return adds qty back');

    // 3. Per-document audit history exists for the invoice
    const hist = audit.listForEntity('sales_doc', inv.id);
    assert.ok(hist.length >= 1, 'invoice has its own audit trail');

    // 4. Promotions & Price Rules CRUD
    const promo = sales.savePromotion({
      companyId: co.id,
      name: 'Contractor 10%',
      code: 'build10',
      kind: 'percent',
      value: 10,
      minOrderAmount: 50,
    });
    assert.equal(promo.code, 'BUILD10');
    assert.equal(sales.listPromotions(co.id).length, 1);

    const rule = sales.savePriceRule({
      companyId: co.id,
      name: 'Wholesale 10+ pcs',
      tier: 'wholesale',
      minQty: 10,
      adjustmentKind: 'percent_discount',
      adjustmentValue: 8,
    });
    assert.equal(rule.tier, 'wholesale');
    assert.equal(sales.listPriceRules(co.id).length, 1);
  });
});
