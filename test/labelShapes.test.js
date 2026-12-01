/**
 * One shape model for every shape: rectangle, colour bar, ellipse, line,
 * divider. The designer canvas and the printer both read their look through
 * `shapeProps`, and the two copies must agree — that is what this pins.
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

const ESM = loadEsm('renderer/modules/LabelStudio/shapeStyle.js');

test('shape props read both the new names and the ones old templates carry', () => {
  assert.deepEqual(ESM.shapeProps({ type: 'rect', fill: '#fff', borderWidth: 2, borderColor: '#f00', radius: 4 }),
    { fill: '#fff', fillOpacity: 1, strokeWidth: 2, strokeColor: '#f00', radius: 4 });
  assert.deepEqual(ESM.shapeProps({ type: 'line', color: '#123456', thickness: 3 }),
    { fill: '', fillOpacity: 1, strokeWidth: 3, strokeColor: '#123456', radius: 0 });
  assert.deepEqual(ESM.shapeProps({ type: 'ellipse' }),
    { fill: '#eef2ff', fillOpacity: 1, strokeWidth: 0, strokeColor: '#111827', radius: 0 },
    'an ellipse with no props still gets a visible default fill');
  assert.equal(ESM.shapeProps({ type: 'rect', fillOpacity: 2 }).fillOpacity, 1, 'opacity is clamped');
  assert.equal(ESM.shapeProps({ type: 'rect', fillOpacity: -1 }).fillOpacity, 0);
});

test('the canvas copy and the print copy agree on every shape', () => {
  const cases = [
    { type: 'rect', fill: '#fff', borderWidth: 2, borderColor: '#f00', radius: 4 },
    { type: 'rect', strokeWidth: 3, strokeColor: '#0af', radius: 9, fillOpacity: 0.4 },
    { type: 'colorbar' },
    { type: 'ellipse', fill: '#000' },
    { type: 'line', color: '#123456', thickness: 3 },
    { type: 'divider' },
    { type: 'strip', borderWidth: 1 },
  ];
  for (const el of cases) {
    assert.deepEqual(studio.shapeProps(el), ESM.shapeProps(el), `disagree about ${JSON.stringify(el)}`);
  }
});

test('withOpacity turns hex into rgba and leaves other colours alone', () => {
  assert.equal(ESM.withOpacity('#ff0000', 0.5), 'rgba(255,0,0,0.5)');
  assert.equal(ESM.withOpacity('#0af', 0.25), 'rgba(0,170,255,0.25)');
  assert.equal(ESM.withOpacity('#ff0000', 1), '#ff0000', 'full opacity is left as the colour');
  assert.equal(ESM.withOpacity('tomato', 0.5), 'tomato', 'a named colour is already valid CSS');
  assert.equal(studio.withOpacity('#0af', 0.25), ESM.withOpacity('#0af', 0.25));
});

test('every shape prints with the shared model', async () => {
  const html = await studio.labelsDocument({
    template: {
      widthMm: 40, heightMm: 30,
      elements: [
        { type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: '#0080ff', fillOpacity: 0.5, strokeWidth: 2, strokeColor: '#ff0000', radius: 6 },
        { type: 'ellipse', x: 12, y: 0, width: 10, height: 10, fill: '#00ff00', strokeWidth: 1, strokeColor: '#000000' },
        { type: 'line', x: 0, y: 12, width: 20, height: 2, color: '#123456', thickness: 3 },
        { type: 'divider', x: 0, y: 16, width: 20, height: 1, thickness: 2 },
      ],
    },
    products: [{}],
  });
  assert.match(html, /background:rgba\(0,128,255,0\.5\)/, 'fill transparency reaches print');
  assert.match(html, /border:2px solid #ff0000/, 'rectangle stroke width reaches print');
  assert.match(html, /border-radius:6px/, 'corner radius reaches print');
  assert.match(html, /border-radius:50%/, 'the ellipse prints as an ellipse');
  assert.match(html, /border-top:3px solid #123456/, 'line thickness reaches print');
  assert.match(html, /border-top:2px solid #111827/, 'divider thickness reaches print');
});
