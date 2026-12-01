/**
 * 0.1.129: per-company pick-lists behind the product editor's Color / Finish,
 * Unit and Country of origin pickers, and the subcategory-as-category model.
 *
 * Real modules against a real temporary SQLite database, so this SKIPS under
 * plain `npm test` (better-sqlite3 is built for Electron's ABI). Run it with
 * `npm run test:native` (or `ELECTRON_RUN_AS_NODE=1 electron --test <file>`).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let db = null;
let companies = null;
let categories = null;
let productOptions = null;
let skipReason = false;

try {
  const Database = require('better-sqlite3');
  new Database(':memory:').close();
  db = require('../main/db/index');
  companies = require('../main/db/companies');
  categories = require('../main/db/categories');
  productOptions = require('../main/db/productOptions');
} catch (err) {
  if (err && err.code === 'ERR_DLOPEN_FAILED') {
    skipReason = "better-sqlite3 is built for Electron's ABI, not this Node — run `npm run test:native`";
  } else {
    throw err;
  }
}

function freshCompany(name = 'Options Co') {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msk-options-'));
  db.initDb(dataDir);
  return companies.create({ name, isActive: true });
}

test('reading a company pick-list seeds editable defaults per kind', { skip: skipReason }, () => {
  const company = freshCompany();
  const rows = productOptions.list(company.id);
  const kinds = new Set(rows.map((r) => r.kind));
  assert.deepEqual([...kinds].sort(), ['color_finish', 'country', 'unit']);
  assert.ok(rows.some((r) => r.kind === 'color_finish' && r.name === 'Matte White'));
  assert.ok(rows.some((r) => r.kind === 'unit' && r.name === 'piece'));
  assert.ok(rows.some((r) => r.kind === 'country' && r.name === 'Cambodia'));
  // Seeding runs once; a second read does not duplicate the defaults.
  const again = productOptions.list(company.id);
  assert.equal(again.length, rows.length);
});

test('a new option is added, deduped case-insensitively, and removable', { skip: skipReason }, () => {
  const company = freshCompany('New Options Co');
  const made = productOptions.create({ companyId: company.id, kind: 'color_finish', name: 'Cobalt' });
  assert.equal(made.kind, 'color_finish');
  assert.equal(made.name, 'Cobalt');
  // Same name, different case → the existing row, not a duplicate.
  const dup = productOptions.create({ companyId: company.id, kind: 'color_finish', name: 'cobalt' });
  assert.equal(dup.id, made.id);
  assert.equal(
    productOptions.list(company.id).filter((r) => r.kind === 'color_finish' && r.name.toLowerCase() === 'cobalt').length,
    1,
  );
  assert.equal(productOptions.remove(made.id), true);
  assert.ok(!productOptions.list(company.id).some((r) => r.id === made.id));
});

test('an unknown list kind is refused', { skip: skipReason }, () => {
  const company = freshCompany('Bad Options Co');
  assert.throws(
    () => productOptions.create({ companyId: company.id, kind: 'flavour', name: 'Vanilla' }),
    /Unknown option list/,
  );
});

test('a subcategory is a child category, so the editor can list it under its parent', { skip: skipReason }, () => {
  const company = freshCompany('Subcategory Co');
  const parent = categories.create({ companyId: company.id, name: 'Tiles' });
  const child = categories.create({ companyId: company.id, name: 'Floor', parentId: parent.id });
  assert.equal(child.parentId, parent.id);
  const children = categories.list(company.id).filter((c) => c.parentId === parent.id);
  assert.deepEqual(children.map((c) => c.name), ['Floor']);
});
