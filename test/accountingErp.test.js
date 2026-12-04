/**
 * Native SQLite tests for Accounting ERP Statements, Manual Journals, Cambodia 10% VAT, and People Overview.
 * Run with: ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron --test test/accountingErp.test.js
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
const acct = require('../main/db/accountingErp');

let tmpDir;
let companyId;

test.before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-acct-'));
  initDb(tmpDir);
  const co = companies.create({ name: 'KT Ceramic Acct Test' });
  companyId = co.id;
});

test.after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Chart of Accounts, Manual Journal + Reversal, Statements, Cambodia 10% VAT, and People Overview', () => {
  const coa = acct.listChartOfAccounts(companyId);
  assert.ok(coa.length >= 20, 'seeded GL accounts exist');

  const cash = acct.createAccount(companyId, { code: '1010', nameEn: 'Cash on Hand', type: 'asset' });
  const rent = acct.createAccount(companyId, { code: '6100', nameEn: 'Showroom Rent', type: 'expense' });
  assert.equal(cash.code, '1010');
  assert.equal(rent.code, '6100');

  const today = new Date().toISOString().slice(0, 10);
  const posted = acct.postManualJournal(companyId, {
    entryDate: today,
    memo: 'Monthly showroom rent',
    lines: [
      { accountId: rent.id, debitUsd: 500, creditUsd: 0 },
      { accountId: cash.id, debitUsd: 0, creditUsd: 500 },
    ],
  });
  assert.ok(posted.id);

  const journals = acct.listJournals(companyId);
  assert.equal(journals.length, 1);
  assert.equal(journals[0].totalUsd, 500);

  // Create a sale so P&L + VAT Return reflect live operations
  const p = products.create({ companyId, sku: 'TILE-VAT', name: 'Tile 60x60', priceRetail: 110, priceWholesale: 60, stockQty: 20 });
  sales.createDoc({
    companyId,
    docType: 'invoice',
    customerName: 'VAT Buyer',
    paidTotal: 110,
    lines: [{ productId: p.id, sku: p.sku, name: p.name, qty: 1, unitPrice: 110 }],
  });

  const stmts = acct.getFinancialStatements(companyId, { from: `${today.slice(0, 4)}-01-01`, to: today });
  assert.equal(stmts.trialBalance.balanced, true);
  assert.equal(stmts.trialBalance.totalDebitsUsd, 500);
  assert.equal(stmts.trialBalance.totalCreditsUsd, 500);
  assert.ok(stmts.profitAndLoss.totalIncomeUsd >= 110);
  assert.ok(stmts.profitAndLoss.totalExpensesUsd >= 560);

  const vat = acct.getVatReturn(companyId, { month: today.slice(0, 7) });
  assert.equal(vat.vatRatePct, 10);
  assert.equal(vat.outputVatUsd, 10);
  assert.equal(vat.taxableSalesUsd, 100);

  // Reversal works cleanly
  const rev = acct.reverseJournal(posted.id, 'Test reversal');
  assert.ok(rev.id);

  const people = acct.getPeopleOverview(companyId);
  assert.equal(people.activeStaff, 0);
});
