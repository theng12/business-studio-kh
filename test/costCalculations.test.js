/**
 * Native SQLite & IPC wiring tests for Multi-Industry Cost Calculator.
 * Run with: ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron --test test/costCalculations.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { initDb, closeDb } = require('../main/db/index');
const companies = require('../main/db/companies');
const audit = require('../main/db/auditLog');
const costCalc = require('../main/db/costCalculations');
const costCalcIpc = require('../main/ipc/costCalculations');

let tmpDir;
let companyId;
let otherCompanyId;

test.before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-cost-calc-'));
  initDb(tmpDir);
  companyId = companies.create({ name: 'KT Ceramic Cost Test' }).id;
  otherCompanyId = companies.create({ name: 'Other Co Cost Test' }).id;
});

test.after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('lazy table creation and empty list on fresh database', () => {
  const rows = costCalc.list(companyId);
  assert.deepEqual(rows, []);
  assert.equal(costCalc.get('non-existent-id'), null);
});

test('save (create + update), auto-numbering CC-XXXX per company, and parsed inputs', () => {
  const tradingInputs = {
    currency: 'CNY',
    fxRate: 7.25,
    unitCost: 42,
    freight: 1200,
    customsPct: 15,
    customsUsd: 450,
    handling: 80,
    breakagePct: 2.5,
    otherUsd: 35,
    areaPerUnit: 1.44,
  };

  const c1 = costCalc.save({
    companyId,
    name: '60x60 Marble Tile Import',
    businessMode: 'trading',
    productId: 'prod-1',
    productSku: 'TL-6060-MRB',
    productName: 'Marble Tile 60x60',
    supplierId: 'sup-1',
    supplierName: 'Foshan Ceramics Co',
    batchQty: 500,
    unit: 'box',
    inputs: tradingInputs,
    unitCostUsd: 9.85,
    totalBatchCostUsd: 4925,
    retailMarginPct: 35,
    retailPriceUsd: 15.15,
    wholesaleMarginPct: 20,
    wholesalePriceUsd: 12.31,
    includeVat: true,
    notes: 'Container #14',
  });

  assert.ok(c1.id);
  assert.equal(c1.calcNumber, 'CC-0001');
  assert.equal(c1.businessMode, 'trading');
  assert.equal(c1.status, 'draft');
  assert.equal(c1.includeVat, true);
  assert.equal(c1.batchQty, 500);
  assert.equal(c1.unit, 'box');
  assert.deepEqual(c1.inputs, tradingInputs);

  const fetched = costCalc.get(c1.id);
  assert.deepEqual(fetched, c1);

  const mfgInputs = {
    bomLines: [
      { name: 'Steel frame', qty: 2, unitCostUsd: 18 },
      { name: 'Powder coat', qty: 1, unitCostUsd: 4.5 },
    ],
    laborUsd: 240,
    overheadUsd: 110,
    yieldPct: 96,
  };

  const c2 = costCalc.save({
    companyId,
    name: 'Custom Steel Rack Batch',
    businessMode: 'manufacturing',
    batchQty: 20,
    unit: 'pcs',
    inputs: mfgInputs,
    unitCostUsd: 60.42,
    totalBatchCostUsd: 1208.4,
    retailMarginPct: 40,
    retailPriceUsd: 100.7,
    wholesaleMarginPct: 25,
    wholesalePriceUsd: 80.56,
    includeVat: false,
  });

  assert.equal(c2.calcNumber, 'CC-0002');
  assert.equal(c2.businessMode, 'manufacturing');
  assert.equal(c2.includeVat, false);
  assert.deepEqual(c2.inputs, mfgInputs);

  // Separate company gets its own CC-0001 sequence
  const other = costCalc.save({
    companyId: otherCompanyId,
    name: 'Boutique Hotel Suite Pricing',
    businessMode: 'hospitality',
    inputs: { servicePct: 10, vatPct: 10, accomTaxPct: 2 },
    unitCostUsd: 32,
    retailPriceUsd: 85,
  });
  assert.equal(other.calcNumber, 'CC-0001');

  // Update existing calculation preserves calcNumber and createdAt
  const updated = costCalc.save({
    id: c1.id,
    name: '60x60 Marble Tile Import (Rev 2)',
    retailMarginPct: 38,
    retailPriceUsd: 15.89,
    notes: 'Updated freight quote',
  });
  assert.equal(updated.id, c1.id);
  assert.equal(updated.calcNumber, 'CC-0001');
  assert.equal(updated.createdAt, c1.createdAt);
  assert.ok(updated.updatedAt >= c1.updatedAt);
  assert.equal(updated.name, '60x60 Marble Tile Import (Rev 2)');
  assert.equal(updated.retailMarginPct, 38);
  assert.equal(updated.notes, 'Updated freight quote');
  assert.deepEqual(updated.inputs, tradingInputs);

  const hist = audit.listForEntity('cost_calculation', c1.id);
  assert.ok(hist.some((e) => e.action === 'create'));
  assert.ok(hist.some((e) => e.action === 'update'));
});

test('list filters by businessMode, status, and search', () => {
  const ag = costCalc.save({
    companyId,
    name: 'Kampot Pepper Harvest Lot',
    businessMode: 'agriculture',
    productSku: 'AG-PEP-01',
    supplierName: 'Kampot Farm Co-op',
    inputs: { yieldPct: 88, laborUsd: 300 },
    unitCostUsd: 6.5,
    status: 'archived',
  });

  const rent = costCalc.save({
    companyId,
    name: 'Excavator Monthly Lease',
    businessMode: 'rental',
    inputs: { monthlyCost: 1800, utilizationPct: 75, depositUsd: 2000 },
    unitCostUsd: 110,
  });

  assert.equal(ag.businessMode, 'agriculture');
  assert.equal(rent.businessMode, 'rental');

  const all = costCalc.list(companyId);
  assert.equal(all.length, 4);

  const onlyMfg = costCalc.list(companyId, { businessMode: 'manufacturing' });
  assert.equal(onlyMfg.length, 1);
  assert.equal(onlyMfg[0].name, 'Custom Steel Rack Batch');

  const onlyArchived = costCalc.list(companyId, { status: 'archived' });
  assert.equal(onlyArchived.length, 1);
  assert.equal(onlyArchived[0].id, ag.id);

  const bySku = costCalc.list(companyId, { search: 'tl-6060' });
  assert.equal(bySku.length, 1);
  assert.equal(bySku[0].calcNumber, 'CC-0001');

  const bySupplier = costCalc.list(companyId, { search: 'Kampot Farm' });
  assert.equal(bySupplier.length, 1);
  assert.equal(bySupplier[0].id, ag.id);

  const byNumber = costCalc.list(companyId, { search: 'CC-0002' });
  assert.equal(byNumber.length, 1);
  assert.equal(byNumber[0].calcNumber, 'CC-0002');
});

test('markApplied, duplicate, and delete with audit logging', () => {
  const list = costCalc.list(companyId, { businessMode: 'trading' });
  const target = list[0];

  const applied = costCalc.markApplied(target.id);
  assert.equal(applied.status, 'applied');
  assert.equal(costCalc.get(target.id).status, 'applied');

  const appliedAudit = audit.listForEntity('cost_calculation', target.id);
  assert.ok(appliedAudit.some((e) => e.action === 'mark_applied'));

  // Duplicate resets status to draft, appends ' (Copy)', assigns new CC-XXXX
  const dup = costCalc.duplicate(target.id);
  assert.notEqual(dup.id, target.id);
  assert.equal(dup.calcNumber, 'CC-0005');
  assert.equal(dup.status, 'draft');
  assert.equal(dup.name, `${target.name} (Copy)`);
  assert.deepEqual(dup.inputs, target.inputs);
  assert.equal(dup.unitCostUsd, target.unitCostUsd);

  const dupAudit = audit.listForEntity('cost_calculation', dup.id);
  assert.ok(dupAudit.some((e) => e.action === 'duplicate'));

  // Delete removes row and logs audit
  const delRes = costCalc.delete(dup.id);
  assert.deepEqual(delRes, { ok: true, id: dup.id, deleted: true });
  assert.equal(costCalc.get(dup.id), null);

  const delAudit = audit.listForEntity('cost_calculation', dup.id);
  assert.ok(delAudit.some((e) => e.action === 'delete'));

  // Deleting again is idempotent
  const delAgain = costCalc.delete(dup.id);
  assert.deepEqual(delAgain, { ok: true, id: dup.id, deleted: false });
});

test('validation rejects invalid inputs', () => {
  assert.throws(() => costCalc.save({ name: 'No Company' }), /Company is required/);
  assert.throws(() => costCalc.save({ companyId, name: '   ' }), /Calculation name is required/);
  assert.throws(
    () => costCalc.save({ companyId, name: 'Bad Mode', businessMode: 'spacecraft' }),
    /Invalid businessMode/,
  );
  assert.throws(
    () => costCalc.save({ companyId, name: 'Bad Status', status: 'exploded' }),
    /Invalid status/,
  );
  assert.throws(() => costCalc.save({ id: 'missing-id', name: 'X' }), /not found/i);
  assert.throws(() => costCalc.duplicate('missing-id'), /not found/i);
  assert.throws(() => costCalc.markApplied('missing-id'), /not found/i);
});

test('IPC module registers all 6 costCalc channels and preload exposes window.api.costCalc', () => {
  const handlers = new Map();
  const events = [];
  costCalcIpc.register({
    expose: (channel, fn) => handlers.set(channel, fn),
    emitCatalogChange: (kind, op, id, extra) => events.push({ kind, op, id, extra }),
  });

  const expectedChannels = [
    'costCalc:list',
    'costCalc:get',
    'costCalc:save',
    'costCalc:duplicate',
    'costCalc:markApplied',
    'costCalc:delete',
  ];
  for (const ch of expectedChannels) {
    assert.ok(handlers.has(ch), `expected channel ${ch} to be registered`);
  }

  // Round-trip through IPC handlers
  const saved = handlers.get('costCalc:save')({
    companyId,
    name: 'IPC Roundtrip Calc',
    businessMode: 'trading',
    inputs: { currency: 'USD', unitCost: 12 },
    unitCostUsd: 12,
  });
  assert.ok(saved.id);
  assert.equal(events.at(-1).op, 'create');

  const listed = handlers.get('costCalc:list')({ companyId, opts: { search: 'IPC Roundtrip' } });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, saved.id);

  const got = handlers.get('costCalc:get')(saved.id);
  assert.equal(got.name, 'IPC Roundtrip Calc');

  const dup = handlers.get('costCalc:duplicate')(saved.id);
  assert.equal(dup.name, 'IPC Roundtrip Calc (Copy)');

  const applied = handlers.get('costCalc:markApplied')(saved.id);
  assert.equal(applied.status, 'applied');

  const del = handlers.get('costCalc:delete')(dup.id);
  assert.equal(del.deleted, true);

  // Verify ipc.js registers costCalculations and preload.js exposes costCalc
  const ipcSrc = fs.readFileSync(path.join(__dirname, '../main/ipc.js'), 'utf8');
  assert.match(ipcSrc, /require\('\.\/ipc\/costCalculations'\)/);
  assert.match(ipcSrc, /costCalcDomain\.register\(helpers\)/);

  const preloadSrc = fs.readFileSync(path.join(__dirname, '../main/preload.js'), 'utf8');
  assert.match(preloadSrc, /costCalc:\s*\{/);
  for (const ch of expectedChannels) {
    assert.ok(preloadSrc.includes(`'${ch}'`), `preload.js should invoke ${ch}`);
  }
});
