const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadEsm(rel) {
  const esbuild = require('esbuild');
  const out = esbuild.buildSync({
    entryPoints: [path.join(ROOT, rel)],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    logLevel: 'silent',
    jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'react-dom', 'zustand'],
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(require, mod, mod.exports);
  return mod.exports;
}

const studio = require('../main/studioRenderer');

const ROYAL_BRAND = {
  id: 'b-royal',
  name: 'ROYAL',
  color: '#000000',
  labelMeta: {
    accentPosition: 'bottom',
    tagline: 'E.S.T 2001',
    website: 'www.royalsanitaryware.com',
    distributor: 'Distributor: ROYAL SANITARY GROUP CO.,LTD',
    address: 'No.14, Roselia, Emilio AlemgTo, 21411, Milano, Italy',
    footerNote: 'For more information, please contact the ROYAL Sanitary Call Center.',
  },
};

const MACEPRO_BRAND = {
  id: 'b-macepro',
  name: 'MACEPRO',
  color: '#c80000',
  labelMeta: {
    accentPosition: 'top',
    website: 'www.maceprosanitaryware.co',
    email: 'maceprosanitaryware@gmail.com',
    distributor: 'Customer Care Centre · MACEPRO Sanitary Ware Co.,Ltd',
    address: '#21/23, St. 336, Sangkat Beoung Salong, Khan Toul Kork, Phnom Penh',
  },
};

const KASA_BRAND = {
  id: 'b-kasa',
  name: 'KASA',
  color: '#111827',
  labelMeta: {
    accentPosition: 'none',
    website: 'www.kasabathware.com',
    email: 'support@kasabathware.com',
  },
};

test('brandFieldValue and resolveBrandAccent agree between labelFields.js and main/studioRenderer.js', () => {
  const fields = loadEsm('renderer/modules/LabelStudio/labelFields.js');

  for (const field of ['brand.name', 'brand.tagline', 'brand.website', 'brand.distributor', 'brand.address', 'brand.contactLine', 'brand.footerNote']) {
    assert.equal(fields.brandFieldValue(ROYAL_BRAND, field), studio.brandFieldValue(ROYAL_BRAND, field), `ROYAL ${field}`);
    assert.equal(fields.brandFieldValue(MACEPRO_BRAND, field), studio.brandFieldValue(MACEPRO_BRAND, field), `MACEPRO ${field}`);
    assert.equal(fields.brandFieldValue(KASA_BRAND, field), studio.brandFieldValue(KASA_BRAND, field), `KASA ${field}`);
  }

  assert.equal(studio.brandFieldValue(ROYAL_BRAND, 'brand.contactLine'), 'www.royalsanitaryware.com');
  assert.equal(studio.brandFieldValue(MACEPRO_BRAND, 'brand.contactLine'), 'www.maceprosanitaryware.co   maceprosanitaryware@gmail.com');

  const topStrip = { brandAccent: true, brandAccentPosition: 'top', fill: '#111827' };
  const bottomStrip = { brandAccent: true, brandAccentPosition: 'bottom', fill: '#111827' };
  const edgeStrip = { brandAccent: true, brandAccentPosition: 'any', fill: '#111827' };

  assert.deepEqual(fields.resolveBrandAccent(bottomStrip, ROYAL_BRAND), { visible: true, color: '#000000' });
  assert.deepEqual(fields.resolveBrandAccent(topStrip, ROYAL_BRAND), { visible: false, color: null });
  assert.deepEqual(fields.resolveBrandAccent(topStrip, MACEPRO_BRAND), { visible: true, color: '#c80000' });
  assert.deepEqual(fields.resolveBrandAccent(bottomStrip, MACEPRO_BRAND), { visible: false, color: null });
  assert.deepEqual(fields.resolveBrandAccent(edgeStrip, KASA_BRAND), { visible: false, color: null });

  for (const el of [topStrip, bottomStrip, edgeStrip]) {
    for (const brand of [ROYAL_BRAND, MACEPRO_BRAND, KASA_BRAND]) {
      assert.deepEqual(fields.resolveBrandAccent(el, brand), studio.resolveBrandAccent(el, brand));
    }
  }
});

test('5 built-in packaging starter sizes exist and render with brand identity data', async () => {
  const original = Module._load;
  Module._load = function stub(request, parent, isMain) {
    if (request === './index') return { getDb: () => ({}) };
    return original.call(this, request, parent, isMain);
  };
  let labelTemplates;
  try {
    labelTemplates = require('../main/db/labelTemplates');
  } finally {
    Module._load = original;
  }

  const starters = labelTemplates.listStarters();
  const dims = starters.map((s) => `${s.widthMm}x${s.heightMm}`).sort();
  assert.deepEqual(dims, ['100x100', '100x70', '40x30', '70x50', '80x20']);

  const product = {
    id: 'p1',
    sku: 'TL-R1102-WK',
    name: 'បង្គន់ធុងដាច់ ROYAL',
    barcode: '8398100104233',
    colorFinish: 'White',
    description: '1 Unit of Pail Flush and Squat Toilets',
    priceRetail: 120,
    brandId: ROYAL_BRAND.id,
  };

  for (const starter of starters) {
    const html = await studio.labelsDocument({
      template: starter,
      products: [product],
      brands: [ROYAL_BRAND],
      layout: { mode: 'single' },
      preview: true,
    });
    assert.match(html, new RegExp(`width:${starter.widthMm}mm;height:${starter.heightMm}mm`));
    assert.match(html, /TL-R1102-WK/);
    if (starter.widthMm >= 70 && starter.heightMm >= 50) {
      assert.match(html, /E\.S\.T 2001/);
      assert.match(html, /ROYAL SANITARY GROUP CO\.,LTD/);
      assert.match(html, /background:#000000/);
    }
  }
});

test('labelsDocument auto-matches brand-specific template overrides when enabled', async () => {
  const shared = {
    id: 't-shared', brandId: null, widthMm: 70, heightMm: 50,
    elements: [{ id: 'a', type: 'text', manualValue: 'SHARED_LAYOUT', x: 0, y: 0, width: 40, height: 8 }],
  };
  const cottoOverride = {
    id: 't-cotto', brandId: 'b-cotto', widthMm: 70, heightMm: 50,
    elements: [{ id: 'b', type: 'text', manualValue: 'COTTO_CUSTOM_LAYOUT', x: 0, y: 0, width: 40, height: 8 }],
  };

  const html = await studio.labelsDocument({
    template: shared,
    brandTemplates: [shared, cottoOverride],
    brandAutoMatch: true,
    products: [
      { id: 'p-r', sku: 'R-1', name: 'Royal', brandId: 'b-royal' },
      { id: 'p-c', sku: 'C-1', name: 'Cotto', brandId: 'b-cotto' },
    ],
    brands: [{ id: 'b-royal', name: 'ROYAL' }, { id: 'b-cotto', name: 'COTTO' }],
  });

  assert.match(html, /SHARED_LAYOUT/);
  assert.match(html, /COTTO_CUSTOM_LAYOUT/);
});

test('templatesForProduct ranks pinned default and matching brand override above shared templates', () => {
  const fields = loadEsm('renderer/modules/LabelStudio/labelFields.js');
  const templates = [
    { id: 't-shared', name: 'Shared 70x50', brandId: null, widthMm: 70, heightMm: 50 },
    { id: 't-cotto', name: 'COTTO 70x50', brandId: 'b-cotto', widthMm: 70, heightMm: 50 },
    { id: 't-royal', name: 'ROYAL 70x50', brandId: 'b-royal', widthMm: 70, heightMm: 50 },
  ];

  const forCotto = fields.templatesForProduct(templates, { brandId: 'b-cotto' });
  assert.deepEqual(forCotto.map((t) => t.id), ['t-cotto', 't-shared']);

  const pinnedShared = fields.templatesForProduct(templates, { brandId: 'b-cotto', defaultLabelTemplateId: 't-shared' });
  assert.deepEqual(pinnedShared.map((t) => t.id), ['t-shared', 't-cotto']);
});

test('Generate & Print places selection-count pill to the left of the tab switcher, and product tracking is wired', () => {
  const gen = read('renderer/modules/LabelStudio/LabelGenerate.jsx');
  assert.match(gen, /actions=\{<><div className="selection-count">\{selected\.length\} selected<\/div>\{tabBar\}<\/>\}/);

  const ipc = read('main/ipc/labels.js');
  assert.match(ipc, /labels:print[\s\S]*runs\.addItems\(run\.id/);
  assert.match(ipc, /exposeLocal\('labels:savePdf'/);
  assert.match(ipc, /expose\('labels:sendToTelegram'/);
  assert.match(ipc, /expose\('labels:listForProduct'/);

  const form = read('renderer/modules/ProductLibrary/ProductForm.jsx');
  assert.match(form, /\['labels', 'Labels'\]/);
  assert.match(form, /<ProductLabelsTab/);
});
