const crypto = require('node:crypto');
const { getDb } = require('./index');
const { getCallerUserId, parseJson } = require('./_util');
const { brandDir, companyDir, productAssetDir } = require('../util/assetPath');

// Late-required to break circular dependencies.
let _imageManager;
function getImageManager() { return _imageManager ?? (_imageManager = require('../imageManager')); }
let _companies;
function getCompanies() { return _companies ?? (_companies = require('./companies')); }

// v0.1.89: audit log (History → Brands/Categories filters were always empty
// because only products and images were logged). Late-required, the same
// way main/db/products.js does it: auditLog.js requires getDb().
let _audit;
function getAudit() { return _audit ?? (_audit = require('./auditLog')); }
/** Audit failures never break the write they describe. */
function audit(fn) {
  try { fn(getAudit()); } catch (_) { /* best-effort */ }
}

const ACCENT_POSITIONS = new Set(['none', 'top', 'bottom']);
const LABEL_META_KEYS = ['tagline', 'website', 'email', 'phone', 'distributor', 'address', 'footerNote', 'certBadge'];

function normalizeLabelMeta(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const key of LABEL_META_KEYS) {
    const val = typeof src[key] === 'string' ? src[key].trim() : '';
    if (val) out[key] = val;
  }
  const pos = typeof src.accentPosition === 'string' ? src.accentPosition.trim().toLowerCase() : 'none';
  if (ACCENT_POSITIONS.has(pos) && pos !== 'none') out.accentPosition = pos;
  else out.accentPosition = 'none';
  return out;
}

function rowToBrand(row) {
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.company_id,
    name: row.name,
    color: row.color,
    icon: row.icon,
    labelMeta: normalizeLabelMeta(parseJson(row.label_meta, {})),
    productCount: row.product_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedByUserId: row.updated_by_user_id ?? null,
  };
}

// Single grouped aggregation against products keyed by brand_id, joined back
// to brands — replaces per-row correlated subqueries.
const LIST_SQL = `
  SELECT b.*,
    COALESCE(pc.cnt, 0) AS product_count
  FROM brands b
  LEFT JOIN (
    SELECT brand_id, COUNT(*) AS cnt
    FROM products
    WHERE brand_id IS NOT NULL
    GROUP BY brand_id
  ) pc ON pc.brand_id = b.id
  WHERE b.company_id = ?
  ORDER BY b.name COLLATE NOCASE
`;

function list(companyId) {
  if (!companyId) return [];
  return getDb().prepare(LIST_SQL).all(companyId).map(rowToBrand);
}

const GET_SQL = `SELECT b.*,
    (SELECT COUNT(*) FROM products p WHERE p.brand_id = b.id) AS product_count
   FROM brands b WHERE b.id = ?`;

// get() is called per product inside loops (asset-folder checks, exports), so
// its statement is prepared once per connection rather than per call. Keyed
// on the connection itself: a data-folder switch closes it and opens a new
// one, and a statement must never outlive the database it was prepared on.
const getStmtByDb = new WeakMap();

function get(id) {
  // Single row: keep the correlated subquery — there's nothing to "scale"
  // since it runs exactly once.
  const db = getDb();
  let stmt = getStmtByDb.get(db);
  if (!stmt) { stmt = db.prepare(GET_SQL); getStmtByDb.set(db, stmt); }
  return rowToBrand(stmt.get(id));
}

function getByName(companyId, name) {
  const row = getDb()
    .prepare(`SELECT * FROM brands WHERE company_id = ? AND LOWER(name) = LOWER(?)`)
    .get(companyId, name);
  return rowToBrand(row);
}

