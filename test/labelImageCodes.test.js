/**
 * Phase 4 — image and code controls.
 *
 * The barcode/QR settings (number size and position, quiet zone, QR error
 * correction and module size) become bwip-js parameters; the same function is
 * used by the canvas preview and the printed label, so this pins the
 * parameters rather than decoding a PNG. The image DPI check and the 90°
 * rotation step are pure too.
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
const geometry = loadEsm('renderer/modules/LabelStudio/designerGeometry.js');

test('a barcode with no new settings builds exactly the old parameters', () => {
  assert.deepEqual(studio.barcodeParams('123456789012', 'code128', true, {}), {
    bcid: 'code128', text: '123456789012', backgroundcolor: 'FFFFFF',
    paddingwidth: 0, paddingheight: 0, scale: 4, height: 12, includetext: true,
  });
  assert.equal(studio.barcodeParams('1', 'ean13', true).bcid, 'ean13');
  assert.equal(studio.barcodeParams('1', 'upca', true).bcid, 'upca');
  assert.equal(studio.barcodeParams('1', 'code39', true).bcid, 'code39');
});

test('the number size, side and quiet zone reach the barcode', () => {
  const p = studio.barcodeParams('123', 'code128', true, { barcodeTextSize: 16, barcodeTextAlign: 'left', quietZone: 4 });
  assert.equal(p.textsize, 16);
  assert.equal(p.textxalign, 'left');
  assert.equal(p.paddingwidth, 4);
  assert.equal(p.paddingheight, 4);
});

test('hiding the number leaves no text parameters, and values are clamped', () => {
  const hidden = studio.barcodeParams('123', 'code128', false, { barcodeTextSize: 16, barcodeTextAlign: 'left' });
  assert.equal(hidden.includetext, false);
  assert.equal(hidden.textsize, undefined);
  assert.equal(hidden.textxalign, undefined);
  assert.equal(studio.barcodeParams('1', 'code128', true, { barcodeTextSize: 900 }).textsize, 40);
  assert.equal(studio.barcodeParams('1', 'code128', true, { quietZone: -5 }).paddingwidth, 0);
  assert.equal(studio.barcodeParams('1', 'code128', true, { barcodeTextAlign: 'sideways' }).textxalign, undefined);
});

test('a QR keeps its square module grid and takes error correction, margin and module size', () => {
  assert.deepEqual(studio.barcodeParams('SKU-1', 'qr', true, {}), {
    bcid: 'qrcode', text: 'SKU-1', backgroundcolor: 'FFFFFF', paddingwidth: 0, paddingheight: 0, scale: 4,
  }, 'no settings still means the old QR');
  const p = studio.barcodeParams('SKU-1', 'qr', true, { qrEclevel: 'H', qrScale: 8, quietZone: 2 });
  assert.equal(p.eclevel, 'H');
  assert.equal(p.scale, 8);
  assert.equal(p.paddingwidth, 2);
  assert.equal(studio.barcodeParams('x', 'qr', true, { qrEclevel: 'Z' }).eclevel, undefined, 'an unknown level is ignored');
  assert.equal(studio.barcodeParams('x', 'qr', true, { qrScale: 99 }).scale, 20);
});

test('the printed label builds its code from the element settings', async () => {
  const html = await studio.labelsDocument({
    template: {
      widthMm: 50, heightMm: 30,
      elements: [
        { type: 'barcode', x: 1, y: 1, width: 40, height: 12, field: 'barcode', showText: false, quietZone: 3 },
        { type: 'qr', x: 30, y: 15, width: 15, height: 15, field: 'sku', qrEclevel: 'H', qrScale: 6 },
      ],
    },
    products: [{ id: 'p1', barcode: '123456789012', sku: 'SKU-1' }],
  });
  assert.match(html, /data:image\/png;base64,/, 'both codes print as images');
});

test('the image DPI check compares pixels with the printed width', () => {
  assert.equal(fields.effectiveDpi(600, 50.8), 300, '600 px across 2 inches is 300 dpi');
  assert.equal(fields.effectiveDpi(200, 25.4), 200);
  assert.equal(fields.effectiveDpi(0, 20), 0);
  assert.equal(fields.effectiveDpi(100, 0), 0);
  assert.ok(fields.effectiveDpi(300, 60) < fields.LOW_DPI_WARN, 'a small logo enlarged to 60 mm warns');
  assert.ok(fields.effectiveDpi(1200, 60) > fields.LOW_DPI_WARN, 'a big one does not');
});

test('a 90° step keeps rotation inside (-180, 180]', () => {
  assert.equal(geometry.rotateBy(0, 90), 90);
  assert.equal(geometry.rotateBy(90, 90), 180);
  assert.equal(geometry.rotateBy(180, 90), -90, 'a quarter turn past half flips the sign');
  assert.equal(geometry.rotateBy(-90, -90), 180);
  assert.equal(geometry.rotateBy(45, -90), -45);
  assert.equal(geometry.rotateBy(undefined, 90), 90);
});
