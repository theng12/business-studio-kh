/**
 * Native SQLite, migration, validator & IPC wiring tests for Document Layouts & Custom Presets.
 * Run with: ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron --test test/documentDesigner.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const { initDb, closeDb } = require('../main/db/index');
const { ensureEcommerceSchema } = require('../main/db/ecommerceSchema');
const companies = require('../main/db/companies');
const ecom = require('../main/db/ecommerce');
const ecomIpc = require('../main/ipc/ecommerce');
const { getValidator } = require('../main/server/validators');

let tmpDir;
let companyId;
let otherCompanyId;

const TEN_DOC_TYPES = [
  'invoice',
  'quotation',
  'pos',
  'delivery',
  'stock_transfer',
  'stock_adjustment',
  'sales_return',
  'purchase_order',
  'customer_statement',
  'cost_sheet',
];

test.before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-doc-designer-'));
  initDb(tmpDir);
  companyId = companies.create({ name: 'KT Ceramic Studio' }).id;
  otherCompanyId = companies.create({ name: 'Other Showroom Co' }).id;
});

test.after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('additive migration adds layout_json column to legacy document_layouts table', () => {
  const memDb = new Database(':memory:');
  try {
    memDb.exec(`
      CREATE TABLE document_layouts (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        doc_type TEXT NOT NULL,
        company_title TEXT NOT NULL DEFAULT '',
        company_subtitle TEXT NOT NULL DEFAULT '',
        company_address TEXT NOT NULL DEFAULT '',
        company_phone TEXT NOT NULL DEFAULT '',
        tax_id TEXT NOT NULL DEFAULT '',
        accent_color TEXT NOT NULL DEFAULT '#111827',
        paper_size TEXT NOT NULL DEFAULT 'A4',
        show_logo INTEGER NOT NULL DEFAULT 1,
        show_khqr INTEGER NOT NULL DEFAULT 1,
        show_sku INTEGER NOT NULL DEFAULT 1,
        show_barcode INTEGER NOT NULL DEFAULT 0,
        show_tax_row INTEGER NOT NULL DEFAULT 1,
        show_signature_lines INTEGER NOT NULL DEFAULT 1,
        header_note TEXT NOT NULL DEFAULT '',
        footer_terms TEXT NOT NULL DEFAULT '',
        bank_details TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL,
        UNIQUE (company_id, doc_type)
      );
      INSERT INTO document_layouts (id, company_id, doc_type, company_title, updated_at)
      VALUES ('legacy-1', 'co-1', 'invoice', 'Legacy Ceramic Co', 1700000000000);
    `);

    ensureEcommerceSchema(memDb);

    const cols = memDb.prepare('PRAGMA table_info(document_layouts)').all().map((c) => c.name);
    assert.ok(cols.includes('layout_json'), 'layout_json column should be added');

    const row = memDb.prepare('SELECT * FROM document_layouts WHERE id = ?').get('legacy-1');
    assert.equal(row.company_title, 'Legacy Ceramic Co');
    assert.equal(row.layout_json, null);

    const presetTable = memDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'document_layout_presets'")
      .get();
    assert.ok(presetTable, 'document_layout_presets table should be created');
  } finally {
    memDb.close();
  }
});

test('listLayouts and saveLayout remain 100% backward-compatible with legacy fields', () => {
  const defaults = ecom.listLayouts(companyId);
  assert.equal(defaults.length, 5, 'fresh company returns the 5 legacy default layouts');
  for (const dt of ['invoice', 'quotation', 'receipt', 'delivery', 'purchase_order']) {
    assert.ok(defaults.some((l) => l.docType === dt), `default layout should include ${dt}`);
  }

  const savedLegacy = ecom.saveLayout(companyId, 'receipt', {
    companyTitle: 'KT Ceramic POS',
    companySubtitle: 'Showroom #1',
    companyAddress: 'St. 271, Phnom Penh',
    companyPhone: '012 345 678',
    taxId: 'K001-901234567',
    accentColor: '#0f766e',
    paperSize: '80mm',
    showLogo: true,
    showKhqr: true,
    showSku: false,
    showBarcode: true,
    showTaxRow: false,
    showSignatureLines: false,
    headerNote: 'Welcome!',
    footerTerms: 'No exchange after 7 days.',
    bankDetails: 'ABA 000 111 222',
  });

  assert.equal(savedLegacy.docType, 'receipt');
  assert.equal(savedLegacy.companyTitle, 'KT Ceramic POS');
  assert.equal(savedLegacy.headerTitle, 'KT Ceramic POS');
  assert.equal(savedLegacy.taxId, 'K001-901234567');
  assert.equal(savedLegacy.vatTin, 'K001-901234567');
  assert.equal(savedLegacy.bankDetails, 'ABA 000 111 222');
  assert.equal(savedLegacy.bankInfo, 'ABA 000 111 222');
  assert.equal(savedLegacy.paperSize, '80mm');
  assert.equal(savedLegacy.showKhqr, true);
  assert.equal(savedLegacy.showSku, false);
  assert.equal(savedLegacy.showBarcode, true);
  assert.equal(savedLegacy.showTaxRow, false);
  assert.equal(savedLegacy.showSignatureLines, false);
});

test('saveLayout persists rich block-based layout_json alongside columns for all 10 ERP doc types', () => {
  const sampleBlocks = [
    { id: 'b1', type: 'header_brand', alignment: 'left', showLogo: true, showVatTin: true },
    {
      id: 'b2',
      type: 'items_table',
      showSkuUnderName: true,
      columns: [
        { key: 'no', label: 'N°', visible: true },
        { key: 'sku', label: 'SKU', visible: true },
        { key: 'description', label: 'Description', visible: true },
        { key: 'qty', label: 'Qty', visible: true },
        { key: 'subtotal', label: 'Sub Total', visible: true },
      ],
    },
    { id: 'b3', type: 'signatures', count: 3, titles: ['Prepared By', 'Approved By', 'Received By'] },
  ];

  for (const dt of TEN_DOC_TYPES) {
    const saved = ecom.saveLayout(companyId, dt, {
      headerTitle: `KT ${dt}`,
      headerSubtitle: 'Formal Cambodia VAT',
      phone: '023 999 888',
      vatTin: 'L001-123456789',
      address: 'Phnom Penh',
      bankInfo: 'ABA Bank 001-222-333',
      accentColor: '#1d4ed8',
      paperSize: dt === 'pos' ? '80mm' : 'A4',
      fontSize: 13,
      presetKey: 'formal_vat',
      showLogo: true,
      showKhqr: true,
      showSku: true,
      showVatRow: true,
      showSignatures: dt !== 'pos',
      footerTerms: 'Goods inspected upon delivery.',
      blocks: sampleBlocks,
    });

    assert.equal(saved.docType, dt);
    assert.equal(saved.headerTitle, `KT ${dt}`);
    assert.equal(saved.companyTitle, `KT ${dt}`);
    assert.equal(saved.fontSize, 13);
    assert.equal(saved.presetKey, 'formal_vat');
    assert.deepEqual(saved.blocks, sampleBlocks);
    assert.ok(saved.layout && Array.isArray(saved.layout.blocks));
    assert.equal(typeof saved.layoutJson, 'string');
  }

  assert.throws(
    () => ecom.saveLayout(companyId, 'unknown_form', { headerTitle: 'Bad' }),
    /Unsupported document type/,
  );
});

test('layout presets CRUD, default exclusivity per (company, docType), sorting, and sync to document_layouts', () => {
  assert.deepEqual(ecom.listLayoutPresets(companyId, 'invoice'), []);

  const configA = {
    docType: 'invoice',
    presetKey: 'standard',
    paperSize: 'A4',
    accentColor: '#0f172a',
    fontSize: 12,
    headerTitle: 'KT Standard Invoice',
    vatTin: 'K001-111',
    blocks: [{ id: 'h1', type: 'header_brand' }, { id: 't1', type: 'items_table' }],
  };
  const configB = {
    docType: 'invoice',
    presetKey: 'formal_vat',
    paperSize: 'A5',
    accentColor: '#b91c1c',
    fontSize: 11,
    headerTitle: 'KT Formal VAT Invoice',
    vatTin: 'K001-999-VAT',
    bankInfo: 'ACLEDA 0001-2222',
    showKhqr: true,
    showVatRow: true,
    showSignatures: true,
    blocks: [
      { id: 'h2', type: 'header_brand' },
      { id: 'd2', type: 'doc_details' },
      { id: 't2', type: 'items_table' },
      { id: 's2', type: 'signatures', count: 3 },
    ],
  };

  const p1 = ecom.saveLayoutPreset({
    companyId,
    docType: 'invoice',
    name: 'Standard Clean',
    paperSize: 'A4',
    isDefault: true,
    config: configA,
  });
  assert.ok(p1.id);
  assert.equal(p1.isDefault, true);
  assert.equal(p1.paperSize, 'A4');
  assert.deepEqual(p1.config, configA);

  // Saving a default preset for another doc_type or another company must not unset p1
  const pQuote = ecom.saveLayoutPreset({
    companyId,
    docType: 'quotation',
    name: 'Quote Default',
    isDefault: true,
    config: { headerTitle: 'KT Quote', blocks: [] },
  });
  const pOtherCo = ecom.saveLayoutPreset({
    companyId: otherCompanyId,
    docType: 'invoice',
    name: 'Other Co Invoice',
    isDefault: true,
    config: { headerTitle: 'Other Co', blocks: [] },
  });

  // Save second invoice preset (non-default)
  const p2 = ecom.saveLayoutPreset({
    companyId,
    docType: 'invoice',
    name: 'Formal VAT A5',
    paperSize: 'A5',
    isDefault: false,
    config: configB,
  });
  assert.equal(p2.isDefault, false);

  // List sorted by is_default DESC, updated_at DESC -> p1 first, p2 second
  const invPresets = ecom.listLayoutPresets(companyId, 'invoice');
  assert.equal(invPresets.length, 2);
  assert.equal(invPresets[0].id, p1.id);
  assert.equal(invPresets[0].isDefault, true);
  assert.equal(invPresets[1].id, p2.id);
  assert.equal(invPresets[1].isDefault, false);

  // Update p2 name + config without changing default
  const p2Updated = ecom.saveLayoutPreset({
    id: p2.id,
    name: 'Formal VAT A5 (Updated)',
    config: { ...configB, fontSize: 14 },
  });
  assert.equal(p2Updated.id, p2.id);
  assert.equal(p2Updated.name, 'Formal VAT A5 (Updated)');
  assert.equal(p2Updated.config.fontSize, 14);
  assert.equal(p2Updated.isDefault, false);

  // setDefaultLayoutPreset(p2.id) -> flips default AND syncs into document_layouts!
  const activated = ecom.setDefaultLayoutPreset(p2.id);
  assert.equal(activated.id, p2.id);
  assert.equal(activated.isDefault, true);
  assert.ok(activated.layout);
  assert.equal(activated.layout.headerTitle, 'KT Formal VAT Invoice');
  assert.equal(activated.layout.paperSize, 'A5');
  assert.equal(activated.layout.fontSize, 14);
  assert.equal(activated.layout.vatTin, 'K001-999-VAT');
  assert.equal(activated.layout.blocks.length, 4);

  // Verify document_layouts now immediately reflects p2
  const activeInvoiceLayout = ecom.listLayouts(companyId).find((l) => l.docType === 'invoice');
  assert.equal(activeInvoiceLayout.headerTitle, 'KT Formal VAT Invoice');
  assert.equal(activeInvoiceLayout.paperSize, 'A5');
  assert.equal(activeInvoiceLayout.fontSize, 14);
  assert.equal(activeInvoiceLayout.blocks.length, 4);

  // Verify p1 is no longer default, while pQuote and pOtherCo remain default
  const afterSwitch = ecom.listLayoutPresets(companyId, 'invoice');
  assert.equal(afterSwitch[0].id, p2.id);
  assert.equal(afterSwitch[0].isDefault, true);
  assert.equal(afterSwitch[1].id, p1.id);
  assert.equal(afterSwitch[1].isDefault, false);

  assert.equal(ecom.listLayoutPresets(companyId, 'quotation')[0].id, pQuote.id);
  assert.equal(ecom.listLayoutPresets(companyId, 'quotation')[0].isDefault, true);
  assert.equal(ecom.listLayoutPresets(otherCompanyId, 'invoice')[0].id, pOtherCo.id);
  assert.equal(ecom.listLayoutPresets(otherCompanyId, 'invoice')[0].isDefault, true);

  // List all presets across doc types for companyId
  const allPresets = ecom.listLayoutPresets(companyId);
  assert.equal(allPresets.length, 3);

  // Delete preset cleanly
  const del1 = ecom.deleteLayoutPreset(p1.id);
  assert.deepEqual(del1, { deleted: true, id: p1.id });
  assert.deepEqual(ecom.deleteLayoutPreset(p1.id), { deleted: false, id: p1.id });
  assert.equal(ecom.listLayoutPresets(companyId, 'invoice').length, 1);

  assert.throws(() => ecom.setDefaultLayoutPreset('missing-preset-id'), /not found/i);
});

test('IPC handlers, validators, and preload expose all document layout & preset channels', () => {
  const handlers = new Map();
  const events = [];

  ecomIpc.register({
    expose: (channel, fn) => handlers.set(channel, fn),
    emitCatalogChange: (...args) => events.push(args),
  });

  const requiredChannels = [
    'ecommerce:listLayouts',
    'ecommerce:saveLayout',
    'ecommerce:listLayoutPresets',
    'ecommerce:saveLayoutPreset',
    'ecommerce:setDefaultLayoutPreset',
    'ecommerce:deleteLayoutPreset',
  ];

  for (const ch of requiredChannels) {
    assert.ok(handlers.has(ch), `IPC handler missing: ${ch}`);
    assert.equal(typeof getValidator(ch), 'function', `Validator missing: ${ch}`);
  }

  // Validate + invoke saveLayout with preload's packed object shape
  const saveLayoutPayload = {
    companyId,
    docType: 'cost_sheet',
    input: {
      headerTitle: 'KT Cost Sheet',
      paperSize: 'A4',
      fontSize: 12,
      blocks: [{ id: 'c1', type: 'header_brand' }],
    },
  };
  assert.equal(getValidator('ecommerce:saveLayout')(saveLayoutPayload), true);
  const savedLayout = handlers.get('ecommerce:saveLayout')(saveLayoutPayload);
  assert.equal(savedLayout.docType, 'cost_sheet');
  assert.equal(savedLayout.headerTitle, 'KT Cost Sheet');

  // Validate + invoke preset lifecycle via IPC
  const createPayload = {
    companyId,
    docType: 'cost_sheet',
    name: 'Costing Default',
    paperSize: 'A4',
    isDefault: false,
    config: { headerTitle: 'Costing Preset Title', paperSize: 'A4', blocks: [{ id: 'b1', type: 'totals' }] },
  };
  assert.equal(getValidator('ecommerce:saveLayoutPreset')(createPayload), true);
  const created = handlers.get('ecommerce:saveLayoutPreset')(createPayload);
  assert.ok(created.id);

  assert.equal(getValidator('ecommerce:listLayoutPresets')({ companyId, docType: 'cost_sheet' }), true);
  const listed = handlers.get('ecommerce:listLayoutPresets')({ companyId, docType: 'cost_sheet' });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, created.id);

  assert.equal(getValidator('ecommerce:setDefaultLayoutPreset')(created.id), true);
  const defaulted = handlers.get('ecommerce:setDefaultLayoutPreset')(created.id);
  assert.equal(defaulted.isDefault, true);
  assert.equal(defaulted.layout.headerTitle, 'Costing Preset Title');

  assert.equal(getValidator('ecommerce:deleteLayoutPreset')(created.id), true);
  const deleted = handlers.get('ecommerce:deleteLayoutPreset')(created.id);
  assert.deepEqual(deleted, { deleted: true, id: created.id });

  // Verify validators reject malformed payloads
  assert.notEqual(getValidator('ecommerce:saveLayout')('not-an-object'), true);
  assert.notEqual(getValidator('ecommerce:saveLayoutPreset')({}), true);
  assert.notEqual(getValidator('ecommerce:setDefaultLayoutPreset')(123), true);
  assert.notEqual(getValidator('ecommerce:deleteLayoutPreset')(null), true);

  assert.ok(events.length >= 4, 'emitCatalogChange should fire on writes');

  // Verify preload.js exposes all 4 preset methods under ecommerce
  const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'main', 'preload.js'), 'utf8');
  for (const method of [
    'listLayoutPresets:',
    'saveLayoutPreset:',
    'setDefaultLayoutPreset:',
    'deleteLayoutPreset:',
  ]) {
    assert.ok(preloadSrc.includes(method), `preload.js should expose ${method}`);
  }
});
