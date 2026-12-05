/**
 * Regression guard: `preload.js` `invoke(channel, payload)` and `expose(channel, handler)`
 * forward only ONE payload argument (`args[0]`). Every multi-parameter ERP method in
 * `preload.js` must pack its parameters into a single object and every `main/ipc/*.js`
 * handler + validator must unpack and validate that object so 2nd/3rd arguments are never
 * silently dropped.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const ROOT = path.join(__dirname, '..');

function countTopLevelInvokeArgs(expr) {
  let depth = 0;
  let commas = 0;
  for (const ch of expr) {
    if (ch === '{' || ch === '[' || ch === '(') depth += 1;
    else if (ch === '}' || ch === ']' || ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) commas += 1;
  }
  return commas + 1;
}

test('preload.js passes at most one payload argument to invoke()', () => {
  const src = fs.readFileSync(path.join(ROOT, 'main/preload.js'), 'utf8');
  const multi = [];
  for (const [idx, line] of src.split('\n').entries()) {
    const m = line.match(/invoke\((.+)\)/);
    if (!m) continue;
    const argc = countTopLevelInvokeArgs(m[1]);
    if (argc > 2) multi.push(`${idx + 1}: ${line.trim()}`);
  }
  assert.deepEqual(multi, []);
});

test('all 30 packed ERP preload methods forward every argument through single-arg expose + validator', async () => {
  const originalLoad = Module._load;
  const recorded = [];
  let exposedApi = null;
  const handlers = {};

  const fakeDbModules = {
    '../db/sales': {
      listDocs: (co, opts) => { recorded.push(['sales.listDocs', co, opts]); return []; },
      updateDoc: (id, patch) => { recorded.push(['sales.updateDoc', id, patch]); return { id, companyId: 'co-1' }; },
      convertDoc: (srcId, target) => { recorded.push(['sales.convertDoc', srcId, target]); return { id: 'doc-2', companyId: 'co-1' }; },
      getDoc: () => null,
    },
    '../db/purchasingOps': {
      getSupplierLedger: (co, sid) => { recorded.push(['purchasingOps.supplierLedger', co, sid]); return []; },
    },
    '../db/inventory': {
      getInventoryOverview: (co, opts) => { recorded.push(['inventory.overview', co, opts]); return {}; },
      getProductOverview: (co, opts) => { recorded.push(['inventory.productOverview', co, opts]); return {}; },
      getSalesOverview: (co, opts) => { recorded.push(['inventory.salesOverview', co, opts]); return {}; },
      listStock: (co, opts) => { recorded.push(['inventory.listStock', co, opts]); return []; },
      listTransfers: (co, opts) => { recorded.push(['inventory.listTransfers', co, opts]); return []; },
      updateTransfer: (id, input) => { recorded.push(['inventory.updateTransfer', id, input]); return { id, companyId: 'co-1' }; },
      transitionTransfer: (id, action, payload) => { recorded.push(['inventory.transitionTransfer', id, action, payload]); return { id, companyId: 'co-1' }; },
      listAdjustments: (co, opts) => { recorded.push(['inventory.listAdjustments', co, opts]); return []; },
      updateAdjustment: (id, input) => { recorded.push(['inventory.updateAdjustment', id, input]); return { id, companyId: 'co-1' }; },
      transitionAdjustment: (id, action, payload) => { recorded.push(['inventory.transitionAdjustment', id, action, payload]); return { id, companyId: 'co-1' }; },
      listMovements: (co, opts) => { recorded.push(['inventory.listMovements', co, opts]); return []; },
    },
    '../db/customers': {
      listCustomers: (co, opts) => { recorded.push(['customers.list', co, opts]); return []; },
      getCustomerLedger: (co, cid) => { recorded.push(['customers.ledger', co, cid]); return []; },
      listLoyaltyLedger: (co, cid) => { recorded.push(['customers.listLoyaltyLedger', co, cid]); return []; },
      getExecutiveReports: (co, opts) => { recorded.push(['reports.executive', co, opts]); return {}; },
    },
    '../db/accountingErp': {
      createAccount: (co, input) => { recorded.push(['accounting.createAccount', co, input]); return {}; },
      listJournals: (co, opts) => { recorded.push(['accounting.listJournals', co, opts]); return []; },
      postManualJournal: (co, input) => { recorded.push(['accounting.postJournal', co, input]); return {}; },
      reverseJournal: (id, reason) => { recorded.push(['accounting.reverseJournal', id, reason]); return {}; },
      getFinancialStatements: (co, opts) => { recorded.push(['accounting.statements', co, opts]); return {}; },
      getVatReturn: (co, opts) => { recorded.push(['accounting.vatReturn', co, opts]); return {}; },
    },
    '../db/ecommerce': {
      saveSettings: (co, patch) => { recorded.push(['ecommerce.saveSettings', co, patch]); return {}; },
      listOrders: (co, opts) => { recorded.push(['ecommerce.listOrders', co, opts]); return []; },
      createOrder: (co, input) => { recorded.push(['ecommerce.createOrder', co, input]); return {}; },
      updateOrderStatus: (id, patch) => { recorded.push(['ecommerce.updateOrderStatus', id, patch]); return {}; },
      sendTelegramTest: (co, msg) => { recorded.push(['ecommerce.sendTelegramTest', co, msg]); return { ok: true }; },
    },
  };

  try {
    const { validateArgs } = require('../main/util/validateArgs');
    Module._load = function (request, parent, isMain) {
      if (request === 'electron') {
        return {
          contextBridge: { exposeInMainWorld: (_name, api) => { exposedApi = api; } },
          ipcRenderer: {
            invoke: async (channel, payload) => {
              // Single-argument IPC simulation matching main/ipc/helpers.js
              validateArgs(channel, payload);
              return handlers[channel](payload);
            },
            on() {},
            removeListener() {},
          },
          webUtils: {},
        };
      }
      if (request in fakeDbModules) return fakeDbModules[request];
      if (request === '../db/companies') return { getActiveId: () => 'co-1' };
      if (request === '../util/khqr') return { renderKhqrPngDataUrl: async () => ({}) };
      if (request === '../studioRenderer') return { assetDataUri: () => null };
      return originalLoad.call(this, request, parent, isMain);
    };

    for (const file of [
      '../main/preload',
      '../main/ipc/sales',
      '../main/ipc/purchasingOps',
      '../main/ipc/inventory',
      '../main/ipc/customers',
      '../main/ipc/accountingErp',
      '../main/ipc/ecommerce',
    ]) {
      delete require.cache[require.resolve(file)];
    }

    const helperArg = {
      expose: (channel, fn) => { handlers[channel] = fn; },
      emitCatalogChange() {},
    };
    require('../main/ipc/sales').register(helperArg);
    require('../main/ipc/purchasingOps').register(helperArg);
    require('../main/ipc/inventory').register(helperArg);
    require('../main/ipc/customers').register(helperArg);
    require('../main/ipc/accountingErp').register(helperArg);
    require('../main/ipc/ecommerce').register(helperArg);
    require('../main/preload');

    await exposedApi.sales.listDocs('co-1', { docType: 'invoice' });
    await exposedApi.sales.updateDoc('doc-1', { status: 'posted' });
    await exposedApi.sales.convertDoc('doc-1', 'invoice');

    await exposedApi.purchasingOps.supplierLedger('co-1', 'sup-1');

    await exposedApi.inventory.overview('co-1', { from: 1 });
    await exposedApi.inventory.productOverview('co-1', { from: 2 });
    await exposedApi.inventory.salesOverview('co-1', { from: 3 });
    await exposedApi.inventory.listStock('co-1', { lowOnly: true });
    await exposedApi.inventory.listTransfers('co-1', { status: 'draft' });
    await exposedApi.inventory.updateTransfer('tr-1', { note: 'u' });
    await exposedApi.inventory.transitionTransfer('tr-1', 'ship', { by: 'u1' });
    await exposedApi.inventory.listAdjustments('co-1', { status: 'open' });
    await exposedApi.inventory.updateAdjustment('adj-1', { reason: 'count' });
    await exposedApi.inventory.transitionAdjustment('adj-1', 'approve', { by: 'u2' });
    await exposedApi.inventory.listMovements('co-1', { limit: 10 });

    await exposedApi.customers.list('co-1', { search: 'sok' });
    await exposedApi.customers.ledger('co-1', 'cust-1');
    await exposedApi.customers.listLoyaltyLedger('co-1', 'cust-1');
    await exposedApi.reports.executive('co-1', { period: 'month' });

    await exposedApi.accounting.createAccount('co-1', { code: '1010', name: 'Cash' });
    await exposedApi.accounting.listJournals('co-1', { period: '2026-12' });
    await exposedApi.accounting.postJournal('co-1', { memo: 'm', lines: [] });
    await exposedApi.accounting.reverseJournal('je-1', 'typo');
    await exposedApi.accounting.statements('co-1', { asOf: '2026-12-05' });
    await exposedApi.accounting.vatReturn('co-1', { month: '2026-12' });

    await exposedApi.ecommerce.saveSettings('co-1', { khqrBakongId: 'b@aba' });
    await exposedApi.ecommerce.listOrders('co-1', { status: 'paid' });
    await exposedApi.ecommerce.createOrder('co-1', { totalUsd: 10 });
    await exposedApi.ecommerce.updateOrderStatus('ord-1', { status: 'shipped' });
    await exposedApi.ecommerce.sendTelegramTest('co-1', 'ping');

    assert.deepEqual(recorded, [
      ['sales.listDocs', 'co-1', { docType: 'invoice' }],
      ['sales.updateDoc', 'doc-1', { status: 'posted' }],
      ['sales.convertDoc', 'doc-1', 'invoice'],
      ['purchasingOps.supplierLedger', 'co-1', 'sup-1'],
      ['inventory.overview', 'co-1', { from: 1 }],
      ['inventory.productOverview', 'co-1', { from: 2 }],
      ['inventory.salesOverview', 'co-1', { from: 3 }],
      ['inventory.listStock', 'co-1', { lowOnly: true }],
      ['inventory.listTransfers', 'co-1', { status: 'draft' }],
      ['inventory.updateTransfer', 'tr-1', { note: 'u' }],
      ['inventory.transitionTransfer', 'tr-1', 'ship', { by: 'u1' }],
      ['inventory.listAdjustments', 'co-1', { status: 'open' }],
      ['inventory.updateAdjustment', 'adj-1', { reason: 'count' }],
      ['inventory.transitionAdjustment', 'adj-1', 'approve', { by: 'u2' }],
      ['inventory.listMovements', 'co-1', { limit: 10 }],
      ['customers.list', 'co-1', { search: 'sok' }],
      ['customers.ledger', 'co-1', 'cust-1'],
      ['customers.listLoyaltyLedger', 'co-1', 'cust-1'],
      ['reports.executive', 'co-1', { period: 'month' }],
      ['accounting.createAccount', 'co-1', { code: '1010', name: 'Cash' }],
      ['accounting.listJournals', 'co-1', { period: '2026-12' }],
      ['accounting.postJournal', 'co-1', { memo: 'm', lines: [] }],
      ['accounting.reverseJournal', 'je-1', 'typo'],
      ['accounting.statements', 'co-1', { asOf: '2026-12-05' }],
      ['accounting.vatReturn', 'co-1', { month: '2026-12' }],
      ['ecommerce.saveSettings', 'co-1', { khqrBakongId: 'b@aba' }],
      ['ecommerce.listOrders', 'co-1', { status: 'paid' }],
      ['ecommerce.createOrder', 'co-1', { totalUsd: 10 }],
      ['ecommerce.updateOrderStatus', 'ord-1', { status: 'shipped' }],
      ['ecommerce.sendTelegramTest', 'co-1', 'ping'],
    ]);
  } finally {
    Module._load = originalLoad;
  }
});
