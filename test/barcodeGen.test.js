/**
 * 0.1.129: unit tests for the product editor's barcode generator.
 * `barcodeGen.mjs` is plain ESM with no DOM, so it runs under plain `npm test`.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../renderer/modules/ProductLibrary/barcodeGen.mjs');

test('EAN-13 and UPC-A check digits match the published examples', async () => {
  const { ean13CheckDigit, upcaCheckDigit, isValidEan13, isValidUpca } = await load();
  assert.equal(ean13CheckDigit('400638133393'), '1');
  assert.equal(isValidEan13('4006381333931'), true);
  assert.equal(isValidEan13('4006381333932'), false);
  assert.equal(upcaCheckDigit('03600029145'), '2');
  assert.equal(isValidUpca('036000291452'), true);
  assert.equal(isValidUpca('036000291453'), false);
});

test('EAN-13 generation honours the GS1 country prefix and a valid check digit', async () => {
  const { generateBarcodeValue, isValidEan13 } = await load();
  const value = generateBarcodeValue({ format: 'ean13', prefixes: ['884'] });
  assert.equal(value.length, 13);
  assert.ok(value.startsWith('884'), value);
  assert.equal(isValidEan13(value), true);

  // The Italy entry is a block: any of 80–83 is acceptable.
  for (let i = 0; i < 50; i += 1) {
    const it = generateBarcodeValue({ format: 'ean13', prefixes: ['80', '81', '82', '83'] });
    assert.ok(/^8[0-3]/.test(it), it);
    assert.equal(isValidEan13(it), true);
  }
});

test('UPC-A generation is 12 digits with a valid check digit', async () => {
  const { generateBarcodeValue, isValidUpca } = await load();
  for (let i = 0; i < 20; i += 1) {
    const value = generateBarcodeValue({ format: 'upca', prefixes: [''] });
    assert.equal(value.length, 12);
    assert.equal(isValidUpca(value), true);
  }
});

test('generation regenerates until the value is unused', async () => {
  const { generateUnusedBarcode } = await load();
  const fixedZero = () => 0; // value with prefix '11' is always '1100000000'
  const first = generateUnusedBarcode({ format: 'code128', prefixes: ['11'], used: new Set(), rand: fixedZero });
  assert.equal(first, '1100000000');
  assert.equal(
    generateUnusedBarcode({ format: 'code128', prefixes: ['11'], used: new Set(['1100000000']), rand: fixedZero, maxTries: 5 }),
    null,
  );
});

test('an over-long prefix is clamped so the length stays valid', async () => {
  const { generateBarcodeValue, isValidEan13 } = await load();
  const value = generateBarcodeValue({ format: 'ean13', prefixes: ['884123456789999'] });
  assert.equal(value.length, 13);
  assert.equal(isValidEan13(value), true);
});
