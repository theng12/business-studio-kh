const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let db = null;
let companies = null;
let categories = null;
let products = null;
let skipReason = false;

try {
  const Database = require('better-sqlite3');
  new Database(':memory:').close();
  db = require('../main/db/index');
  companies = require('../main/db/companies');
  categories = require('../main/db/categories');
  products = require('../main/db/products');
} catch (_) {
  skipReason = 'better-sqlite3 is compiled for Electron ABI; run via ELECTRON_RUN_AS_NODE=1 electron --test';
}

function withTempDb(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bskh-cat-tree-'));
  try {
    db.initDb(dir);
    return fn();
  } finally {
    try { db.closeDb(); } catch (_) { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('schema migration ensures parent_id column and idx_categories_parent index exist', { skip: skipReason }, () => {
  withTempDb(() => {
    const raw = db.getDb();
    const cols = raw.prepare('PRAGMA table_info(categories)').all().map((c) => c.name);
    assert.ok(cols.includes('parent_id'), 'categories.parent_id column must exist');

    const indexes = raw.prepare('PRAGMA index_list(categories)').all().map((i) => i.name);
    assert.ok(indexes.includes('idx_categories_parent'), 'idx_categories_parent index must exist');
  });
});

test('nested 3-layer category hierarchy creation and list() parentId shape', { skip: skipReason }, () => {
  withTempDb(() => {
    const co = companies.create({ name: 'KT Ceramic' });

    // Object form + positional forms (backward-compatible)
    const tiles = categories.create({ companyId: co.id, name: 'Tiles' });
    const porcelain = categories.create(co.id, 'Porcelain', tiles.id);
    const size600 = categories.create(co.id, '600x600mm', { parentId: porcelain.id });
    const size300 = categories.create({ companyId: co.id, name: '300x300mm', parentId: tiles.id });

    assert.equal(tiles.parentId, null);
    assert.equal(porcelain.parentId, tiles.id);
    assert.equal(size600.parentId, porcelain.id);
    assert.equal(size300.parentId, tiles.id);

    const listed = categories.list(co.id);
    const byId = new Map(listed.map((c) => [c.id, c]));
    assert.equal(listed.length, 4);
    assert.equal(byId.get(tiles.id).parentId, null);
    assert.equal(byId.get(porcelain.id).parentId, tiles.id);
    assert.equal(byId.get(size600.id).parentId, porcelain.id);
    assert.equal(byId.get(size300.id).parentId, tiles.id);
  });
});

test('setParent and bulkSetParent reparent cleanly and enforce same-company rule', { skip: skipReason }, () => {
  withTempDb(() => {
    const coA = companies.create({ name: 'Company A' });
    const coB = companies.create({ name: 'Company B' });

    const tiles = categories.create({ companyId: coA.id, name: 'Tiles' });
    const c1 = categories.create({ companyId: coA.id, name: '300x300mm' });
    const c2 = categories.create({ companyId: coA.id, name: '600x600mm' });
    const c3 = categories.create({ companyId: coA.id, name: '800x800mm' });
    const otherCoParent = categories.create({ companyId: coB.id, name: 'Foreign Parent' });

    // Single setParent
    const moved1 = categories.setParent(c1.id, tiles.id);
    assert.equal(moved1.parentId, tiles.id);

    // Bulk reparent
    const bulkMoved = categories.bulkSetParent([c2.id, c3.id], tiles.id);
    assert.equal(bulkMoved.length, 2);
    assert.equal(categories.get(c2.id).parentId, tiles.id);
    assert.equal(categories.get(c3.id).parentId, tiles.id);

    // Move back to top-level (null)
    categories.bulkSetParent([c1.id, c2.id], null);
    assert.equal(categories.get(c1.id).parentId, null);
    assert.equal(categories.get(c2.id).parentId, null);

    // Cross-company parent rejected
    assert.throws(() => categories.setParent(c1.id, otherCoParent.id), /same company/i);
    assert.throws(() => categories.bulkSetParent([c1.id, c2.id], otherCoParent.id), /same company/i);
    assert.throws(() => categories.create({ companyId: coA.id, name: 'Bad Child', parentId: otherCoParent.id }), /same company/i);
  });
});

test('cycle prevention rejects self-parenting and ancestor/descendant cycles atomically', { skip: skipReason }, () => {
  withTempDb(() => {
    const co = companies.create({ name: 'KT Ceramic' });
    const tiles = categories.create({ companyId: co.id, name: 'Tiles' });
    const porcelain = categories.create({ companyId: co.id, name: 'Porcelain', parentId: tiles.id });
    const size600 = categories.create({ companyId: co.id, name: '600x600mm', parentId: porcelain.id });
    const grout = categories.create({ companyId: co.id, name: 'Grout' });

    // Self-parenting
    assert.throws(() => categories.setParent(tiles.id, tiles.id), /own parent/i);
    assert.throws(() => categories.bulkSetParent([tiles.id], tiles.id), /own parent/i);

    // Direct child cycle: Tiles -> Porcelain -> Tiles
    assert.throws(() => categories.setParent(tiles.id, porcelain.id), /circular/i);

    // Deep descendant cycle: Tiles -> Porcelain -> 600x600mm -> Tiles
    assert.throws(() => categories.setParent(tiles.id, size600.id), /circular/i);
    assert.throws(() => categories.update(tiles.id, { parentId: size600.id }), /circular/i);

    // Bulk atomicity: if one item in bulkSetParent would create a cycle, none are modified
    assert.throws(() => categories.bulkSetParent([grout.id, tiles.id], size600.id), /circular/i);
    assert.equal(categories.get(grout.id).parentId, null, 'bulkSetParent must roll back on cycle error');
    assert.equal(categories.get(tiles.id).parentId, null);
  });
});

test('deleting a parent category safely re-parents direct children to deleted.parentId', { skip: skipReason }, () => {
  withTempDb(() => {
    const co = companies.create({ name: 'KT Ceramic' });
    const tiles = categories.create({ companyId: co.id, name: 'Tiles' });
    const porcelain = categories.create({ companyId: co.id, name: 'Porcelain', parentId: tiles.id });
    const size600 = categories.create({ companyId: co.id, name: '600x600mm', parentId: porcelain.id });
    const size800 = categories.create({ companyId: co.id, name: '800x800mm', parentId: porcelain.id });

    // Deleting middle node re-parents its children to grandparent (Tiles)
    assert.equal(categories.remove(porcelain.id), true);
    assert.equal(categories.get(porcelain.id), null);
    assert.equal(categories.get(size600.id).parentId, tiles.id);
    assert.equal(categories.get(size800.id).parentId, tiles.id);

    // Deleting top-level node re-parents its direct children to null (top-level)
    assert.equal(categories.remove(tiles.id), true);
    assert.equal(categories.get(tiles.id), null);
    assert.equal(categories.get(size600.id).parentId, null);
    assert.equal(categories.get(size800.id).parentId, null);
  });
});

test('products.list category filter includes all descendant categories', { skip: skipReason }, () => {
  withTempDb(() => {
    const co = companies.create({ name: 'KT Ceramic' });
    const tiles = categories.create({ companyId: co.id, name: 'Tiles' });
    const porcelain = categories.create({ companyId: co.id, name: 'Porcelain', parentId: tiles.id });
    const size600 = categories.create({ companyId: co.id, name: '600x600mm', parentId: porcelain.id });
    const size300 = categories.create({ companyId: co.id, name: '300x300mm', parentId: tiles.id });
    const faucets = categories.create({ companyId: co.id, name: 'Faucets' });

    const pTiles = products.create({ companyId: co.id, sku: 'T-001', name: 'Generic Tile', categoryId: tiles.id });
    const pPorcelain = products.create({ companyId: co.id, sku: 'T-002', name: 'Porcelain Base', categoryId: porcelain.id });
    const p600 = products.create({ companyId: co.id, sku: 'T-600', name: 'Porcelain 600', categoryId: size600.id });
    const p300 = products.create({ companyId: co.id, sku: 'T-300', name: 'Ceramic 300', categoryId: size300.id });
    const pFaucet = products.create({ companyId: co.id, sku: 'F-001', name: 'Basin Faucet', categoryId: faucets.id });
    const pNone = products.create({ companyId: co.id, sku: 'U-001', name: 'Uncategorized', categoryId: null });

    // Filtering by top-level "Tiles" returns all 4 tile products (Tiles + Porcelain + 600x600mm + 300x300mm)
    const tilesFiltered = products.list(co.id, { categoryIds: [tiles.id] });
    const tilesSkus = tilesFiltered.map((p) => p.sku).sort();
    assert.deepEqual(tilesSkus, [pTiles.sku, pPorcelain.sku, p300.sku, p600.sku].sort());

    // Singular categoryId filter also works and expands descendants
    const tilesSingular = products.list(co.id, { categoryId: tiles.id });
    assert.deepEqual(tilesSingular.map((p) => p.sku).sort(), tilesSkus);

    // Filtering by mid-level "Porcelain" returns Porcelain + 600x600mm only
    const porcelainFiltered = products.list(co.id, { categoryIds: [porcelain.id] });
    assert.deepEqual(porcelainFiltered.map((p) => p.sku).sort(), [pPorcelain.sku, p600.sku].sort());

    // Filtering by leaf "600x600mm" returns only 600x600mm
    const leafFiltered = products.list(co.id, { categoryIds: [size600.id] });
    assert.deepEqual(leafFiltered.map((p) => p.sku), [p600.sku]);

    // Filtering by Faucets + uncategorized (null) preserves null matching
    const mixed = products.list(co.id, { categoryIds: [faucets.id, null] });
    assert.deepEqual(mixed.map((p) => p.sku).sort(), [pFaucet.sku, pNone.sku].sort());
  });
});
