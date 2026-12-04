const crypto = require('node:crypto');
const { getDb } = require('./index');
const { getCallerUserId, prepareOptimisticPatch, nextUpdatedAt } = require('./_util');

// v0.1.89: audit log (History → Brands/Categories filters were always empty
// because only products and images were logged). Late-required, the same
// way main/db/products.js does it: auditLog.js requires getDb().
let _audit;
function getAudit() { return _audit ?? (_audit = require('./auditLog')); }
/** Audit failures never break the write they describe. */
function audit(fn) {
  try { fn(getAudit()); } catch (_) { /* best-effort */ }
}

function rowToCategory(row) {
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.company_id,
    name: row.name,
    parentId: row.parent_id || null,
    productCount: row.product_count ?? 0,
    createdAt: row.created_at,
    // v0.15.3: backfilled NULL → created_at when undefined.
    updatedAt: row.updated_at ?? row.created_at,
    updatedByUserId: row.updated_by_user_id ?? null,
  };
}

function normalizeParentId(parentId) {
  if (parentId == null) return null;
  const trimmed = String(parentId).trim();
  return trimmed || null;
}

/**
 * Validate that `parentId` (when non-null) exists, belongs to `companyId`,
 * and does not introduce a cycle with any category id in `selfIds`.
 */
function validateParent(companyId, parentId, selfIds = null) {
  const nextParentId = normalizeParentId(parentId);
  if (nextParentId === null) return null;

  if (selfIds && selfIds.has(nextParentId)) {
    throw new Error('A category cannot be its own parent');
  }

  const parent = get(nextParentId);
  if (!parent) throw new Error('Parent category not found');
  if (parent.companyId !== companyId) {
    throw new Error('Parent category must belong to the same company');
  }

  if (selfIds && selfIds.size > 0) {
    const stmt = getDb().prepare('SELECT parent_id FROM categories WHERE id = ?');
    const visited = new Set([nextParentId]);
    let cur = parent.parentId;
    while (cur) {
      if (selfIds.has(cur)) {
        throw new Error('Cannot set parent: would create a circular category hierarchy');
      }
      if (visited.has(cur)) break;
      visited.add(cur);
      const row = stmt.get(cur);
      cur = row?.parent_id || null;
    }
  }

  return nextParentId;
}

function list(companyId) {
  if (!companyId) return [];
  // Single grouped aggregation against products keyed by category_id, joined
  // back to categories — replaces per-row correlated subqueries.
  return getDb()
    .prepare(
      `SELECT c.*,
        COALESCE(pc.cnt, 0) AS product_count
       FROM categories c
       LEFT JOIN (
         SELECT category_id, COUNT(*) AS cnt
         FROM products
         WHERE category_id IS NOT NULL
         GROUP BY category_id
       ) pc ON pc.category_id = c.id
       WHERE c.company_id = ?
       ORDER BY c.name COLLATE NOCASE`,
    )
    .all(companyId)
    .map(rowToCategory);
}

function get(id) {
  const row = getDb()
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
       FROM categories c WHERE c.id = ?`,
    )
    .get(id);
  return rowToCategory(row);
}

function getByName(companyId, name) {
  const row = getDb()
    .prepare(`SELECT * FROM categories WHERE company_id = ? AND LOWER(name) = LOWER(?)`)
    .get(companyId, name);
  return rowToCategory(row);
}

function create(arg1, arg2, arg3) {
  let companyId, name, parentId;
  if (arg1 && typeof arg1 === 'object') {
    ({ companyId, name, parentId } = arg1);
  } else {
    companyId = arg1;
    name = arg2;
    parentId = arg3 && typeof arg3 === 'object' ? arg3.parentId : arg3;
  }
  if (!companyId) throw new Error('companyId is required');
  const trimmed = (name ?? '').trim();
  if (!trimmed) throw new Error('Category name is required');
  const existing = getByName(companyId, trimmed);
  if (existing) return existing;
  const validatedParentId = validateParent(companyId, parentId);
  const id = crypto.randomUUID();
  const ts = Date.now();
  getDb()
    .prepare(
      `INSERT INTO categories (id, company_id, name, parent_id, created_at, updated_at, updated_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, companyId, trimmed, validatedParentId, ts, ts, getCallerUserId());
  const created = get(id);
  audit((a) => a.log({
    entityType: 'category', entityId: id, action: 'create',
    after: { name: created.name, parentId: created.parentId ?? null },
  }));
  return created;
}

function update(id, patch) {
  const existing = get(id);
  if (!existing) throw new Error('Category not found');
  patch = prepareOptimisticPatch(existing, patch, 'category');
  if (patch.name && patch.name.trim().toLowerCase() !== existing.name.toLowerCase()) {
    const clash = getByName(existing.companyId, patch.name);
    if (clash) throw new Error(`Category "${patch.name}" already exists`);
  }
  const sets = [];
  const params = { id };
  if ('name' in patch && patch.name?.trim()) { sets.push('name = @name'); params.name = patch.name.trim(); }
  if ('parentId' in patch) {
    sets.push('parent_id = @parentId');
    params.parentId = validateParent(existing.companyId, patch.parentId, new Set([id]));
  }
  if (sets.length === 0) return existing;
  sets.push('updated_at = @updatedAt');
  sets.push('updated_by_user_id = @updatedByUserId');
  params.updatedAt = nextUpdatedAt(existing.updatedAt);
  params.updatedByUserId = getCallerUserId();
  getDb().prepare(`UPDATE categories SET ${sets.join(', ')} WHERE id = @id`).run(params);
  const auditPatch = {};
  if ('name' in params) auditPatch.name = params.name;
  if ('parentId' in params) auditPatch.parentId = params.parentId;
  audit((a) => a.logUpdate({ entityType: 'category', entityId: id, beforeRow: existing, patch: auditPatch }));
  return get(id);
}

