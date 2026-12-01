/**
 * Phase 5 — canvas tools, the pure half: the grid step, snapping to a guide
 * pulled from the ruler, and rotating a selection as one piece.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');

function loadEsm(rel) {
  const out = esbuild.buildSync({
    entryPoints: [path.join(ROOT, rel)],
    bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(require, mod, mod.exports);
  return mod.exports;
}

const G = loadEsm('renderer/modules/LabelStudio/designerGeometry.js');

test('the grid step decides the snap, and off keeps the free value', () => {
  assert.equal(G.snapMm(2.4, true), 2, 'the old whole-millimetre default is unchanged');
  assert.equal(G.snapMm(2.4, true, 2), 2);
  assert.equal(G.snapMm(3, true, 2), 4);
  assert.equal(G.snapMm(7.6, true, 5), 10);
  assert.equal(G.snapMm(7.6, true, 0.5), 7.5);
  assert.equal(G.snapMm(2.4, false, 2), 2.4);
});

test('a dragged guide is a snap target like a sibling edge', () => {
  const box = { x: 19.4, y: 3, width: 6, height: 4 };
  const hit = G.smartGuides(box, [], 1, [{ axis: 'x', value: 20 }]);
  assert.equal(hit.x, 20, 'the box left edge snapped to the guide');
  assert.deepEqual(hit.guides, [{ axis: 'x', value: 20 }], 'and the line is reported so the canvas can draw it');

  const horizontal = G.smartGuides({ x: 3, y: 15.5, width: 6, height: 4 }, [], 1, [{ axis: 'y', value: 16 }]);
  assert.equal(horizontal.y, 16);

  const far = G.smartGuides(box, [], 1, [{ axis: 'x', value: 40 }]);
  assert.equal(far.x, 19.4, 'a guide out of reach moves nothing');
});

test('a sibling and a guide can both be honoured', () => {
  const sibling = { id: 's', x: 30, y: 0, width: 10, height: 10 };
  const hit = G.smartGuides({ x: 29.5, y: 20, width: 5, height: 5 }, [sibling], 1, [{ axis: 'y', value: 26 }]);
  assert.equal(hit.x, 30, 'snapped to the sibling');
  assert.equal(hit.y, 21, 'snapped to the horizontal guide');
});

test('rotating a selection turns every element about the shared centre', () => {
  const patches = G.rotateSelection([
    { id: 'a', x: 0, y: 0, width: 10, height: 10, rotation: 0 },
    { id: 'b', x: 20, y: 0, width: 10, height: 10 },
  ], 90);
  const byId = Object.fromEntries(patches.map((p) => [p.id, p.patch]));
  assert.deepEqual(byId.a, { x: 10, y: -10, rotation: 90 });
  assert.deepEqual(byId.b, { x: 10, y: 10, rotation: 90 });
});

test('rotation steps accumulate and wrap', () => {
  const one = Object.fromEntries(G.rotateSelection([{ id: 'a', x: 0, y: 0, width: 10, height: 10, rotation: 90 }], 90)
    .map((p) => [p.id, p.patch]));
  assert.equal(one.a.rotation, 180);
  assert.equal(G.rotateSelection([], 90).length, 0);
});
