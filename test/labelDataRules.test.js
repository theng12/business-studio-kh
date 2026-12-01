/**
 * Phase 3 data rules: per-element price/date formatting, hide-when-empty and
 * the show-only-when condition. The rules are pure (labelFields.js) and
 * mirrored in studioRenderer.js, so this compares the two and then checks that
 * the printed label actually honours them.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const studio = require('../main/studioRenderer');

function loadEsm(rel) {
  const out = esbuild.buildSync({
    entryPoints: [path.join(ROOT, rel)],
    bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(require, mod, mod.exports);
  return mod.exports;
}

const fields = loadEsm('renderer/modules/LabelStudio/labelFields.js');

const USD = { amount: 1234.5, currency: 'USD' };
const KHR = { amount: 41000, currency: 'KHR' };
const PRODUCT = {
  id: 'p1', sku: 'SKU-1', name: 'Kettle', priceRetail: 1234.5, priceRetailCurrency: 'USD',
  prices: { riel: { amount: 41000, currency: 'KHR' } },
  expiryDate: '2027-12-31',
};

test('price decimals and grouping follow the element, else the currency', () => {
  assert.equal(fields.labelPriceText({}, USD), '1,234.50', 'auto keeps the currency format');
  assert.equal(fields.labelPriceText({ numberDecimals: 0 }, USD), '1,235');
  assert.equal(fields.labelPriceText({ numberDecimals: 2 }, USD), '1,234.50');
  assert.equal(fields.labelPriceText({ numberThousands: false }, USD), '1234.50');
  assert.equal(fields.labelPriceText({ numberDecimals: 0, numberThousands: false }, USD), '1235');
  assert.equal(fields.labelPriceText({}, KHR), '41,000', 'riel stays decimal-free when auto');
});

test('date format reads the stored date three ways', () => {
  assert.equal(fields.formatDateValue('2027-12-31', 'iso'), '2027-12-31');
  assert.equal(fields.formatDateValue('2027-12-31', 'dmy'), '31/12/2027');
  assert.equal(fields.formatDateValue('2027-12-31', 'mdy'), '12/31/2027');
  assert.equal(fields.formatDateValue('not a date', 'dmy'), 'not a date');
});

test('hide-when-empty and show-only-when evaluate the product', () => {
  assert.equal(fields.elementHasContent({ hideWhenEmpty: true, field: 'sku' }, PRODUCT), true);
  assert.equal(fields.elementHasContent({ hideWhenEmpty: true, field: 'description' }, PRODUCT), false);
  assert.equal(fields.elementHasContent({ hideWhenEmpty: true, field: 'description', manualValue: 'Fixed' }, PRODUCT), true);
  assert.equal(fields.elementHasContent({ field: 'description' }, PRODUCT), true, 'off by default');
  assert.equal(fields.elementShown({ showIfField: 'sku' }, PRODUCT), true);
  assert.equal(fields.elementShown({ showIfField: 'description' }, PRODUCT), false);
  assert.equal(fields.elementShown({ showIfField: 'description', showIfWhen: 'empty' }, PRODUCT), true);
  assert.equal(fields.elementShown({ showIfField: 'priceRetail' }, PRODUCT), true, 'a price with an amount counts as present');
});

test('the canvas copy and the print copy agree', () => {
  for (const el of [{}, { numberDecimals: 0 }, { numberThousands: false }, { numberDecimals: 1 }]) {
    assert.equal(studio.labelPriceText(el, USD), fields.labelPriceText(el, USD));
    assert.equal(studio.labelPriceText(el, KHR), fields.labelPriceText(el, KHR));
  }
  for (const mode of ['iso', 'dmy', 'mdy']) {
    assert.equal(studio.formatDateValue('2027-12-31', mode), fields.formatDateValue('2027-12-31', mode));
  }
  assert.equal(studio.hasFieldValue(PRODUCT, 'priceRetail'), fields.hasFieldValue(PRODUCT, 'priceRetail'));
  assert.equal(studio.hasFieldValue(PRODUCT, 'description'), fields.hasFieldValue(PRODUCT, 'description'));
});

test('the printed label honours the format, the hide and the condition', async () => {
  const html = await studio.labelsDocument({
    template: {
      widthMm: 60, heightMm: 40,
      elements: [
        { id: 'p', type: 'price', field: 'priceRetail', numberDecimals: 0, x: 0, y: 0, width: 40, height: 8 },
        { id: 'd', type: 'date', field: 'expiryDate', dateFormat: 'dmy', x: 0, y: 10, width: 40, height: 8 },
        { id: 'h', type: 'text', field: 'description', hideWhenEmpty: true, manualValue: '', x: 0, y: 20, width: 40, height: 8 },
        { id: 'c', type: 'text', field: 'name', showIfField: 'description', x: 0, y: 20, width: 40, height: 8 },
        { id: 'k', type: 'text', field: 'name', showIfField: 'sku', x: 0, y: 30, width: 40, height: 8 },
      ],
    },
    products: [PRODUCT],
  });
  assert.match(html, />1,235</, 'explicit decimals replace the currency format');
  assert.match(html, />31\/12\/2027</, 'date format reaches print');
  // 'description' is empty: the hide-when-empty element and the show-if element both vanish.
  assert.equal((html.match(/>Kettle</g) || []).length, 1, 'only the sku-condition element prints the name');
});
