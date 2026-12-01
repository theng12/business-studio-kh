/**
 * Phase 6 — sheet layout for Generate & Print: how many labels fit a page, an
 * explicit across × down grid clamped to what fits, and the printed document
 * breaking pages exactly where that grid ends.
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

const gen = loadEsm('renderer/modules/LabelStudio/labelGenerateState.js');

test('A4 fits the labels the paper allows', () => {
  const p = gen.sheetPacking({ widthMm: 60, heightMm: 40, pageSize: 'A4', marginMm: 8, gapMm: 2 });
  assert.equal(p.cols, 3, '(210-16+2)/(60+2) → 3 across');
  assert.equal(p.rows, 6, '(297-16+2)/(40+2) → 6 down');
  assert.equal(p.perPage, 18);
  assert.equal(p.prints, true);
});

test('a requested grid is used, and clamped to what fits', () => {
  const base = { widthMm: 60, heightMm: 40, pageSize: 'A4', marginMm: 8, gapMm: 2 };
  assert.deepEqual(
    (({ cols, rows, perPage }) => ({ cols, rows, perPage }))(gen.sheetPacking({ ...base, columns: 2, rows: 3 })),
    { cols: 2, rows: 3, perPage: 6 },
  );
  const tooMany = gen.sheetPacking({ ...base, columns: 99, rows: 99 });
  assert.equal(tooMany.cols, 3);
  assert.equal(tooMany.rows, 6);
  assert.equal(gen.sheetPacking({ ...base, columns: 0, rows: 'x' }).cols, 3, 'nothing usable means auto');
});

test('Letter landscape and an oversized label', () => {
  const p = gen.sheetPacking({ widthMm: 50, heightMm: 25, pageSize: 'Letter', orientation: 'landscape', marginMm: 5, gapMm: 0 });
  assert.equal(p.cols, Math.floor((279.4 - 10) / 50));
  assert.equal(p.rows, Math.floor((215.9 - 10) / 25));
  const big = gen.sheetPacking({ widthMm: 250, heightMm: 40 });
  assert.equal(big.prints, false, 'a label wider than the printable area says so');
  assert.equal(gen.sheetPacking({ widthMm: 0, heightMm: 40 }), null);
});

test('settings keep a sensible grid and drop nonsense', () => {
  assert.deepEqual(gen.cleanGenerateSettings({ columns: 4, rows: 2, marginMm: 5 }), { columns: 4, rows: 2, marginMm: 5 });
  assert.deepEqual(gen.cleanGenerateSettings({ columns: 0, rows: -2 }), {});
  assert.deepEqual(gen.cleanGenerateSettings({ columns: 2.7 }), { columns: 2 });
});

test('the printed document slices pages at the grid', async () => {
  const template = {
    widthMm: 60, heightMm: 40,
    elements: [{ id: 'n', type: 'text', field: 'name', x: 2, y: 2, width: 50, height: 8, fontSize: 12 }],
  };
  const products = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, name: `Product ${i}` }));
  const packed = await studio.labelsDocument({ template, products, layout: { mode: 'sheet', columns: 2, rows: 1 } });
  assert.equal((packed.match(/class="sheet-page"/g) || []).length, 3, '5 labels at 2 per page is 3 pages');
  assert.match(packed, /grid-template-columns:repeat\(2,60mm\)/);
  assert.match(packed, /\.sheet-page\+\.sheet-page\{break-before:page/);

  const auto = await studio.labelsDocument({ template, products, layout: { mode: 'sheet' } });
  assert.doesNotMatch(auto, /sheet-page/, 'no grid named → the old auto-fill flow is unchanged');
  assert.match(auto, /grid-template-columns:repeat\(auto-fill,60mm\)/);
});
