/**
 * Native SQLite tests for Phase 4: E-Commerce Storefront, Online Orders -> Invoice, Bakong KHQR,
 * Telegram settings, and Custom Document Layout Designer.
 * Run with: ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron --test test/ecommercePhase4.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { initDb, closeDb } = require('../main/db/index');
const companies = require('../main/db/companies');
const ecom = require('../main/db/ecommerce');

let tmpDir;
let companyId;

test.before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-ecom-'));
  initDb(tmpDir);
  const co = companies.create({ name: 'KT Ceramic Ecom' });
  companyId = co.id;
});

test.after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Storefront settings, Bakong KHQR, Online Order -> Invoice conversion, and Document Layouts', () => {
  const saved = ecom.saveSettings(companyId, {
    storefrontEnabled: true,
    storeName: 'KT Ceramic Official',
    khqrEnabled: true,
    khqrMerchantName: 'KT Ceramic Co., Ltd',
    khqrAccountId: 'ktceramic@aba',
    telegramChatId: '-100999888',
  });
  assert.equal(saved.storefrontEnabled, true);
  assert.equal(saved.khqrAccountId, 'ktceramic@aba');

  const ord = ecom.createOrder(companyId, {
    channel: 'telegram',
    customerName: 'Dara Contractor',
    customerPhone: '012 777 666',
    totalUsd: 320,
    paymentStatus: 'paid',
  });
  assert.match(ord.orderNumber, /^WEB-/);
  assert.equal(ord.totalUsd, 320);

  const conv = ecom.convertOrderToInvoice(ord.id);
  assert.ok(conv.invoice?.id);
  assert.equal(conv.order.status, 'confirmed');
  assert.equal(conv.order.salesDocId, conv.invoice.id);

  const layouts = ecom.listLayouts(companyId);
  assert.equal(layouts.length, 5);
  const invLayout = ecom.saveLayout(companyId, 'invoice', {
    companyTitle: 'KT CERAMIC CO., LTD',
    accentColor: '#1d4ed8',
    paperSize: 'A4',
    showLogo: true,
    showKhqr: true,
    showSku: true,
    showTaxRow: true,
    showSignatureLines: true,
    bankDetails: 'ABA: 000 123 456',
  });
  assert.equal(invLayout.companyTitle, 'KT CERAMIC CO., LTD');
  assert.equal(invLayout.bankDetails, 'ABA: 000 123 456');
});
