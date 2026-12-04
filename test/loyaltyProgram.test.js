/**
 * Loyalty Program calculation, schema migration, invoice earn timing,
 * tier + spend-threshold multipliers, stacking modes, and expiry tests.
 * Run with: ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron --test test/loyaltyProgram.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let db = null;
let companies = null;
let customers = null;
let products = null;
let sales = null;
let skipReason = false;

try {
  const Database = require('better-sqlite3');
  new Database(':memory:').close();
  db = require('../main/db/index');
  companies = require('../main/db/companies');
  customers = require('../main/db/customers');
  products = require('../main/db/products');
  sales = require('../main/db/sales');
} catch (_) {
  skipReason = 'better-sqlite3 is compiled for Electron ABI; run via ELECTRON_RUN_AS_NODE=1 electron --test';
}

function withTempDb(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-loyalty-'));
  try {
    db.initDb(dir);
    return fn();
  } finally {
    try { db.closeDb(); } catch (_) { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('tier resolution, spend multipliers ($500 -> 1.2x, $1000 -> 1.3x), and stacking modes', { skip: skipReason }, () => {
  const baseSettings = {
    pointsPerUsd: 1,
    tiers: [
      { id: 'bronze', name: 'Bronze', minPoints: 0, multiplier: 1 },
      { id: 'silver', name: 'Silver', minPoints: 500, multiplier: 1.2 },
      { id: 'gold', name: 'Gold', minPoints: 2000, multiplier: 1.5 },
    ],
    spendRules: [
      { id: 's500', minAmountUsd: 500, multiplier: 1.2, label: 'Invoice $500+' },
      { id: 's1000', minAmountUsd: 1000, multiplier: 1.3, label: 'Invoice $1,000+' },
    ],
  };

  // Bronze member spending $600 -> 1.0 * 1.2 = 1.2x -> 720 pts
  const r1 = customers.computeLoyaltyEarned({
    invoiceTotalUsd: 600,
    currentPoints: 100,
    settings: { ...baseSettings, multiplierStackMode: 'multiply' },
  });
  assert.equal(r1.tier.name, 'Bronze');
  assert.equal(r1.spendRule.label, 'Invoice $500+');
  assert.equal(r1.effectiveMultiplier, 1.2);
  assert.equal(r1.earnedPoints, 720);

  // Gold member spending $1000 under multiply: 1.5 * 1.3 = 1.95x -> 1950 pts
  const r2 = customers.computeLoyaltyEarned({
    invoiceTotalUsd: 1000,
    currentPoints: 2200,
    settings: { ...baseSettings, multiplierStackMode: 'multiply' },
  });
  assert.equal(r2.tier.name, 'Gold');
  assert.equal(r2.spendRule.label, 'Invoice $1,000+');
  assert.equal(r2.effectiveMultiplier, 1.95);
  assert.equal(r2.earnedPoints, 1950);

  // Same under highest: max(1.5, 1.3) = 1.5x -> 1500 pts
  const r3 = customers.computeLoyaltyEarned({
    invoiceTotalUsd: 1000,
    currentPoints: 2200,
    settings: { ...baseSettings, multiplierStackMode: 'highest' },
  });
  assert.equal(r3.effectiveMultiplier, 1.5);
  assert.equal(r3.earnedPoints, 1500);

  // Same under add_bonus: 1 + 0.5 + 0.3 = 1.8x -> 1800 pts
  const r4 = customers.computeLoyaltyEarned({
    invoiceTotalUsd: 1000,
    currentPoints: 2200,
    settings: { ...baseSettings, multiplierStackMode: 'add_bonus' },
  });
  assert.equal(r4.effectiveMultiplier, 1.8);
  assert.equal(r4.earnedPoints, 1800);
});

test('awardTiming on_paid vs on_invoice, idempotency, and rolling expiry renewal', { skip: skipReason }, () => {
  withTempDb(() => {
    const co = companies.create({ name: 'KT Ceramic' });
    const cust = customers.saveCustomer({ companyId: co.id, name: 'Borey Builder' });
    const prod = products.create({
      companyId: co.id,
      sku: 'TILE-VIP',
      name: 'Porcelain Tile',
      unit: 'box',
      priceRetail: 500,
      stockQty: 100,
    });

    customers.saveLoyaltySettings({
      companyId: co.id,
      enabled: true,
      pointsPerUsd: 1,
      usdPerPoint: 0.01,
      minRedeemPoints: 100,
      awardTiming: 'on_paid',
      multiplierStackMode: 'multiply',
      expiryEnabled: true,
      expiryDays: 90,
      renewExpiryOnEarn: true,
      showOnInvoice: true,
    });

    // 1. Unpaid invoice does NOT award points when awardTiming = on_paid
    const inv = sales.createDoc({
      companyId: co.id,
      docType: 'invoice',
      customerId: cust.id,
      customerName: cust.name,
      status: 'unpaid',
      lines: [{ productId: prod.id, sku: prod.sku, name: prod.name, qty: 2, unitPrice: 500, discountPct: 0 }],
    });
    assert.equal(inv.grandTotal, 1000);
    assert.equal(customers.getCustomer(cust.id).loyaltyPoints, 0);

    // 2. Partial payment still unpaid -> no points
    sales.recordPayment({ documentId: inv.id, amount: 400, method: 'cash' });
    assert.equal(customers.getCustomer(cust.id).loyaltyPoints, 0);

    // 3. Final payment marks Paid -> awards $1000 * 1.3x = 1300 pts + sets 90d expiry
    sales.recordPayment({ documentId: inv.id, amount: 600, method: 'aba' });
    const afterPaid = customers.getCustomer(cust.id);
    assert.equal(afterPaid.loyaltyPoints, 1300);
    assert.ok(afterPaid.loyaltyExpiresAt > Date.now() + 80 * 86400000);

    // 4. Re-updating the paid doc is idempotent (never double-awards)
    sales.updateDoc(inv.id, { notes: 'Updated remark' });
    assert.equal(customers.getCustomer(cust.id).loyaltyPoints, 1300);

    // 5. Switch to on_invoice & backdate customer expiry to test stale expiry clear + immediate earn
    customers.saveLoyaltySettings({
      companyId: co.id,
      enabled: true,
      pointsPerUsd: 1,
      awardTiming: 'on_invoice',
      expiryEnabled: true,
      expiryDays: 30,
      renewExpiryOnEarn: true,
    });

    // Backdate customer's expiry to the past so old 1300 pts are expired before next earn
    const pastTs = Date.now() - 86400000;
    db.getDb().prepare('UPDATE customers SET loyalty_expires_at = ? WHERE id = ?').run(pastTs, cust.id);

    const inv2 = sales.createDoc({
      companyId: co.id,
      docType: 'invoice',
      customerId: cust.id,
      customerName: cust.name,
      status: 'unpaid',
      lines: [{ productId: prod.id, sku: prod.sku, name: prod.name, qty: 1, unitPrice: 500, discountPct: 0 }],
    });
    assert.equal(inv2.grandTotal, 500);
    // Expired 1300 -> 0 (Bronze 1.0x), $500 spend rule -> 1.2x => +600 pts with fresh 30d expiry
    const afterExp = customers.getCustomer(cust.id);
    assert.equal(afterExp.loyaltyPoints, 600);
    assert.ok(afterExp.loyaltyExpiresAt > Date.now() + 25 * 86400000);

    const ledger = customers.listLoyaltyLedger(co.id, cust.id);
    assert.ok(ledger.some((l) => l.reason === 'Points expired' && l.pointsDelta === -1300));
  });
});