function create({ companyId, name, color, icon, labelMeta }) {
  if (!companyId) throw new Error('companyId is required');
  const trimmed = (name ?? '').trim();
  if (!trimmed) throw new Error('Brand name is required');
  const existing = getByName(companyId, trimmed);
  if (existing) return existing;
  const id = crypto.randomUUID();
  const ts = Date.now();
  const cleanMeta = normalizeLabelMeta(labelMeta);
  getDb()
    .prepare(
      `INSERT INTO brands (id, company_id, name, color, icon, label_meta, created_at, updated_at, updated_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, companyId, trimmed, color ?? null, icon ?? null, JSON.stringify(cleanMeta), ts, ts, getCallerUserId());
  const created = get(id);
  audit((a) => a.log({
    entityType: 'brand', entityId: id, action: 'create',
    after: { name: created.name, color: created.color ?? null, icon: created.icon ?? null },
  }));
  return created;
}

/**
 * v0.12.0: a brand rename moves the on-disk dir from
 *   `assets/<company>/<old-brand-slug>/...`
 * to
 *   `assets/<company>/<new-brand-slug>/...`
 *
 * Each company that holds this brand has at most one such dir, but the
 * brand row only stores company_id, so we just look up the owning
 * company's slug. Rewrites every product_images.filepath that lives
 * under the old prefix. Ownership is checked before any changes; the
 * folder mover rolls back if either the filesystem or DB transaction fails.
 */
/**
 * v0.17.2: optimistic concurrency — see products.update for the
 * sentinel-prefix protocol. Same pattern: caller passes
 * `expectedUpdatedAt`; mismatch throws `CONFLICT|<json>`.
 */
function update(id, patch) {
  const existing = get(id);
  if (!existing) throw new Error('Brand not found');

  if (
    patch &&
    patch.expectedUpdatedAt != null &&
    Number(patch.expectedUpdatedAt) !== Number(existing.updatedAt)
  ) {
    const conflict = {
      kind: 'brand',
      id: existing.id,
      name: existing.name,
      updatedAt: existing.updatedAt,
      updatedByUserId: existing.updatedByUserId,
    };
    throw new Error(`CONFLICT|${JSON.stringify(conflict)}`);
  }
  if (patch && 'expectedUpdatedAt' in patch) {
    patch = { ...patch };
    delete patch.expectedUpdatedAt;
  }

  if (patch.name && patch.name.trim().toLowerCase() !== existing.name.toLowerCase()) {
    const clash = getByName(existing.companyId, patch.name);
    if (clash) throw new Error(`Brand "${patch.name}" already exists for this company`);
  }

  const trimmedNewName = patch.name?.trim();
  const nameChanged = trimmedNewName && trimmedNewName !== existing.name;

  let oldBrandSlug = null;
  let newBrandSlug = null;
  let companySlug = null;
  if (nameChanged) {
    oldBrandSlug = brandDir(existing);
    newBrandSlug = brandDir({ ...existing, name: trimmedNewName });
    const company = getCompanies().get(existing.companyId);
    if (company) companySlug = companyDir(company);
  }

  if (nameChanged && companySlug) {
    // Match products' case-insensitive, cross-company folder collision rule.
    // A whole brand folder is moved, so even a brand with no photos owns it.
    const db = getDb();
    const companies = db.prepare('SELECT id, name FROM companies').all()
      .filter((c) => companyDir(c).toLowerCase() === companySlug.toLowerCase());
    const nextBrand = { ...existing, name: trimmedNewName };
    const owners = new Map();
    const renamedProducts = [];
    for (const company of companies) {
      const brandRows = db.prepare('SELECT id, name FROM brands WHERE company_id = ?').all(company.id);
      for (const brand of brandRows) {
        if (brand.id === id) continue;
        const slug = brandDir(brand).toLowerCase();
        if (slug === newBrandSlug.toLowerCase() || slug === oldBrandSlug.toLowerCase()) {
          throw new Error(`Brand "${trimmedNewName}" would share an image folder with "${brand.name}". Choose a distinguishing brand name.`);
        }
      }
      const brandById = new Map(brandRows.map((b) => [b.id, b.id === id ? nextBrand : b]));
      for (const product of db.prepare('SELECT id, sku, brand_id FROM products WHERE company_id = ?').all(company.id)) {
        const dir = productAssetDir(company, brandById.get(product.brand_id) ?? null, product).toLowerCase();
        const list = owners.get(dir) ?? [];
        list.push(product);
        owners.set(dir, list);
        if (product.brand_id === id) renamedProducts.push({ product, dir });
      }
    }
    // Legacy rows can point outside their canonical product folder. A whole
    // folder move must not take a different owner's currently stored photo.
    const prefixes = [oldBrandSlug, newBrandSlug].map((slug) => `${companySlug}/${slug}/`.toLowerCase());
    const foreignImages = db.prepare(`SELECT pi.filepath FROM product_images pi
      JOIN products p ON p.id = pi.product_id WHERE p.brand_id IS NULL OR p.brand_id <> ?`).all(id);
    for (const image of foreignImages) {
      if (prefixes.some((prefix) => image.filepath?.toLowerCase().startsWith(prefix))) {
        throw new Error(`Brand image folder contains another product's photo: ${image.filepath}. No photos were moved.`);
      }
    }
    for (const { product, dir } of renamedProducts) {
      const clash = owners.get(dir).find((p) => p.id !== product.id);
      if (clash) throw new Error(`SKU "${product.sku}" would share an image folder with "${clash.sku}" after this brand rename. Choose a distinguishing SKU or brand name.`);
    }
  }

  const sets = [];
  const params = { id, updatedAt: Date.now() };
  if ('name' in patch && patch.name?.trim()) { sets.push('name = @name'); params.name = patch.name.trim(); }
  if ('color' in patch) { sets.push('color = @color'); params.color = patch.color ?? null; }
  if ('icon' in patch)  { sets.push('icon = @icon');   params.icon  = patch.icon  ?? null; }
  if ('labelMeta' in patch) {
    sets.push('label_meta = @labelMeta');
    params.labelMeta = JSON.stringify(normalizeLabelMeta(patch.labelMeta));
  }
  if (sets.length === 0) return existing;
  sets.push('updated_at = @updatedAt');
  sets.push('updated_by_user_id = @updatedByUserId');
  params.updatedByUserId = getCallerUserId();

  const db = getDb();
  const tx = db.transaction(() => {
    db.prepare(`UPDATE brands SET ${sets.join(', ')} WHERE id = @id`).run(params);
    if (nameChanged && companySlug && oldBrandSlug !== newBrandSlug) {
      // Rewrite product_images.filepath for every product owned by this
      // brand. Paths are stored relative to <dataDir>/assets/, so the
      // prefix is `<company>/<old-slug>/` (no leading `assets/`).
      const oldPrefix = `${companySlug}/${oldBrandSlug}/`;
      const newPrefix = `${companySlug}/${newBrandSlug}/`;
      const rows = db
        .prepare(
          `SELECT pi.id, pi.filepath
             FROM product_images pi
             JOIN products p ON p.id = pi.product_id
            WHERE p.brand_id = ?`,
        )
        .all(id);
      const upd = db.prepare('UPDATE product_images SET filepath = ? WHERE id = ?');
      for (const r of rows) {
        if (r.filepath && r.filepath.toLowerCase().startsWith(oldPrefix.toLowerCase())) {
          upd.run(`${newPrefix}${r.filepath.slice(oldPrefix.length)}`, r.id);
        }
      }
    }
  });
  if (nameChanged && companySlug && oldBrandSlug !== newBrandSlug) {
    getImageManager().moveBrandDirEverywhere([companySlug], oldBrandSlug, newBrandSlug, tx);
  } else {
    tx();
  }

  // Only the keys that changed (diffPatch drops the rest; a no-op logs nothing).
  const auditPatch = {};
  if ('name' in params) auditPatch.name = params.name;
  if ('color' in params) auditPatch.color = params.color;
  if ('icon' in params) auditPatch.icon = params.icon;
  if ('labelMeta' in params) auditPatch.labelMeta = parseJson(params.labelMeta, {});
  audit((a) => a.logUpdate({ entityType: 'brand', entityId: id, beforeRow: existing, patch: auditPatch }));

  return get(id);
}

function remove(id) {
  const before = get(id);
  const removed = getDb().prepare(`DELETE FROM brands WHERE id = ?`).run(id).changes > 0;
  if (removed) {
    audit((a) => a.log({
      entityType: 'brand', entityId: id, action: 'delete',
      before: before ? { name: before.name, color: before.color ?? null, icon: before.icon ?? null } : null,
    }));
  }
  return removed;
}

module.exports = { list, get, getByName, create, update, remove };
