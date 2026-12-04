const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const sharp = require('sharp');
const esbuild = require('esbuild');

require.cache[require.resolve('../main/db')] = {
  exports: { getDataDir: () => path.join('/tmp', 'iskh-barcode-styles-test-data') },
};

const templateRenderer = require('../main/templateRenderer');

async function loadBarcodePreview() {
  const out = await esbuild.build({
    entryPoints: [path.join(__dirname, '../renderer/modules/OverlayStudio/barcodePreview.js')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['bwip-js'],
    logLevel: 'silent',
  });
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', out.outputFiles[0].text);
  fn(require, mod, mod.exports);
  return mod.exports;
}

async function solidBase(w = 500, h = 240, color = { r: 225, g: 29, b: 72, alpha: 1 }) {
  return sharp({
    create: { width: w, height: h, channels: 4, background: color },
  }).png().toBuffer();
}

test('validateBarcodeContent covers new formats accurately', async () => {
  const { validateBarcodeContent } = await loadBarcodePreview();
  assert.equal(validateBarcodeContent('1234567', 'ean8').ok, true);
  assert.equal(validateBarcodeContent('123', 'ean8').ok, false);
  assert.equal(validateBarcodeContent('1001234567890', 'itf14').ok, true);
  assert.equal(validateBarcodeContent('12345', 'itf14').ok, false);
  assert.equal(validateBarcodeContent('0123456', 'upce').ok, true);
  assert.equal(validateBarcodeContent('A12345B', 'codabar').ok, true);
  assert.equal(validateBarcodeContent('SKU-999', 'datamatrix').ok, true);
});

test('renderBarcodeResult renders classic EAN-13 with guard bars & custom color', async () => {
  const { renderBarcodeResult } = await loadBarcodePreview();
  const classic = renderBarcodeResult('839510070198', 'ean13', {
    style: 'classic',
    barColor: '#E11D48',
    textColor: '#111827',
    transparentPlate: true,
    quietZone: 4,
    guardWhitespace: true,
    classicTextSize: 11,
  });
  assert.equal(classic.ok, true, classic.error || '');
  assert.ok(classic.svg.includes('preserveAspectRatio="xMidYMid meet"'));
  assert.match(classic.svg, /#e11d48/i);
  assert.ok(!/fill="#ffffff"/i.test(classic.svg));

  for (const [fmt, val] of [
    ['ean8', '1234567'],
    ['itf14', '1001234567890'],
    ['codabar', '12345'],
    ['datamatrix', 'SKU-123'],
    ['pdf417', 'SKU-123'],
    ['gs1-128', '(01)12345678901231'],
  ]) {
    const res = renderBarcodeResult(val, fmt, { style: 'modern' });
    assert.equal(res.ok, true, `${fmt} should render cleanly: ${res.error}`);
  }
});

test('templateRenderer.compose renders classic EAN-13, datamatrix, custom barColor and transparentPlate', async () => {
  const base = await solidBase(500, 240, { r: 37, g: 99, b: 235, alpha: 1 });
  const out = await templateRenderer.compose({
    inputImage: base,
    template: {
      canvasWidth: 500,
      canvasHeight: 240,
      elements: [
        {
          id: 'ean',
          type: 'barcode',
          format: 'ean13',
          barcodeStyle: 'classic',
          content: '839510070198',
          x: 0.5,
          y: 0.5,
          anchor: 'c',
          width: 0.6,
          height: 0.5,
          barColor: '#FFFFFF',
          textColor: '#FFFFFF',
          transparentPlate: true,
          bg: null,
        },
      ],
    },
    context: {},
  });

  // Top-left corner of the element area stays blue (transparent plate) while white bars were painted
  const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
  let bluePixels = 0;
  let whitePixels = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (b > 200 && r < 60) bluePixels += 1;
    if (r > 235 && g > 235 && b > 235) whitePixels += 1;
  }
  assert.ok(bluePixels > 1000, 'transparentPlate should let the blue backdrop shine through');
  assert.ok(whitePixels > 500, 'white barColor should composite white bars over the backdrop');

  const dmOut = await templateRenderer.compose({
    inputImage: base,
    template: {
      canvasWidth: 400,
      canvasHeight: 400,
      elements: [
        {
          id: 'dm',
          type: 'barcode',
          format: 'datamatrix',
          content: 'SKU-42',
          x: 0.5,
          y: 0.5,
          anchor: 'c',
          width: 0.3,
          height: 0.3,
        },
      ],
    },
    context: {},
  });
  assert.ok(Buffer.isBuffer(dmOut) && dmOut.length > 500);
});


test('Classic EAN-13 matches element box aspect ratio in both browser SVG and server compose', async () => {
  const { renderBarcodeResult } = await loadBarcodePreview();

  for (const boxAspect of [2.25, 1.5]) {
    const res = renderBarcodeResult('8841900009180', 'ean13', {
      style: 'classic',
      boxAspect,
    });
    assert.equal(res.ok, true, res.error || '');
    const m = res.svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    assert.ok(m, 'SVG must have numeric viewBox');
    const actualAspect = Number(m[1]) / Number(m[2]);
    assert.ok(
      Math.abs(actualAspect - boxAspect) <= 0.08,
      `Expected SVG aspect ~${boxAspect}, got ${actualAspect} (${m[1]}x${m[2]})`,
    );
  }

  // Server compose: a wide 450x200 box on a 1000x1000 white base must fill >= 80% of the element width (not squish into a skinny tower)
  const whiteBase = await solidBase(1000, 1000, { r: 255, g: 255, b: 255, alpha: 1 });
  const composed = await templateRenderer.compose({
    inputImage: whiteBase,
    template: {
      canvasWidth: 1000,
      canvasHeight: 1000,
      elements: [
        {
          id: 'ean-wide',
          type: 'barcode',
          format: 'ean13',
          barcodeStyle: 'classic',
          content: '8841900009180',
          x: 0.5,
          y: 0.5,
          anchor: 'c',
          width: 0.45,
          height: 0.20,
          barColor: '#000000',
          textColor: '#000000',
          quietZone: 2,
          bg: null,
        },
      ],
    },
    context: {},
  });

  const { data, info } = await sharp(composed).raw().toBuffer({ resolveWithObject: true });
  let minInkX = info.width;
  let maxInkX = -1;
  for (let y = 400; y < 600; y += 1) {
    for (let x = 275; x < 725; x += 1) {
      const idx = (y * info.width + x) * info.channels;
      if (data[idx] < 80 && data[idx + 1] < 80 && data[idx + 2] < 80) {
        if (x < minInkX) minInkX = x;
        if (x > maxInkX) maxInkX = x;
      }
    }
  }
  const inkSpan = maxInkX - minInkX;
  assert.ok(inkSpan >= 360, `Expected wide classic barcode ink span >= 360px (80% of 450px box), got ${inkSpan}px`);
});
