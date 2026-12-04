/**
 * Native SQLite tests for Customers CRM, Loyalty, AR Statements, and Executive Reports Hub.
 * Run with: ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron --test test/customersReports.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { initDb, closeDb } = require('../main/db/index');
const companies = require('../main/db/companies');
const products = require('../main/db/products');
const sales = require('../main/db/sales');
const customers = require('../main/db/customers');

let tmpDir;
let companyId;

test.before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-cust-'));
  initDb(tmpDir);
  const co = companies.create({ name: 'KT Ceramic Test' });
  companyId = co.id;
});

test.after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Customers CRUD, Groups, Loyalty Points, AR Statements & Executive Reports', () => {
  const grp = customers.saveGroup({
    companyId,
    name: 'Contractors',
    discountPct: 8,
    defaultCreditLimitUsd: 5000,
    defaultPaymentTermsDays: 30,
  });
  assert.equal(grp.name, 'Contractors');
  assert.equal(grp.discountPct, 8);

  const c = customers.saveCustomer({
    companyId,
    name: 'Sokha Builders',
    phone: '012 888 999',
    groupId: grp.id,
    creditLimitUsd: 5000,
    paymentTermsDays: 30,
  });
  assert.match(c.code, /^CUS-/);
  assert.equal(c.groupName, 'Contractors');

  // Loyalty settings + manual points adjustment
  const ls = customers.saveLoyaltySettings({
    companyId,
    enabled: true,
    pointsPerUsd: 2,
    usdPerPoint: 0.01,
    minRedeemPoints: 50,
    tierSilverPoints: 500,
    tierGoldPoints: 2000,
    tierVipPoints: 5000,
  });
  assert.equal(ls.pointsPerUsd, 2);
  const updated = customers.adjustLoyaltyPoints({
    companyId,
    customerId: c.id,
    pointsDelta: 250,
    reason: 'Welcome bonus',
  });
  assert.equal(updated.loyaltyPoints, 250);
  const ledger = customers.listLoyaltyLedger(companyId, c.id);
  assert.equal(ledger.length, 1);

  // Create a product + unpaid invoice to exercise AR Statements & Executive Reports
  const p = products.create({
    companyId,
    sku: 'TILE-6060',
    name: 'Porcelain Tile 60x60',
    priceRetail: 18,
    priceWholesale: 10,
    stockQty: 100,
  });
  sales.createDoc({
    companyId,
    docType: 'invoice',
    customerName: 'Sokha Builders',
    customerPhone: '012 888 999',
    paidTotal: 50,
    validUntil: '2020-01-01',
    lines: [{ productId: p.id, sku: p.sku, name: p.name, qty: 10, unitPrice: 18 }],
  });

  const stmts = customers.getCustomerStatements(companyId);
  const s = stmts.find((x) => x.customerId === c.id);
  assert.ok(s);
  assert.equal(s.billedUsd, 180);
  assert.equal(s.paidUsd, 50);
  assert.equal(s.balanceDueUsd, 130);
  assert.equal(s.overdueUsd, 130);

  const ov = customers.getCustomerOverview(companyId);
  assert.equal(ov.totalCustomers, 1);
  assert.equal(ov.totalReceivableUsd, 130);
  assert.equal(ov.totalLoyaltyPoints, 250);

  const rep = customers.getExecutiveReports(companyId, { days: 30 });
  assert.equal(rep.cogsPnl.netRevenueUsd, 180);
  assert.equal(rep.cogsPnl.cogsUsd, 100);
  assert.equal(rep.cogsPnl.grossProfitUsd, 80);
  assert.equal(rep.inventoryValuation.skuCount, 1);
  assert.equal(rep.creditExposure.totalReceivableUsd, 130);
});