function setParent(id, parentId) {
  const existing = get(id);
  if (!existing) throw new Error('Category not found');
  const nextParentId = validateParent(existing.companyId, parentId, new Set([id]));
  if (existing.parentId === nextParentId) return existing;
  const updatedAt = nextUpdatedAt(existing.updatedAt);
  const updatedByUserId = getCallerUserId();
  getDb()
    .prepare(`UPDATE categories SET parent_id = ?, updated_at = ?, updated_by_user_id = ? WHERE id = ?`)
    .run(nextParentId, updatedAt, updatedByUserId, id);
  audit((a) => a.logUpdate({
    entityType: 'category',
    entityId: id,
    beforeRow: existing,
    patch: { parentId: nextParentId },
  }));
  return get(id);
}

function bulkSetParent(ids, parentId) {
  if (!Array.isArray(ids)) throw new Error('ids must be an array');
  const uniqueIds = [...new Set(ids.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim()))];
  if (uniqueIds.length === 0) return [];

  const db = getDb();
  const idSet = new Set(uniqueIds);
  const userId = getCallerUserId();
  const changes = [];

  db.transaction(() => {
    const targets = uniqueIds.map((id) => {
      const cat = get(id);
      if (!cat) throw new Error(`Category not found: ${id}`);
      return cat;
    });

    const companyId = targets[0].companyId;
    for (const target of targets) {
      if (target.companyId !== companyId) {
        throw new Error('All categories in bulkSetParent must belong to the same company');
      }
    }

    const nextParentId = validateParent(companyId, parentId, idSet);
    const stmt = db.prepare(
      `UPDATE categories SET parent_id = ?, updated_at = ?, updated_by_user_id = ? WHERE id = ?`,
    );

    for (const target of targets) {
      if (target.parentId === nextParentId) continue;
      stmt.run(nextParentId, nextUpdatedAt(target.updatedAt), userId, target.id);
      changes.push({ before: target, nextParentId });
    }
  })();

  for (const { before, nextParentId } of changes) {
    audit((a) => a.logUpdate({
      entityType: 'category',
      entityId: before.id,
      beforeRow: before,
      patch: { parentId: nextParentId },
    }));
  }

  return uniqueIds.map(get);
}

function remove(id) {
  const db = getDb();
  const before = get(id);
  if (!before) return false;
  const removed = db.transaction(() => {
    // Re-parent direct children to the deleted category's parent (or top-level
    // null) BEFORE deleting so SQLite's ON DELETE SET NULL doesn't flatten
    // grandchildren to top-level when an intermediate parent is deleted.
    const nextParentId = before.parentId ?? null;
    db.prepare(
      `UPDATE categories
       SET parent_id = ?, updated_at = ?, updated_by_user_id = ?
       WHERE parent_id = ?`,
    ).run(nextParentId, Date.now(), getCallerUserId(), id);
    return db.prepare(`DELETE FROM categories WHERE id = ?`).run(id).changes > 0;
  })();
  if (removed) {
    audit((a) => a.log({
      entityType: 'category', entityId: id, action: 'delete',
      before: { name: before.name, parentId: before.parentId ?? null },
    }));
  }
  return removed;
}

/**
 * Expand a list of category IDs to include all descendant category IDs within
 * `companyId`. Preserves `null` (uncategorized filter) if present.
 */
function expandCategoryIds(companyId, values, dbOverride = null) {
  if (!companyId || !Array.isArray(values) || values.length === 0) return values;
  const hasNull = values.some((v) => v === null);
  const seedIds = values.filter((v) => v != null && v !== '');
  if (seedIds.length === 0) return hasNull ? [null] : [];

  const conn = dbOverride || getDb();
  const hasCategories = conn
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'categories'")
    .get();
  if (!hasCategories) return values;

  const rows = conn
    .prepare(`SELECT id, parent_id FROM categories WHERE company_id = ?`)
    .all(companyId);

  const childrenByParent = new Map();
  for (const row of rows) {
    const pid = row.parent_id || null;
    if (!pid) continue;
    let listForParent = childrenByParent.get(pid);
    if (!listForParent) {
      listForParent = [];
      childrenByParent.set(pid, listForParent);
    }
    listForParent.push(row.id);
  }

  const seen = new Set(seedIds);
  const queue = [...seedIds];
  while (queue.length > 0) {
    const curr = queue.shift();
    const children = childrenByParent.get(curr);
    if (!children) continue;
    for (const childId of children) {
      if (!seen.has(childId)) {
        seen.add(childId);
        queue.push(childId);
      }
    }
  }

  const expanded = [...seen];
  if (hasNull) expanded.push(null);
  return expanded;
}

module.exports = {
  list,
  get,
  getByName,
  create,
  update,
  setParent,
  bulkSetParent,
  remove,
  expandCategoryIds,
};
