const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let db = null;
let companies = null;
let products = null;
let skipReason = false;

try {
  const Database = require('better-sqlite3');
  const probe = new Database(':memory:');
  probe.close();
  db = require('../main/db');
  companies = require('../main/db/companies');
  products = require('../main/db/products');
} catch (_) {
  skipReason = 'better-sqlite3 is compiled for Electron ABI; run via ELECTRON_RUN_AS_NODE=1 electron --test';
}

function withTempDb(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-barcode-uniq-'));
  try {
    db.initDb(dir);
    return fn();
  } finally {
    try { db.closeDb(); } catch (_) { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('create and update reject duplicate barcodes within the same company', { skip: skipReason }, () => {
  withTempDb(() => {
    const co1 = companies.create({ name: 'KT Ceramic' });
    const co2 = companies.create({ name: 'KT Stone' });

    const p1 = products.create({
      companyId: co1.id,
      sku: 'KT-001',
      name: 'Chrome Faucet',
      barcode: ' 8840000000018 ',
    });
    assert.equal(p1.barcode, '8840000000018');

    // Duplicate on create (even with whitespace) must fail loudly naming KT-001
    assert.throws(
      () => products.create({
        companyId: co1.id,
        sku: 'KT-002',
        name: 'Matte Faucet',
        barcode: '8840000000018',
      }),
      /Barcode "8840000000018" is already assigned to KT-001 \(Chrome Faucet\)/,
    );

    // Different company may use the same barcode
    const otherCo = products.create({
      companyId: co2.id,
      sku: 'KS-001',
      barcode: '8840000000018',
    });
    assert.equal(otherCo.barcode, '8840000000018');

    // Multiple products with blank/whitespace barcodes are allowed and normalize to null
    const p2 = products.create({ companyId: co1.id, sku: 'KT-002', barcode: '   ' });
    const p3 = products.create({ companyId: co1.id, sku: 'KT-003', barcode: null });
    assert.equal(p2.barcode, null);
    assert.equal(p3.barcode, null);

    // Updating p2 to p1's barcode must fail
    assert.throws(
      () => products.update(p2.id, { barcode: '8840000000018' }),
      /Barcode "8840000000018" is already assigned to KT-001/,
    );

    // Updating p1 keeping its own barcode must succeed
    const updatedP1 = products.update(p1.id, { name: 'Chrome Faucet Pro', barcode: '8840000000018' });
    assert.equal(updatedP1.name, 'Chrome Faucet Pro');
    assert.equal(updatedP1.barcode, '8840000000018');

    // Case-insensitive collision check for Code 128 barcodes
    products.update(p2.id, { barcode: 'KT-ABC-100' });
    assert.throws(
      () => products.update(p3.id, { barcode: 'kt-abc-100' }),
      /already assigned to KT-002/,
    );
  });
});
