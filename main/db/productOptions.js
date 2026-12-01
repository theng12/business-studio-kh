const crypto = require('node:crypto');
const { getDb } = require('./index');

/**
 * 0.1.129: per-company pick-lists the owner manages from the product editor —
 * Color / Finish, Unit and Country of origin. One row = one option. Mirrors the
 * brands / categories module shape (list / create / remove, unique per company).
 *
 * Subcategory does NOT live here: a subcategory is a `categories` row whose
 * parent_id points at its category, so it reuses the existing Categories module.
 */

const KINDS = ['color_finish', 'unit', 'country'];

// Starter options. Editable and removable — a default, not a rule. Seeded once
// per company+kind the first time that list is read, so a brand-new company's
// pickers are not empty but nothing is forced on anyone later.
const DEFAULTS = {
  color_finish: [
    'Matte White', 'Glossy White', 'Off White', 'Beige', 'Sand', 'Grey',
    'Charcoal', 'Black', 'Terracotta', 'Natural', 'Gold', 'Chrome',
    'Brushed Nickel', 'Antique Brass',
  ],
  unit: ['piece', 'set', 'box', 'pack', 'pair', 'dozen', 'sqm', 'sqft', 'meter', 'kg', 'carton', 'roll'],
  country: ['Cambodia', 'Thailand', 'Italy', 'Vietnam', 'China', 'India', 'Japan', 'Spain', 'Portugal', 'Turkey', 'Germany', 'United States'],
};

function rowToOption(row) {
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.company_id,
    kind: row.kind,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function ensureDefaults(companyId) {
  if (!companyId) return;
  const db = getDb();
  const has = db.prepare('SELECT 1 FROM product_options WHERE company_id = ? AND kind = ? LIMIT 1');
  const ins = db.prepare(
    `INSERT OR IGNORE INTO product_options (id, company_id, kind, name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const ts = Date.now();
  for (const kind of KINDS) {
    if (has.get(companyId, kind)) continue;
    for (const name of DEFAULTS[kind]) ins.run(crypto.randomUUID(), companyId, kind, name, ts, ts);
  }
}

function list(companyId) {
  if (!companyId) return [];
  ensureDefaults(companyId);
  return getDb()
    .prepare('SELECT * FROM product_options WHERE company_id = ? ORDER BY kind, name COLLATE NOCASE')
    .all(companyId)
    .map(rowToOption);
}

function get(id) {
  return rowToOption(getDb().prepare('SELECT * FROM product_options WHERE id = ?').get(id));
}

function getByName(companyId, kind, name) {
  const row = getDb()
    .prepare('SELECT * FROM product_options WHERE company_id = ? AND kind = ? AND LOWER(name) = LOWER(?)')
    .get(companyId, kind, String(name ?? '').trim());
  return rowToOption(row);
}

function create({ companyId, kind, name }) {
  if (!companyId) throw new Error('companyId is required');
  if (!KINDS.includes(kind)) throw new Error(`Unknown option list: ${kind}`);
  const trimmed = String(name ?? '').trim();
  if (!trimmed) throw new Error('Option name is required');
  const existing = getByName(companyId, kind, trimmed);
  if (existing) return existing;
  const id = crypto.randomUUID();
  const ts = Date.now();
  getDb()
    .prepare(
      `INSERT INTO product_options (id, company_id, kind, name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(id, companyId, kind, trimmed, ts, ts);
  return rowToOption(getDb().prepare('SELECT * FROM product_options WHERE id = ?').get(id));
}

function remove(id) {
  return getDb().prepare('DELETE FROM product_options WHERE id = ?').run(id).changes > 0;
}

module.exports = { KINDS, list, get, getByName, create, remove };
