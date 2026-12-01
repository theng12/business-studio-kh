/**
 * Shrink-to-fit: the canvas and the printer must scale a text box by exactly
 * the same amount. The rule is pure (labelFields.js, mirrored in studioRenderer)
 * and this compares the two copies over the same inputs.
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

test('a box that fits is not shrunk; an overflowing one is', () => {
  const fits = { shrinkToFit: true, fontSize: 10, width: 50, height: 10 };
  assert.equal(fields.fittedFontScale(fits, 'Hi'), 1, 'short text in a roomy box stays full size');
  const tiny = { shrinkToFit: true, fontSize: 20, width: 10, height: 3 };
  const scale = fields.fittedFontScale(tiny, 'A long product name that will not fit');
  assert.ok(scale < 1 && scale >= 0.3, `overflowing text should shrink, got ${scale}`);
});

test('shrink-to-fit is off unless asked for', () => {
  assert.equal(fields.fittedFontScale({ fontSize: 20, width: 5, height: 2 }, 'very long text'), 1);
  assert.equal(fields.fittedFontScale({ shrinkToFit: true, fontSize: 20, width: 5, height: 2 }, ''), 1, 'empty text needs no fit');
});

test('letter spacing makes text need more shrinking', () => {
  const base = { shrinkToFit: true, fontSize: 12, width: 30, height: 8 };
  const tight = fields.fittedFontScale(base, 'KITCHEN TOWEL');
  const spaced = fields.fittedFontScale({ ...base, letterSpacing: 3 }, 'KITCHEN TOWEL');
  assert.ok(spaced <= tight, `spacing should not need a larger font (${spaced} vs ${tight})`);
});

test('the canvas and print copies agree on the scale', () => {
  const cases = [
    { shrinkToFit: true, fontSize: 10, width: 50, height: 10 },
    { shrinkToFit: true, fontSize: 20, width: 10, height: 3 },
    { shrinkToFit: true, fontSize: 12, letterSpacing: 2, width: 25, height: 4 },
    { fontSize: 20, width: 5, height: 2 },
  ];
  for (const el of cases) {
    const a = fields.fittedFontScale(el, 'KITCHEN TOWEL 100% COTTON');
    const b = studio.fittedFontScale(el, 'KITCHEN TOWEL 100% COTTON');
    assert.equal(a, b, `disagree for ${JSON.stringify(el)}: ${a} vs ${b}`);
  }
});

test('the printed label applies the scale and the type styles', async () => {
  const html = await studio.labelsDocument({
    template: {
      widthMm: 60, heightMm: 40,
      elements: [{
        id: 't', type: 'text', manualValue: 'KITCHEN TOWEL 100% COTTON', x: 0, y: 0, width: 10, height: 3,
        fontSize: 20, letterSpacing: 1, underline: true, outlineWidth: 0.5, outlineColor: '#000000', shrinkToFit: true,
      }],
    },
    products: [{}],
  });
  assert.match(html, /letter-spacing:1pt/, 'letter spacing reaches print');
  assert.match(html, /text-decoration:underline/, 'underline reaches print');
  assert.match(html, /-webkit-text-stroke:0\.5pt #000000/, 'text outline reaches print');
  // The font size is no longer the raw 20pt — shrink-to-fit reduced it.
  assert.doesNotMatch(html, /font-size:20pt/, 'an overflowing box must be scaled down in print');
});
